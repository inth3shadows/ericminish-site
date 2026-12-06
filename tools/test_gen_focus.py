"""Tests for tools/gen-focus.py. Run: python3 -m unittest tools/test_gen_focus.py"""
import datetime as dt, importlib.util, pathlib, unittest

spec = importlib.util.spec_from_file_location("gen_focus", pathlib.Path(__file__).with_name("gen-focus.py"))
g = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g)

CFG = {"skip": ["me/site"], "repos": {
    "me/a": {"name": "alpha", "href": "/a/", "text": "{name}, which does a's thing"},
    "me/b": {"name": "beta", "href": "/b/", "text": "a {name} for b"},
    "me/c": {"name": "gamma", "href": "/c/", "text": "{name} for c"},
    "me/d": {"name": "delta", "href": "/d/", "text": "{name} for d"},
    "me/held": {"hold": True},
    "me/priv-ok": {"name": "shown", "href": "/p/", "text": "{name}, opted in"}}}
TODAY = dt.date(2026, 12, 5)


class Rank(unittest.TestCase):
    def test_order_eligibility_and_cap(self):
        counts = {"me/a": 9, "me/site": 50, "me/held": 40, "me/secret": 30, "me/priv-ok": 8,
                  "me/b": 7, "me/c": 5, "me/d": 4, "me/nodesc": 20, "me/tiny": 2}
        private = {r: r in ("me/secret", "me/priv-ok") for r in counts}
        picks, table = g.rank(counts, private, CFG)
        self.assertEqual(picks, ["me/a", "me/priv-ok", "me/b"])
        status = {label: s for label, _, s in table}
        self.assertEqual(status["me/site"], "skipped (the site itself)")
        self.assertEqual(status["me/held"], "on hold")
        self.assertTrue(status["me/nodesc"].startswith("needs"))
        self.assertEqual(status["me/c"], "ranked below the top three")
        self.assertNotIn("me/secret", status)
        self.assertIn(("1 private repos without an entry", 30, "not named"), table)

    def test_under_minimum_is_not_named(self):
        picks, _ = g.rank({"me/a": 2}, {"me/a": False}, CFG)
        self.assertEqual(picks, [])


class Render(unittest.TestCase):
    def test_three_items_links_and_apostrophes(self):
        line = g.render(["me/a", "me/b", "me/c"], CFG, TODAY)
        self.assertIn('<a href="/a/">alpha</a>, which does a&rsquo;s thing; a <a href="/b/">beta</a> for b; and '
                      '<a href="/c/">gamma</a> for c. ', line)
        self.assertIn('data-repos="me/a,me/b,me/c" data-as-of="2026-12-05"', line)
        self.assertIn("Updated 5 December 2026.", line)
        self.assertNotIn("'", line)
        self.assertEqual(g.current(line), ({"me/a", "me/b", "me/c"}, TODAY))

    def test_two_and_none(self):
        self.assertIn("thing, and a <a", g.render(["me/a", "me/b"], CFG, TODAY))
        self.assertIsNone(g.render([], CFG, TODAY))


class Due(unittest.TestCase):
    def test_noise_rule(self):
        old = {"me/a", "me/b"}
        self.assertFalse(g.due(old, TODAY - dt.timedelta(days=13), {"me/a"}, TODAY))
        self.assertTrue(g.due(old, TODAY - dt.timedelta(days=14), {"me/a"}, TODAY))
        self.assertFalse(g.due(old, TODAY - dt.timedelta(days=27), old, TODAY))
        self.assertTrue(g.due(old, TODAY - dt.timedelta(days=28), old, TODAY))
        self.assertTrue(g.due(set(), None, old, TODAY))


class Leak(unittest.TestCase):
    def test_refuses_unlisted_private_name(self):
        counts = {"me/secret": 3, "me/priv-ok": 3}
        private = {"me/secret": True, "me/priv-ok": True}
        g.check_no_leak("mentions shown and priv-ok", counts, private, CFG)
        with self.assertRaises(g.FocusError):
            g.check_no_leak("oops: secret", counts, private, CFG)


class Page(unittest.TestCase):
    def test_home_block_names_only_configured_repos(self):
        import json
        page = (g.ROOT / "index.html").read_text()
        repos, as_of = g.current(page)
        cfg = json.loads((g.ROOT / "tools" / "focus.json").read_text())
        self.assertTrue(repos)
        self.assertTrue(repos <= set(cfg["repos"]))
        self.assertIsNotNone(as_of)


if __name__ == "__main__":
    unittest.main()
