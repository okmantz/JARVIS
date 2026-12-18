"""The JARVIS Hands extension, loaded into a real Chrome: the same page agent, driven through the service worker."""
import functools
import http.server
import tempfile
import threading
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
try:
    from playwright.sync_api import sync_playwright
except Exception:  # noqa: BLE001
    sync_playwright = None


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


@unittest.skipIf(sync_playwright is None, "playwright is not installed")
class Extension(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        handler = functools.partial(Quiet, directory=str(ROOT / "tests" / "fixtures"))
        cls.http = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=cls.http.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.http.server_address[1]}"
        cls.tmp = tempfile.TemporaryDirectory()
        cls.pw = sync_playwright().start()
        ext = str(ROOT / "extension")
        try:
            cls.ctx = cls.pw.chromium.launch_persistent_context(
                cls.tmp.name, channel="chrome", headless=False,
                args=["--headless=new", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
            cls.worker = cls.ctx.service_workers[0] if cls.ctx.service_workers else cls.ctx.wait_for_event("serviceworker", timeout=15000)
        except Exception as exc:  # noqa: BLE001
            cls.pw.stop()
            cls.http.shutdown()
            raise unittest.SkipTest(f"can't load extensions here: {exc}") from None

    @classmethod
    def tearDownClass(cls):
        cls.ctx.close()
        cls.pw.stop()
        cls.http.shutdown()
        cls.tmp.cleanup()

    def open(self, name):
        page = self.ctx.new_page()
        page.goto(f"{self.base}/{name}")
        page.wait_for_timeout(600)
        return page

    def tab_id(self, page):
        url = page.url
        return self.worker.evaluate("async url => (await chrome.tabs.query({})).find(t => t.url === url).id", url)

    def agent(self, page, op, **args):
        return self.worker.evaluate("([id, op, args]) => OPS.agent({ id, op, args })", [self.tab_id(page), op, args])

    def test_the_extension_sees_and_acts_like_the_companion_does(self):
        page = self.open("site.html")
        look = self.agent(page, "look")
        self.assertIn(("button", "Shadow save"), {(e["role"], e["name"]) for e in look["elements"]})
        found = self.agent(page, "find", text="Edit", within="Phoenix")["matches"]
        self.agent(page, "click", ref=found[0]["ref"])
        self.assertEqual(page.inner_text("#log"), "edit phoenix")
        page.close()

    def test_frames_are_numbered_by_frame(self):
        page = self.open("frames.html")
        look = self.agent(page, "look")
        inner = [e for e in look["elements"] if e.get("frame") == 1]
        self.assertEqual({e["name"] for e in inner}, {"Inner note", "Inner save"})
        save = [e for e in inner if e["name"] == "Inner save"][0]
        self.agent(page, "click", ref=save["ref"])
        page.wait_for_timeout(200)
        self.assertEqual(page.title(), "inner clicked")
        page.close()

    def test_teaching_by_showing_records_steps_and_skips_secrets(self):
        page = self.open("login.html")
        tab = self.tab_id(page)
        self.worker.evaluate("id => OPS.record_start({ id })", tab)
        page.fill("input[name=u]", "me")
        page.click("text=Reject all")
        page.fill("input[name=p]", "hunter2")
        page.wait_for_timeout(300)
        steps = self.worker.evaluate("() => OPS.record_stop()")["steps"]
        text = str(steps)
        self.assertNotIn("hunter2", text)
        self.assertTrue(any(s["op"] == "type" and s["value"] == "me" for s in steps), steps)
        self.assertTrue(any(s["op"] == "click" and s["target"]["name"] == "Reject all" for s in steps), steps)
        page.close()


if __name__ == "__main__":
    unittest.main()
