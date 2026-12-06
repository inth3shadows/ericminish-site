#!/usr/bin/env python3
"""Check whether the Now page (status/index.html) has gone stale.

Each card on the page carries data-card="<key>" and data-as-of="YYYY-MM-DD".
CARDS below maps each key to the GitHub repositories whose activity the card
describes. The check warns when:

  age       a card's as-of date is older than its max age
  activity  a card's sources merged more pull requests since its as-of date
            than MAX_MERGED_SINCE (the titles are listed, so the edit is quick)
  dormant   a card's sources show no activity for DORMANT_DAYS (it is no
            longer "in progress")
  uncovered one of my repositories merged UNCOVERED_MIN pull requests in the
            last 30 days and has no card
  unlisted  a public, non-fork repository of mine merged PORTFOLIO_MIN pull
            requests in the last 30 days and no page under portfolio/ names it
            (a case study, a row on the index, or any mention by repo name).
            A portfolio that quietly stops tracking what I am building is the
            same staleness as a Now card that does, so it goes in the same issue.

It only reads. With --issue it also keeps ONE open issue on this repo titled
ISSUE_TITLE in step with the warnings: created when warnings appear, its body
replaced while they last, closed when they clear. This repo is public, so the
issue never names a private repository that has no card on the page and never
shows a private repository's pull-request titles, only counts.

Warn-only by default: any API failure prints "now-check: skipped" and exits 0,
so a GitHub outage never blocks a deploy. --strict exits 1 on warnings or
errors.

--check also compares each tools/facts.json value that has a "source" with its GitHub search count. That
never touches the Now-page issue above: drift goes to a SEPARATE issue titled FACTS_ISSUE_TITLE, kept by
sync_facts_issue (created or updated while facts drift, closed when they all match, left untouched when
the facts check could not finish and found no drift). The facts check stops at its first failed lookup,
runs after the Now-page check, and any failure in it is one printed line that never affects the card
check, its issue or --strict.

Needs `gh` authenticated as the profile owner.
With --write it instead fills each card's <!-- auto:start now-KEY --> block with generated facts:
the last change date, pull requests merged in the last 30 days, and (public repos only) a link to them.

Usage: python tools/gen-now.py --check [--issue] [--strict] [--root DIR] [--today YYYY-MM-DD]
       python tools/gen-now.py --write [--strict] [--root DIR] [--today YYYY-MM-DD]
"""
import datetime as dt, importlib.util, json, pathlib, re, subprocess, sys, time

USER = "inth3shadows"
SITE_REPO = f"{USER}/ericminish-site"
ISSUE_TITLE = "Now page needs an update"
FACTS_ISSUE_TITLE = "Site facts differ from GitHub"
MAX_AGE_DAYS = 45
MAX_MERGED_SINCE = 10
DORMANT_DAYS = 60
UNCOVERED_MIN = 8
# Active repositories that should never get a card (tooling, the site itself,
# and anything that would advertise what I am doing privately).
# Public repos busy enough to belong in the portfolio. Same bar as a Now card: a month with 8+
# merged PRs is sustained work, not a drive-by fix. A case study costs more than a card, so the
# bar should not be lower; it is a separate constant so it can move on its own.
PORTFOLIO_MIN = 8
# Never nagged about for the portfolio: the site itself and tooling whose public repo is not a project.
IGNORE_PORTFOLIO = {f"{USER}/{r}" for r in ("ericminish-site", "tooling")}
IGNORE_UNCOVERED = {f"{USER}/{r}" for r in (
    "ericminish-site", "job-scout", "tooling", "codegraph-qa", "comp-intel", "competitive-intel",
    "linkedin-writer", "shared-terminal", "litellm", "homelab-media-stack", "event-scout")}
CARDS = {
    "day-job": {"sources": [], "max_age_days": 90},
    "codegraph": {"sources": [{"repo": "colbymchenry/codegraph", "author": USER}, {"repo": f"{USER}/codegraph", "count": False},
                             {"repo": f"{USER}/graph-assay"}, {"repo": f"{USER}/tree-sitter-typescript"},
                             {"repo": f"{USER}/codeshot"}]},
    "terse": {"sources": [{"repo": f"{USER}/terse"}]},
    "runecho": {"sources": [{"repo": f"{USER}/runecho"}]},
    "modelbench": {"sources": [{"repo": f"{USER}/modelbench"}]},
    "flight-recorder": {"sources": [{"repo": f"{USER}/flight-recorder"}]},
    "testgraph": {"sources": [{"repo": f"{USER}/testgraph"}]},
    "secret-broker": {"sources": [{"repo": f"{USER}/secret-broker"}]},
    "harness": {"sources": [{"repo": f"{USER}/harness"}]},
    "knowledge-base": {"sources": [{"repo": f"{USER}/kb-mcp"}]},
    "soundings": {"sources": [{"repo": f"{USER}/soundings"}]},
    "inbox-triage": {"sources": [{"repo": f"{USER}/inbox-triage"}]},
}
CARD_RE = re.compile(r'<article class="timeline" data-card="([a-z0-9-]+)" data-as-of="(\d{4}-\d{2}-\d{2})">')


class ApiError(Exception):
    pass


def gh(*args, stdin=None):
    for attempt in (1, 2):
        r = subprocess.run(["gh", *args], input=stdin, capture_output=True, text=True, timeout=60)
        if r.returncode == 0:
            return json.loads(r.stdout) if r.stdout.strip() else None
        # Search allows 30 requests a minute; one --check makes about 17 card searches plus up to 10 fact
        # searches (the facts part stops at its first failure). Wait out a busy minute once.
        if attempt == 1 and "rate limit" in r.stderr.lower():
            time.sleep(61)
            continue
        raise ApiError(f"gh {' '.join(args[:3])}: {r.stderr.strip()[:200]}")


class GitHub:
    """The few GitHub reads and writes the check needs. Tests replace it."""

    def merged_prs(self, query, pages=1):
        """Merged PRs for a search query: (total_count, [(merged_date, title), ...] newest first, raw items).

        One page is 100 results; search returns at most 10 pages (1,000 results)."""
        items, total = [], 0
        for page in range(1, pages + 1):
            d = gh("api", "-X", "GET", "search/issues", "-f", f"q={query} is:pr is:merged",
                   "-f", "sort=created", "-f", "order=desc", "-f", "per_page=100", "-f", f"page={page}")
            total = d["total_count"]
            items += d["items"]
            if len(d["items"]) < 100:
                break
        dates = [((i.get("pull_request") or {}).get("merged_at") or i["closed_at"])[:10] for i in items]
        return total, sorted(zip(dates, [i["title"] for i in items]), reverse=True), items

    def search_count(self, query):
        """total_count of a GitHub issue/PR search (used for the live fact check)."""
        d = gh("api", "-X", "GET", "search/issues", "-f", f"q={query}", "-f", "per_page=1")
        if not isinstance(d, dict) or not isinstance(d.get("total_count"), int):
            raise ApiError("search response has no total_count")
        if d.get("incomplete_results"):
            raise ApiError("search results incomplete")
        return d["total_count"]

    def repo(self, full):
        d = gh("api", f"repos/{full}")
        return {"private": d["private"], "pushed": d["pushed_at"][:10], "fork": bool(d.get("fork"))}

    def find_issue(self, title=ISSUE_TITLE):
        d = gh("api", "-X", "GET", f"repos/{SITE_REPO}/issues", "-f", "state=open", "-f", f"creator={USER}",
               "-f", "per_page=100")
        hits = [i for i in d if i["title"] == title and "pull_request" not in i]
        return hits[0]["number"] if hits else None

    def create_issue(self, body, title=ISSUE_TITLE):
        gh("api", f"repos/{SITE_REPO}/issues", "--input", "-", stdin=json.dumps({"title": title, "body": body}))

    def find_facts_issue(self):
        return self.find_issue(FACTS_ISSUE_TITLE)

    def create_facts_issue(self, body):
        self.create_issue(body, FACTS_ISSUE_TITLE)

    def update_issue(self, number, body=None, close=False):
        patch = {"body": body} if body is not None else {}
        if close:
            patch["state"] = "closed"
        gh("api", "-X", "PATCH", f"repos/{SITE_REPO}/issues/{number}", "--input", "-", stdin=json.dumps(patch))


def days(a, b):
    return (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days


def mentions(portfolio_text, full):
    """True if the portfolio text names the repo (bare name or owner/name, which contains it)."""
    name = re.escape(full.split("/", 1)[1])
    return re.search(rf"(?<![\w.-]){name}(?![\w-])", portfolio_text, re.I) is not None


def check(page_html, api, today, portfolio_text=None):
    """Return (warnings, details). Each warning is a dict with the public and private text kept apart.

    portfolio_text is the concatenated HTML under portfolio/; None skips the portfolio check."""
    cards = dict(CARD_RE.findall(page_html))
    warnings = []
    for key in cards:
        if key not in CARDS:
            warnings.append({"card": key, "kind": "config", "text": f"card '{key}' is not in CARDS in tools/gen-now.py"})
    for key, cfg in CARDS.items():
        if key not in cards:
            warnings.append({"card": key, "kind": "config", "text": f"CARDS has '{key}' but the page has no such card"})
            continue
        as_of = cards[key]
        age = days(as_of, today)
        limit = cfg.get("max_age_days", MAX_AGE_DAYS)
        if age > limit:
            warnings.append({"card": key, "kind": "age", "text": f"{key}: written {as_of}, {age} days ago (limit {limit})"})
        newest, merged, titles, private = None, 0, [], False
        for src in cfg["sources"]:
            info = api.repo(src["repo"]) if src["repo"].startswith(USER + "/") else {"private": False, "pushed": None}
            private = private or info["private"]
            q = f"repo:{src['repo']} merged:>={as_of} author:{src.get('author', USER)}"
            n, prs, _ = api.merged_prs(q)
            merged += n if src.get("count", True) else 0
            titles += [(d, t, info["private"]) for d, t in prs]
            last = [info["pushed"]] if info["pushed"] else []
            if not last:
                _, recent, _ = api.merged_prs(f"repo:{src['repo']} author:{src.get('author', USER)}")
                last = [recent[0][0]] if recent else []
            newest = max([newest] + last if newest else last, default=None)
        if merged > MAX_MERGED_SINCE:
            titles.sort(reverse=True)
            warnings.append({"card": key, "kind": "activity", "private": private, "count": merged, "titles": titles[:15],
                             "text": f"{key}: {merged} pull requests merged since {as_of}"})
        if cfg["sources"] and newest and days(newest, today) > DORMANT_DAYS:
            warnings.append({"card": key, "kind": "dormant",
                             "text": f"{key}: no activity since {newest}, {days(newest, today)} days (limit {DORMANT_DAYS})"})
    covered = {s["repo"] for c in CARDS.values() for s in c["sources"]}
    since = (dt.date.fromisoformat(today) - dt.timedelta(days=30)).isoformat()
    _, _, items = api.merged_prs(f"user:{USER} author:{USER} merged:>={since}", pages=10)
    per_repo = {}
    for i in items:
        full = i["repository_url"].split("/repos/", 1)[1]
        per_repo[full] = per_repo.get(full, 0) + 1
    for full, n in sorted(per_repo.items(), key=lambda kv: -kv[1]):
        if n >= UNCOVERED_MIN and full not in covered and full not in IGNORE_UNCOVERED:
            private = api.repo(full)["private"]
            warnings.append({"card": None, "kind": "uncovered", "private": private, "repo": full, "count": n,
                             "text": f"{full}: {n} pull requests merged in the last 30 days, and no card"})
    if portfolio_text is not None:
        for full, n in sorted(per_repo.items(), key=lambda kv: -kv[1]):
            if n < PORTFOLIO_MIN or full in IGNORE_PORTFOLIO or mentions(portfolio_text, full):
                continue
            info = api.repo(full)
            if info["private"] or info.get("fork"):
                continue  # public-only: a private name never reaches the issue
            warnings.append({"card": None, "kind": "unlisted", "private": False, "repo": full, "count": n,
                             "text": f"{full}: {n} pull requests merged in the last 30 days, and not in the portfolio"})
    return warnings


def render(warnings, today, public):
    """Plain text for the terminal (public=False) or the public issue body (public=True)."""
    if not warnings:
        return f"now-check {today}: the Now page is current."
    out = [f"now-check {today}: {len(warnings)} warning(s). The Now page is status/index.html; "
           "update a card's text and its data-as-of date."]
    hidden = 0
    for w in warnings:
        if public and w["kind"] == "uncovered" and w["private"]:
            hidden += 1
            continue
        out.append(f"- {w['text']}")
        if w["kind"] == "activity":
            shown = [(d, t) for d, t, priv in w["titles"] if not (public and priv)]
            out += [f"    {d}  {t}" for d, t in shown]
            if public and len(shown) < len(w["titles"]):
                out.append(f"    ({len(w['titles']) - len(shown)} private titles not shown)")
    if hidden:
        out.append(f"- {hidden} private repositor{'y' if hidden == 1 else 'ies'} with recent merges and no card "
                   "(names not shown; run tools/gen-now.py --check locally)")
    return "\n".join(out)


def sync_issue(api, warnings, today):
    number = api.find_issue()  # a failed lookup raises before anything is written
    body = render(warnings, today, public=True)
    if warnings and number is None:
        api.create_issue(body)
        return "created"
    if warnings:
        api.update_issue(number, body=body)
        return f"updated #{number}"
    if number is not None:
        api.update_issue(number, body=body, close=True)
        return f"closed #{number}"
    return "none"


def fact_drift(api, root):
    """(drift_lines, failed) for tools/facts.json against GitHub; stops at the first failed lookup.

    Any exception (a broken check-facts.py, an unreadable facts.json) propagates to facts_part."""
    spec = importlib.util.spec_from_file_location("check_facts", pathlib.Path(__file__).with_name("check-facts.py"))
    cf = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(cf)
    facts = json.loads((root / "tools" / "facts.json").read_text())
    return cf.live_drift(facts, api.search_count, stop_on_error=True)


def skip_line(failed):
    return f"facts check skipped for {', '.join(failed)} ({next(iter(failed.values()))})"


def facts_body(drift_lines, failed, today):
    out = [f"facts-check {today}: {len(drift_lines)} sourced fact(s) differ from GitHub."]
    out += [f"- {line}" for line in drift_lines]
    out.append("Update tools/facts.json and the pages it lists.")
    if failed:
        out.append(f"Not checked this run: {', '.join(failed)} ({next(iter(failed.values()))}).")
    return "\n".join(out)


def sync_facts_issue(api, drift_lines, failed, today):
    """Keep the separate facts issue in step. Returns a short status for the log.

    Drift: create or update. No drift and no failure: close. A failure with no drift is no evidence
    either way, so the issue is left untouched (no lookup, no write)."""
    if failed and not drift_lines:
        return f"kept (facts check skipped for {', '.join(failed)})"
    number = api.find_facts_issue()  # a failed lookup raises before anything is written
    if drift_lines:
        body = facts_body(drift_lines, failed, today)
        if number is None:
            api.create_facts_issue(body)
            return "created"
        api.update_issue(number, body=body)
        return f"updated #{number}"
    if number is not None:
        api.update_issue(number, body=f"All sourced facts match GitHub as of {today}.", close=True)
        return f"closed #{number}"
    return "none"


def facts_part(api, root, today, issue):
    """The facts check, after the Now-page check. Nothing in it may break that check or its issue."""
    try:
        lines, failed = fact_drift(api, root)
        for line in lines:
            print(f"facts: {line}")
        if failed:
            print(skip_line(failed))
        if issue:
            print(f"facts issue: {sync_facts_issue(api, lines, failed, today)}")
    except Exception as e:
        print(f"facts check: skipped ({str(e)[:120] or type(e).__name__})")


MONTHS = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
          "November", "December")


def long_date(iso):
    d = dt.date.fromisoformat(iso)
    return f"{d.day} {MONTHS[d.month - 1]} {d.year}"


def facts(api, today):
    """Per card with sources: {"last": iso date, "merged30": int, "link": url or None}.

    The link points at the merged pull requests of the card's first public repository; a card whose
    sources are all private gets no link. Raises ApiError on any failure, before anything is written."""
    since = (dt.date.fromisoformat(today) - dt.timedelta(days=30)).isoformat()
    out = {}
    for key, cfg in CARDS.items():
        if not cfg["sources"]:
            continue
        last, merged, link = None, 0, None
        for src in cfg["sources"]:
            author = f" author:{src.get('author', USER)}"  # my own pull requests; bots such as Dependabot do not count
            n, prs, _ = api.merged_prs(f"repo:{src['repo']} merged:>={since}{author}")
            # A source with "count": False (my fork of codegraph) dates the card but adds no merges:
            # the codegraph card counts pull requests merged upstream, as its case study does.
            merged += n if src.get("count", True) else 0
            dates = [prs[0][0]] if prs else []
            if src["repo"].startswith(USER + "/"):
                info = api.repo(src["repo"])
                dates.append(info["pushed"])
                private = info["private"]
            else:
                private = False
            if not dates:
                _, recent, _ = api.merged_prs(f"repo:{src['repo']}{author}")
                dates = [recent[0][0]] if recent else []
            last = max([last] + dates if last else dates, default=None)
            if link is None and not private:
                q = f"is%3Apr+is%3Amerged+author%3A{src.get('author', USER)}"
                link = f"https://github.com/{src['repo']}/pulls?q={q}"
        out[key] = {"last": last, "merged30": merged, "link": link}
    return out


def fact_line(f):
    parts = []
    if f["last"]:
        parts.append(f"Last change {long_date(f['last'])}")
    n = f["merged30"]
    parts.append(f"{n} pull request{'' if n == 1 else 's'} merged in the last 30 days")
    line = " · ".join(parts)
    if f["link"]:
        line += f' · <a href="{f["link"]}">merged changes</a>'
    return f'<p class="fine">{line}</p>'


def write_facts(page_html, card_facts):
    """Rewrite each card's <!-- auto:start now-KEY --> block. Every card with sources must have one."""
    for key, f in card_facts.items():
        start, end = f"<!-- auto:start now-{key} -->", f"<!-- auto:end now-{key} -->"
        if page_html.count(start) != 1 or page_html.count(end) != 1:
            raise ValueError(f"status/index.html needs exactly one {start} ... {end} block")
        a = page_html.index(start) + len(start)
        b = page_html.index(end)
        page_html = page_html[:a] + fact_line(f) + page_html[b:]
    return page_html


def main(argv):
    root = pathlib.Path(__file__).resolve().parent.parent
    if "--root" in argv:
        root = pathlib.Path(argv[argv.index("--root") + 1]).resolve()
    today = argv[argv.index("--today") + 1] if "--today" in argv else dt.date.today().isoformat()
    strict = "--strict" in argv
    page = root / "status" / "index.html"
    portfolio = "\n".join(f.read_text() for f in sorted((root / "portfolio").rglob("*.html")))
    if "--write" in argv:
        # Fail closed: any error leaves the page as committed (with its older facts) and does not block a deploy.
        try:
            new = write_facts(page.read_text(), facts(GitHub(), today))
        except (ApiError, KeyError, ValueError, subprocess.TimeoutExpired) as e:
            print(f"now-facts: not written ({e})")
            return 1 if strict else 0
        changed = new != page.read_text()
        page.write_text(new)
        print(f"now-facts {today}: {'updated' if changed else 'unchanged'}")
        return 0
    if "--check" not in argv:
        print(__doc__.strip().splitlines()[-1]); return 2
    api = GitHub()
    try:
        warnings = check(page.read_text(), api, today, portfolio)
        print(render(warnings, today, public=False))
        if "--issue" in argv:
            print(f"now-check issue: {sync_issue(api, warnings, today)}")
    except (ApiError, KeyError, ValueError, subprocess.TimeoutExpired) as e:
        print(f"now-check: skipped ({e})")
        return 1 if strict else 0
    facts_part(api, root, today, "--issue" in argv)
    return 1 if (strict and warnings) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
