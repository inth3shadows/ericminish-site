#!/usr/bin/env python3
"""Check that a figure repeated on several pages says the same thing everywhere.

Why: the codegraph case study moved from 111 to 131 issues filed, and the home
page, the portfolio index, the resume page and the resume PDF source all kept
saying 111. Each page is hand-written, so nothing tied the copies together.

tools/facts.json lists each repeated figure as {id, value, note, occurrences},
where an occurrence is a page and a regular expression with ONE capture group
around the number as written there (for example "Of ([\\d,]+) issues filed").
For every occurrence the pattern must match exactly once in the file, and the
captured number (commas and a trailing % dropped, number words such as "four"
read as digits) must equal the fact's value. A mismatch prints
`file: fact-id says X, facts.json says Y`; a pattern that matches nothing, or
more than once, is also a finding. Exit 1 on any finding.

Values are maintained by hand. This checks consistency between pages; it does
not know the true figure. When a figure changes, change facts.json and every
page it lists in the same commit. A figure that only looks alike on two pages
(a different quantity) does not belong here.

A fact may also carry `derived`: {"sum": [id, ...]} or {"diff": [id_a, id_b]} (a minus b).
Its value must equal the result computed from the stated values of the facts it names
(not recursively), compared as decimals. An unknown id, a malformed or null `derived`, a `derived` that
names its own fact, or a different result is a finding.
This catches a partial refresh, e.g. "filed" updated and "open" left behind. Offline.

A fact may carry `source`: {"github_search": "<query>"}; any other shape is a finding offline. Its live value is the search
total_count. `--live` compares each sourced fact with GitHub and prints the drift. It is
local only (needs `gh`, never run in CI) and warn-only: any failure, including an unreadable facts.json, prints
"facts-live: skipped (...)" and exits 0.

Offline, a fact with `source` must have an integer value, and an entry without `id` or `value` is a finding.
live_drift(..., stop_on_error=True) (used by gen-now.py) stops at the first failed lookup and marks the
rest failed; the CLI keeps going past a failure.

Usage: python3 tools/check-facts.py [--root DIR] [--list] [--live]
"""
import decimal, json, pathlib, re, subprocess, sys

WORDS = {w: str(i) for i, w in enumerate(
    "zero one two three four five six seven eight nine ten eleven twelve".split())}


def normalize(text):
    """'2,568' -> '2568', '59%' -> '59', 'four' -> '4', '38.8' -> '38.8'."""
    t = text.strip().lower().replace(",", "").rstrip("%")
    return WORDS.get(t, t)


def check_derived(facts):
    """Findings for facts whose `derived` relation does not hold over the stated values."""
    findings, by_id = [], {f["id"]: f for f in facts}
    for fact in facts:
        if "derived" not in fact:
            continue
        d = fact["derived"]
        where = f"facts.json: {fact['id']}"
        op = next(iter(d)) if isinstance(d, dict) and len(d) == 1 else None
        ids = d.get(op) if op else None
        if (op not in ("sum", "diff") or not isinstance(ids, list) or not ids
                or not all(isinstance(i, str) for i in ids) or (op == "diff" and len(ids) != 2)):
            findings.append(f"{where}: malformed derived {d!r} (want {{\"sum\": [ids]}} or {{\"diff\": [a, b]}})")
            continue
        if fact["id"] in ids:
            findings.append(f"{where}: derived names itself")
            continue
        unknown = [i for i in ids if i not in by_id]
        if unknown:
            findings.append(f"{where}: derived names unknown fact {unknown[0]!r}")
            continue
        try:
            nums = [decimal.Decimal(normalize(str(by_id[i]["value"]))) for i in ids]
            have = decimal.Decimal(normalize(str(fact["value"])))
            if not all(n.is_finite() and abs(n.adjusted()) <= 1000 for n in nums + [have]):
                raise ValueError("not finite or absurdly large")
            got = sum(nums) if op == "sum" else nums[0] - nums[1]
            shown = format(got.normalize(), "f")
        except (ValueError, ArithmeticError):
            findings.append(f"{where}: derived needs numeric values")
            continue
        if got != have:
            sym = " + " if op == "sum" else " - "
            findings.append(f"{where} is {fact['value']}, {sym.join(ids)} = {shown}")
    return findings


def check_source(facts):
    """Findings for a `source` that is not {"github_search": "<non-empty string>"} (so a typo is caught offline)."""
    out = []
    for fact in facts:
        if "source" not in fact:
            continue
        src = fact["source"]
        if not (isinstance(src, dict) and list(src) == ["github_search"]
                and isinstance(src["github_search"], str) and src["github_search"].strip()):
            out.append(f"facts.json: {fact['id']}: malformed source {src!r} (want {{\"github_search\": \"<query>\"}})")
    return out


def check_entries(facts):
    """(usable facts, findings): an entry that is not an object, or lacks `id` or `value`, is a finding
    (not a KeyError) and is left out of every other check."""
    good, findings = [], []
    for n, fact in enumerate(facts):
        if not isinstance(fact, dict):
            findings.append(f"facts.json: entry {n} is not an object")
            continue
        missing = [k for k in ("id", "value") if k not in fact]
        if missing:
            findings.append(f"facts.json: entry {n} ({fact.get('id', 'no id')}) missing {' and '.join(missing)}")
            continue
        good.append(fact)
    return good, findings


def check_integer_sources(facts):
    """A fact with a `source` is compared with a count, so its value must be an integer
    (digits only once commas are dropped; a number word such as "four" is read as a digit)."""
    out = []
    for fact in facts:
        if "source" in fact and not re.fullmatch(r"\d+", normalize(str(fact["value"]))):
            out.append(f"facts.json: {fact['id']}: sourced value {fact['value']!r} must be an integer")
    return out


def check(facts, root):
    """Return a list of finding strings; empty means every occurrence agrees and derived facts add up."""
    facts, findings = check_entries(facts)
    findings += check_derived(facts) + check_source(facts) + check_integer_sources(facts)
    for fact in facts:
        want = normalize(str(fact["value"]))
        for occ in fact["occurrences"]:
            path = root / occ["file"]
            where = f"{occ['file']}: {fact['id']}"
            try:
                text = path.read_text()
            except OSError as e:
                findings.append(f"{where}: cannot read file ({e.strerror})")
                continue
            hits = re.findall(occ["pattern"], text)
            if len(hits) != 1:
                findings.append(f"{where}: pattern {occ['pattern']!r} matched {len(hits)} times, need exactly 1")
                continue
            got = normalize(hits[0] if isinstance(hits[0], str) else "?")
            if got != want:
                findings.append(f"{where} says {hits[0].strip()}, facts.json says {fact['value']}")
    return findings


def gh_count(query):
    """Live total_count of a GitHub issue/PR search. Raises RuntimeError on any gh failure."""
    try:
        r = subprocess.run(["gh", "api", "-X", "GET", "search/issues", "-f", f"q={query}", "-f", "per_page=1",
                            "--jq", "[.total_count, .incomplete_results] | @tsv"], capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.TimeoutExpired) as e:
        raise RuntimeError(f"gh: {type(e).__name__}") from e
    if r.returncode != 0:
        raise RuntimeError((r.stderr.strip().splitlines() or ["gh failed"])[0][:100])
    try:
        total, incomplete = r.stdout.strip().split("\t")
        total = int(total)
    except ValueError:
        raise RuntimeError("gh: unexpected output")
    if incomplete != "false":
        raise RuntimeError("gh: incomplete search results")
    return total


def live_drift(facts, count, stop_on_error=False):
    """(drift_lines, failed): a line per sourced fact whose value differs from count(query), and
    {fact id: error text} for facts whose count raised. One failure does not lose the others' drift.

    stop_on_error: stop at the first failed lookup and mark every remaining sourced fact as failed with
    the same error (a lasting rate limit then costs one wait, not one per fact)."""
    out, failed = [], {}
    sourced = [f for f in facts if f.get("source")]
    for n, fact in enumerate(sourced):
        fid = fact.get("id", "?")
        try:
            query = fact["source"]["github_search"]
            want = int(normalize(str(fact["value"])))
        except Exception as e:  # a malformed entry: its own failure, never a reason to stop the others
            failed[fid] = str(e)[:120] or type(e).__name__
            continue
        try:
            live = count(query)
        except Exception as e:
            err = str(e)[:120] or type(e).__name__
            failed[fid] = err
            if stop_on_error:
                for rest in sourced[n + 1:]:
                    failed[rest.get("id", "?")] = err
                break
            continue
        if live != want:
            out.append(f"{fact['id']}: facts.json says {fact['value']}, GitHub says {live} (update facts.json and its pages)")
    return out, failed


def main(argv):
    here = pathlib.Path(__file__).resolve().parent
    root = pathlib.Path(argv[argv.index("--root") + 1]).resolve() if "--root" in argv else here.parent
    if "--live" in argv:
        try:  # warn-only: nothing about the live check may fail a run
            facts = json.loads((root / "tools" / "facts.json").read_text())
            findings = check(facts, root)  # the offline check first (R13)
            for line in findings:
                print(line)
            print(f"facts: {len(facts)} checked, {len(findings)} finding(s)")
            drift, failed = live_drift(facts, gh_count)
        except Exception as e:
            print(f"facts-live: skipped ({str(e)[:120] or type(e).__name__})")
            return 0
        for line in drift:
            print(line)
        if failed:
            print(f"facts-live: skipped for {', '.join(failed)} ({next(iter(failed.values()))})")
        print(f"facts-live: {sum(1 for f in facts if f.get('source'))} checked, {len(drift)} differ")
        return 0
    facts = json.loads((root / "tools" / "facts.json").read_text())
    if "--list" in argv:
        for f in facts:
            print(f"{f['id']} = {f['value']}  ({len(f['occurrences'])} places) {f.get('note', '')}")
        return 0
    findings = check(facts, root)
    for line in findings:
        print(line)
    print(f"facts: {len(facts)} checked, {len(findings)} finding(s)")
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
