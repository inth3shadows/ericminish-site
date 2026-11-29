# Technical Reference: ericminish-site

## Architecture

A hand-written static site with no framework. Browser JavaScript is limited to
two places, the Frostline map and the game under `games/`, both as plain
same-origin files with no build step. Python
helpers generate the writing files and charts; the deploy job refreshes the
contribution strip before copying the static files to the server.

```
repo (git)
  └── copy ──▶ self-hosted container
                  └── Docker + Caddy ──▶ live document root
                        └── Cloudflare ──▶ ericminish.com
```

Every page is a complete HTML document that repeats the same header, nav, and
footer markup inline. The site has 30 HTML pages, three of them the game's. A nav change requires an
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
| `tools/bump-cachebust.py` | Rewrites the `?v=` cache-bust query on every page from `assets/site.css`'s hash. |
| `tools/make-resume-pdf.py` | Requires exactly one mode: `--from <pdf>` publishes a supplied PDF after checking its `%PDF-` signature; `--legacy` generates the frozen built-in résumé with unchanged bytes. Paths are anchored to the repo root. Writes the new content-addressed PDF, rewrites its link in `resume/index.html`, then deletes stale résumé PDFs. A missing link fails without deleting files. |
| `tools/gen-gitstrip.py` | Rewrites the home page's commit strip between its `auto:` markers from `gh api graphql`. Bars count public repos; private work shows only as one total. Refuses to write if a private repo name would appear. |
| `tools/gen-now.py` | `--write` fills each Now-page card's `auto:start now-KEY` block: last change date, my pull requests merged in the last 30 days (codegraph counts upstream only), and a link to them for public repos. Run by the deploy; on an API error the committed facts ship. `--check`: staleness check for the Now page. Each card has `data-card` and `data-as-of`; `CARDS` in the script maps cards to GitHub repos. Warns on age (45 days, day job 90), more than 10 PRs merged since a card's date, 60 days without activity, or a repo with 8+ merged PRs in 30 days and no card, or a public non-fork repo with 8+ merged PRs in 30 days that no page under `portfolio/` names (`PORTFOLIO_MIN`, `IGNORE_PORTFOLIO`). `--issue` keeps one issue, "Now page needs an update", in step; it never shows private repo names without a card or private PR titles. Warn-only; API errors skip. Tests: `python3 -m unittest tools/test_gen_now.py`. |
| `tools/draft-now.py` | Monthly (timer in `tools/systemd/`): for each card `gen-now.py --check` flags as old or busy, gathers my merged PRs since the card's date and the README Status section, asks a model for a new "recent changes" paragraph that cites a source per sentence, then checks it without trusting the model (sources exist, every number is in a cited source, length, copy lint, no host/credential-like text, a second model call confirms each sentence). Passing drafts go into one PR from a fresh worktree; failures are listed as needing a hand edit. Never merges. Private repos' PR titles never appear in the PR body. `--dry-run` prints only. Tests: `python3 -m unittest tools/test_draft_now.py`. |
| `tools/check-facts.py` | Consistency check for figures repeated across pages. `tools/facts.json` lists each fact (`id`, `value`, `note`) and the pages that state it, each with a regex with one capture group around the number as written there. Every pattern must match exactly once and equal `value` (commas and `%` ignored, "four" read as 4); otherwise `file: fact-id says X, facts.json says Y`, exit 1. Values are maintained by hand: it catches a page left behind, not a wrong figure. `--list` prints the facts. Run by CI and by the deploy right after `gen-writing.py --check`, so a mismatch blocks the deploy. Tests: `python3 -m unittest tools/test_check_facts.py`. |
| `tools/check-pages.py` | Tag balance on every page, the nav identical everywhere (ignoring `aria-current` and whitespace), and no inline JavaScript: an inline `<script>` other than a JSON data block, or an `on*=` attribute, is a finding because the Content-Security-Policy would block it. Exit 1 on any finding. Run by CI. |
| `tools/gen-lastmod.py` | Run by the deploy on the exported tree: adds `<lastmod>` to each sitemap entry from the last commit that changed its page. The committed `sitemap.xml` stays undated, so CI's shallow checkout needs no history. Tests: `python3 -m unittest tools/test_gen_lastmod.py`. |
| `portfolio/frostline/map.js` | The site's JavaScript outside the game: draws the Frostline depth and yield maps from the page's `#grid` JSON block. Kept in a file so the CSP can refuse inline scripts. |
| `tools/check-live.py` | Reads `/build.txt` from the public site (three tries, 30 s apart) and reports when it is missing, malformed, or older than 26 hours. The deploy writes `build.txt` only after its own post-copy check passes, so a deploy that failed that check is reported too. `--send CMD` mails one alert a day through CMD (the workstation's Brevo sender); a failed send records nothing so the next check retries. Skips while the deploy runs and for 30 minutes after boot. Timer: `tools/systemd/ericminish-live-check.*` (10:00 and 14:00). Tests: `python3 -m unittest tools/test_check_live.py`. |
| `.github/workflows/check.yml` | CI on every pull request and push to main: `gen-writing.py --check`, `lint-copy.py`, `check-pages.py`, `check-facts.py`, the Python unit tests, and the game's tests (`node --test games/*/test/*.test.mjs`, on the Node the runner image ships). No secrets; the GitHub-API checks stay in the deploy. |
| `games/` | Browser games; see [The game](#the-game-games). |
| `tools/gen-game-art.py`, `tools/game-art-prompts.json` | Generates the game's scene paintings through OpenRouter (`OPENROUTER_API_KEY` from the environment), with a spending cap (`ART_BUDGET`, default $3.50, checked before every call) and a cost log of every billed response, with or without an image. A reply lost after the request went out (cut off, unreadable or timed out) is logged at `ART_CALL_ESTIMATE` (default $0.14), marked `cost_unknown`, and stops the run. `EXTRA_<nn>` adds a note to scene `nn`'s prompt for a retry. Run by hand; the deploy never calls it. Tests: `python3 -m unittest tools/test_gen_game_art.py`. |
| `tools/regen-deploy.sh` | Daily job (systemd user timer on the workstation, where `gh` is logged in): exports `origin/main`, runs the generator, copies the site into the live root, checks `/` is 200 and dated today, and only then writes `build.txt` naming the deployed commit and time. Host details come from a private environment file. `DRY_RUN=1` shows the diff only. |
| `assets/site.css` | The entire stylesheet, including the two `@font-face` declarations. |
| `assets/fonts/newsreader.woff2` | Newsreader, variable. Used for prose — anything argued. |
| `assets/fonts/azeret-mono.woff2` | Azeret Mono, variable. Used for data and labels — anything measured. |
| `assets/mark.svg`, `assets/favicon.svg` | Brand mark and favicon. |

## The game (`games/`)

*Michigan Fever, 1836* is a trail game at `/games/michigan-fever/`. It is
not linked from the site nav (the nav is unchanged) and the page carries
`noindex`. The pages are `index.html` (the game), `sources/` and `credits/`.

```
games/
  package.json            marks the .js files as ES modules for Node; no dependencies
  engine/                 route-agnostic rules: rng, clock, state, event deck, save, step()
  engine/test/            node --test unit tests
  michigan-fever/
    route.js mechanics/   this route's rules (purse, travel and pace, health and fatigue, land office, letters, home ties and the post, the paths)
    data/                 numbers.json (every number, tagged src or invented), events.json, text.json, backgrounds.json
    art/                  13 webp scene paintings at 1920 and 960 wide, and manifest.json
    ui/                   the browser side: scene, light and weather, synthesised sound, HUD, actions, drive on
    ui/fonts/             IM FELL English (SIL Open Font License 1.1, licence file beside it)
    game.css              the game's stylesheet; assets/site.css is not touched
    test/                 route tests, drive-on tests, the path tests and the tier simulation
    API.md                the engine interface the UI is built on
```

- **No build step, CSP-safe.** Every page loads one `<script type="module">`
  from the site's own files; modules import each other by relative path. There
  is no inline script, no `on*=` attribute, no `eval`, and no request to
  another host. Fonts are self-hosted. The game page passes the site's
  Content-Security-Policy as served.
- **Engine and UI are split.** The engine has no DOM and never reads the clock,
  so the same seed and choices give the same game in Node and in the browser.
  The UI only renders the engine's beats and sends back the player's choice.
  "Drive on" (`ui/driveon.js`) repeats the one-day travel action and stops at
  the first thing that needs the player; its tests check it against pressing
  the action day by day.
- **Depth systems (P2 Phase A).** The family's own wagon travels at a pace
  (steady, hard, grueling) sent as a parameter of the travel action; it pays
  only on good road. Each person and the team carry fatigue, which raises the
  odds of illness, quarrels, injuries and a lame or lost ox from the first
  point (a continuous curve, steep past 40), slows a worn team on every road
  (never below half its fresh pace, and never past the swamp road's or the
  forest track's own pace), and falls with rest, a roof and a kept Sabbath. A
  team that goes short an ox can buy a fresh yoke at the end of every leg it
  drives that has road after it (not at the claim). A day that crosses into a
  new segment runs the rest of the day at that segment's own pace, and pays
  the swamp road's tolls on the miles it spends there; the split never runs a
  negative piece or more than one day's travel. Miles an event gains stop at
  the next place, and miles it loses go back no further than the last place
  passed, so the leg's and the segment's miles move together. The engine has a `schedule` effect: a choice can queue a later
  consequence (after some days, or on reaching a place), kept in
  `state.queue`. At most one queued consequence fires in a step and one random
  event a day; every consequence waiting for a town fires while the family is
  there, one a step (leaving meets the next one first), and troubles of a sold
  or replaced team or wagon are dropped. Each family draws two or three ties at home (a
  parent's keep, a note of hand, a mortgage, a sweetheart, a store account, a
  subscription; every size invented). Letters from home wait at the post
  offices at postage by the 1825 distance bands (kept exact; the counter drops
  an odd half cent), and money goes home in notes cut in halves; it settles a
  tie only if it reaches home by the tie's date (halves a mail later than whole
  notes). Money sent by mail shows as sent until a letter says whether it came.
  A save with a malformed queue (including an `unless` that fails the deck's
  condition check), ties, letters or fatigue is refused as damaged.
- **Paths and tiers (P2 Phase B).** Halfway the family can change course,
  one way, each through a confirm: winter in Detroit for wages (land in coin
  in the spring of 1837), the Chicago lot boom, settling in Ohio at the Lima
  land office, turning back for home, or joining kin settled west (by a letter
  at a post office). Each path is one to three compact legs on the shared
  mechanics (`mechanics/paths.js`), with its own ending and a sourced
  epilogue; new places reuse the paintings through `SCENE_FALLBACK` in
  `route.js`. Every ending reports a tier (0 failed, 1 arrived, 2 full win),
  shown on the ending screen in words; each path has its own "lost" and
  "stranded" endings. Dated news (the Detroit suspension, 16 May 1837) stops
  any multi-day advance on its day (a winter week, grief days, a wagon
  repair). Chicago money is Illinois paper, which falls with the Illinois
  banks (29 May 1837), not Detroit's.
- **Pick land from the notes (Phase C1) and citations housekeeping (C0).**
  Arriving at the Bronson or Lima land office populates the surveyor's book with
  open tracts whose count and prime share shrink with the date; close-in
  unentered tracts are more often wet or marsh. Each tract carries hidden
  ground truth (`landType`, `soilRate`, `water`, `swampShare`, `seasonalMarsh`,
  `timber`, `yellowOpenings`) and deterministic 1825–26 field notes generated
  by `mechanics/survey.js` (labelled fiction, Mullett or Sibley style), while
  real 1825–26 Mullett and Sibley quotes appear only in history notes. Players
  can enter from notes alone, walk out (`walk:<id>`, costing days with rival
  risk), hire a looker (`hire-looker`, fee invented per r4 §11), buy a standing
  speculator offer (`buy-spec`), or exchange a bad claim for $5 (Vorce 1834,
  Durant p. 420) plus 3 days (`exchange`). Swamp share raises ague risk at the
  claim, timber/swamp shape cabin `buildRate`, and land type/soil rate shape
  the settled epilogue. `ui/notebook.js` renders a keyboard-navigable
  (`[`, `]`, arrows) and mobile-safe Surveyor's Notebook at the land office.
  PC18 p. 372 prices and notes are attributed to James H. Lawrence.
- **Raise the cabin (Phase C2).** Wherever the game builds shelter (`phase ===
  "claim"` on the main route, Ohio path, and Chicago prairie farm),
  `mechanics/cabin.js` tracks structured cabin state (`state.land.cabin`) while
  keeping `state.land.shelter` synchronized (`0..100`): first shelter (wagon,
  1-day pole shanty, or sharing a neighbour's house with crowding illness risk),
  log cutting scaled by land type and solo penalty, inviting neighbours for a
  raising bee (whiskey vs coffee and doughnuts, storm stranding) or hiring $1/day
  hands and $3 raising hands, 10 wall courses, three roof types (bark, oak shakes
  with weight poles, shingles with 15¢/lb nails and frost slowdown), wet clay
  chinking blocked after the seeded `freezeDate`, and finishing (puncheon floor,
  plank door, oiled paper or glass window, stick-and-clay chimney). Moving in
  unfinished or reaching `winterDate` with walls and roof up counts as `settled`
  (Tier 2 shelter), while gaps and bark roofs raise winter illness/fatality risk
  and shape the epilogue. `ui/cabin.js` renders a CSP-safe code-drawn inline SVG
  cabin and status strip, and `ui/actions.js` groups claim work cleanly. The
  route stays at version 4 (validating `state.land.cabin` and `freezeDate` on
  load; v1–v3 saves refused cleanly). The interface is in
  `games/michigan-fever/API.md`.
- **Tests.** `node --test games/*/test/*.test.mjs` runs the engine units, the
  route rules, the drive-on checks, the depth systems (`test/depth.test.mjs`),
  the paths (`test/paths.test.mjs`), the Phase C0/C1 land-notes suite and
  1,500-seed reading gap (`test/land-notes.test.mjs`: careful note-reading beats
  nearest-tract pick by at least 8 percentage points on tier 2), the Phase C2
  cabin-building suite and 1,500-seed planning gap (`test/cabin-build.test.mjs`:
  careful cabin planning beats careless building by at least 8 percentage points
  on tier 2), the review
  regressions (`test/regressions.test.mjs`, `test/review-pb.test.mjs`,
  `test/review-pc.test.mjs`), the pace trade-off
  (`test/pace-*.test.mjs`: pushing grueling while under 40 or 45 fatigue must
  not beat a steady pace, and grueling everywhere must lose clearly), and the
  tier simulation (`test/tiers-main.test.mjs`, `test/tiers-paths.test.mjs`),
  which prints the tier table per strategy and holds the bands: careful play
  on the main route a full win in 35-45 percent of 1,500 games and arriving in
  at least 90; careless play a full win in at most 5 and arriving in at most
  75; random play about 0; each path's careful player a full win in 15-50
  percent of the games that took the path, and the Chicago lot held into 1837
  never. It also prints two careless variants (the deck passage, a steady
  pace), not asserted: careless play fails to arrive mainly through the swamp
  crawl, so its "at most 75 percent" band is fragile. CI runs it.
- **Saving.** One autosave in `localStorage`, wrapped so private mode or blocked
  storage only loses the save.
- **Pictures.** The scene paintings are AI-generated (Gemini 3 Pro Image, via
  `tools/gen-game-art.py`) in the style of 1830s American landscape painting.
  Each scene carries a small "AI-generated illustration" label and the Credits
  page says so. `art/manifest.json` records each image's prompt, the number of
  attempts and a review note.
- **History.** Each event has a note with its source. The Sources page is built
  in the browser from the data files, so it lists what the game uses now.

## API Integrations

None. The site makes no outbound requests at runtime (the game included) and has no backend, no
forms, and no analytics. The web server sends a Content-Security-Policy that allows scripts, styles, fonts and images only from the site itself (inline `style=` attributes are allowed), plus HSTS, `nosniff`, a referrer policy and a permissions policy; the Caddyfile is on the host, not in this repo. Contact happens through a `mailto:` link.

## Configuration

The served pages have no runtime environment variables or config files.
Deployment settings are supplied privately to the workstation job. Two values
that affect the served pages are inline in the HTML:

- **Stylesheet cache-bust** — the `?v=` query on the `assets/site.css` link,
  derived from the stylesheet's own hash. Run `python tools/bump-cachebust.py`
  after any CSS change and before deploying.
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
  `assets/site.css` and rewrites the `?v=` query on every page. It must be run
  before a deploy — nothing runs it automatically, and shipping a stylesheet
  change behind a stale query served three rounds of CSS work to nobody.
- **Header, nav, and footer are duplicated in every file.** A nav change is a
  mechanical edit across all pages. `tools/check-pages.py` (CI) fails when
  one page's nav differs from the rest; footers vary by page on purpose and
  are not checked.
- **Dated pages rot silently.** `homelab/` and `status/` both state a
  last-updated month in their own copy. Nothing checks whether that date is
  still honest — it went three months stale before anyone noticed.
- **The homelab node table is hand-maintained**, not live data. It says so on
  the page and shows the date the states were last checked, which has to be
  changed by hand with them. Uptime Kuma holds the real state; nothing pipes it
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
