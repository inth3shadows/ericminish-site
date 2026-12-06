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


class StopOnErrorTest(unittest.TestCase):
    FACTS = [F("a", 1, source={"github_search": "qa"}), F("z", 1), F("b", 2, source={"github_search": "qb"}),
             F("c", 3, source={"github_search": "qc"})]

    def test_stops_at_the_first_failure_and_marks_the_rest_failed(self):
        calls = []
        def count(q):
            calls.append(q)
            raise RuntimeError("rate limited")
        lines, failed = c.live_drift(self.FACTS, count, stop_on_error=True)
        self.assertEqual(calls, ["qa"])
        self.assertEqual(lines, [])
        self.assertEqual(failed, {"a": "rate limited", "b": "rate limited", "c": "rate limited"})

    def test_keeps_drift_found_before_the_failure(self):
        def count(q):
            if q == "qb":
                raise RuntimeError("rate limited")
            return 9
        lines, failed = c.live_drift(self.FACTS, count, stop_on_error=True)
        self.assertEqual(len(lines), 1)
        self.assertEqual(failed, {"b": "rate limited", "c": "rate limited"})

    def test_default_continues_past_a_failure(self):
        calls = []
        def count(q):
            calls.append(q)
            raise RuntimeError("x")
        c.live_drift(self.FACTS, count)
        self.assertEqual(calls, ["qa", "qb", "qc"])


class OfflineShapeTest(unittest.TestCase):
    def test_sourced_value_must_be_an_integer(self):
        for bad in ("12.5", "abc", "", True, 1.5, "1e3"):
            out = c.check([{"id": "x", "value": bad, "occurrences": [], "source": {"github_search": "q"}}], pathlib.Path("."))
            self.assertTrue(any("integer" in f and "x" in f for f in out), (bad, out))

    def test_sourced_integer_forms_pass(self):
        for good in (168, "168", "1,168", "four"):
            out = c.check([{"id": "x", "value": good, "occurrences": [], "source": {"github_search": "q"}}], pathlib.Path("."))
            self.assertEqual(out, [], good)

    def test_unsourced_non_integer_value_is_fine(self):
        self.assertEqual(c.check([{"id": "x", "value": "38.8", "occurrences": []}], pathlib.Path(".")), [])

    def test_missing_id_is_a_finding_not_a_keyerror(self):
        out = c.check([{"value": 1, "occurrences": []}], pathlib.Path("."))
        self.assertEqual(len(out), 1)
        self.assertIn("missing id", out[0])

    def test_missing_value_is_a_finding_not_a_keyerror(self):
        out = c.check([{"id": "x", "occurrences": []}, F("y", 1)], pathlib.Path("."))
        self.assertEqual(len(out), 1)
        self.assertIn("missing value", out[0])

    def test_malformed_entry_does_not_break_derived_checks(self):
        facts = [{"value": 1, "occurrences": []}, F("a", 1), F("b", 2), F("s", 3, derived={"sum": ["a", "b"]})]
        out = c.check(facts, pathlib.Path("."))
        self.assertEqual(len(out), 1)


class LiveTest(unittest.TestCase):
    def test_reports_difference(self):
        facts = [F("x", 168, source={"github_search": "q1"}), F("y", 5, source={"github_search": "q2"})]
        out, failed = c.live_drift(facts, lambda q: {"q1": 170, "q2": 5}[q])
        self.assertEqual(failed, {})
        self.assertEqual(out, ["x: facts.json says 168, GitHub says 170 (update facts.json and its pages)"])

    def test_silent_when_equal_and_skips_unsourced(self):
        facts = [F("x", 168, source={"github_search": "q1"}), F("z", 1)]
        self.assertEqual(c.live_drift(facts, lambda q: 168), ([], {}))

    def test_one_failing_fact_keeps_the_drift_already_found(self):
        facts = [F("one", 1, source={"github_search": "q1"}), F("two", 2, source={"github_search": "q2"})]
        def count(q):
            if q == "q2":
                raise RuntimeError("rate limited")
            return 9
        lines, failed = c.live_drift(facts, count)
        self.assertEqual(len(lines), 1)
        self.assertIn("one: facts.json says 1, GitHub says 9", lines[0])
        self.assertEqual(list(failed), ["two"])
        self.assertEqual(failed["two"], "rate limited")

    def test_main_live_partial_failure_prints_drift_then_skip_then_summary(self):
        import contextlib, io
        def count(q):
            if q == "q2":
                raise RuntimeError("rate limited")
            return 9
        with tempfile.TemporaryDirectory() as d:
            pathlib.Path(d, "tools").mkdir()
            pathlib.Path(d, "tools", "facts.json").write_text(json.dumps([
                F("one", 1, source={"github_search": "q1"}), F("two", 2, source={"github_search": "q2"})]))
            real, c.gh_count = c.gh_count, count
            try:
                buf = io.StringIO()
                with contextlib.redirect_stdout(buf):
                    rc = c.main(["--root", d, "--live"])
            finally:
                c.gh_count = real
        lines = buf.getvalue().splitlines()
        self.assertEqual(rc, 0)
        i = next(n for n, l in enumerate(lines) if l.startswith("one: facts.json says 1"))
        self.assertEqual(lines[i + 1], "facts-live: skipped for two (rate limited)")
        self.assertRegex(lines[i + 2], r"^facts-live: 2 checked, 1 differ")

    def test_main_live_runs_the_offline_check_first(self):
        import contextlib, io
        with tempfile.TemporaryDirectory() as d:
            pathlib.Path(d, "tools").mkdir()
            pathlib.Path(d, "tools", "facts.json").write_text(json.dumps([
                F("a", 1), F("t", 5, derived={"sum": ["a"]})]))
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                rc = c.main(["--root", d, "--live"])
        out = buf.getvalue()
        self.assertEqual(rc, 0)
        self.assertIn("facts.json: t is 5, a = 1", out)
        self.assertLess(out.index("facts.json: t is 5"), out.index("facts-live:"))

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
        self.assertIn("facts-live: skipped for ", buf.getvalue())  # was "skipped (": per-fact now (R10)
        self.assertIn("(gh: not logged in)", buf.getvalue())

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

    def test_whitespace_only_query_is_a_finding(self):
        f = c.check([F("a", 1, source={"github_search": "  "})], ROOT)
        self.assertEqual(len(f), 1)
        self.assertIn("malformed source", f[0])

    def test_non_finite_values_need_numeric(self):
        for v in ("NaN", "Infinity", "-inf"):
            f = c.check([F("a", v), F("t", 1, derived={"sum": ["a"]})], ROOT)
            self.assertEqual(f, ["facts.json: t: derived needs numeric values"], v)
            f = c.check([F("a", 1), F("t", v, derived={"sum": ["a"]})], ROOT)
            self.assertEqual(f, ["facts.json: t: derived needs numeric values"], v)

    def test_huge_exponent_is_a_finding_not_a_crash(self):
        for v in ("1e999999999", "1e-999999999"):
            f = c.check([F("a", v), F("b", v), F("t", 1, derived={"sum": ["a", "b"]})], ROOT)
            self.assertEqual(f, ["facts.json: t: derived needs numeric values"], v)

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
        self.assertIn("facts-live: skipped for a (", out)  # was "skipped (": failures are per fact now (R10)


class GhCountTest(unittest.TestCase):
    def fake(self, **kw):
        import subprocess
        real = c.subprocess.run
        c.subprocess.run = lambda *a, **k: subprocess.CompletedProcess(a[0], kw.get("rc", 0), kw.get("out", ""), kw.get("err", ""))
        self.addCleanup(setattr, c.subprocess, "run", real)

    def test_parses_stdout(self):
        self.fake(out="12\tfalse\n")  # was "12\n": the query now also returns incomplete_results (R11)
        self.assertEqual(c.gh_count("q"), 12)

    def test_nonzero_exit_raises(self):
        self.fake(rc=1, err="boom\n")
        with self.assertRaises(RuntimeError):
            c.gh_count("q")

    def test_incomplete_results_raise(self):
        self.fake(out="12\ttrue\n")
        with self.assertRaises(RuntimeError):
            c.gh_count("q")

    def test_nonzero_exit_with_output_still_raises(self):
        self.fake(rc=1, out="5\tfalse\n", err="boom")
        with self.assertRaises(RuntimeError):
            c.gh_count("q")

    def test_empty_stdout_raises(self):
        self.fake(out="")
        with self.assertRaises(RuntimeError):
            c.gh_count("q")


if __name__ == "__main__":
    unittest.main()
