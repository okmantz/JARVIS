#!/usr/bin/env python3
"""JARVIS desktop companion: lets your phone see and control this computer.

Listens on 127.0.0.1 only unless you pass --lan. Every API call needs the pairing token.
It also serves the JARVIS app itself and forwards to your local Ollama.
"""
import argparse
import base64
import hashlib
import hmac
import html
import io
import ipaddress
import json
import os
import platform
import re
import secrets
import shlex
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlencode, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
import jarvis_browser  # noqa: E402 - the browser JARVIS drives, kept in its own file

ROOT = Path(__file__).resolve().parent.parent
CONFIG = Path.home() / ".jarvis_companion.json"
OS = platform.system()  # Windows, Darwin, Linux
MAX_BODY = 2_000_000
STATIC_FILES = {"index.html", "sw.js", "manifest.webmanifest", "files.json"}
STATIC_DIRS = {"css", "js", "icons", "js/bridges", "assets/avatars", "data", "data/lang",
               "data/knowledge", "extension"}
SOVEREIGN_ROUTES = {("GET", "state"), ("POST", "goal")}  # nothing else is relayed
MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".png": "image/png", ".webp": "image/webp", ".webmanifest": "application/manifest+json",
        ".json": "application/json", ".woff2": "font/woff2"}
# The relay only fetches public data from these hosts, for sources a browser can't call directly.
RELAY_HOSTS = {"geocoding-api.open-meteo.com", "api.open-meteo.com", "air-quality-api.open-meteo.com", "api.weather.gov",
               "site.api.espn.com", "api.gdeltproject.org", "hn.algolia.com", "api.coingecko.com", "api.frankfurter.app",
               "api.worldbank.org", "api.fiscaldata.treasury.gov", "www.federalregister.gov", "earthquake.usgs.gov",
               "date.nager.at", "en.wikipedia.org", "www.wikidata.org", "query.wikidata.org", "api.duckduckgo.com",
               "api.openalex.org", "openlibrary.org", "api.stackexchange.com", "ll.thespacedevs.com"}
# Your other apps, passed through so they also work when JARVIS is opened from this computer or over Tailscale.
SIBLINGS = ("CHESS-COACH", "RSTL", "LINGUA")
SIBLING_PATH = re.compile(r"/(%s)/[A-Za-z0-9_./-]*" % "|".join(SIBLINGS))
SIBLING_BASE = "https://okmantz.github.io"
MAX_FETCH = 30_000_000
UA = {"User-Agent": "Mozilla/5.0 (compatible; JarvisCompanion/1.0)"}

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

# Browsers can't call these services themselves, so the companion relays for the app.
NOTION_API = "https://api.notion.com"
NOTION_VERSION = "2026-03-11"
NOTION_PATH = re.compile(r"/v1/(search|pages|blocks|data_sources|databases|users)(/[A-Za-z0-9_-]+)*")
CANVA_API = "https://api.canva.com/rest/v1"
CANVA_AUTHORIZE = "https://www.canva.com/api/oauth/authorize"
CANVA_SCOPES = "design:meta:read design:content:write"
canva_lock = threading.Lock()


def b64url(raw):
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def fetch_json(url, data=None, headers=None, method=None):
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as res:  # noqa: S310 - fixed https hosts
            return json.loads(res.read() or b"{}")
    except urllib.error.HTTPError as exc:
        try:
            info = json.loads(exc.read())
            message = info.get("message") or info.get("error_description") or info.get("error")
        except ValueError:
            message = None
        raise BadRequest(f"{urlsplit(url).hostname} said {exc.code}: {message or exc.reason}") from None
    except (OSError, ValueError):
        raise BadRequest(f"Couldn't reach {urlsplit(url).hostname}") from None


class Canva:
    """OAuth with PKCE. The client secret and tokens never leave this computer."""

    def __init__(self, cfg, port):
        self.cfg = cfg
        self.redirect = f"http://127.0.0.1:{port}/canva/callback"
        self.pending = {}  # state -> (verifier, expiry)

    def settings(self):
        c = self.cfg.get("canva") or {}
        return c if c.get("client_id") and c.get("client_secret") else None

    def require(self):
        c = self.settings()
        if not c:
            raise BadRequest(f'Add "canva": {{"client_id": "...", "client_secret": "..."}} to {CONFIG.name} and restart.')
        return c

    def status(self):
        c = self.settings()
        return {"configured": bool(c), "connected": bool(c and c.get("refresh_token"))}

    def login_url(self):
        c = self.require()
        verifier, state = b64url(secrets.token_bytes(48)), secrets.token_urlsafe(24)
        now = time.time()
        self.pending = {k: v for k, v in self.pending.items() if v[1] > now}
        self.pending[state] = (verifier, now + 600)
        return CANVA_AUTHORIZE + "?" + urlencode({
            "code_challenge": b64url(hashlib.sha256(verifier.encode()).digest()), "code_challenge_method": "s256",
            "scope": CANVA_SCOPES, "response_type": "code", "client_id": c["client_id"], "state": state,
            "redirect_uri": self.redirect})

    def token(self, form):
        c = self.require()
        basic = base64.b64encode(f"{c['client_id']}:{c['client_secret']}".encode()).decode()
        res = fetch_json(f"{CANVA_API}/oauth/token", urlencode(form).encode(),
                         {"Authorization": f"Basic {basic}", "Content-Type": "application/x-www-form-urlencoded"})
        c["access_token"] = res["access_token"]
        c["refresh_token"] = res.get("refresh_token", c.get("refresh_token"))  # single use: keep the new one
        c["expires"] = time.time() + res.get("expires_in", 3600) - 60
        save_config(self.cfg)

    def finish(self, code, state):
        verifier, expires = self.pending.pop(state, (None, 0))
        if not verifier or expires < time.time():
            raise BadRequest("That sign-in link has expired. Start again from JARVIS.")
        with canva_lock:
            self.token({"grant_type": "authorization_code", "code": code, "code_verifier": verifier, "redirect_uri": self.redirect})

    def call(self, path, body=None):
        c = self.require()
        with canva_lock:
            if not c.get("refresh_token"):
                raise BadRequest("Sign in to Canva first (Connect tab).")
            if c.get("expires", 0) < time.time():
                self.token({"grant_type": "refresh_token", "refresh_token": c["refresh_token"]})
        return fetch_json(f"{CANVA_API}{path}", None if body is None else json.dumps(body).encode(),
                          {"Authorization": f"Bearer {c['access_token']}", "Content-Type": "application/json"})

    def designs(self, query):
        res = self.call("/designs?" + urlencode({"query": query[:200]}) if query else "/designs")
        return [{"title": d.get("title") or "Untitled design", "urls": d.get("urls", {})} for d in res.get("items", [])[:12]]

    def create(self, title, preset):
        if preset not in ("doc", "email", "presentation", "whiteboard") or not isinstance(title, str):
            raise BadRequest("Unknown design type")
        return self.call("/designs", {"type": "type_and_asset", "design_type": {"type": "preset", "name": preset},
                                      "title": title[:255] or "Untitled"}).get("design", {})

    PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation"

    def import_deck(self, title, raw):
        """Turn a PowerPoint file JARVIS built into a real Canva design you can edit. Canva reads it in the background."""
        if not isinstance(title, str) or not 0 < len(raw) <= MAX_BODY:
            raise BadRequest("Nothing to import")
        meta = json.dumps({"title_base64": base64.b64encode(title[:50].encode()).decode(), "mime_type": self.PPTX})
        c = self.require()
        with canva_lock:
            if not c.get("refresh_token"):
                raise BadRequest("Sign in to Canva first (Connect tab).")
            if c.get("expires", 0) < time.time():
                self.token({"grant_type": "refresh_token", "refresh_token": c["refresh_token"]})
        head = {"Authorization": f"Bearer {c['access_token']}"}
        job = fetch_json(f"{CANVA_API}/imports", raw, {**head, "Content-Type": "application/octet-stream", "Import-Metadata": meta}).get("job", {})
        for _ in range(30):
            if job.get("status") == "success":
                designs = (job.get("result") or {}).get("designs") or []
                if not designs:
                    raise BadRequest("Canva finished but returned no design")
                return {"title": designs[0].get("title") or title, "urls": designs[0].get("urls", {})}
            if job.get("status") == "failed":
                raise BadRequest(f"Canva couldn't import it: {(job.get('error') or {}).get('message') or 'unknown reason'}")
            time.sleep(1.5)
            job = fetch_json(f"{CANVA_API}/imports/{job.get('id', '')}", None, head).get("job", {})
        raise BadRequest("Canva is still working on it. Check your Canva home page in a minute.")


def save_config(cfg):
    CONFIG.write_text(json.dumps(cfg, indent=2), encoding="utf-8")
    try:
        os.chmod(CONFIG, 0o600)
    except OSError:
        pass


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
        save_config(cfg)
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


def fetch_bytes(url, hosts, limit=MAX_FETCH):
    """GET from an allow-listed https host. Redirects must stay on the list. Returns (body, content type)."""
    def check(target):
        parts = urlsplit(target)
        if parts.scheme != "https" or parts.hostname not in hosts or parts.username or parts.port not in (None, 443):
            raise BadRequest("That address isn't on the relay list")

    class Guard(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            check(newurl)
            return super().redirect_request(req, fp, code, msg, headers, newurl)

    check(url)
    try:
        with urllib.request.build_opener(Guard).open(urllib.request.Request(url, headers=UA), timeout=20) as res:
            return res.read(limit), res.headers.get("Content-Type", "application/octet-stream")
    except urllib.error.HTTPError as exc:
        raise BadRequest(f"{urlsplit(url).hostname} said {exc.code}") from None
    except OSError:
        raise BadRequest(f"Couldn't reach {urlsplit(url).hostname}") from None


def parse_rss(xml):
    items = []
    for node in ET.fromstring(xml).iter("item"):
        title, link = node.findtext("title", "").strip(), node.findtext("link", "").strip()
        try:
            published = int(parsedate_to_datetime(node.findtext("pubDate", "")).timestamp() * 1000)
        except (TypeError, ValueError):
            published = 0
        if title and link.startswith("https://"):
            items.append({"title": title, "url": link, "source": node.findtext("source", "Google News"), "published": published})
    return items


def headlines(category, query):
    topics = {"world": "WORLD", "us": "NATION", "business": "BUSINESS", "tech": "TECHNOLOGY", "science": "SCIENCE",
              "health": "HEALTH", "sports": "SPORTS"}
    searches = {"politics": "politics", "freight": "trucking OR freight", "crypto": "bitcoin OR crypto", "markets": "stock market"}
    tail = "hl=en-US&gl=US&ceid=US:en"
    if category == "top":
        url = f"https://news.google.com/rss?{tail}"
    elif category in topics:
        url = f"https://news.google.com/rss/headlines/section/topic/{topics[category]}?{tail}"
    else:
        text = searches.get(category) or query.strip()[:200]
        if not text:
            raise BadRequest("Nothing to search for")
        url = f"https://news.google.com/rss/search?{urlencode({'q': text + ' when:3d'})}&{tail}"
    body, _ = fetch_bytes(url, {"news.google.com"}, 3_000_000)
    try:
        return sorted(parse_rss(body), key=lambda i: -i["published"])[:20]
    except ET.ParseError:
        raise BadRequest("The news feed was unreadable") from None


def stock_quote(symbol):
    if not re.fullmatch(r"[A-Z0-9.^=-]{1,12}", symbol):
        raise BadRequest("Unknown symbol")
    body, _ = fetch_bytes(f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?range=1d&interval=1d",
                          {"query1.finance.yahoo.com"}, 1_000_000)
    try:
        meta = json.loads(body)["chart"]["result"][0]["meta"]
        price, before = meta["regularMarketPrice"], meta.get("chartPreviousClose") or meta.get("previousClose")
        return {"symbol": symbol, "price": price, "change": round((price / before - 1) * 100, 2) if before else 0}
    except (KeyError, IndexError, TypeError, ValueError):
        raise BadRequest(f"No quote for {symbol}") from None


# ---------- installed apps ----------
def scan_apps():
    """{lower-case name: how to launch it} for everything in the usual app menus."""
    found = {}
    if OS == "Windows":
        for base in (os.environ.get("ProgramData"), os.environ.get("APPDATA")):
            if base:
                for link in Path(base, "Microsoft", "Windows", "Start Menu", "Programs").rglob("*.lnk"):
                    found.setdefault(link.stem.lower(), ("startfile", str(link)))
    elif OS == "Darwin":
        for base in (Path("/Applications"), Path("/System/Applications"), Path.home() / "Applications"):
            for bundle in list(base.glob("*.app")) + list(base.glob("*/*.app")):
                found.setdefault(bundle.stem.lower(), ["open", str(bundle)])
    else:
        for base in (Path.home() / ".local/share/applications", Path("/usr/share/applications"),
                     Path("/var/lib/flatpak/exports/share/applications"), Path("/var/lib/snapd/desktop/applications")):
            for file in base.glob("*.desktop"):
                entry = desktop_entry(file)
                if entry:
                    found.setdefault(entry[0].lower(), entry[1])
    return {name: cmd for name, cmd in found.items() if "uninstall" not in name}


def desktop_entry(file):
    values, section = {}, ""
    try:
        for line in file.read_text(encoding="utf-8", errors="ignore").splitlines():
            if line.startswith("["):
                section = line.strip()
            elif section == "[Desktop Entry]" and "=" in line:
                key, _, value = line.partition("=")
                values.setdefault(key.strip(), value.strip())
        cmd = [part for part in shlex.split(values.get("Exec", "")) if not part.startswith("%")]
    except (OSError, ValueError):
        return None
    if values.get("NoDisplay") == "true" or values.get("Terminal") == "true" or not values.get("Name") or not cmd:
        return None
    return values["Name"], cmd


def match_app(name, installed):
    want = re.sub(r"\s+", " ", str(name or "").strip().lower())
    if not want:
        return None
    if want in installed:
        return installed[want]
    names = sorted(installed, key=len)
    hit = next((n for n in names if n.startswith(want)), None) or next((n for n in names if re.search(rf"\b{re.escape(want)}\b", n)), None)
    return installed.get(hit)


def launch(command):
    if isinstance(command, tuple):
        os.startfile(command[1])  # noqa: S606 - a Start Menu shortcut found on this computer
    else:
        run(command)


# ---------- Tailscale ----------
def tailscale_exe():
    for path in (shutil.which("tailscale"), "C:/Program Files/Tailscale/tailscale.exe",
                 "/Applications/Tailscale.app/Contents/MacOS/Tailscale"):
        if path and Path(path).exists():
            return path
    return None


def tailscale(args, timeout=12):
    exe = tailscale_exe()
    if not exe:
        raise BadRequest("Tailscale isn't installed on this computer. Get it at tailscale.com/download.")
    try:
        done = subprocess.run([exe, *args], capture_output=True, text=True, timeout=timeout, check=False)
        return done.returncode, done.stdout, done.stderr
    except subprocess.TimeoutExpired as exc:
        # "serve" waits for you to approve HTTPS in the browser and prints the link first.
        text = lambda x: x.decode(errors="ignore") if isinstance(x, bytes) else x or ""
        return 1, text(exc.stdout), text(exc.stderr)
    except OSError:
        raise BadRequest("Tailscale wouldn't start") from None


def qr_svg(text):
    try:
        import qrcode
        import qrcode.image.svg
    except ImportError:
        return None
    out = io.BytesIO()
    qrcode.make(text, image_factory=qrcode.image.svg.SvgPathImage, border=2).save(out)
    return "data:image/svg+xml;base64," + base64.b64encode(out.getvalue()).decode()


def tailscale_status(port, token):
    info = {"installed": bool(tailscale_exe()), "loggedIn": False, "serving": False, "url": "", "pair": "", "qr": None}
    if not info["installed"]:
        return info
    code, out, _ = tailscale(["status", "--json"])
    try:
        data = json.loads(out) if code == 0 else {}
    except ValueError:
        data = {}
    name = str((data.get("Self") or {}).get("DNSName") or "").rstrip(".")
    info["loggedIn"] = data.get("BackendState") == "Running"
    if info["loggedIn"] and name:
        _, served, _ = tailscale(["serve", "status", "--json"])
        info["serving"] = f":{port}" in served
        if info["serving"]:
            info["url"] = f"https://{name}/"
            info["pair"] = f"{info['url']}#pair={token}"
            info["qr"] = qr_svg(info["pair"])
    return info


def tailscale_serve(port):
    code, out, err = tailscale(["serve", "--bg", str(port)], timeout=15)
    if code == 0:
        return {"message": "Tailscale is now sharing JARVIS with your own devices.", "link": ""}
    link = re.search(r"https://login\.tailscale\.com/\S+", out + err)
    if link:
        return {"message": "Tailscale needs one approval. Open the page, allow HTTPS, then press the button again.", "link": link.group(0)}
    raise BadRequest((err or out).strip()[:300] or "Tailscale couldn't share the app")


# ---------- start at login ----------
def autostart(enable, extra):
    script = str(Path(__file__).resolve())
    command = [sys.executable, script, *extra]
    if OS == "Windows":
        target = Path(os.environ["APPDATA"], "Microsoft", "Windows", "Start Menu", "Programs", "Startup", "jarvis_companion.cmd")
        text = "@echo off\nstart \"JARVIS\" /min " + subprocess.list2cmdline(command) + "\n"
    elif OS == "Darwin":
        target = Path.home() / "Library/LaunchAgents/com.jarvis.companion.plist"
        args = "".join(f"<string>{html.escape(a)}</string>" for a in command)
        text = ('<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>Label</key><string>com.jarvis.companion</string>'
                f"<key>ProgramArguments</key><array>{args}</array><key>RunAtLoad</key><true/></dict></plist>\n")
    else:
        target = Path.home() / ".config/autostart/jarvis-companion.desktop"
        text = f"[Desktop Entry]\nType=Application\nName=JARVIS companion\nExec={shlex.join(command)}\nTerminal=false\n"
    if enable:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
    else:
        target.unlink(missing_ok=True)
    return target


def do_action(name, arg, apps, installed=None):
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
    elif name in ("open", "app"):
        key = str(arg or "").strip().lower()
        if key in apps:
            run(apps[key])
        elif found := match_app(key, scan_apps() if installed is None else installed):
            launch(found)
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
    def send(self, code, body=b"", ctype="application/json", cache="no-store", frame="DENY"):
        self.send_response(code)
        origin = self.headers.get("Origin")
        if origin and self.origin_allowed():
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", frame)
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
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PATCH")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Notion-Token")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "600")
        self.send_header("Vary", "Origin")
        self.end_headers()

    def do_GET(self):
        self.route("GET")

    def do_POST(self):
        self.route("POST")

    def do_PATCH(self):
        self.route("PATCH")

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
            if method == "GET" and url.path == "/canva/callback":
                return self.canva_callback(url)  # no token here: guarded by the one-time state value
            if method == "GET" and (url.path.lstrip("/") in SIBLINGS or SIBLING_PATH.fullmatch(url.path)):
                return self.sibling(url.path)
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
        if method == "GET" and path in ("/api/relay", "/api/feed", "/api/quote"):
            query = {k: v[0] for k, v in parse_qs(url.query).items()}
            if path == "/api/relay":
                body, _ = fetch_bytes(query.get("url", ""), RELAY_HOSTS, 5_000_000)
                return self.json(200, {"body": body.decode("utf-8", "replace")})
            if path == "/api/feed":
                return self.json(200, {"items": headlines(query.get("category", ""), query.get("query", ""))})
            return self.json(200, stock_quote(query.get("symbol", "").upper()))
        port = self.server.server_address[1]
        if method == "GET" and path == "/api/setup":
            return self.json(200, {"tailscale": tailscale_status(port, self.server.token)})
        if method == "POST" and path == "/api/setup/tailscale":
            self.body_json()
            if view_only:
                return self.json(403, {"error": "The companion is in view-only mode"})
            return self.json(200, tailscale_serve(port))
        if path.startswith("/api/browser/"):
            return self.browser_api(method, path.removeprefix("/api/browser/"))
        if path.startswith("/api/notion/"):
            return self.notion(method, path.removeprefix("/api/notion"), url.query)
        if path.startswith("/api/canva/"):
            return self.canva_api(method, path, url.query)
        if path.startswith("/api/sovereign/"):
            return self.sovereign(method, path.removeprefix("/api/sovereign/"))
        if (method, path) in (("GET", "/ollama/api/tags"), ("POST", "/ollama/api/chat")):
            return self.ollama(method, path.removeprefix("/ollama"))
        return self.json(404, {"error": "Not found"})

    def browser_api(self, method, name):
        browser = self.server.browser
        try:
            if (method, name) == ("GET", "status"):
                return self.json(200, browser.status())
            if self.server.view_only:
                return self.json(403, {"error": "The companion is in view-only mode"})
            if (method, name) == ("GET", "screen"):
                return self.send(200, browser.screenshot(), "image/jpeg")
            if (method, name) == ("GET", "logins"):
                return self.json(200, {"logins": browser.vault.list()})
            if method != "POST":
                return self.json(404, {"error": "Not found"})
            data = self.body_json()
            if name == "act":
                return self.json(200, browser.act(data.get("op"), data))
            if name == "manual":
                return self.json(200, browser.manual(data))
            if name == "login":
                return self.json(200, browser.login(data.get("name")))
            if name in ("stop", "resume"):
                browser.stopped = name == "stop"
                return self.json(200, {"ok": True})
            if name == "files":
                return self.json(200, browser.put_file(data.get("name"), data.get("b64")))
            if name == "logins/save":
                browser.vault.add(data.get("name"), data.get("url"), data.get("username"), data.get("password"), browser.blocked)
                return self.json(200, {"ok": True})
            if name == "logins/remove":
                browser.vault.remove(data.get("name"))
                return self.json(200, {"ok": True})
            return self.json(404, {"error": "Not found"})
        except jarvis_browser.BrowserError as exc:
            raise BadRequest(str(exc)) from None

    def notion(self, method, path, query):
        token = self.headers.get("X-Notion-Token", "")
        if not NOTION_PATH.fullmatch(path) or not token:
            raise BadRequest("Unsupported Notion request")
        data = None if method == "GET" else json.dumps(self.body_json()).encode()
        headers = {"Authorization": f"Bearer {token}", "Notion-Version": NOTION_VERSION, "Content-Type": "application/json"}
        return self.json(200, fetch_json(NOTION_API + path + (f"?{query}" if query else ""), data, headers, method))

    def sovereign(self, method, name):
        """SOVEREIGN only answers localhost pages, so the companion passes paired requests along."""
        if (method, name) not in SOVEREIGN_ROUTES:
            return self.json(404, {"error": "Not found"})
        data = None
        if method == "POST":
            if self.server.view_only:
                return self.json(403, {"error": "The companion is in view-only mode"})
            data = json.dumps(self.body_json()).encode()
        req = urllib.request.Request(f"{self.server.sovereign}/api/{name}", data=data, method=method, headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=30) as res:  # noqa: S310 - fixed local address
                return self.send(200, res.read(MAX_BODY))
        except urllib.error.HTTPError as exc:
            return self.send(exc.code, exc.read())
        except OSError:
            return self.json(502, {"error": "SOVEREIGN isn't running on the computer"})

    def canva_api(self, method, path, query):
        canva = self.server.canva
        if (method, path) == ("GET", "/api/canva/status"):
            return self.json(200, canva.status())
        if (method, path) == ("POST", "/api/canva/login"):
            self.body_json()
            return self.json(200, {"url": canva.login_url()})
        if (method, path) == ("GET", "/api/canva/designs"):
            return self.json(200, {"designs": canva.designs(parse_qs(query).get("query", [""])[0])})
        if (method, path) == ("POST", "/api/canva/import"):
            if self.server.view_only:
                return self.json(403, {"error": "The companion is in view-only mode"})
            data = self.body_json()
            try:
                raw = base64.b64decode(str(data.get("b64") or ""), validate=True)
            except ValueError:
                raise BadRequest("That file wasn't readable") from None
            return self.json(200, {"design": canva.import_deck(data.get("title"), raw)})
        if (method, path) == ("POST", "/api/canva/designs"):
            data = self.body_json()
            return self.json(200, {"design": canva.create(data.get("title"), data.get("preset"))})
        return self.json(404, {"error": "Not found"})

    def canva_callback(self, url):
        query = parse_qs(url.query)
        try:
            self.server.canva.finish(query.get("code", [""])[0], query.get("state", [""])[0])
            message = "Canva is connected. You can close this tab."
        except BadRequest as exc:
            message = str(exc)
        page = f"<!doctype html><meta charset=utf-8><title>JARVIS</title><p>{html.escape(message)}</p>"
        return self.send(200, page.encode(), MIME[".html"])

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

    def sibling(self, path):
        parts = path.lstrip("/").split("/")
        if ".." in parts or "." in parts or "" in parts[:-1]:
            return self.json(404, {"error": "Not found"})
        if len(parts) == 1:  # relative links need the trailing slash
            self.send_response(301)
            self.send_header("Location", f"/{parts[0]}/")
            self.send_header("Content-Length", "0")
            return self.end_headers()
        body, ctype = fetch_bytes(SIBLING_BASE + path, {urlsplit(SIBLING_BASE).hostname})
        return self.send(200, body, ctype, cache="no-cache", frame="SAMEORIGIN")

    def static(self, path):
        rel = unquote(path).lstrip("/") or "index.html"
        parts = rel.split("/")
        allowed = rel in STATIC_FILES or "/".join(parts[:-1]) in STATIC_DIRS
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
    server.sovereign = args.sovereign.rstrip("/")
    server.canva = Canva(cfg, args.port or server.server_address[1])
    server.browser = jarvis_browser.Browser(cfg, save_config, show=args.show_browser)
    server.apps = {**DEFAULT_APPS.get(OS, {}), **{k.lower(): v for k, v in cfg.get("apps", {}).items() if isinstance(v, list) and v}}
    return server


def parser():
    ap = argparse.ArgumentParser(description="JARVIS desktop companion")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--lan", action="store_true", help="accept connections from your local network (plain HTTP; trusted networks only)")
    ap.add_argument("--show-browser", action="store_true", help="show the window of the browser JARVIS drives")
    ap.add_argument("--view-only", action="store_true", help="allow screen viewing but no control")
    ap.add_argument("--origin", action="append", default=[], help="extra web page allowed to connect")
    ap.add_argument("--allow-host", action="append", default=[], help="extra host name this computer is reached by")
    ap.add_argument("--ollama", default="http://127.0.0.1:11434")
    ap.add_argument("--sovereign", default="http://127.0.0.1:8787")
    ap.add_argument("--autostart", action="store_true", help="also start JARVIS every time you log in")
    ap.add_argument("--no-autostart", action="store_true", help="stop starting at login")
    ap.add_argument("--new-token", action="store_true", help="replace the pairing token (unpairs every device)")
    return ap


def main():
    args = parser().parse_args()
    cfg = load_config(args.new_token)
    server = make_server(args, cfg)
    if args.autostart or args.no_autostart:
        extra = [a for a in sys.argv[1:] if a not in ("--autostart", "--no-autostart", "--new-token")]
        target = autostart(args.autostart, extra)
        print(f"  Start at login: {'on' if args.autostart else 'off'}  ({target})")
    ts = tailscale_exe()
    print("\n  J.A.R.V.I.S companion is running")
    print(f"  This computer:  http://localhost:{args.port}/#pair={cfg['token']}")
    if args.lan:
        print(f"  Local network:  http://{socket.gethostname()}:{args.port}  (or this computer's IP address)")
    print(f"  In-app browser: {'ready' if jarvis_browser.sync_playwright else 'OFF (pip install playwright keyring, then: playwright install chromium)'}")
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
