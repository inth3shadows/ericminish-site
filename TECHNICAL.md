# Technical Reference: ericminish-site

## Architecture

A hand-written static site with no framework or browser JavaScript. Python
helpers generate the writing files and charts; the deploy job refreshes the
contribution strip before copying the static files to the server.

```
repo (git)
  └── copy ──▶ self-hosted container
                  └── Docker + Caddy ──▶ live document root
                        └── Cloudflare ──▶ ericminish.com
```

Every page is a complete HTML document that repeats the same header, nav, and
footer markup inline. The site has 28 HTML pages. A nav change requires an
edit across every page; `tools/check-pages.py` fails if one page's nav differs. Python helpers generate the writing index, Atom feed,
sitemap entries, reading times, charts and contribution strip before deployment;
visitors receive static HTML and CSS.

All styling lives in one stylesheet, `assets/site.css`, linked with a manual
cache-busting query string. Both typefaces are self-hosted from
`assets/fonts/` — there is no third-party request on page load. Pages carry the class vocabulary that stylesheet
defines (`shell`, `hero`, `section`, `panel`, `prose`, `project-card`,
`code-window`, `timeline`, `note`); adding a page means reusing those classes
rather than writing new CSS.

## File Descriptions

| Path | Purpose |
|---|---|
| `index.html` | Home. Positioning and a prose summary of current work. |
| `about/index.html` | Background and working style. |
| `portfolio/index.html` | Case-study links, live sites, and listed work. |
| `portfolio/terse/index.html` | Case study — lossless MCP tool-output compression proxy, 59% fewer tokens. |
| `portfolio/testgraph/index.html` | Case study — journey-level test selection over a static call graph. |
| `portfolio/runecho/index.html` | Case study — deterministic pre-write guard against agent symbol hallucination. |
| `portfolio/harness/index.html` | Case study — a one-man agent harness with a mechanical, no-LLM verdict. |
| `portfolio/modelbench/index.html` | Case study — personal LLM benchmark on real bug-fix commits, cost per solved task. |
| `portfolio/lodestone/index.html` | Case study — local retrieval engine, keyword search vs. embeddings at scale. |
| `portfolio/frostline/index.html` | Case study — spatial models over Michigan well records. |
| `portfolio/origin-sentinel/index.html` | Case study — origin-health detection and staged self-heal. |
| `portfolio/llm-gateway/index.html` | Case study — multi-provider model routing with budget tracking. |
| `homelab/index.html` | Node map and service inventory. |
| `status/index.html` | The "Now" page — current focus, dated. |
| `contact/index.html` | Email and outbound links. |
| `resume/index.html` | Resume page; links the content-addressed PDF below. |
| `resume/eric-minish-resume-<hash>.pdf` | Published by `tools/make-resume-pdf.py --from <pdf>` (reviewed PDF) or `--legacy` (frozen built-in PDF); filename hash changes with the bytes. |
| `tools/bump-cachebust.py` | Rewrites the `?v=` cache-bust query on every page for `site.css`, `mark.svg`, `favicon.svg` and `og.png`, each from its own hash. |
| `tools/make-resume-pdf.py` | Requires exactly one mode: `--from <pdf>` publishes a supplied PDF after checking its `%PDF-` signature; `--legacy` generates the frozen built-in résumé with unchanged bytes. Paths are anchored to the repo root. Writes the new content-addressed PDF, rewrites its link in `resume/index.html`, then deletes stale résumé PDFs. A missing link fails without deleting files. |
| `tools/gen-gitstrip.py` | Rewrites the home page's commit strip between its `auto:` markers from `gh api graphql`. Bars count public repos; private work shows only as one total. Refuses to write if a private repo name would appear. |
| `tools/gen-now.py` | `--write` fills each Now-page card's `auto:start now-KEY` block: last change date, my pull requests merged in the last 30 days (codegraph counts upstream only), and a link to them for public repos. Run by the deploy; on an API error the committed facts ship. `--check`: staleness check for the Now page. Each card has `data-card` and `data-as-of`; `CARDS` in the script maps cards to GitHub repos. Warns on age (45 days, day job 90), more than 10 PRs merged since a card's date, 60 days without activity, or a repo with 8+ merged PRs in 30 days and no card, or a public non-fork repo with 8+ merged PRs in 30 days that no page under `portfolio/` names (`PORTFOLIO_MIN`, `IGNORE_PORTFOLIO`). `--issue` keeps one issue, "Now page needs an update", in step; it never shows private repo names without a card or private PR titles. Warn-only; API errors skip. After the Now-page check, `--check` also compares each sourced value in `tools/facts.json` with GitHub and prints the drift and any skipped facts; with `--issue` it keeps a separate issue, "Site facts differ from GitHub" (created or updated on drift, closed when all match, untouched when the check could not finish and found no drift). That part stops at its first failed lookup, and a failure in it never affects the card check, its issue or `--strict`. Tests: `python3 -m unittest tools/test_gen_now.py`. |
| `tools/draft-now.py` | Monthly (timer in `tools/systemd/`): for each card `gen-now.py --check` flags as old or busy, gathers my merged PRs since the card's date and the README Status section, asks a model for a new "recent changes" paragraph that cites a source per sentence, then checks it without trusting the model (sources exist, every number is in a cited source, length, copy lint, no host/credential-like text, a second model call confirms each sentence). Passing drafts go into one PR from a fresh worktree; failures are listed as needing a hand edit. Never merges. Private repos' PR titles never appear in the PR body. `--dry-run` prints only. Tests: `python3 -m unittest tools/test_draft_now.py`. |
| `tools/check-facts.py` | Consistency check for figures repeated across pages. `tools/facts.json` lists each fact (`id`, `value`, `note`) and the pages that state it, each with a regex with one capture group around the number as written there. Every pattern must match exactly once and equal `value` (commas and `%` ignored, "four" read as 4); otherwise `file: fact-id says X, facts.json says Y`, exit 1. Values are maintained by hand: it catches a page left behind, not a wrong figure. A fact may also have `derived` (`{"sum": [ids]}` or `{"diff": [a, b]}`): its value must equal that result over the stated values of the facts it names, compared as decimals; an unknown id, a null or malformed `derived`, or one naming its own fact is a finding. A fact may have `source` (`{"github_search": "<query>"}`); any other shape, or a non-integer value on a sourced fact, is a finding, as is an entry without `id` or `value`. `--live` compares each sourced value with GitHub's search count and prints the drift; it needs `gh`, never runs in CI, and any failure prints `facts-live: skipped (...)` and exits 0. `--list` prints the facts. Run by CI and by the deploy right after `gen-writing.py --check`, so a mismatch blocks the deploy. Tests: `python3 -m unittest tools/test_check_facts.py`. |
| `tools/check-pages.py` | Tag balance on every page, the nav identical everywhere (ignoring `aria-current` and whitespace), and no inline JavaScript: an inline `<script>` other than a JSON data block, or an `on*=` attribute, is a finding because the Content-Security-Policy would block it. Exit 1 on any finding. Run by CI. |
| `tools/gen-lastmod.py` | Run by the deploy on the exported tree: adds `<lastmod>` to each sitemap entry from the last commit that changed its page. The committed `sitemap.xml` stays undated, so CI's shallow checkout needs no history. Tests: `python3 -m unittest tools/test_gen_lastmod.py`. |
| `portfolio/frostline/map.js` | The site's only JavaScript: draws the Frostline depth and yield maps from the page's `#grid` JSON block. Kept in a file so the CSP can refuse inline scripts. |
| `tools/check-live.py` | Reads `/build.txt` from the public site (three tries, 30 s apart) and reports when it is missing, malformed, or older than 26 hours. The deploy writes `build.txt` only after its own post-copy check passes, so a deploy that failed that check is reported too. `--send CMD` mails one alert a day through CMD (the workstation's Brevo sender); a failed send records nothing so the next check retries. Skips while the deploy runs and for 30 minutes after boot. Timer: `tools/systemd/ericminish-live-check.*` (10:00 and 14:00). Tests: `python3 -m unittest tools/test_check_live.py`. |
| `.github/workflows/check.yml` | CI on every pull request and push to main: `gen-writing.py --check`, `lint-copy.py`, `check-pages.py`, `check-facts.py`, unit tests. No secrets; the GitHub-API checks stay in the deploy. |
| `tools/regen-deploy.sh` | Daily job (systemd user timer on the workstation, where `gh` is logged in): exports `origin/main`, runs the generator, copies the site into the live root, checks `/` is 200 and dated today, and only then writes `build.txt` naming the deployed commit and time. Host details come from a private environment file. `DRY_RUN=1` shows the diff only. |
| `assets/site.css` | The entire stylesheet, including the two `@font-face` declarations. |
| `assets/fonts/newsreader.woff2` | Newsreader, variable. Used for prose — anything argued. |
| `assets/fonts/azeret-mono.woff2` | Azeret Mono, variable. Used for data and labels — anything measured. |
| `assets/mark.svg`, `assets/favicon.svg` | Brand mark and favicon. |

## API Integrations

None. The site makes no outbound requests at runtime and has no backend, no
forms, and no analytics. The web server sends a Content-Security-Policy that allows scripts, styles, fonts and images only from the site itself (inline `style=` attributes are allowed), plus HSTS, `nosniff`, a referrer policy and a permissions policy; the Caddyfile is on the host, not in this repo. Contact happens through a `mailto:` link.

## Configuration

The served pages have no runtime environment variables or config files.
Deployment settings are supplied privately to the workstation job. Two values
that affect the served pages are inline in the HTML:

- **Asset cache-bust** — the `?v=` query on the links to `assets/site.css`,
  `mark.svg`, `favicon.svg` and `og.png`, each derived from that file's own
  hash. Run `python tools/bump-cachebust.py` after changing any of them and
  before deploying.
- **Contact address** — `hi@ericminish.com`, repeated in every page footer and
  closing line.

Typography follows one rule: **Newsreader argues, Azeret Mono measures**, and
the two are never mixed inside a sentence.

## Deployment

Per `README.md`:

Host details and the full runbook live in the private homelab knowledge base
(`host-ericminish.com`).

1. Back up the current live tree.
2. Copy this repo's site contents *into* the live document root. Never swap
   the directory: Caddy's bind mount follows the inode, and a swap 404s every path.
3. Verify inside the container at `http://127.0.0.1:8080`.
4. Verify publicly at `ericminish.com`.

Rollback is restoring the backup taken in step 1 — there is no build artifact
to revert, only files.

## Maintenance Commands

Before a deploy, check generated writing files and internal links, lint the copy,
and check the Now page:

```bash
python3 tools/gen-writing.py --check
python3 tools/lint-copy.py
python3 tools/check-facts.py
python3 tools/gen-now.py --check
python3 -m unittest tools/test_gen_now.py
python3 -m unittest tools/test_check_facts.py
python3 -m unittest tools/test_draft_now.py
```

Also check tag balance and nav consistency across every page:

```bash
python3 tools/check-pages.py
```

CI (`.github/workflows/check.yml`) runs all of these except `gen-now.py --check`,
which needs the GitHub API, on every pull request.

## Known Limitations

- **The resume PDF is content-addressed.** `tools/make-resume-pdf.py` names it
  `eric-minish-resume-<hash>.pdf`, writes it before rewriting the link, then
  deletes stale PDFs. Use `--from <pdf>` for the reviewed résumé or `--legacy`
  for the frozen built-in generator; no mode is an error. The visitor still
  saves it as `Eric-Minish-Resume.pdf` via the
  `download` attribute. Cloudflare served a stale copy once before this.
- **The cache-bust is derived, not typed.** `tools/bump-cachebust.py` hashes
  `assets/site.css`, `mark.svg`, `favicon.svg` and `og.png` and rewrites each
  one's `?v=` query on every page. It must be run before a deploy — nothing
  runs it automatically. Shipping a stylesheet change behind a stale query
  served three rounds of CSS work to nobody, and on 2026-12-05 Cloudflare kept
  serving the old header mark for up to four hours because it had no query.
- **Header, nav, and footer are duplicated in every file.** A nav change is a
  mechanical edit across all pages. `tools/check-pages.py` (CI) fails when
  one page's nav differs from the rest; footers vary by page on purpose and
  are not checked.
- **Dated pages rot silently.** `homelab/` and `status/` both state a
  last-updated month in their own copy. Nothing checks whether that date is
  still honest — it went three months stale before anyone noticed.
- **The homelab node table is hand-maintained**, not live data. The page
  shows the date the states were last checked, which has to be changed by
  hand with them. Uptime Kuma holds the real state; nothing pipes it
  here yet (it has no status page and its metrics need a login; see #35).
- **Contribution updates depend on the workstation.** A daily systemd user
  timer runs `tools/regen-deploy.sh` there. It fetches `origin/main`, regenerates
  the strip, checks writing freshness and internal links, and copies the site
  into the existing live root. If the workstation or job is unavailable,
  updates wait. The job checks the public home page's status and capture date;
  it does not verify every deployed file. Host settings remain private.
  `tools/check-live.py` emails once a day when `/build.txt` is more than 26
  hours old. It runs on the same workstation, so if the workstation is off
  nothing alerts.

## Related Documentation

- [README](README.md) — what this is and how it's structured
- [Usage Guide](USAGE.md) — updating and publishing the site

<!-- docvet:anchors
newsreader.woff2 -> assets/site.css
azeret-mono.woff2 -> assets/site.css
sha256 -> tools/bump-cachebust.py
hi@ericminish.com -> contact/index.html
uv tool install terse-mcp -> portfolio/terse/index.html
-->
