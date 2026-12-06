"""Tests for tools/gen-now.py. Run: python3 -m unittest tools/test_gen_now.py"""
import contextlib, importlib.util, io, json, pathlib, tempfile, unittest

spec = importlib.util.spec_from_file_location("gen_now", pathlib.Path(__file__).with_name("gen-now.py"))
g = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g)

U = g.USER
FORKS = {f"{U}/forked-thing"}
PRIVATE = {f"{U}/modelbench", f"{U}/secret-broker", f"{U}/harness", f"{U}/kb-mcp", f"{U}/soundings", f"{U}/inbox-triage", f"{U}/hidden-thing"}


def page(as_of="2026-11-04", only=None):
    keys = only or list(g.CARDS)
    return "\n".join(f'<article class="timeline" data-card="{k}" data-as-of="{as_of}">' for k in keys)


class Fake:
    """Stands in for GitHub: per-repo merged PRs and push dates, plus an issue store."""

    def __init__(self, merged=None, pushed="2026-11-03", issue=None, fail_find=False):
        self.merged = merged or {}  # repo -> [(date, title)]
        self.pushed, self.issue, self.fail_find, self.writes = pushed, issue, fail_find, []
        self.count = 168  # what search_count returns, or an exception to raise

    def merged_prs(self, query, pages=1):
        terms = dict(t.split(":", 1) for t in query.split() if ":" in t)
        since = terms.get("merged", ">=0000-00-00")[2:]
        if "user" in terms:
            items = [{"repository_url": f"https://api.github.com/repos/{r}"} for r, prs in self.merged.items()
                     for d, _ in prs if d >= since]
            return len(items), [], items
        prs = sorted([p for p in self.merged.get(terms["repo"], []) if p[0] >= since], reverse=True)
        return len(prs), prs, []

    def search_count(self, query):
        if isinstance(self.count, Exception):
            raise self.count
        return self.count

    def repo(self, full):
        return {"private": full in PRIVATE, "pushed": self.pushed, "fork": full in FORKS}

    def find_issue(self):
        if self.fail_find:
            raise g.ApiError("lookup failed")
        return self.issue

    def create_issue(self, body):
        self.writes.append(("create", body))

    def update_issue(self, number, body=None, close=False):
        self.writes.append(("update", number, body, close))


def prs(n, title="change", start=10):
    return [(f"2026-10-{start + i % 20:02d}", f"{title} {i}") for i in range(n)]


class CheckTest(unittest.TestCase):
    def test_current_page_has_no_warnings(self):
        self.assertEqual(g.check(page(), Fake(), "2026-11-04"), [])

    def test_age_uses_the_per_card_limit(self):
        w = g.check(page("2026-09-01"), Fake(pushed="2026-11-01"), "2026-11-04")
        aged = {x["card"] for x in w if x["kind"] == "age"}
        self.assertIn("terse", aged)          # 64 days > 45
        self.assertNotIn("day-job", aged)     # 64 days <= 90

    def test_activity_lists_titles(self):
        w = g.check(page("2026-10-01"), Fake({f"{U}/terse": prs(12, "terse fix")}), "2026-11-04")
        act = [x for x in w if x["kind"] == "activity"]
        self.assertEqual([x["card"] for x in act], ["terse"])
        self.assertEqual(act[0]["count"], 12)

    def test_dormant(self):
        w = g.check(page(), Fake(pushed="2026-08-01"), "2026-11-04")
        self.assertIn("terse", {x["card"] for x in w if x["kind"] == "dormant"})

    def test_uncovered_respects_ignore_list(self):
        merged = {f"{U}/new-thing": prs(9), f"{U}/job-scout": prs(30), f"{U}/flight-recorder": prs(9)}
        w = g.check(page(), Fake(merged), "2026-11-04")
        self.assertEqual([x["repo"] for x in w if x["kind"] == "uncovered"], [f"{U}/new-thing"])

    def test_card_and_config_mismatch(self):
        w = g.check(page(only=["terse", "mystery"]), Fake(), "2026-11-04")
        texts = " ".join(x["text"] for x in w if x["kind"] == "config")
        self.assertIn("mystery", texts)
        self.assertIn("runecho", texts)


class PortfolioTest(unittest.TestCase):
    TEXT = '<a href="https://github.com/inth3shadows/terse">terse</a> and flight-recorder'

    def unlisted(self, merged, text=None):
        w = g.check(page(), Fake(merged), "2026-11-04", self.TEXT if text is None else text)
        return [x["repo"] for x in w if x["kind"] == "unlisted"]

    def test_busy_public_repo_missing_from_portfolio_warns(self):
        self.assertEqual(self.unlisted({f"{U}/new-thing": prs(9)}), [f"{U}/new-thing"])

    def test_covered_repo_does_not_warn(self):
        self.assertEqual(self.unlisted({f"{U}/terse": prs(20), f"{U}/flight-recorder": prs(20)}), [])

    def test_mention_must_be_the_whole_name(self):
        self.assertEqual(self.unlisted({f"{U}/terse": prs(9)}, "tersely worded, my-terse-ish"), [f"{U}/terse"])

    def test_private_fork_and_ignored_repos_are_skipped(self):
        merged = {f"{U}/hidden-thing": prs(20), f"{U}/forked-thing": prs(20), f"{U}/ericminish-site": prs(20),
                  f"{U}/tooling": prs(20)}
        self.assertEqual(self.unlisted(merged), [])

    def test_below_threshold_does_not_warn(self):
        self.assertEqual(self.unlisted({f"{U}/new-thing": prs(g.PORTFOLIO_MIN - 1)}), [])

    def test_none_skips_the_check(self):
        w = g.check(page(), Fake({f"{U}/new-thing": prs(9)}), "2026-11-04")
        self.assertEqual([x for x in w if x["kind"] == "unlisted"], [])

    def test_public_issue_names_the_repo(self):
        w = g.check(page(), Fake({f"{U}/new-thing": prs(9)}), "2026-11-04", self.TEXT)
        self.assertIn("new-thing: 9 pull requests merged in the last 30 days, and not in the portfolio",
                      g.render(w, "2026-11-04", public=True))


class PrivacyTest(unittest.TestCase):
    def warnings(self):
        merged = {f"{U}/modelbench": prs(12, "secret plan"), f"{U}/terse": prs(11, "public fix"),
                  f"{U}/hidden-thing": prs(20, "x")}
        return g.check(page("2026-10-01"), Fake(merged), "2026-11-04")

    def test_public_render_hides_private_titles_and_names(self):
        body = g.render(self.warnings(), "2026-11-04", public=True)
        self.assertNotIn("secret plan", body)
        self.assertNotIn("hidden-thing", body)
        self.assertIn("public fix", body)
        self.assertIn("private titles not shown", body)
        self.assertIn("1 private repository", body)

    def test_local_render_shows_everything(self):
        body = g.render(self.warnings(), "2026-11-04", public=False)
        self.assertIn("secret plan", body)
        self.assertIn("hidden-thing", body)


class IssueTest(unittest.TestCase):
    W = [{"card": "terse", "kind": "age", "text": "terse: old"}]

    def test_creates_when_warnings_and_no_issue(self):
        f = Fake()
        self.assertEqual(g.sync_issue(f, self.W, "2026-11-04"), "created")
        self.assertEqual(f.writes[0][0], "create")

    def test_updates_existing_issue_instead_of_adding_one(self):
        f = Fake(issue=7)
        self.assertEqual(g.sync_issue(f, self.W, "2026-11-04"), "updated #7")
        self.assertEqual(f.writes, [("update", 7, g.render(self.W, "2026-11-04", True), False)])

    def test_closes_when_clean(self):
        f = Fake(issue=7)
        self.assertEqual(g.sync_issue(f, [], "2026-11-04"), "closed #7")
        self.assertTrue(f.writes[0][3])

    def test_failed_lookup_writes_nothing(self):
        f = Fake(fail_find=True)
        with self.assertRaises(g.ApiError):
            g.sync_issue(f, self.W, "2026-11-04")
        self.assertEqual(f.writes, [])


class MainTest(unittest.TestCase):
    def test_api_failure_is_skipped_unless_strict(self):
        class Boom(Fake):
            def repo(self, full):
                raise g.ApiError("network down")
        real, g.GitHub = g.GitHub, Boom
        try:
            root = pathlib.Path(__file__).resolve().parent.parent
            self.assertEqual(g.main(["--check", "--root", str(root), "--today", "2026-11-04"]), 0)
            self.assertEqual(g.main(["--check", "--strict", "--root", str(root), "--today", "2026-11-04"]), 1)
        finally:
            g.GitHub = real


class FactDriftTest(unittest.TestCase):
    """--check also reports facts.json values that differ from GitHub, without losing the card warnings."""

    def run_check(self, fake, as_of="2026-09-01", facts=True):
        with tempfile.TemporaryDirectory() as d:
            root = pathlib.Path(d)
            (root / "status").mkdir(); (root / "portfolio").mkdir(); (root / "tools").mkdir()
            (root / "status" / "index.html").write_text(page(as_of))
            if facts:
                (root / "tools" / "facts.json").write_text(json.dumps([
                    {"id": "n", "value": 168, "occurrences": [], "source": {"github_search": "q"}}]))
            real, g.GitHub = g.GitHub, lambda: fake
            buf = io.StringIO()
            try:
                with contextlib.redirect_stdout(buf):
                    rc = g.main(["--check", "--root", str(root), "--today", "2026-11-04"])
            finally:
                g.GitHub = real
            return rc, buf.getvalue()

    def test_drift_line_appears_with_the_card_warnings(self):
        f = Fake(pushed="2026-11-03")
        f.count = 170
        rc, out = self.run_check(f)
        self.assertEqual(rc, 0)
        self.assertIn("days ago", out)
        self.assertIn("facts: n: facts.json says 168, GitHub says 170", out)

    def test_matching_counts_add_nothing(self):
        _, out = self.run_check(Fake(pushed="2026-11-03"))
        self.assertNotIn("facts", out)

    def test_facts_failure_keeps_card_warnings_and_adds_one_skip_line(self):
        f = Fake(pushed="2026-11-03")
        f.count = g.ApiError("rate limited")
        rc, out = self.run_check(f)
        self.assertEqual(rc, 0)
        self.assertIn("days ago", out)
        self.assertEqual(out.count("facts check skipped"), 1)
        self.assertIn("rate limited", out)

    def test_missing_facts_file_is_also_a_skip_not_a_crash(self):
        _, out = self.run_check(Fake(pushed="2026-11-03"), facts=False)
        self.assertIn("days ago", out)
        self.assertIn("facts check skipped", out)

    def test_public_issue_body_carries_the_drift(self):
        w = [{"card": None, "kind": "facts", "text": "facts: n: facts.json says 168, GitHub says 170"}]
        self.assertIn("GitHub says 170", g.render(w, "2026-11-04", public=True))


class FactsSkipTest(unittest.TestCase):
    """R1/R5/R6/R8: a skipped facts check is printed but never counted."""

    def run_main(self, fake, extra=(), as_of="2026-11-04"):
        with tempfile.TemporaryDirectory() as d:
            root = pathlib.Path(d)
            (root / "status").mkdir(); (root / "portfolio").mkdir(); (root / "tools").mkdir()
            (root / "status" / "index.html").write_text(page(as_of))
            (root / "tools" / "facts.json").write_text(json.dumps([
                {"id": "n", "value": 168, "occurrences": [], "source": {"github_search": "q"}}]))
            real, g.GitHub = g.GitHub, lambda: fake
            buf = io.StringIO()
            try:
                with contextlib.redirect_stdout(buf):
                    rc = g.main(["--check", "--issue", *extra, "--root", str(root), "--today", "2026-11-04"])
            finally:
                g.GitHub = real
            return rc, buf.getvalue()

    def test_skip_alone_does_not_create_issue_or_fail_strict(self):
        f = Fake(); f.count = g.ApiError("rate limited")
        rc, out = self.run_main(f, ["--strict"])
        self.assertEqual(rc, 0)
        self.assertEqual(f.writes, [])
        self.assertIn("facts check skipped", out)
        self.assertIn("now-check issue: kept (facts check skipped)", out)  # was "none": R9 prints kept

    def test_skip_alone_leaves_an_existing_issue_untouched(self):
        # R9/R14: replaces test_skip_alone_closes_an_existing_issue_like_the_clean_path, which asserted the
        # close that R9 forbids (it made the issue flap closed/open while the facts check was failing).
        f = Fake(issue=7); f.count = g.ApiError("rate limited")
        _, out = self.run_main(f)
        self.assertEqual(f.writes, [])
        self.assertIn("now-check issue: kept (facts check skipped)", out)

    def test_skip_alone_with_no_issue_creates_nothing(self):
        f = Fake(); f.count = g.ApiError("rate limited")
        _, out = self.run_main(f)
        self.assertEqual(f.writes, [])
        self.assertIn("now-check issue: kept (facts check skipped)", out)

    def test_clean_run_without_skip_still_closes(self):
        f = Fake(issue=7)
        _, out = self.run_main(f)
        self.assertEqual(f.writes, [("update", 7, g.render([], "2026-11-04", True), True)])
        self.assertIn("closed #7", out)

    def test_skip_with_card_warning_updates_existing_issue(self):
        f = Fake(pushed="2026-11-03", issue=7); f.count = g.ApiError("rate limited")
        _, out = self.run_main(f, as_of="2026-09-01")
        self.assertEqual(f.writes[0][:2], ("update", 7))
        self.assertFalse(f.writes[0][3])

    def test_partial_failure_keeps_drift_and_names_failed_fact(self):
        facts = [{"id": "one", "value": 1, "occurrences": [], "source": {"github_search": "q1"}},
                 {"id": "two", "value": 2, "occurrences": [], "source": {"github_search": "q2"}}]
        class F2(Fake):
            def search_count(self, q):
                if q == "q2":
                    raise g.ApiError("rate limited")
                return 5
        with tempfile.TemporaryDirectory() as d:
            root = pathlib.Path(d); (root / "tools").mkdir()
            (root / "tools" / "facts.json").write_text(json.dumps(facts))
            ws = g.fact_warnings(F2(), root)
        self.assertEqual([w["kind"] for w in ws], ["facts", "facts-skipped"])
        self.assertIn("one: facts.json says 1, GitHub says 5", ws[0]["text"])
        self.assertIn("skipped for two", ws[1]["text"])
        self.assertIn("rate limited", ws[1]["text"])

    def test_skip_never_reaches_the_public_body(self):
        f = Fake(pushed="2026-11-03", issue=7); f.count = g.ApiError("rate limited")
        self.run_main(f, as_of="2026-09-01")
        self.assertEqual(len(f.writes), 1)
        self.assertNotIn("skipped", f.writes[0][2])
        self.assertIn("days ago", f.writes[0][2])

    def test_real_drift_still_creates_issue_and_fails_strict(self):
        f = Fake(); f.count = 170
        rc, _ = self.run_main(f, ["--strict"])
        self.assertEqual(rc, 1)
        self.assertEqual(f.writes[0][0], "create")

    def test_broken_check_facts_loader_keeps_card_warnings(self):
        real = g.importlib.util.spec_from_file_location
        def boom(*a, **k):
            raise SyntaxError("bad check-facts.py")
        g.importlib.util.spec_from_file_location = boom
        try:
            rc, out = self.run_main(Fake(pushed="2026-11-03"), as_of="2026-09-01")
        finally:
            g.importlib.util.spec_from_file_location = real
        self.assertEqual(rc, 0)
        self.assertIn("days ago", out)
        self.assertIn("facts check skipped", out)

    def test_header_for_facts_only_points_at_facts_json(self):
        w = [{"card": None, "kind": "facts", "text": "facts: n: facts.json says 168, GitHub says 170"}]
        out = g.render(w, "2026-11-04", public=True)
        self.assertIn("tools/facts.json", out)
        self.assertNotIn("update a card's text", out)

    def test_header_count_ignores_skip_lines(self):
        w = [{"card": "terse", "kind": "age", "text": "terse: old"},
             {"card": None, "kind": "facts-skipped", "text": "facts check skipped (x)"}]
        out = g.render(w, "2026-11-04", public=False)
        self.assertIn("1 warning(s)", out)
        self.assertIn("facts check skipped (x)", out)

    def test_mixed_header_names_cards_and_facts(self):
        w = [{"card": "terse", "kind": "age", "text": "terse: old"},
             {"card": None, "kind": "facts", "text": "facts: n: x"}]
        head = g.render(w, "2026-11-04", public=True).splitlines()[0]
        self.assertIn("data-as-of", head)
        self.assertIn("tools/facts.json", head)

    def test_header_with_card_warnings_is_unchanged(self):
        w = [{"card": "terse", "kind": "age", "text": "terse: old"},
             {"card": None, "kind": "facts", "text": "facts: n: x"}]
        self.assertIn("update a card's text and its data-as-of date", g.render(w, "2026-11-04", public=False))


class SearchCountTest(unittest.TestCase):
    def test_incomplete_results_raise(self):
        real, g.gh = g.gh, lambda *a, **k: {"total_count": 7, "incomplete_results": True, "items": []}
        try:
            with self.assertRaises(g.ApiError):
                g.GitHub().search_count("q")
        finally:
            g.gh = real

    def test_search_count_returns_total_count(self):
        real, g.gh = g.gh, lambda *a, **k: {"total_count": 7, "items": []}
        try:
            self.assertEqual(g.GitHub().search_count("q"), 7)
        finally:
            g.gh = real


class FactsTest(unittest.TestCase):
    def test_private_card_has_no_link_and_public_card_does(self):
        f = g.facts(Fake({f"{U}/terse": prs(3), f"{U}/modelbench": prs(2)}), "2026-11-04")
        self.assertIn("pulls?q=", g.fact_line(f["terse"]))
        self.assertNotIn("href", g.fact_line(f["modelbench"]))
        self.assertIn("2 pull requests merged in the last 30 days", g.fact_line(f["modelbench"]))

    def test_fork_dates_the_card_but_adds_no_merges(self):
        f = g.facts(Fake({"colbymchenry/codegraph": prs(4), f"{U}/codegraph": prs(9)}), "2026-11-04")
        self.assertEqual(f["codegraph"]["merged30"], 4)

    def test_one_pull_request_is_singular(self):
        self.assertIn("1 pull request merged", g.fact_line({"last": "2026-11-01", "merged30": 1, "link": None}))

    def test_write_replaces_only_inside_markers(self):
        html = "<h3>t</h3><!-- auto:start now-terse -->old<!-- auto:end now-terse --><p>keep</p>"
        out = g.write_facts(html, {"terse": {"last": "2026-10-30", "merged30": 5, "link": None}})
        self.assertIn("Last change 30 October 2026", out)
        self.assertNotIn("old", out)
        self.assertTrue(out.endswith("<p>keep</p>"))

    def test_write_refuses_a_missing_marker(self):
        with self.assertRaises(ValueError):
            g.write_facts("<p>no markers</p>", {"terse": {"last": None, "merged30": 0, "link": None}})

    def test_write_failure_leaves_the_page_untouched(self):
        import tempfile
        class Boom(Fake):
            def repo(self, full):
                raise g.ApiError("down")
        with tempfile.TemporaryDirectory() as d:
            page = pathlib.Path(d, "status"); page.mkdir(); page = page / "index.html"
            page.write_text("unchanged")
            real, g.GitHub = g.GitHub, Boom
            try:
                self.assertEqual(g.main(["--write", "--root", d, "--today", "2026-11-04"]), 0)
            finally:
                g.GitHub = real
            self.assertEqual(page.read_text(), "unchanged")


if __name__ == "__main__":
    unittest.main()
