#!/usr/bin/env python3
"""JARVIS desktop companion: lets your phone see and control this computer.

Listens on 127.0.0.1 only unless you pass --lan. Every API call needs the pairing token.
It also serves the JARVIS app itself and forwards to your local Ollama.
"""
import argparse
import hmac
import io
import ipaddress
import json
import os
import platform
import secrets
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
CONFIG = Path.home() / ".jarvis_companion.json"
OS = platform.system()  # Windows, Darwin, Linux
MAX_BODY = 2_000_000
STATIC_FILES = {"index.html", "sw.js", "manifest.webmanifest"}
STATIC_DIRS = {"css", "js", "icons"}
MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".png": "image/png", ".webmanifest": "application/manifest+json"}

DEFAULT_APPS = {
    "Windows": {"notepad": ["notepad"], "calculator": ["calc"], "explorer": ["explorer"], "file explorer": ["explorer"],
                "chrome": ["cmd", "/c", "start", "", "chrome"], "edge": ["cmd", "/c", "start", "", "msedge"],
                "spotify": ["cmd", "/c", "start", "", "spotify:"], "excel": ["cmd", "/c", "start", "", "excel"],
                "word": ["cmd", "/c", "start", "", "winword"], "outlook": ["cmd", "/c", "start", "", "outlook"],
                "settings": ["cmd", "/c", "start", "", "ms-settings:"], "task manager": ["taskmgr"]},
    "Darwin": {name: ["open", "-a", app] for name, app in {
        "notes": "Notes", "calculator": "Calculator", "finder": "Finder", "chrome": "Google Chrome", "safari": "Safari",
        "spotify": "Spotify", "excel": "Microsoft Excel", "word": "Microsoft Word", "outlook": "Microsoft Outlook",
        "settings": "System Settings", "terminal": "Terminal"}.items()},
    "Linux": {"files": ["xdg-open", str(Path.home())], "calculator": ["gnome-calculator"], "chrome": ["google-chrome"],
              "firefox": ["firefox"], "spotify": ["spotify"], "settings": ["gnome-control-center"]},
}
WEB_FALLBACK = {"gmail": "https://mail.google.com", "youtube": "https://www.youtube.com", "google": "https://www.google.com",
                "github": "https://github.com", "tradingview": "https://www.tradingview.com", "claude": "https://claude.ai",
                "chatgpt": "https://chatgpt.com", "calendar": "https://calendar.google.com"}

# Optional dependencies: screen view and input control switch off cleanly without them.
try:
    import mss
    from PIL import Image
except Exception:  # noqa: BLE001
    mss = Image = None
try:
    import pyautogui
    pyautogui.FAILSAFE = True  # slam the mouse into a corner to abort
    pyautogui.PAUSE = 0
except (Exception, SystemExit):  # noqa: BLE001 - no display, or Linux without python3-tk (which exits)
    pyautogui = None
try:
    import pyperclip
except Exception:  # noqa: BLE001
    pyperclip = None

if OS == "Windows":
    import ctypes
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)  # so clicks land where you tap on scaled displays
    except Exception:  # noqa: BLE001
        pass

input_lock = threading.Lock()


def load_config(reset=False):
    cfg = {}
    if CONFIG.exists():
        try:
            cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            print(f"Warning: could not read {CONFIG}; creating a new one.")
    if reset or len(cfg.get("token", "")) < 24:
        cfg["token"] = secrets.token_urlsafe(24)
        cfg.setdefault("apps", {})  # add your own: {"obs": ["C:/Program Files/obs/obs64.exe"]}
        CONFIG.write_text(json.dumps(cfg, indent=2), encoding="utf-8")
        try:
            os.chmod(CONFIG, 0o600)
        except OSError:
            pass
    return cfg


class BadRequest(Exception):
    pass


def number(data, key, low=0.0, high=1.0):
    value = data.get(key)
    if not isinstance(value, (int, float)) or not low <= value <= high:
        raise BadRequest(f"'{key}' must be a number from {low} to {high}")
    return float(value)


def do_input(data):
    if pyautogui is None:
        raise BadRequest("Control is unavailable. Run: pip install pyautogui")
    kind = data.get("type")
    width, height = pyautogui.size()
    point = lambda x, y: (min(int(number(data, x) * width), width - 1), min(int(number(data, y) * height), height - 1))
    with input_lock:
        if kind == "click":
            button = data.get("button", "left")
            if button not in ("left", "right", "middle"):
                raise BadRequest("Unknown button")
            pyautogui.click(*point("x", "y"), button=button)
        elif kind == "move":
            pyautogui.moveTo(*point("x", "y"))
        elif kind == "drag":
            pyautogui.moveTo(*point("x", "y"))
            pyautogui.dragTo(*point("x2", "y2"), duration=0.3, button="left")
        elif kind == "scroll":
            clicks = int(number(data, "amount", -20, 20))
            pyautogui.scroll(clicks * (120 if OS == "Windows" else 1))
        elif kind == "text":
            text = data.get("text")
            if not isinstance(text, str) or len(text) > 5000:
                raise BadRequest("Text must be 5000 characters or fewer")
            if text.isascii():
                pyautogui.write(text, interval=0.005)
            elif pyperclip:  # pyautogui can't type accents or emoji; paste them instead
                pyperclip.copy(text)
                pyautogui.hotkey("command" if OS == "Darwin" else "ctrl", "v")
            else:
                raise BadRequest("For non-English characters run: pip install pyperclip")
        elif kind == "key":
            keys = data.get("keys")
            if not isinstance(keys, list) or not 1 <= len(keys) <= 4 or not all(k in pyautogui.KEYBOARD_KEYS for k in keys):
                raise BadRequest("Unknown key")
            if OS == "Darwin":
                keys = ["command" if k in ("ctrl", "win") else k for k in keys]
            pyautogui.hotkey(*keys)
        else:
            raise BadRequest("Unknown input type")


def run(cmd):
    try:
        subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except OSError as exc:
        raise BadRequest(f"Couldn't start {cmd[0]}") from exc


def press(key):
    if pyautogui is None:
        raise BadRequest("Media keys need: pip install pyautogui")
    pyautogui.press(key)


def mac_volume(delta):
    run(["osascript", "-e", f"set volume output volume ((output volume of (get volume settings)) + {delta})"])


def do_action(name, arg, apps):
    if name == "lock":
        if OS == "Windows":
            ctypes.windll.user32.LockWorkStation()
        elif OS == "Darwin":
            run(["pmset", "displaysleepnow"])
        else:
            run(["loginctl", "lock-session"])
    elif name == "sleep":
        run({"Windows": ["rundll32.exe", "powrprof.dll,SetSuspendState", "0,1,0"], "Darwin": ["pmset", "sleepnow"]}.get(OS, ["systemctl", "suspend"]))
    elif name in ("volume_up", "volume_down"):
        if OS == "Darwin":
            mac_volume(8 if name == "volume_up" else -8)
        else:
            for _ in range(4):
                press(name.replace("_", ""))
    elif name == "mute":
        if OS == "Darwin":
            run(["osascript", "-e", "set volume output muted not (output muted of (get volume settings))"])
        else:
            press("volumemute")
    elif name in ("play_pause", "next", "previous"):
        press({"play_pause": "playpause", "next": "nexttrack", "previous": "prevtrack"}[name])
    elif name == "open_url":
        if not isinstance(arg, str) or urlsplit(arg).scheme not in ("http", "https"):
            raise BadRequest("Only web addresses can be opened")
        webbrowser.open(arg)
    elif name == "open":
        key = str(arg or "").strip().lower()
        if key in apps:
            run(apps[key])
        elif key in WEB_FALLBACK:
            webbrowser.open(WEB_FALLBACK[key])
        else:
            raise BadRequest(f"'{key}' isn't on the app list. Add it under \"apps\" in {CONFIG.name}.")
    else:
        raise BadRequest("Unknown action")


def screenshot(width, quality):
    if mss is None:
        raise BadRequest("Screen view is unavailable. Run: pip install mss pillow")
    with getattr(mss, "MSS", getattr(mss, "mss", None))() as grabber:
        shot = grabber.grab(grabber.monitors[1])
    img = Image.frombytes("RGB", shot.size, shot.bgra, "raw", "BGRX")
    img.thumbnail((width, width))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=quality)
    return out.getvalue()


class Handler(BaseHTTPRequestHandler):
    server_version = "JarvisCompanion"
    sys_version = ""
    timeout = 30

    def log_message(self, *args):  # keep the console quiet
        pass

    # ---- security ----
    def host_allowed(self):
        host = self.headers.get("Host", "")
        name = urlsplit(f"//{host}").hostname or ""
        if name in ("localhost", "127.0.0.1", "::1") or name.endswith(".ts.net") or name in self.server.extra_hosts:
            return True
        if self.server.lan:
            try:
                return ipaddress.ip_address(name).is_private
            except ValueError:
                return name == socket.gethostname().lower()
        return False

    def origin_allowed(self):
        origin = self.headers.get("Origin")
        if not origin:
            return True
        parts = urlsplit(origin)
        return parts.netloc == self.headers.get("Host") or origin in self.server.origins or parts.hostname in ("localhost", "127.0.0.1")

    def authed(self):
        sent = self.headers.get("Authorization", "").removeprefix("Bearer ").strip()
        if hmac.compare_digest(sent.encode(), self.server.token.encode()):
            return True
        time.sleep(0.8)  # slow down guessing
        return False

    # ---- responses ----
    def send(self, code, body=b"", ctype="application/json", cache="no-store"):
        self.send_response(code)
        origin = self.headers.get("Origin")
        if origin and self.origin_allowed():
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def json(self, code, data):
        self.send(code, json.dumps(data).encode())

    def body(self):
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError:
            raise BadRequest("Bad length") from None
        if not 0 <= length <= MAX_BODY:
            raise BadRequest("Request too large")
        return self.rfile.read(length)

    def body_json(self):
        # Requiring a JSON content type forces a CORS preflight for cross-site requests.
        if not self.headers.get("Content-Type", "").startswith("application/json"):
            raise BadRequest("Expected JSON")
        try:
            data = json.loads(self.body())
        except ValueError:
            raise BadRequest("Invalid JSON") from None
        if not isinstance(data, dict):
            raise BadRequest("Expected an object")
        return data

    # ---- routing ----
    def do_OPTIONS(self):
        if not (self.host_allowed() and self.origin_allowed()):
            return self.send(403)
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin", ""))
        self.send_header("Access-Control-Allow-Methods", "GET, POST")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "600")
        self.send_header("Vary", "Origin")
        self.end_headers()

    def do_GET(self):
        self.route("GET")

    def do_POST(self):
        self.route("POST")

    def route(self, method):
        try:
            if not self.host_allowed():
                return self.json(403, {"error": "Unrecognised host name. Start with --allow-host NAME."})
            if not self.origin_allowed():
                return self.json(403, {"error": "This web page is not allowed. Start with --origin URL."})
            url = urlsplit(self.path)
            if url.path.startswith(("/api/", "/ollama/")):
                if not self.authed():
                    return self.json(401, {"error": "Wrong pairing token"})
                return self.api(method, url)
            if method == "GET":
                return self.static(url.path)
            return self.json(404, {"error": "Not found"})
        except BadRequest as exc:
            self.json(400, {"error": str(exc)})
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as exc:  # noqa: BLE001
            print(f"Error handling {self.path.split('?')[0]}: {exc}", file=sys.stderr)
            try:
                self.json(500, {"error": "The companion hit an error. Check its window."})
            except OSError:
                pass

    def api(self, method, url):
        path, view_only = url.path, self.server.view_only
        if method == "GET" and path == "/api/status":
            return self.json(200, {"host": socket.gethostname(), "os": OS, "screen": mss is not None,
                                   "input": pyautogui is not None and not view_only, "view_only": view_only})
        if method == "GET" and path == "/api/screen":
            query = parse_qs(url.query)
            try:
                width = max(320, min(2560, int(query.get("w", ["1100"])[0])))
                quality = max(20, min(90, int(query.get("q", ["55"])[0])))
            except ValueError:
                raise BadRequest("Bad size") from None
            return self.send(200, screenshot(width, quality), "image/jpeg")
        if method == "POST" and path in ("/api/input", "/api/action"):
            data = self.body_json()
            if view_only:
                return self.json(403, {"error": "The companion is in view-only mode"})
            if path == "/api/input":
                do_input(data)
            else:
                do_action(data.get("name"), data.get("arg"), self.server.apps)
            return self.json(200, {"ok": True})
        if (method, path) in (("GET", "/ollama/api/tags"), ("POST", "/ollama/api/chat")):
            return self.ollama(method, path.removeprefix("/ollama"))
        return self.json(404, {"error": "Not found"})

    def ollama(self, method, path):
        data = self.body() if method == "POST" else None
        req = urllib.request.Request(self.server.ollama + path, data=data, method=method, headers={"Content-Type": "application/json"})
        try:
            upstream = urllib.request.urlopen(req, timeout=300)  # noqa: S310 - fixed local address
        except urllib.error.HTTPError as exc:
            return self.send(exc.code, exc.read())
        except OSError:
            return self.json(502, {"error": "Ollama isn't running on the computer"})
        with upstream:
            self.send_response(200)
            origin = self.headers.get("Origin")
            if origin:
                self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Content-Type", upstream.headers.get("Content-Type", "application/json"))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()  # HTTP/1.0: the stream ends when the connection closes
            while chunk := upstream.read1(4096):
                self.wfile.write(chunk)
                self.wfile.flush()

    def static(self, path):
        rel = unquote(path).lstrip("/") or "index.html"
        parts = rel.split("/")
        allowed = rel in STATIC_FILES or (parts[0] in STATIC_DIRS and len(parts) == 2)
        file = (ROOT / rel).resolve()
        if not allowed or ".." in parts or "\\" in rel or ROOT not in file.parents or not file.is_file():
            return self.json(404, {"error": "Not found"})
        self.send(200, file.read_bytes(), MIME.get(file.suffix, "application/octet-stream"), cache="no-cache")


def make_server(args, cfg):
    server = ThreadingHTTPServer(("0.0.0.0" if args.lan else "127.0.0.1", args.port), Handler)
    server.daemon_threads = True
    server.token = cfg["token"]
    server.lan = args.lan
    server.view_only = args.view_only
    server.origins = {o.rstrip("/") for o in ["https://okmantz.github.io", *args.origin]}
    server.extra_hosts = {h.lower() for h in args.allow_host}
    server.ollama = args.ollama.rstrip("/")
    server.apps = {**DEFAULT_APPS.get(OS, {}), **{k.lower(): v for k, v in cfg.get("apps", {}).items() if isinstance(v, list) and v}}
    return server


def parser():
    ap = argparse.ArgumentParser(description="JARVIS desktop companion")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--lan", action="store_true", help="accept connections from your local network (plain HTTP; trusted networks only)")
    ap.add_argument("--view-only", action="store_true", help="allow screen viewing but no control")
    ap.add_argument("--origin", action="append", default=[], help="extra web page allowed to connect")
    ap.add_argument("--allow-host", action="append", default=[], help="extra host name this computer is reached by")
    ap.add_argument("--ollama", default="http://127.0.0.1:11434")
    ap.add_argument("--new-token", action="store_true", help="replace the pairing token (unpairs every device)")
    return ap


def main():
    args = parser().parse_args()
    cfg = load_config(args.new_token)
    server = make_server(args, cfg)
    ts = shutil.which("tailscale")
    print("\n  J.A.R.V.I.S companion is running")
    print(f"  This computer:  http://localhost:{args.port}/#pair={cfg['token']}")
    if args.lan:
        print(f"  Local network:  http://{socket.gethostname()}:{args.port}  (or this computer's IP address)")
    print(f"\n  Phone (recommended): run  tailscale serve --bg {args.port}{'' if ts else '   (install Tailscale first)'}")
    print("  then open  https://<your-computer>.<your-tailnet>.ts.net/#pair=<token>")
    print(f"\n  Pairing token:  {cfg['token']}   <- treat it like a password")
    print(f"  Screen view: {'on' if mss else 'OFF (pip install mss pillow)'}   Control: "
          f"{'view-only' if args.view_only else 'on' if pyautogui else 'OFF (pip install pyautogui)'}")
    print("  Press Ctrl+C to stop.\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
