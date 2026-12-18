"""JARVIS's own browser: a real Chromium on this computer, driven by the app, with saved logins.

It sees every page through extension/pageagent.js (the same script the Chrome extension uses), so it handles
tables, pop-ups, custom drop-downs, shadow DOM and frames on any site, not just ones it was built for.

Needs:  pip install playwright keyring   then   playwright install chromium
It keeps its own profile (~/.jarvis_browser), separate from your everyday browser, so sites stay signed in here.
Passwords go into the operating system's credential store (Windows Credential Manager, macOS Keychain, Secret Service).
They are never sent back to the app, never written to a file and never shown to an AI model.
"""
import base64
import ipaddress
import json
import queue
import re
import socket
import threading
import time
from pathlib import Path
from urllib.parse import urlsplit

try:
    from playwright.sync_api import sync_playwright
except Exception:  # noqa: BLE001 - optional
    sync_playwright = None
try:
    import keyring
except Exception:  # noqa: BLE001
    keyring = None

SERVICE = "jarvis-browser"
PROFILE = Path.home() / ".jarvis_browser"
DOWNLOADS = Path.home() / "Downloads" / "JARVIS"
# Sites whose terms forbid automated tools. JARVIS does not open them in the browser it drives, or keep their passwords.
ALWAYS_BLOCKED = ("dat.com",)
RISKY = re.compile(r"\b(buy|purchase|pay|order|checkout|send|delete|remove|submit|confirm|book|bid|accept|agree|apply|subscribe|"
                   r"transfer|withdraw|post|publish|sign ?up|register|unsubscribe|cancel|download|export|trade|sell|share|invite|authorize|approve|"
                   r"reply|forward|upload|place)\b", re.I)
WIDTH, HEIGHT = 1200, 800


class BrowserError(Exception):
    pass


def host_of(url):
    return (urlsplit(url).hostname or "").lower().rstrip(".")


def on_list(host, names):
    return any(host == n or host.endswith("." + n) for n in names)


def is_private(host, cache={}):  # noqa: B006 - a deliberate tiny DNS cache
    if host not in cache:
        try:
            found = {info[4][0].split("%")[0] for info in socket.getaddrinfo(host, None)}
            cache[host] = host == "localhost" or any(not ipaddress.ip_address(a).is_global for a in found)
        except (OSError, ValueError):
            cache[host] = False  # unknown names fail on their own when the browser tries them
    return cache[host]


def check_url(url, blocked, allow_private=False):
    """An address the driven browser may visit. Raises BrowserError with a plain reason otherwise."""
    url = str(url or "").strip()
    if re.match(r"(?i)(javascript|data|file|about|chrome|blob|view-source|mailto):", url):
        raise BrowserError("Only ordinary web addresses can be opened")
    if url and "://" not in url:
        url = "https://" + url
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username:
        raise BrowserError("Only ordinary web addresses can be opened")
    host = host_of(url)
    if on_list(host, ALWAYS_BLOCKED):
        raise BrowserError(f"{host} doesn't allow automated tools, so open it yourself")
    if on_list(host, blocked):
        raise BrowserError(f"{host} is on your blocked list")
    if not allow_private and is_private(host):
        raise BrowserError("Addresses on your own computer or network are off limits")
    return url


class Vault:
    """Site logins. The index (names, addresses, user names) lives in the companion config; passwords in the OS store."""

    def __init__(self, cfg, save, store=None):
        self.cfg, self.save, self.store = cfg, save, store if store is not None else keyring

    def need(self):
        if self.store is None:
            raise BrowserError("Saved logins need: pip install keyring")

    def list(self):
        return [{"name": k, **{f: v[f] for f in ("origin", "url", "username")}} for k, v in sorted(self.cfg.get("logins", {}).items())]

    def add(self, name, url, username, password, blocked=()):
        self.need()
        name = str(name or "").strip().lower()
        if not (1 <= len(name) <= 40 and username and password):
            raise BrowserError("A login needs a short name, a user name and a password")
        url = check_url(url, blocked)
        if not url.startswith("https://"):
            raise BrowserError("Logins are only saved for https addresses")
        try:
            self.store.set_password(SERVICE, name, str(password))
        except Exception as exc:  # noqa: BLE001 - no usable credential store: never fall back to a plain file
            raise BrowserError(f"This computer's password store refused: {type(exc).__name__}") from None
        parts = urlsplit(url)
        self.cfg.setdefault("logins", {})[name] = {"origin": f"{parts.scheme}://{parts.netloc}".lower(), "url": url, "username": str(username)}
        self.save(self.cfg)

    def remove(self, name):
        self.need()
        if self.cfg.get("logins", {}).pop(str(name).lower(), None) is None:
            raise BrowserError("No login by that name")
        try:
            self.store.delete_password(SERVICE, str(name).lower())
        except Exception:  # noqa: BLE001 - already gone
            pass
        self.save(self.cfg)

    def get(self, name):
        self.need()
        entry = self.cfg.get("logins", {}).get(str(name or "").strip().lower())
        if not entry:
            raise BrowserError(f"No saved login called “{name}”. Add it on the Browser screen.")
        password = self.store.get_password(SERVICE, str(name).strip().lower())
        if not password:
            raise BrowserError("The password is missing from this computer's store. Save it again.")
        return entry, password


PAGE_AGENT = Path(__file__).resolve().parent.parent / "extension" / "pageagent.js"
MAX_FRAMES = 6
STEP = 1000  # element numbers inside the Nth frame start at N * STEP
SAFE_KEYS = ("Enter", "Tab", "Escape", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "PageDown", "PageUp", "Backspace", "Space", "Home", "End")
NEEDS_YOU = re.compile(r"captcha|verify (that )?you are (a )?human|not a robot|verification code|security code|one-time|authenticator|"
                       r"two-factor|2-step|check your (email|phone)|enter the code|texted you", re.I)


def page_agent_source():
    try:
        return PAGE_AGENT.read_text(encoding="utf-8")
    except OSError:
        raise BrowserError("extension/pageagent.js is missing. Download the whole JARVIS repo again, not just the companion folder") from None


class Browser:
    """Playwright's sync API belongs to one thread, so every operation is queued to a worker."""

    def __init__(self, cfg, save, show=False, profile=PROFILE, store=None, allow_private=False):
        self.cfg, self.show, self.profile, self.allow_private = cfg, show, profile, allow_private
        self.vault = Vault(cfg, save, store)
        self.jobs, self.worker, self.lock = queue.Queue(), None, threading.Lock()
        self.stopped, self.download_until, self.saved = False, 0, []
        self.context = self.page = None
        self.frames = {}  # the frames of the last look, by number

    @property
    def blocked(self):
        return [str(h).lower() for h in self.cfg.get("browser_blocked", [])]

    def status(self):
        return {"available": sync_playwright is not None, "logins": keyring is not None or self.vault.store is not None,
                "running": self.context is not None, "stopped": self.stopped, "downloads": self.saved[-5:], "pageagent": PAGE_AGENT.exists()}

    # ---- the worker thread ----
    def _run(self):
        with sync_playwright() as pw:
            while True:
                fn, box, done = self.jobs.get()
                if fn is None:
                    break
                try:
                    box["result"] = fn(pw)
                except BrowserError as exc:
                    box["error"] = str(exc)
                except Exception as exc:  # noqa: BLE001 - Playwright errors, first line only
                    box["error"] = str(exc).strip().split("\n")[0][:200]
                done.set()
            if self.context:
                self.context.close()
                self.context = None

    def call(self, fn, timeout=60):
        if sync_playwright is None:
            raise BrowserError("The browser needs: pip install playwright keyring   then: playwright install chromium")
        with self.lock:
            if not self.worker or not self.worker.is_alive():
                self.worker = threading.Thread(target=self._run, daemon=True)
                self.worker.start()
        box, done = {}, threading.Event()
        self.jobs.put((fn, box, done))
        if not done.wait(timeout):
            raise BrowserError("The browser took too long")
        if "error" in box:
            raise BrowserError(box["error"])
        return box["result"]

    def close(self):
        if self.worker and self.worker.is_alive():
            self.jobs.put((None, None, None))
            self.worker.join(10)

    def _page(self, pw):
        if not self.context:
            self.profile.mkdir(parents=True, exist_ok=True)
            options = {"headless": not self.show, "viewport": {"width": WIDTH, "height": HEIGHT}, "accept_downloads": True}
            try:  # the installed Chrome if there is one, else Playwright's Chromium
                self.context = pw.chromium.launch_persistent_context(str(self.profile), channel="chrome", **options)
            except Exception:  # noqa: BLE001
                self.context = pw.chromium.launch_persistent_context(str(self.profile), **options)
            self.context.set_default_timeout(15000)
            self.context.add_init_script(page_agent_source())  # every page and frame gets the same eyes and hands
            self.context.route("**/*", self._route)
            self.context.on("page", self._adopt)
            self.context.on("close", lambda *_: setattr(self, "context", None))
            first = self.context.pages[0] if self.context.pages else self.context.new_page()
            self._adopt(first)
        if self.page is None or self.page.is_closed():
            open_pages = [p for p in self.context.pages if not p.is_closed()]
            self.page = open_pages[-1] if open_pages else self.context.new_page()
        return self.page

    def _adopt(self, page):
        self.page = page  # a link that opens a new tab is followed
        page.on("download", self._download)
        page.on("dialog", lambda d: d.dismiss())  # never agree to a page's pop-up question

    def _download(self, download):
        if time.time() > self.download_until:
            return download.cancel()
        DOWNLOADS.mkdir(parents=True, exist_ok=True)
        name = re.sub(r"[^\w. -]", "_", download.suggested_filename).lstrip(".") or "download"
        target = DOWNLOADS / name
        if target.exists():
            target = DOWNLOADS / f"{int(time.time())}-{name}"
        download.save_as(str(target))
        self.saved.append(str(target))

    def _route(self, route):
        url = route.request.url
        if url.startswith(("data:", "blob:")):
            return route.continue_()
        try:
            check_url(url, self.blocked, self.allow_private)
        except BrowserError:
            return route.abort()
        return route.continue_()

    def _settle(self, page):
        page.wait_for_timeout(350)
        try:
            page.wait_for_load_state("domcontentloaded", timeout=10000)
            page.wait_for_load_state("networkidle", timeout=2500)
        except Exception:  # noqa: BLE001 - busy pages never go idle
            pass

    # ---- seeing: the page agent, in every visible frame ----
    def _agent(self, frame, op, args=None):
        got = frame.evaluate("([o, a]) => window.__jv ? window.__jv.run(o, a) : { error: 'The page agent is not loaded on this page' }", [op, args or {}])
        if isinstance(got, dict) and got.get("error"):
            raise BrowserError(got["error"])
        return got

    def _frame_list(self, page):
        frames = [page.main_frame]
        for f in page.frames:
            if f is page.main_frame or f.is_detached():
                continue
            try:
                box = f.frame_element().bounding_box()
            except Exception:  # noqa: BLE001
                continue
            if box and box["width"] >= 40 and box["height"] >= 30:
                frames.append(f)
            if len(frames) >= MAX_FRAMES:
                break
        return frames

    def _look(self, page, query="", offset=0, limit=120):
        look = self._agent(page.main_frame, "look", {"query": query, "offset": offset, "limit": limit})
        self.frames = {0: page.main_frame}
        for k, frame in enumerate(self._frame_list(page)[1:], 1):
            try:
                inner = self._agent(frame, "look", {"query": query, "limit": 60})
            except Exception:  # noqa: BLE001 - a frame that is still loading or refuses scripts
                continue
            self.frames[k] = frame
            look["elements"] += [{**e, "ref": k * STEP + e["ref"], "frame": k} for e in inner["elements"]]
            look["total"] += inner["total"]
            if inner.get("text"):
                look["text"] = (look["text"] + f"\n[frame {k}] " + inner["text"])[:5000]
            look["alerts"] = (look.get("alerts", []) + inner.get("alerts", []))[:4]
        look["frames"] = len(self.frames)
        return look

    def _snapshot(self, pw, query="", offset=0):
        page = self._page(pw)
        self._settle(page)
        page = self._page(pw)
        self._recheck(page)
        look = self._look(page, query, offset)
        entry = self._saved_login_for(page.url)
        if entry:
            look["saved_login"] = entry
        blob = " ".join([look.get("text", ""), " ".join(e.get("name", "") for e in look["elements"])])
        if NEEDS_YOU.search(blob) and (re.search(r"captcha|robot|human", blob, re.I) or any(e.get("secret") or e.get("role") == "textbox" for e in look["elements"])):
            look["needs_you"] = "A code or a CAPTCHA may be waiting. Those are yours: take over on the Browser screen, then ask me to carry on."
        look["tabs"] = len([p for p in self.context.pages if not p.is_closed()])
        return look

    def _saved_login_for(self, url):
        here = urlsplit(url)
        origin = f"{here.scheme}://{here.netloc}".lower()
        for name, entry in self.cfg.get("logins", {}).items():
            if entry.get("origin") == origin:
                return name
        return None

    def _recheck(self, page):
        """A redirect skips the request filter, so the address actually reached is checked again before anything is read."""
        if page.url == "about:blank":
            return
        try:
            check_url(page.url, self.blocked, self.allow_private)
        except BrowserError:
            page.goto("about:blank")
            raise

    def _element(self, ref):
        if not isinstance(ref, int) or not 1 <= ref <= 9 * STEP + 999:
            raise BrowserError("Pick an element number from the last look at the page")
        frame = self.frames.get(ref // STEP)
        if frame is None or frame.is_detached():
            raise BrowserError("That part of the page is gone. Look at the page again.")
        found = frame.query_selector(f'[data-jv="{ref % STEP}"]')
        if not found:
            # The page may have redrawn itself: ask the page agent to find the same control again.
            raise BrowserError("That element is gone. Look at the page again.")
        return frame, ref % STEP, found

    def _guard_stop(self):
        if self.stopped:
            raise BrowserError("The user pressed Stop")

    def _approval(self, page, label):
        return {"needs_approval": label or "this button", "host": host_of(page.url)}

    # ---- what the AI may do ----
    def act(self, op, data):
        self._guard_stop()
        data = data or {}

        def job(pw):
            self._guard_stop()
            page = self._page(pw)
            if op not in ("open", "tabs", "switch_tab"):
                self._recheck(page)
            approved = bool(data.get("approved"))
            extra = None
            if op == "open":
                page.goto(check_url(data.get("url"), self.blocked, self.allow_private), wait_until="domcontentloaded", timeout=30000)
            elif op == "look":
                return self._snapshot(pw, str(data.get("query") or ""), int(data.get("offset") or 0))
            elif op == "reload":
                page.reload(wait_until="domcontentloaded")
            elif op == "back":
                page.go_back()
            elif op == "forward":
                page.go_forward()
            elif op == "tabs":
                return {"tabs": [{"index": i, "title": p.title()[:80], "url": p.url, "current": p == self.page}
                                 for i, p in enumerate(q for q in self.context.pages if not q.is_closed())]}
            elif op == "switch_tab":
                pages = [p for p in self.context.pages if not p.is_closed()]
                index = data.get("index")
                if not isinstance(index, int) or not 0 <= index < len(pages):
                    raise BrowserError("There is no tab with that number")
                self.page = pages[index]
                self.page.bring_to_front()
                self._recheck(self.page)
            elif op == "close_tab":
                if len([p for p in self.context.pages if not p.is_closed()]) > 1:
                    page.close()
                    self.page = None
                self._page(pw)
            elif op == "find":
                return self._frame_find(page, data)
            elif op == "extract":
                return self._agent(page.main_frame, "extract", {k: v for k, v in data.items() if k in ("what", "limit")})
            elif op in ("dismiss", "wait", "fill_form"):
                if op != "dismiss":
                    self._look(page, limit=1)  # number the fields the request refers to
                extra = self._agent(page.main_frame, op, {k: v for k, v in data.items() if k in ("text", "gone", "ms", "fields")})
            elif op == "scroll":
                direction = data.get("dir") if data.get("dir") in ("up", "down", "top", "bottom") else "down"
                self._look(page, limit=1)
                extra = self._agent(page.main_frame, "scroll", {"dir": direction})
            elif op == "press":
                key = data.get("key")
                if key not in SAFE_KEYS:
                    raise BrowserError("Unknown key")
                if key == "Enter" and not approved:
                    info = self._inspect_handle(page, page.evaluate_handle("document.activeElement").as_element())
                    if info and info["submits"]:
                        return self._approval(page, "submit this form")
                page.keyboard.press(key)
            elif op == "upload":
                _, _, el = self._element(data.get("ref"))
                el.set_input_files(self._outgoing(data.get("name")))
            else:
                frame, local, el = self._element(data.get("ref"))
                wait = self._act_on(page, frame, local, el, op, data, approved)
                if wait:
                    return wait
            snap = self._snapshot(pw)
            if extra:
                snap["result"] = extra
            return snap

        return self.call(job)

    def _frame_find(self, page, data):
        self._look(page, limit=1)  # number everything first, in every frame
        out = []
        for k, frame in self.frames.items():
            try:
                for m in self._agent(frame, "find", {"text": data.get("text", ""), "role": data.get("role", ""), "within": data.get("within", ""), "limit": 8})["matches"]:
                    out.append({**m, "ref": k * STEP + m["ref"]})
            except BrowserError:
                continue
        out.sort(key=lambda m: -m.get("score", 0))
        return {"matches": out[:8]}

    def _inspect_handle(self, page, el):
        if not el:
            return None
        try:
            return el.evaluate("""e => { const f = e.form || e.closest('form'); if (!f) return { submits: false };
              const search = f.getAttribute('role') === 'search' || !!f.querySelector('input[type=search], input[name=q]');
              return { submits: !search && (e.type === 'submit' || (e.tagName === 'BUTTON' && !e.getAttribute('type')) || e.tagName === 'INPUT') }; }""")
        except Exception:  # noqa: BLE001
            return None

    def _act_on(self, page, frame, local, el, op, data, approved):
        """Click, type, choose, tick or hover. Returns an approval request when a person has to say yes first."""
        info = self._agent(frame, "inspect", {"ref": local})
        if info.get("secret") and op != "hover":
            raise BrowserError("That is a password or card box. Use a saved login, or type it yourself on the Browser screen.")
        if op == "click":
            risky = bool(RISKY.search(info["label"] or "")) or info["download"] or info["submits"]
            if risky and not approved:
                return self._approval(page, info["label"])
            if approved and (info["download"] or RISKY.search(info["label"] or "")):
                self.download_until = time.time() + 30
            try:
                el.scroll_into_view_if_needed(timeout=3000)
                el.click(timeout=8000, button="right" if data.get("right") else "left", click_count=2 if data.get("double") else 1)
            except Exception as exc:  # noqa: BLE001
                if "intercepts pointer events" in str(exc):
                    raise BrowserError("Something is on top of that. Dismiss the pop-up or banner first (browser_dismiss).") from None
                raise
        elif op == "hover":
            el.hover(timeout=8000)
        elif op == "type":
            if data.get("submit") and not approved:
                inside = self._inspect_handle(page, el)
                if inside and inside["submits"]:
                    return self._approval(page, "submit this form")
            text = str(data.get("text", ""))[:5000]
            if info.get("role") == "combobox" or data.get("slow"):
                el.fill("")
                el.press_sequentially(text[:200], delay=15)
            else:
                el.fill(text)
            if data.get("submit"):
                el.press("Enter")
        elif op == "select":
            if el.evaluate("e => e.tagName") == "SELECT":
                try:
                    el.select_option(label=str(data.get("value", "")))
                    return None
                except Exception:  # noqa: BLE001 - a looser match: the page agent picks the nearest option
                    pass
            self._agent(frame, "select", {"ref": local, "value": str(data.get("value", ""))})
        elif op == "check":
            self._agent(frame, "check", {"ref": local, "checked": data.get("checked", True) is not False})
        else:
            raise BrowserError("Unknown browser action")
        return None

    def _outgoing(self, name):
        """Files JARVIS may hand to a web page: only what it saved itself in Downloads/JARVIS/outgoing."""
        folder = (DOWNLOADS / "outgoing").resolve()
        target = (folder / Path(str(name or "")).name).resolve()
        if folder not in target.parents or not target.is_file():
            raise BrowserError("There is no such file in Downloads/JARVIS/outgoing")
        return str(target)

    def put_file(self, name, b64):
        """The app hands over a file it made (a deck, a CSV) so it can be uploaded on a website."""
        raw = base64.b64decode(b64 or "", validate=True)
        if not 0 < len(raw) <= 1_400_000:
            raise BrowserError("That file is empty or over 1.4 MB")
        folder = DOWNLOADS / "outgoing"
        folder.mkdir(parents=True, exist_ok=True)
        clean = re.sub(r"[^\w. -]", "_", Path(str(name or "file")).name).lstrip(".") or "file"
        (folder / clean).write_bytes(raw)
        return {"name": clean}

    def login(self, name):
        self._guard_stop()
        entry, password = self.vault.get(name)

        def job(pw):
            page = self._page(pw)
            here = urlsplit(page.url)
            if f"{here.scheme}://{here.netloc}".lower() != entry["origin"]:
                page.goto(check_url(entry["url"], self.blocked, self.allow_private), wait_until="domcontentloaded", timeout=30000)
                self._settle(page)

            def same_site(target):
                at = urlsplit(target)
                if f"{at.scheme}://{at.netloc}".lower() != entry["origin"]:
                    raise BrowserError(f"The sign-in page moved to {at.netloc}. I won't type your password there; sign in yourself on the Browser screen, "
                                       "or save the login with that page's address.")

            same_site(page.url)
            try:  # a cookie banner is often on top of the form
                self._agent(page.main_frame, "dismiss")
            except BrowserError:
                pass
            user = page.locator('input[autocomplete=username]:visible, input[type=email]:visible, input[name*=user i]:visible, '
                                'input[name*=email i]:visible, input[id*=user i]:visible, input[type=text]:visible').first
            secret = page.locator("input[type=password]:visible").first
            if user.count():
                user.fill(entry["username"])
            if not secret.count():  # two-step sign-in: user name first
                if not user.count():
                    raise BrowserError("I don't see a sign-in form here")
                user.press("Enter")
                secret.wait_for(timeout=10000)
                same_site(page.url)
            secret.fill(password)
            secret.press("Enter")
            self._settle(page)
            shot = self._snapshot(pw)
            shot["signed_in"] = not any(e.get("secret") for e in shot["elements"])
            return shot

        return self.call(job)

    # ---- the person, through the app's live view ----
    def screenshot(self):
        if not self.context:
            raise BrowserError("The browser isn't open yet")
        def job(pw):
            page = self._page(pw)
            self._recheck(page)
            return page.screenshot(type="jpeg", quality=60)

        return self.call(job, 20)

    def manual(self, data):
        """Taps and typing from the app's live view: your own hands, so passwords and codes are fine here."""
        def job(pw):
            page = self._page(pw)
            kind = data.get("type")
            if kind == "goto":
                page.goto(check_url(data.get("url"), self.blocked, self.allow_private), wait_until="domcontentloaded", timeout=30000)
            elif kind == "tap":
                x, y = data.get("x"), data.get("y")
                if not all(isinstance(v, (int, float)) and 0 <= v <= 1 for v in (x, y)):
                    raise BrowserError("Bad position")
                page.mouse.click(x * WIDTH, y * HEIGHT)
            elif kind == "text":
                page.keyboard.insert_text(str(data.get("text", ""))[:2000])
            elif kind == "key":
                if data.get("key") not in ("Enter", "Backspace", "Tab", "Escape"):
                    raise BrowserError("Unknown key")
                page.keyboard.press(data["key"])
            elif kind == "scroll":
                page.mouse.wheel(0, -500 if data.get("dir") == "up" else 500)
            elif kind == "back":
                page.go_back()
            else:
                raise BrowserError("Unknown input")
            return {"url": page.url}

        return self.call(job)


def screenshot_data_url(raw):
    return "data:image/jpeg;base64," + base64.b64encode(raw).decode()
