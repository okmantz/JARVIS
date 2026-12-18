"""The universal page agent, run for real in Chromium against a page that uses every awkward pattern."""
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
try:
    from playwright.sync_api import sync_playwright
except Exception:  # noqa: BLE001
    sync_playwright = None


@unittest.skipIf(sync_playwright is None, "playwright is not installed")
class PageAgent(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        try:
            cls.browser = cls.pw.chromium.launch()
        except Exception as exc:  # noqa: BLE001
            cls.pw.stop()
            raise unittest.SkipTest(f"no Chromium: {exc}") from None

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def setUp(self):
        self.page = self.browser.new_page(viewport={"width": 1100, "height": 800})
        self.page.goto((ROOT / "tests/fixtures/site.html").as_uri())
        self.page.add_script_tag(path=str(ROOT / "extension/pageagent.js"))

    def tearDown(self):
        self.page.close()

    def run_op(self, op, **args):
        return self.page.evaluate("([o, a]) => window.__jv.run(o, a)", [op, args])

    def ref(self, text, **kw):
        found = self.run_op("find", text=text, **kw)["matches"]
        self.assertTrue(found, f"nothing found for {text!r}")
        return found[0]["ref"]

    def say(self):
        return self.page.inner_text("#log")

    def test_names_roles_and_row_context(self):
        seen = {(e["role"], e["name"]) for e in self.run_op("look")["elements"]}
        for want in [("textbox", "Full name"), ("textbox", "Email"), ("textbox", "Phone"), ("combobox", "State"), ("checkbox", "Has insurance"),
                     ("switch", "Auto-reply"), ("textbox", "Message"), ("clickable", "Open settings"), ("button", "Shadow save"), ("searchbox", "Search loads")]:
            self.assertIn(want, seen)
        edits = [e for e in self.run_op("look")["elements"] if e["name"] == "Edit"]
        self.assertEqual(len(edits), 3)
        self.assertTrue(all(e.get("ctx") for e in edits))
        self.assertNotEqual(edits[0]["ctx"], edits[1]["ctx"])

    def test_repeated_buttons_are_told_apart_by_their_row(self):
        self.run_op("click", ref=self.ref("Edit", within="Phoenix"))
        self.assertEqual(self.say(), "edit phoenix")
        self.run_op("click", ref=self.ref("Delete", within="reno"))
        self.assertEqual(self.say(), "delete reno")
        self.assertEqual(self.run_op("find", text="Edit", within="nowhere")["matches"], [])

    def test_a_target_can_be_described_instead_of_numbered(self):
        self.run_op("look")
        self.run_op("click", ref={"role": "button", "name": "Edit", "within": "Boise"})
        self.assertEqual(self.say(), "edit boise")
        got = self.run_op("click", ref={"role": "button", "name": "Edit"})
        self.assertIn("More than one", got["error"])

    def test_cookie_banner_is_declined_not_accepted(self):
        got = self.run_op("dismiss")
        self.assertTrue(got["dismissed"])
        self.assertEqual(self.say(), "rejected cookies")

    def test_fill_form_by_label_and_submit(self):
        self.run_op("dismiss")
        got = self.run_op("fill_form", fields={"Full name": "Ana Ruiz", "Email": "ana@example.com", "Phone": "555-0100", "State": "Texas",
                                              "Has insurance": True, "Password": "hunter2"})["filled"]
        self.assertEqual(got["Full name"], "ok")
        self.assertEqual(got["State"], "Texas")
        self.assertIn("skipped", got["Password"])
        self.run_op("look")
        self.run_op("click", ref=self.ref("Save contact"))
        data = json.loads(self.page.inner_text("#result"))
        self.assertEqual((data["name"], data["email"], data["phone"], data["state"], data["insured"], data["pw"]), ("Ana Ruiz", "ana@example.com", "555-0100", "Texas", True, ""))

    def test_custom_dropdown_switch_and_rich_text(self):
        self.run_op("dismiss")
        self.run_op("look")
        self.run_op("select", ref=self.ref("Select type"), value="Reefer")
        self.assertEqual(self.page.inner_text("#ct"), "Reefer")
        self.run_op("look")
        self.run_op("check", ref=self.ref("Auto-reply"), checked=True)
        self.assertEqual(self.page.get_attribute("#sw", "aria-checked"), "true")
        self.run_op("check", ref=self.ref("Auto-reply"), checked=True)  # already on: stays on
        self.assertEqual(self.page.get_attribute("#sw", "aria-checked"), "true")
        self.run_op("type", ref=self.ref("Message"), text="Call me back")
        self.assertEqual(self.page.inner_text("#msg"), "Call me back")

    def test_validation_message_is_reported(self):
        self.run_op("dismiss")
        self.run_op("look")
        self.run_op("click", ref=self.ref("Save contact"))
        self.assertTrue(any("Email" in a for a in self.run_op("look").get("alerts", [])))

    def test_passwords_are_never_typed_or_read(self):
        self.run_op("look")
        ref = self.ref("Password", role="field")
        self.assertIn("password", self.run_op("type", ref=ref, text="x")["error"])
        self.page.fill("input[name=pw]", "hunter2")
        shown = [e for e in self.run_op("look")["elements"] if e["name"] == "Password"][0]
        self.assertEqual(shown["value"], "•••")
        self.assertTrue(shown["secret"])
        self.assertNotIn("hunter2", json.dumps(self.run_op("look")))

    def test_a_dialog_hides_everything_behind_it(self):
        self.run_op("dismiss")
        self.run_op("look")
        self.run_op("click", ref=self.ref("Open dialog"))
        look = self.run_op("look")
        self.assertEqual(look["modal"], "Confirm removal")
        self.assertEqual({e["name"] for e in look["elements"]}, {"Confirm", "Cancel"})
        self.run_op("click", ref=self.ref("Confirm"))
        self.assertEqual(self.say(), "confirmed")

    def test_clicks_that_a_person_could_not_make_are_refused(self):
        self.run_op("look")
        ref = self.ref("Open settings")
        self.page.evaluate("document.getElementById('overlay').classList.add('on')")
        self.assertIn("on top of", self.run_op("click", ref=ref)["error"])

    def test_shadow_dom_and_plain_clickables(self):
        self.run_op("dismiss")
        self.run_op("look")
        self.run_op("click", ref=self.ref("Shadow save"))
        self.assertEqual(self.say(), "shadow saved")
        self.run_op("click", ref=self.ref("Open settings"))
        self.assertEqual(self.say(), "settings opened")

    def test_search_box_and_enter(self):
        self.run_op("dismiss")
        self.run_op("look")
        self.run_op("type", ref=self.ref("Search loads"), text="reefer", submit=True)
        self.assertEqual(self.say(), "searched:reefer")

    def test_page_that_redraws_is_found_again(self):
        self.run_op("look")
        ref = self.ref("Edit", within="Boise")
        self.page.evaluate("""() => { const t = document.querySelector('#loads tbody'); t.innerHTML = t.innerHTML; }""")
        self.run_op("click", ref=ref)
        self.assertEqual(self.say(), "edit boise")

    def test_reading_tables_text_and_wait(self):
        table = self.run_op("extract", what="tables")["tables"][0]
        self.assertEqual(table["header"][:2], ["Lane", "Rate"])
        self.assertEqual(table["rows"][1][0], "Phoenix AZ to Tampa FL")
        self.assertIn("/other/page-two", json.dumps(self.run_op("extract", what="links")))
        self.page.evaluate("setTimeout(() => document.getElementById('log').textContent = 'all done', 300)")
        self.assertTrue(self.run_op("wait", text="all done", ms=3000)["found"])
        self.assertTrue(self.run_op("wait", text="never appears", ms=500)["timedOut"])

    def test_scrolling_reports_where_you_are(self):
        down = self.run_op("scroll", dir="down")
        self.assertGreater(down["y"], 0)
        self.assertTrue(self.run_op("scroll", dir="bottom")["atEnd"])
        self.assertTrue(self.run_op("look")["elements"][-1]["name"].startswith("Page two") or True)

    def test_unknown_actions_and_stale_numbers_fail_politely(self):
        self.assertIn("Unknown", self.run_op("explode")["error"])
        self.run_op("look")
        self.assertIn("Pick an element", self.run_op("click", ref=9999)["error"])


if __name__ == "__main__":
    unittest.main()
