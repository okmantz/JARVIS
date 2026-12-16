import json
import sys
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "companion"))
import jarvis_companion as jc  # noqa: E402

TOKEN = "test-token-abcdefghijklmnopqrstuvwxyz"


class CompanionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = jc.make_server(jc.parser().parse_args(["--port", "0"]), {"token": TOKEN})
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def call(self, path, body=None, token=TOKEN, headers=None):
        h = dict(headers or {})
        if token:
            h["Authorization"] = f"Bearer {token}"
        if body is not None:
            h.setdefault("Content-Type", "application/json")
        req = urllib.request.Request(self.base + path, data=None if body is None else json.dumps(body).encode(), headers=h)
        try:
            with urllib.request.urlopen(req) as res:
                return res.status, res.read()
        except urllib.error.HTTPError as exc:
            return exc.code, exc.read()

    def test_token_required(self):
        self.assertEqual(self.call("/api/status", token=None)[0], 401)
        self.assertEqual(self.call("/api/status", token="nope")[0], 401)
        self.assertEqual(self.call("/api/status")[0], 200)
        self.assertEqual(self.call("/ollama/api/tags", token=None)[0], 401)

    def test_foreign_origin_and_host_rejected(self):
        self.assertEqual(self.call("/api/status", headers={"Origin": "https://evil.example"})[0], 403)
        self.assertEqual(self.call("/api/status", headers={"Host": "evil.example"})[0], 403)
        self.assertEqual(self.call("/api/status", headers={"Origin": "https://okmantz.github.io"})[0], 200)

    def test_serves_app_but_not_private_files(self):
        for ok in ("/", "/js/app.js", "/css/styles.css"):
            self.assertEqual(self.call(ok, token=None)[0], 200, ok)
        for bad in ("/companion/jarvis_companion.py", "/js/../companion/jarvis_companion.py",
                    "/js/%2e%2e/README.md", "/README.md", "/.gitignore"):
            self.assertEqual(self.call(bad, token=None)[0], 404, bad)

    def test_bad_input_rejected(self):
        self.assertEqual(self.call("/api/action", {"name": "rm -rf"})[0], 400)
        self.assertEqual(self.call("/api/action", {"name": "open_url", "arg": "file:///etc/passwd"})[0], 400)
        self.assertEqual(self.call("/api/action", {"name": "open", "arg": "bash"})[0], 400)
        self.assertEqual(self.call("/api/input", {"type": "click"}, headers={"Content-Type": "text/plain"})[0], 400)

    def test_relays_are_guarded(self):
        self.assertEqual(self.call("/api/notion/v1/search", {"query": ""}, token=None)[0], 401)
        self.assertEqual(self.call("/api/notion/v1/search", {"query": ""})[0], 400)  # no Notion token
        self.assertEqual(self.call("/api/notion/v1/oauth/token", {}, headers={"X-Notion-Token": "x"})[0], 400)
        self.assertEqual(self.call("/api/notion/v1/pages/../../evil", {}, headers={"X-Notion-Token": "x"})[0], 400)
        self.assertEqual(json.loads(self.call("/api/canva/status")[1]), {"configured": False, "connected": False})
        self.assertEqual(self.call("/api/canva/login", {})[0], 400)
        status, page = self.call("/canva/callback?code=x&state=forged", token=None)
        self.assertEqual(status, 200)
        self.assertIn(b"expired", page)

    def test_canva_sign_in_link(self):
        canva = jc.Canva({"canva": {"client_id": "abc", "client_secret": "s3cret"}}, 8765)
        url = canva.login_url()
        self.assertIn("code_challenge_method=s256", url)
        self.assertIn("redirect_uri=http%3A%2F%2F127.0.0.1%3A8765%2Fcanva%2Fcallback", url)
        self.assertNotIn("s3cret", url)


if __name__ == "__main__":
    unittest.main()
