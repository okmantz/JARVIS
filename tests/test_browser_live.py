"""The companion's browser on a real page: sees it, finds things by label, asks before risky steps, signs in with a saved login."""
import functools
import http.server
import sys
import tempfile
import threading
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "companion"))
import jarvis_browser as jb  # noqa: E402


class Store(dict):
    def set_password(self, service, name, password):
        self[(service, name)] = password

    def get_password(self, service, name):
        return self.get((service, name))

    def delete_password(self, service, name):
        self.pop((service, name), None)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


@unittest.skipIf(jb.sync_playwright is None, "playwright is not installed")
class LiveBrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        handler = functools.partial(Quiet, directory=str(ROOT / "tests" / "fixtures"))
        cls.http = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=cls.http.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.http.server_address[1]}"
        cls.tmp = tempfile.TemporaryDirectory()
        cls.cfg = {"logins": {"portal": {"origin": cls.base, "url": f"{cls.base}/login.html", "username": "me"}}}
        cls.store = Store({(jb.SERVICE, "portal"): "s3cret"})
        cls.b = jb.Browser(cls.cfg, lambda c: None, profile=Path(cls.tmp.name) / "profile", store=cls.store, allow_private=True)
        try:
            cls.b.act("open", {"url": f"{cls.base}/site.html"})
        except jb.BrowserError as exc:
            cls.http.shutdown()
            raise unittest.SkipTest(f"no browser: {exc}") from None

    @classmethod
    def tearDownClass(cls):
        cls.b.close()
        cls.http.shutdown()
        cls.tmp.cleanup()

    def setUp(self):
        self.b.stopped = False
        self.b.act("open", {"url": f"{self.base}/site.html"})

    def ref(self, text, **kw):
        found = self.b.act("find", {"text": text, **kw})["matches"]
        self.assertTrue(found, f"nothing found for {text!r}")
        return found[0]["ref"]

    def on_page(self, fn):
        """Playwright belongs to the browser's own thread, so tests reach the page through it too."""
        return self.b.call(lambda pw: fn(self.b._page(pw)))

    def log(self):
        return self.on_page(lambda p: p.inner_text("#log"))

    def test_look_names_every_control(self):
        look = self.b.act("look", {})
        names = {(e["role"], e["name"]) for e in look["elements"]}
        self.assertIn(("textbox", "Full name"), names)
        self.assertIn(("button", "Shadow save"), names)
        self.assertEqual(look["title"], "Dispatch Portal")

    def test_risky_buttons_wait_for_a_yes_and_then_work(self):
        self.b.act("dismiss", {})
        ref = self.ref("Delete", within="Boise")
        ask = self.b.act("click", {"ref": ref})
        self.assertEqual(ask["needs_approval"], "Delete")
        self.assertEqual(self.log(), "rejected cookies")  # nothing was deleted
        self.b.act("click", {"ref": ref, "approved": True})
        self.assertEqual(self.log(), "delete boise")

    def test_harmless_buttons_just_work_and_rows_are_told_apart(self):
        self.b.act("dismiss", {})
        self.b.act("click", {"ref": self.ref("Edit", within="Phoenix")})
        self.assertEqual(self.log(), "edit phoenix")

    def test_forms_by_label_then_submit_after_a_yes(self):
        self.b.act("dismiss", {})
        done = self.b.act("fill_form", {"fields": {"Full name": "Ana Ruiz", "Email": "ana@example.com", "State": "Texas", "Has insurance": True}})
        self.assertEqual(done["result"]["filled"]["State"], "Texas")
        save = self.ref("Save contact")
        self.assertIn("needs_approval", self.b.act("click", {"ref": save}))
        self.b.act("click", {"ref": save, "approved": True})
        self.assertIn("Ana Ruiz", self.on_page(lambda p: p.inner_text("#result")))

    def test_pop_ups_in_the_way_are_explained(self):
        self.on_page(lambda p: p.evaluate("document.getElementById('overlay').classList.add('on')"))
        look = self.b.act("look", {})
        self.assertEqual(look["modal"], "Confirm removal")
        self.assertEqual({e["name"] for e in look["elements"]}, {"Confirm", "Cancel"})
        self.b.act("click", {"ref": self.ref("Confirm"), "approved": True})
        self.assertEqual(self.log(), "confirmed")

    def test_passwords_cannot_be_typed_by_the_ai(self):
        ref = self.ref("Password", role="field")
        with self.assertRaises(jb.BrowserError) as raised:
            self.b.act("type", {"ref": ref, "text": "x"})
        self.assertIn("password", str(raised.exception).lower())

    def test_frames_are_part_of_the_page(self):
        self.b.act("open", {"url": f"{self.base}/frames.html"})
        look = self.b.act("look", {})
        inner = [e for e in look["elements"] if e.get("frame") == 1]
        self.assertEqual({e["name"] for e in inner}, {"Inner note", "Inner save"})
        self.b.act("type", {"ref": self.ref("Inner note"), "text": "hello"})
        self.b.act("click", {"ref": self.ref("Inner save")})
        self.assertEqual(self.on_page(lambda p: p.title()), "inner clicked")

    def test_saved_login_signs_in_and_the_ai_never_sees_the_password(self):
        self.b.act("open", {"url": f"{self.base}/login.html"})
        self.assertEqual(self.b.act("look", {})["saved_login"], "portal")
        shot = self.b.login("portal")
        self.assertTrue(shot["signed_in"])
        self.assertIn("Welcome back", shot["text"])
        self.assertNotIn("s3cret", str(shot))

    def test_stop_halts_everything(self):
        self.b.stopped = True
        with self.assertRaises(jb.BrowserError):
            self.b.act("look", {})

    def test_tabs_and_reading_tables(self):
        self.assertEqual(self.b.act("tabs", {})["tabs"][0]["current"], True)
        table = self.b.act("extract", {"what": "tables"})["tables"][0]
        self.assertEqual(table["rows"][2][0], "Boise ID to Denver CO")

    def test_files_only_leave_from_the_outgoing_folder(self):
        with self.assertRaises(jb.BrowserError):
            self.b._outgoing("../../etc/passwd")


if __name__ == "__main__":
    unittest.main()
