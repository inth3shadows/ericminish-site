"""Tests for tools/check-facts.py. Run: python3 -m unittest tools/test_check_facts.py"""
import importlib.util, json, pathlib, tempfile, unittest

spec = importlib.util.spec_from_file_location("check_facts", pathlib.Path(__file__).with_name("check-facts.py"))
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)


def run(pages, value, pattern=r"Of ([\d,]+) issues filed"):
    """Write pages {name: text} to a temp dir and check one fact whose occurrences are all pages."""
    with tempfile.TemporaryDirectory() as d:
        for name, text in pages.items():
            pathlib.Path(d, name).write_text(text)
        fact = {"id": "issues", "value": value, "note": "",
                "occurrences": [{"file": n, "pattern": pattern} for n in pages]}
        return c.check([fact], pathlib.Path(d))


class CheckTest(unittest.TestCase):
    def test_match_is_clean(self):
        self.assertEqual(run({"a.html": "Of 131 issues filed", "b.html": "<p>Of 131 issues filed</p>"}, 131), [])

    def test_mismatch_names_file_fact_and_both_numbers(self):
        self.assertEqual(run({"a.html": "Of 131 issues filed", "b.html": "Of 111 issues filed"}, 131),
                         ["b.html: issues says 111, facts.json says 131"])

    def test_missing_pattern_is_a_finding(self):
        f = run({"a.html": "no figure here"}, 131)
        self.assertEqual(len(f), 1)
        self.assertIn("matched 0 times", f[0])

    def test_pattern_matching_twice_is_a_finding(self):
        f = run({"a.html": "Of 131 issues filed. Of 131 issues filed"}, 131)
        self.assertIn("matched 2 times", f[0])

    def test_comma_formatting_is_ignored(self):
        p = r"scored ([\d,]+) sessions"
        self.assertEqual(run({"a.html": "scored 11,179 sessions", "b.html": "scored 11179 sessions"}, "11,179", p), [])
        self.assertEqual(run({"a.html": "scored 11,179 sessions"}, 11179, p), [])

    def test_percent_and_number_words(self):
        self.assertEqual(run({"a.html": "59% fewer"}, 59, r"(\d+%) fewer"), [])
        self.assertEqual(run({"a.html": "it caught four", "b.html": "it caught 4"}, 4, r"caught (\w+)"), [])

    def test_missing_file_is_a_finding(self):
        fact = {"id": "x", "value": 1, "occurrences": [{"file": "nope.html", "pattern": r"(\d)"}]}
        with tempfile.TemporaryDirectory() as d:
            self.assertIn("cannot read file", c.check([fact], pathlib.Path(d))[0])


def F(id, value, **kw):
    return {"id": id, "value": value, "note": "", "occurrences": [], **kw}


ROOT = pathlib.Path(__file__).resolve().parent.parent


class DerivedTest(unittest.TestCase):
    def test_sum_ok(self):
        facts = [F("a", 1), F("b", 2), F("t", 3, derived={"sum": ["a", "b"]})]
        self.assertEqual(c.check(facts, ROOT), [])

    def test_sum_mismatch(self):
        facts = [F("a", 1), F("b", 2), F("t", 4, derived={"sum": ["a", "b"]})]
        self.assertEqual(c.check(facts, ROOT), ["facts.json: t is 4, a + b = 3"])

    def test_diff_ok_and_mismatch(self):
        ok = [F("f", 10), F("c", 4), F("o", 6, derived={"diff": ["f", "c"]})]
        self.assertEqual(c.check(ok, ROOT), [])
        bad = [F("f", 10), F("c", 4), F("o", 7, derived={"diff": ["f", "c"]})]
        self.assertEqual(c.check(bad, ROOT), ["facts.json: o is 7, f - c = 6"])

    def test_unknown_id_is_a_finding(self):
        f = c.check([F("a", 1), F("t", 1, derived={"sum": ["a", "ghost"]})], ROOT)
        self.assertEqual(len(f), 1)
        self.assertIn("unknown fact 'ghost'", f[0])

    def test_malformed_derived_is_a_finding(self):
        for d in ({"sum": "a"}, {"diff": ["a"]}, {"mul": ["a", "a"]}, {"sum": ["a"], "diff": ["a", "a"]}, [], {"sum": []}):
            f = c.check([F("a", 1), F("t", 1, derived=d)], ROOT)
            self.assertEqual(len(f), 1, d)
            self.assertIn("malformed derived", f[0])

    def test_derived_uses_stated_values_not_recursion(self):
        facts = [F("a", 1), F("b", 2), F("m", 3, derived={"sum": ["a", "b"]}), F("t", 4, derived={"sum": ["m", "a"]})]
        self.assertEqual(c.check(facts, ROOT), [])

    def test_real_facts_json_passes_and_pins_relations(self):
        facts = json.loads((ROOT / "tools" / "facts.json").read_text())
        self.assertEqual(c.check(facts, ROOT), [])
        d = {f["id"]: f.get("derived") for f in facts}
        self.assertEqual(d["codegraph-issues-open"], {"diff": ["codegraph-issues-filed", "codegraph-issues-closed"]})
        self.assertEqual(d["codegraph-issues-closed"], {"sum": [
            "codegraph-issues-closed-completed", "codegraph-issues-closed-duplicate", "codegraph-issues-closed-not-planned"]})
        self.assertEqual(d["codegraph-prs-total"], {"sum": [
            "codegraph-prs-merged", "codegraph-prs-open", "codegraph-prs-closed-unmerged"]})


class LiveTest(unittest.TestCase):
    def test_reports_difference(self):
        facts = [F("x", 168, source={"github_search": "q1"}), F("y", 5, source={"github_search": "q2"})]
        out = c.live_drift(facts, lambda q: {"q1": 170, "q2": 5}[q])
        self.assertEqual(out, ["x: facts.json says 168, GitHub says 170 (update facts.json and its pages)"])

    def test_silent_when_equal_and_skips_unsourced(self):
        facts = [F("x", 168, source={"github_search": "q1"}), F("z", 1)]
        self.assertEqual(c.live_drift(facts, lambda q: 168), [])

    def test_main_live_gh_failure_is_skipped_exit_0(self):
        import contextlib, io
        def boom(q):
            raise RuntimeError("gh: not logged in")
        real, c.gh_count = c.gh_count, boom
        try:
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                rc = c.main(["--live"])
        finally:
            c.gh_count = real
        self.assertEqual(rc, 0)
        self.assertIn("facts-live: skipped (", buf.getvalue())

    def test_main_live_prints_drift_and_summary_exit_0(self):
        import contextlib, io
        real, c.gh_count = c.gh_count, lambda q: 1
        try:
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                rc = c.main(["--live"])
        finally:
            c.gh_count = real
        self.assertEqual(rc, 0)
        self.assertRegex(buf.getvalue(), r"facts-live: \d+ checked, \d+ differ")

    def test_real_facts_have_sources_on_the_ten_codegraph_facts(self):
        facts = json.loads((ROOT / "tools" / "facts.json").read_text())
        self.assertEqual(sorted(f["id"] for f in facts if "source" in f),
                         sorted(f["id"] for f in facts if f["id"].startswith("codegraph-") and f["id"] != "codegraph-table-issues"
                                and f["id"] != "codegraph-sync-replay-steps" and f["id"] != "codegraph-sync-replay-drifts"))


class DecimalAndShapeTest(unittest.TestCase):
    def test_float_noise_is_not_a_finding(self):
        self.assertEqual(c.check([F("a", "0.1"), F("b", "0.2"), F("t", "0.3", derived={"sum": ["a", "b"]})], ROOT), [])
        self.assertEqual(c.check([F("a", "12.1%"), F("b", "12.2%"), F("t", "24.3%", derived={"sum": ["a", "b"]})], ROOT), [])

    def test_real_decimal_mismatch_still_found(self):
        f = c.check([F("a", "0.1"), F("b", "0.2"), F("t", "0.4", derived={"sum": ["a", "b"]})], ROOT)
        self.assertEqual(f, ["facts.json: t is 0.4, a + b = 0.3"])

    def test_null_derived_is_malformed(self):
        f = c.check([F("a", 1), F("t", 1, derived=None)], ROOT)
        self.assertEqual(len(f), 1)
        self.assertIn("malformed derived", f[0])

    def test_derived_naming_its_own_id_is_a_finding(self):
        for d in ({"sum": ["t"]}, {"sum": ["a", "t"]}, {"diff": ["t", "a"]}):
            f = c.check([F("a", 1), F("t", 1, derived=d)], ROOT)
            self.assertEqual(len(f), 1, d)
            self.assertIn("names itself", f[0])

    def test_diff_of_same_operand_is_still_allowed(self):
        self.assertEqual(c.check([F("a", 5), F("t", 0, derived={"diff": ["a", "a"]})], ROOT), [])

    def test_bad_source_shapes_are_findings(self):
        for s in ("q", ["q"], None, {}, {"github_serch": "q"}, {"github_search": ""}, {"github_search": 5},
                  {"github_search": "q", "extra": 1}):
            f = c.check([F("a", 1, source=s)], ROOT)
            self.assertEqual(len(f), 1, s)
            self.assertIn("malformed source", f[0])

    def test_good_source_is_clean(self):
        self.assertEqual(c.check([F("a", 1, source={"github_search": "repo:x is:issue"})], ROOT), [])


class MainLiveRobustTest(unittest.TestCase):
    def live(self, facts_text):
        import contextlib, io
        with tempfile.TemporaryDirectory() as d:
            if facts_text is not None:
                pathlib.Path(d, "tools").mkdir()
                pathlib.Path(d, "tools", "facts.json").write_text(facts_text)
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                rc = c.main(["--root", d, "--live"])
        return rc, buf.getvalue()

    def test_missing_facts_file_is_skipped(self):
        rc, out = self.live(None)
        self.assertEqual(rc, 0)
        self.assertIn("facts-live: skipped (", out)

    def test_invalid_json_is_skipped(self):
        rc, out = self.live("{nope")
        self.assertEqual(rc, 0)
        self.assertIn("facts-live: skipped (", out)

    def test_non_dict_source_is_skipped(self):
        rc, out = self.live(json.dumps([F("a", 1, source="q")]))
        self.assertEqual(rc, 0)
        self.assertIn("facts-live: skipped (", out)


class GhCountTest(unittest.TestCase):
    def fake(self, **kw):
        import subprocess
        real = c.subprocess.run
        c.subprocess.run = lambda *a, **k: subprocess.CompletedProcess(a[0], kw.get("rc", 0), kw.get("out", ""), kw.get("err", ""))
        self.addCleanup(setattr, c.subprocess, "run", real)

    def test_parses_stdout(self):
        self.fake(out="12\n")
        self.assertEqual(c.gh_count("q"), 12)

    def test_nonzero_exit_raises(self):
        self.fake(rc=1, err="boom\n")
        with self.assertRaises(RuntimeError):
            c.gh_count("q")

    def test_empty_stdout_raises(self):
        self.fake(out="")
        with self.assertRaises(RuntimeError):
            c.gh_count("q")


if __name__ == "__main__":
    unittest.main()
