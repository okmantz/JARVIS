"""The driven browser's address rules and login store (no browser needed)."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "companion"))
import jarvis_browser as jb  # noqa: E402


class Store(dict):
    def set_password(self, service, name, password):
        self[(service, name)] = password

    def get_password(self, service, name):
        return self.get((service, name))

    def delete_password(self, service, name):
        self.pop((service, name), None)


class BrowserRules(unittest.TestCase):
    def test_addresses(self):
        for bad in ("http://localhost/", "http://192.168.1.1/", "file:///etc/passwd", "javascript:alert(1)", "https://one.dat.com/x",
                    "https://user@example.com/", "https://blocked.example/"):
            with self.assertRaises(jb.BrowserError, msg=bad):
                jb.check_url(bad, ["blocked.example"], allow_private=False)
        self.assertEqual(jb.check_url("93.184.216.34/a", []), "https://93.184.216.34/a")

    def test_logins_never_keep_the_password_in_the_config(self):
        cfg, store = {}, Store()
        vault = jb.Vault(cfg, lambda c: None, store)
        vault.add("Shop", "https://93.184.216.34/login", "me", "s3cret")
        self.assertNotIn("s3cret", str(cfg))
        self.assertEqual(vault.list()[0]["origin"], "https://93.184.216.34")
        self.assertNotIn("s3cret", str(vault.list()))
        self.assertEqual(vault.get("shop")[1], "s3cret")
        with self.assertRaises(jb.BrowserError):
            vault.add("plain", "http://93.184.216.34/", "me", "x")
        vault.remove("shop")
        self.assertEqual((cfg["logins"], dict(store)), ({}, {}))


if __name__ == "__main__":
    unittest.main()
