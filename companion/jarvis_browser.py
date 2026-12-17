"""JARVIS's own browser: a real Chromium on this computer, driven by the app, with saved logins.

Needs:  pip install playwright keyring   then   playwright install chromium
It keeps its own profile (~/.jarvis_browser), separate from your everyday browser, so sites stay signed in here.
Passwords go into the operating system's credential store (Windows Credential Manager, macOS Keychain, Secret Service).
They are never sent back to the app, never written to a file and never shown to an AI model.
"""
import base64
import ipaddress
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
                   r"transfer|withdraw|post|publish|sign ?up|register|unsubscribe|cancel|download|export|trade|sell)\b", re.I)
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


# Runs inside the page: numbers what can be used and reports it. Field values are never read for secrets.
SNAPSHOT = """() => {
  const seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const label = e => (e.getAttribute('aria-label') || (e.labels && e.labels[0] && e.labels[0].innerText) || e.innerText || e.placeholder
      || e.getAttribute('title') || e.name || (/^(submit|button)$/.test(e.type) ? e.value : '') || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
  document.querySelectorAll('[data-jv]').forEach(e => e.removeAttribute('data-jv'));
  const all = [...document.querySelectorAll('a[href],button,input,textarea,select,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[contenteditable=true],summary')]
    .filter(e => e.type !== 'hidden' && seen(e)).slice(0, 120);
  const elements = all.map((e, i) => { e.setAttribute('data-jv', i + 1); return { ref: i + 1, kind: e.tagName === 'INPUT' ? 'input:' + e.type : e.tagName.toLowerCase(), label: label(e) }; });
  return { url: location.href, title: document.title, text: (document.body ? document.body.innerText : '').slice(0, 5000), elements };
}"""

# What a click or Enter would do, so the app can ask first.
PROBE = """(e) => {
  const text = (e.getAttribute('aria-label') || e.innerText || e.value || e.getAttribute('title') || '').replace(/\\s+/g, ' ').trim();
  const form = e.form || e.closest('form');
  const search = !!form && (form.getAttribute('role') === 'search' || !!form.querySelector('input[type=search], input[name=q]'));
  const submits = !!form && !search && (e.type === 'submit' || (e.tagName === 'BUTTON' && !e.getAttribute('type')) || e.tagName === 'INPUT');
  return { label: text.slice(0, 80), submits, download: e.hasAttribute('download') };
}"""

SECRET_FIELD = """e => e.type === 'password' || /cc-|card.?num|cvv|cvc|ssn|social.?sec|passw|one-time-code|otp|routing|account.?num/i
  .test([e.autocomplete, e.name, e.id, e.getAttribute('aria-label'), e.placeholder].join(' '))"""


class Browser:
    """Playwright's sync API belongs to one thread, so every operation is queued to a worker."""

    def __init__(self, cfg, save, show=False, profile=PROFILE, store=None, allow_private=False):
        self.cfg, self.show, self.profile, self.allow_private = cfg, show, profile, allow_private
        self.vault = Vault(cfg, save, store)
        self.jobs, self.worker, self.lock = queue.Queue(), None, threading.Lock()
        self.stopped, self.download_until, self.saved = False, 0, []
        self.context = self.page = None

    @property
    def blocked(self):
        return [str(h).lower() for h in self.cfg.get("browser_blocked", [])]

    def status(self):
        return {"available": sync_playwright is not None, "logins": keyring is not None or self.vault.store is not None,
                "running": self.context is not None, "stopped": self.stopped, "downloads": self.saved[-5:]}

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

    def _snapshot(self, pw):
        page = self._page(pw)
        self._settle(page)
        page = self._page(pw)
        self._recheck(page)
        return page.evaluate(SNAPSHOT)

    def _recheck(self, page):
        """A redirect skips the request filter, so the address actually reached is checked again before anything is read."""
        if page.url == "about:blank":
            return
        try:
            check_url(page.url, self.blocked, self.allow_private)
        except BrowserError:
            page.goto("about:blank")
            raise

    def _element(self, page, ref):
        if not isinstance(ref, int) or not 1 <= ref <= 500:
            raise BrowserError("Pick an element number from the last look at the page")
        found = page.query_selector(f'[data-jv="{ref}"]')
        if not found:
            raise BrowserError("That element is gone. Look at the page again.")
        return found

    def _guard_stop(self):
        if self.stopped:
            raise BrowserError("The user pressed Stop")

    # ---- what the AI may do ----
    def act(self, op, data):
        self._guard_stop()

        def job(pw):
            self._guard_stop()
            page = self._page(pw)
            if op != "open":
                self._recheck(page)
            if op == "open":
                page.goto(check_url(data.get("url"), self.blocked, self.allow_private), wait_until="domcontentloaded", timeout=30000)
            elif op == "look":
                pass
            elif op == "back":
                page.go_back()
            elif op == "scroll":
                page.mouse.wheel(0, -HEIGHT * 0.85 if data.get("dir") == "up" else HEIGHT * 0.85)
            elif op == "click":
                el = self._element(page, data.get("ref"))
                info = el.evaluate(PROBE)
                if data.get("approved") and (info["download"] or RISKY.search(info["label"])):
                    self.download_until = time.time() + 30
                elif RISKY.search(info["label"]) or info["submits"]:
                    return {"needs_approval": info["label"] or "this button", "host": host_of(page.url)}
                el.click()
            elif op in ("type", "select"):
                el = self._element(page, data.get("ref"))
                if el.evaluate(SECRET_FIELD):
                    raise BrowserError("That is a password or card box. Use a saved login, or type it yourself on the Browser screen.")
                if op == "select":
                    el.select_option(label=str(data.get("value", "")))
                else:
                    el.fill(str(data.get("text", ""))[:5000])
            elif op == "press":
                key = data.get("key")
                if key not in ("Enter", "Tab", "Escape", "ArrowDown", "ArrowUp", "PageDown", "PageUp"):
                    raise BrowserError("Unknown key")
                if key == "Enter" and not data.get("approved"):
                    el = page.evaluate_handle("document.activeElement").as_element()
                    info = el.evaluate(PROBE) if el else None
                    if info and info["submits"]:
                        return {"needs_approval": "submit this form", "host": host_of(page.url)}
                page.keyboard.press(key)
            else:
                raise BrowserError("Unknown browser action")
            return self._snapshot(pw)

        return self.call(job)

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
            shot["signed_in"] = not any(e["kind"] == "input:password" for e in shot["elements"])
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
