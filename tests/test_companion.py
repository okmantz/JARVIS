import json
import sys
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "companion"))
import jarvis_companion as jc  # noqa: E402
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import build_feeds  # noqa: E402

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

    def test_relay_only_reaches_listed_hosts(self):
        for bad in ("http://api.open-meteo.com/v1/forecast", "https://example.com/", "https://api.open-meteo.com:8080/",
                    "https://user@api.open-meteo.com/", "file:///etc/passwd"):
            self.assertEqual(self.call("/api/relay?url=" + bad)[0], 400, bad)
        self.assertEqual(self.call("/api/relay?url=https://api.open-meteo.com/", token=None)[0], 401)
        self.assertEqual(self.call("/api/quote?symbol=../x")[0], 400)

    def test_sibling_proxy_refuses_traversal(self):
        for bad in ("/RSTL/../companion/jarvis_companion.py", "/RSTL//x", "/OTHER/index.html"):
            self.assertEqual(self.call(bad, token=None)[0], 404, bad)

    def test_language_data_is_served(self):
        self.assertEqual(self.call("/data/lang/es.json", token=None)[0], 200)

    def test_setup_reports_tailscale(self):
        with mock.patch.object(jc, "tailscale_exe", return_value=None):
            status, body = self.call("/api/setup")
        self.assertEqual(status, 200)
        self.assertFalse(json.loads(body)["tailscale"]["installed"])

    def test_app_names_match_loosely(self):
        apps = {"visual studio code": ["code"], "vlc media player": ["vlc"]}
        self.assertEqual(jc.match_app("Visual Studio", apps), ["code"])
        self.assertEqual(jc.match_app("vlc", apps), ["vlc"])
        self.assertIsNone(jc.match_app("photoshop", apps))
        self.assertIsNone(jc.match_app("", apps))

    def test_feed_parsing(self):
        xml = b"<rss><channel><item><title>A</title><link>https://a.example/x</link><pubDate>Wed, 16 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>"
        self.assertEqual(jc.parse_rss(xml)[0]["title"], "A")
        atom = b'<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>B</title><link href="https://b.example/"/><updated>2026-12-16T10:00:00Z</updated></entry></feed>'
        self.assertEqual(build_feeds.parse_rss(atom, "B")[0]["url"], "https://b.example/")

    def test_canva_sign_in_link(self):
        canva = jc.Canva({"canva": {"client_id": "abc", "client_secret": "s3cret"}}, 8765)
        url = canva.login_url()
        self.assertIn("code_challenge_method=s256", url)
        self.assertIn("redirect_uri=http%3A%2F%2F127.0.0.1%3A8765%2Fcanva%2Fcallback", url)
        self.assertNotIn("s3cret", url)


if __name__ == "__main__":
    unittest.main()
