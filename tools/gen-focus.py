#!/usr/bin/env python3
"""Draft the home page's "Lately I've mostly worked on" line and open it as ONE pull request. Never merges.

The line names what I have shipped most in the last 21 days, ranked by my
merged pull requests as my local PR tracker records them. The words come from
tools/focus.json, written by hand; this script only chooses which entries to
show and in what order. A person approves every change by merging the PR.

Rules:
  - The site's own repo and entries marked "hold" never appear.
  - A private repo is named only if focus.json has an entry for it. The page
    and the PR body (this repo is public) never name any other private repo.
  - A repo needs at least MIN_PRS merged pull requests to count; at most
    MAX_ITEMS are named, and only repos with a written line.
  - It fails closed: a tracker error, a stale or unsynced repo, a gh
    error or a missing marker changes nothing.
  - --propose opens or updates a PR only when the set of named repos changed
    and the line is at least CHANGE_DAYS old, or the line is at least
    REFRESH_DAYS old (then it refreshes the date).

Needs MERGED_PRS_CMD (the local PR tracker's command, set in deploy.env; it must accept
`merged --all-repos --since D --max-age MIN --json`), synced daily, and gh logged in as the profile owner.
Usage: python tools/gen-focus.py --dry-run | --write | --propose [--force] [--today YYYY-MM-DD] [--root DIR]
  --dry-run  print the ranking, the line and the PR body; change nothing
  --write    rewrite the block in DIR/index.html (DIR defaults to this repo)
  --propose  write it in a fresh worktree from origin/main and open or update the auto/focus PR
  --force    --propose even if the noise rule says not yet
"""
import datetime as dt, html, json, os, pathlib, re, subprocess, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE_REPO, BRANCH = "inth3shadows/ericminish-site", "auto/focus"
WINDOW_DAYS, MIN_PRS, MAX_ITEMS = 21, 3, 3
CHANGE_DAYS, REFRESH_DAYS = 14, 28
MAX_SYNC_AGE_MIN = 1500
START, END = "<!-- auto:start focus -->", "<!-- auto:end focus -->"
BLOCK = re.compile(re.escape(START) + r".*?" + re.escape(END), re.S)
META = re.compile(r'data-repos="([^"]*)" data-as-of="(\d{4}-\d{2}-\d{2})"')


class FocusError(Exception):
    pass


def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=180, **kw)
    if r.returncode != 0:
        raise FocusError(f"{' '.join(cmd[:3])} failed (exit {r.returncode}): {r.stderr.strip()[:200]}")
    return r.stdout


def merged_counts(today):
    since = (today - dt.timedelta(days=WINDOW_DAYS)).isoformat()
    cmd = os.environ.get("MERGED_PRS_CMD")
    if not cmd:
        raise FocusError("MERGED_PRS_CMD is not set (see ~/.config/ericminish-site/deploy.env)")
    d = json.loads(run([cmd, "merged", "--all-repos", "--since", since,
                        "--max-age", str(MAX_SYNC_AGE_MIN), "--json"]))
    if d.get("stale") or d.get("unsynced"):
        raise FocusError(f"the PR tracker is not current: stale={d.get('stale')} unsynced={d.get('unsynced')}")
    counts = {}
    for pr in d["merged"]:
        counts[pr["repo"]] = counts.get(pr["repo"], 0) + 1
    return counts


def is_private(repo):
    return run(["gh", "api", f"repos/{repo}", "-q", ".private"]).strip() == "true"


def rank(counts, private, cfg):
    """Return (picks, table). table rows: (label, count, status); private repos without an entry are one unnamed row."""
    entries, skip = cfg["repos"], set(cfg.get("skip", []))
    picks, table, hidden_repos, hidden_prs = [], [], 0, 0
    for repo, n in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])):
        e = entries.get(repo)
        if private[repo] and e is None:
            hidden_repos += 1; hidden_prs += n
            continue
        if repo in skip:
            status = "skipped (the site itself)"
        elif e and e.get("hold"):
            status = "on hold"
        elif n < MIN_PRS:
            status = f"under {MIN_PRS} merged PRs"
        elif e is None or not e.get("text"):
            status = "needs a line in tools/focus.json"
        elif len(picks) < MAX_ITEMS:
            picks.append(repo); status = "named"
        else:
            status = "ranked below the top three"
        table.append((repo, n, status))
    if hidden_repos:
        table.append((f"{hidden_repos} private repos without an entry", hidden_prs, "not named"))
    return picks, table


def phrase(entry):
    link = f'<a href="{html.escape(entry["href"])}">{html.escape(entry["name"])}</a>'
    return html.escape(entry["text"], quote=False).replace("'", "&rsquo;").replace("{name}", link)


def render(picks, cfg, today):
    parts = [phrase(cfg["repos"][r]) for r in picks]
    if not parts:
        return None
    if len(parts) == 1:
        body = parts[0]
    elif len(parts) == 2:
        body = f"{parts[0]}, and {parts[1]}"
    else:
        body = "; ".join(parts[:-1]) + f"; and {parts[-1]}"
    date = f"{today.day} {today:%B %Y}"
    return (f"{START}\n"
            f'        <p class="hero-focus" data-repos="{",".join(picks)}" data-as-of="{today.isoformat()}">'
            f"Lately I&rsquo;ve mostly worked on {body}. "
            f'<span class="focus-date">Updated {date}.</span></p>\n'
            f"        {END}")


def current(page):
    m = BLOCK.search(page)
    if not m:
        raise FocusError(f"no {START} block in index.html")
    meta = META.search(m.group(0))
    if not meta:
        return set(), None
    return set(filter(None, meta.group(1).split(","))), dt.date.fromisoformat(meta.group(2))


def due(old_set, old_date, new_set, today):
    if old_date is None:
        return True
    age = (today - old_date).days
    return (new_set != old_set and age >= CHANGE_DAYS) or age >= REFRESH_DAYS


def check_no_leak(text, counts, private, cfg):
    hidden = [r.split("/")[-1] for r in counts if private[r] and r not in cfg["repos"]]
    leaked = sorted(n for n in hidden if re.search(rf"\b{re.escape(n)}\b", text))
    if leaked:
        raise FocusError(f"refusing: private repo name(s) in output: {leaked}")


def pr_body(table, picks, line, today):
    rows = "\n".join(f"| {label} | {n} | {status} |" for label, n, status in table)
    missing = [label for label, _, status in table if status.startswith("needs")]
    text = re.sub(r"<[^>]+>", "", line.split("\n")[1]).strip()
    return "\n".join([
        f"Draft of the home page's focus line, from my merged pull requests between "
        f"{today - dt.timedelta(days=WINDOW_DAYS)} and {today}. Merging publishes it at the next deploy; "
        "edit the wording here first if it reads wrong, or close this to keep the current line.",
        "", "## Proposed line", "", html.unescape(text), "",
        "## Ranking (merged PRs)", "", "| Repo | PRs | |", "|---|---|---|", rows, "",
        *(["## Needs a line", "", "Add these to tools/focus.json to make them eligible:", "",
           *[f"- {m}" for m in missing], ""] if missing else []),
        "Opened by tools/gen-focus.py. It never merges."])


def build(root, today):
    cfg = json.loads((ROOT / "tools" / "focus.json").read_text())
    counts = merged_counts(today)
    private = {r: is_private(r) for r in counts}
    picks, table = rank(counts, private, cfg)
    line = render(picks, cfg, today)
    if line is None:
        raise FocusError("no repo qualified; leaving the line as it is")
    body = pr_body(table, picks, line, today)
    check_no_leak(line + body, counts, private, cfg)
    return picks, table, line, body


def write(page_path, line):
    page = page_path.read_text()
    current(page)  # raises if the markers are missing
    page_path.write_text(BLOCK.sub(lambda _: line, page, count=1))


def propose(today, force):
    page = (ROOT / "index.html").read_text()
    run(["git", "fetch", "-q", "origin"], cwd=ROOT)
    live = run(["git", "show", "origin/main:index.html"], cwd=ROOT)
    old_set, old_date = current(live)
    picks, table, line, body = build(ROOT, today)
    if not force and not due(old_set, old_date, set(picks), today):
        print(f"gen-focus: not due (named {sorted(old_set)} on {old_date}; now {picks})"); return 0
    wt = pathlib.Path(tempfile.mkdtemp(prefix="focus-"))
    run(["git", "worktree", "add", "-q", "-B", BRANCH, str(wt), "origin/main"], cwd=ROOT)
    try:
        write(wt / "index.html", line)
        if not run(["git", "status", "--porcelain", "index.html"], cwd=wt).strip():
            print("gen-focus: the line would not change"); return 0
        run(["git", "add", "index.html"], cwd=wt)
        run(["git", "commit", "-q", "-m", f"home: focus line from merged PRs ({today})"], cwd=wt)
        run(["git", "push", "-q", "--force", "-u", "origin", BRANCH], cwd=wt)
        open_pr = run(["gh", "pr", "list", "-R", SITE_REPO, "--head", BRANCH, "--state", "open",
                       "--json", "number", "-q", ".[0].number"]).strip()
        if open_pr:
            run(["gh", "pr", "edit", open_pr, "-R", SITE_REPO, "--body", body])
            print(f"gen-focus: updated PR #{open_pr}")
        else:
            out = run(["gh", "pr", "create", "-R", SITE_REPO, "--base", "main", "--head", BRANCH,
                       "--title", f"Home: focus line ({today})", "--body", body])
            print(f"gen-focus: opened {out.strip()}")
    finally:
        subprocess.run(["git", "worktree", "remove", "--force", str(wt)], cwd=ROOT, capture_output=True)
    return 0


def main(argv):
    today = dt.date.fromisoformat(argv[argv.index("--today") + 1]) if "--today" in argv else dt.date.today()
    root = pathlib.Path(argv[argv.index("--root") + 1]).resolve() if "--root" in argv else ROOT
    try:
        if "--propose" in argv:
            return propose(today, "--force" in argv)
        picks, table, line, body = build(root, today)
        if "--write" in argv:
            write(root / "index.html", line); print(f"gen-focus: wrote {picks}")
        else:
            print(line + "\n\n----- PR body -----\n" + body)
        return 0
    except FocusError as e:
        print(f"gen-focus: {e}", file=sys.stderr); return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
