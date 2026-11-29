# Michigan Fever: engine and route API for the UI

The game logic is finished and tested (`node --test games/*/test/*.test.mjs`). The UI renders what it is given
and sends back the player's choice. It does not compute rules, money, dates or outcomes itself.

Everything below is plain ES modules with no DOM and no build step. All paths are site-absolute.

## Modules

```js
import { loadRoute, SCENES } from "/games/michigan-fever/route.js";
import { newGame, step, availableActions, view } from "/games/engine/engine.js";
import { saveGame, loadGame, hasSave, clearSave, serialize, deserialize } from "/games/engine/save.js";
import { money } from "/games/michigan-fever/mechanics/purse.js"; // cents -> "$14.52"
```

| Call | Returns | Notes |
|---|---|---|
| `await loadRoute()` | `route` | Fetches `data/numbers.json`, `events.json`, `backgrounds.json`, `text.json` next to `route.js`. Throws if a file fails to load. Load once. |
| `newGame(route, { seed })` | `{ state, beats }` | `seed` is any string. The same seed and the same choices give the same game. |
| `availableActions(route, state)` | `Action[]` | What the player can do now. Pure: it never changes `state`. Empty once the game is over. |
| `step(route, state, action)` | `{ state, beats }` | `action` is an object from `availableActions` (or just its `id`). Returns a **new** state; the old one is untouched. |
| `view(route, state)` | `View` | HUD data (date, place, purse, family, land, deadline). Plain JSON. |
| `saveGame(state, { slot })` | `boolean` | `slot` is `"auto"` (default) or `"main"`. `false` if storage is missing, full or blocked (private mode). Never throws. |
| `loadGame(route, { slot })` | `{ ok: true, state }` or `{ ok: false, reason }` | Reasons: `"no storage"`, `"empty"`, `"unreadable"`, `"unknown format"`, `"different route"`, `"old engine version"`, `"old route version"`, `"damaged"` (the state is not shaped like a game state, a queued consequence names an unknown event, has neither a due day nor a place, or has a malformed `unless`, the route's own fields are malformed (ties, letters, fatigue, the pace, land candidates/notes/applied/tract/specOffer, `cabin`, `snowDate`/`winterDate`/`freezeDate`), or the route's view or actions throw on it). The route is at version 4 (Phase C: pick land from the notes and raise the cabin), so v1–v3 saves are refused as `"old route version"`. A save naming an unknown path, or with a malformed kin, lot, date home, land candidate/tract, `cabin`, or `freezeDate` is `"damaged"`. |
| `hasSave(route.id, { slot })`, `clearSave(route.id, { slot })` | `boolean` | Storage keys are `trail:michigan-fever:auto` and `trail:michigan-fever:main`. |
| `serialize(state)` / `deserialize(route, text)` | string / like `loadGame` | For a copy-paste or file export, if wanted. |

The state is one JSON object. Keep it opaque: read it through `view()`. The UI must never edit it.

## The loop

```js
const route = await loadRoute();
let { state, beats } = newGame(route, { seed });
render(beats);                       // intro narration, the farm scene, the Specie Circular note
for (;;) {
  const actions = availableActions(route, state);   // [] when state.over
  const chosen = await playerPicks(actions);          // only offer enabled ones as buttons
  ({ state, beats } = step(route, state, chosen));
  render(beats);
  saveGame(state);                                    // autosave every step is cheap and safe
  if (state.over) break;
}
```

`step` with an action that is not on offer returns the **same** state and one `error` beat. Treat that as a UI bug.

## Actions

```ts
type Action = {
  id: string;          // send this back, e.g. "go", "board:packet", "choose:duck"
  type: string;        // see table; use it to group or style buttons
  label: string;       // button text, already written (may include a price)
  enabled: boolean;    // false: show greyed out with `reason`, or hide
  reason?: string;     // why it is disabled
  detail?: string;     // one more line of explanation, optional
  cost?: number;       // cents, when the action costs money
  days?: number;       // days it will take, when it takes time
  forward?: boolean;   // true for actions that move the journey on (good default focus)
  remedy?: boolean;    // could get a stuck family moving (sell the team, a broker, quinine); the end check
                       // does not call a family stranded while one is enabled
  // type-specific extras below
};
```

| `type` | When | Extras |
|---|---|---|
| `start` | first screen | `background`, `surname`, `party[{id,name,age,role,sex}]`, `purse{coin, notes{ne,ny,mi,il}}` (cents), `team`, `skills`, `editable: ["surname","names"]` |
| `choose` | an event is waiting for a choice | `event` (event id), `choice` (choice id) |
| `travel` | on the road or the water; "Set out" (from Detroit: the Territorial Road, or a path's road: the Chicago road, or the road to the kin); "Go out to the claim"; `spring` (the Detroit winter: west in the spring) | `go` with the family's own wagon and team also has `pace` (the pace in force) and `paces[{pace, label, detail}]`: see "The pace" below |
| `rest` | camp, lodging, tents; `sabbath` ("Keep the Sabbath") on a Sunday on the road or at the claim | |
| `board` | Albany (canal), Buffalo (steamer, overland, or from 25 November the winter stage, `stage:winter`, $25 a head); `passage` (turning back, at Detroit after the road back from Bronson) | |
| `post` | Albany, Buffalo, Detroit, Bronson: "Go to the post office", once a visit (a week at Bronson) | Opens the `post-office` event: its choices are what can be done there now |
| `buy`, `sell`, `broker`, `letter`, `work`, `dose`, `repair` | towns, the road, the claim (`repair:slow` held up by the Detroit news on 16 May is offered again with the days it has left) | `buy-yoke` (Albany, Buffalo, Detroit, Bronson: the end of every leg the family drives that has road after it; not at the claim, where no leg starts) is offered while the team is short an ox (`view.gear.short`). `week:work` and `week:rest` (type `work` and `rest`, `days: 7`) are a week in a winter town (Detroit, Chicago). |
| `pivot` | `pivot:detroit` (Detroit, from 1 November or once Bronson by 15 December looks unlikely), `pivot:chicago` (Detroit; Buffalo before the lakes close), `pivot:home` (Buffalo, Detroit, Bronson before land is paid) | Opens the pivot's confirm (an event). See "The paths". The UI groups them as "Change course". |
| `lot` | Chicago | `lot:cash`, `lot:credit` (the money down), `lot:sell` (this week's buyer). The UI groups them as "The town lot". |
| `explore`, `walk`, `spec`, `apply`, `wait`, `pay` | the land office (Bronson; Lima on the Ohio path). At Chicago, `farm:40` and `farm:80` (type `apply`, no `tractId`) enter prairie 9 miles out and set out for it; they are shown disabled, with the reason, while the town lot is held (PC4: sell it or let it go first). | `apply` has `tractId` (stable for the visit, e.g. `"t2"`), `tractLabel`, `acres`, and `tract` (same as `tractId`). `walk:<id>` (`type: "walk"`, grouped as "Walk out and look") spends days to inspect a candidate tract, revealing ground notes with a rival-filing risk (Hubbard p. 95). `buy-spec` (`type: "spec"`, shown in "Enter land") buys the office's standing 40-acre speculator offer (dry ground, no queue wait; records `land.coin` per PB6). After a Vorce $5 exchange (`exchangeAcres > 0`), `apply` and `pay:exchange` use the acreage credit at $0 extra land cost. "Withdraw" is also `type: "apply"` with no `tractId`. |
| `build`, `cabin-help`, `cabin-roof`, `cabin-finish`, `exchange` | the claim | Staged cabin construction (`mechanics/cabin.js`): `build` / `hire-hands` cut logs, roll walls or pay $3 raising hands, or lay oak shakes (or continue oak shingles when `roofKind === "shingles"`) with hands; `cabin:shanty` / `cabin:share` / `cabin:invite:whiskey` / `cabin:invite:coffee` (`cabin-help`, grouped under "Shelter and neighbours"); `cabin:bee` (raising bee day); `cabin:roof:bark` / `cabin:roof:shakes` / `cabin:roof:shingles` (`cabin-roof`, grouped under "Choose the roof"); `cabin:chink` / `cabin:floor` / `cabin:door` / `cabin:window:paper` / `cabin:window:glass` / `cabin:chimney` (`cabin-finish`, grouped under "Finish the cabin"); `cabin:move-in` (settles once walls and roof are up). `exchange` (once per journey, on a `poor` tract before roofing, main and Ohio paths): pays the $5 fee (Vorce 1834, Durant p. 420) and spends days returning to the land office with an acreage credit; cabin progress is lost. |

**Start with player-edited names.** Send the start action with extra fields:

```js
step(route, state, { id: "start:vermont", surname: "Hale", names: { p1: "Asa", p2: "Lydia" } });
```

Names are cleaned by the engine (letters, spaces, `' . -`, at most 24 characters). A blank or missing name
keeps the default. There are three backgrounds: `vermont`, `connecticut`, `widow`.

When `state.pending` is set, `availableActions` returns only that event's choices (`type: "choose"`).
A choice with an `only` condition in the data is left out entirely while it fails (the post office shows a
"send money" choice only for the family's own ties); one with `requires` is shown disabled with its reason.

**The pace.** With its own wagon and team the family travels at a pace: `steady` (the default), `hard` or
`grueling`. The pace is a parameter of the travel action, not an action of its own: send
`step(route, state, { id: "go", pace: "hard" })`. The family keeps that pace until another is sent; a plain
`go` uses the pace in force (`view.pace`). Hard and grueling add miles only on good road (the hill road, the
turnpike, the corduroy, the Toledo Strip), never on the Black Swamp road or the forest track, and they tire the
family and the team faster. On a boat, the stage or with a hired teamster there is no `paces` list: they set
their own pace. An unknown `pace` is ignored.

Fatigue costs from the first point (user decision 2026-11-19). Illness, accidents and lameness grow a little
likelier with every point up to 40 (half again as likely there), then steeply, to four times at 100: one
continuous curve. Hard and grueling wear the team at once: a cast shoe is possible from the first pushed day,
and a cast shoe or a lame ox is likelier on a hard (x1.5) or grueling (x2.5) day. A worn team pulls slower on
every road, 1 percent a point of its fatigue (never below half its fresh pace, `fat.team.floor`), until it
rests, so a pushed day costs miles on the days after it; on the swamp road and the forest track that is below
the road's own pace, which pushing never raises.
A steady day on good road adds no fatigue; bad road still does. In the balance sim, pushing grueling while
under 40 or 45 fatigue loses to a steady pace, grueling everywhere loses clearly, and a short push at the end
of a leg still pays.

**The post office.** `post` opens an event whose choices are: ask for letters (once a visit; waiting letters
open a pay-or-leave choice, and the postage is paid on collection), send money home for one of the family's
ties (notes cut in halves in two letters, or whole in one: then the halves-or-whole choice), write a letter
home, or leave. After the letters, after sending and after writing home, the menu comes back while something
is left to do. Postage is by distance band and doubled per sheet (6, 10, 12.5, 18.75, 25 cents; Act of 1825),
kept exact: the counter charges the exact sum of the letters paid for together, so two sheets at 12.5 cents are
25, and drops an odd half cent in the family's favour (a single sheet to Albany is $0.12).

Money settles a tie only if it reaches home by the tie's date: a letter takes 12 days (`post.transitDays`), so
the "send" choice is disabled with a reason ("Too late: ...") once the date is nearer than that. Halves arrive
later: the second halves go by the next mail, 7 days on (`post.halves.gapDays`), so the halves choice closes
that much earlier than whole notes, with its own reason ("Too late for halves: ..."). Paying an
agent in person (the mortgage agent at Detroit) works only before the date; once the outcome at home is
decided the agent does not come. Every sending by mail shows as sent (`status: "sent"`, `sent` = the amount) whether it
arrived or went astray, until a letter says which: the tie's outcome letter (then `"settled"`) or the letter
saying it never came (then `"lost"`, and it can be sent again if there is still time). Neither the view nor
the HUD tells the two apart before then. Paid in person, a tie is `"settled"` at once.

## Beats

`beats` is an ordered list. Render them in order; the UI decides pacing (subtitles, a drawer for notes).

| `type` | Fields | Meaning |
|---|---|---|
| `scene` | `scene` | Change the backdrop. Keys are in `SCENES` (id to one-line description). |
| `weather` | `weather` (`fair`, `rain`, `cold`, `snow`), `terrain?`, `first?` | Today's weather. `first: true` marks the first snow. |
| `narrate` | `text`, `chosen?`, `cue?`, plus cue fields | A line of narration. `chosen: true` echoes the choice the player just made. `cue` tags a line the UI may style: `illness` (`who`, `illness`), `recovered` (`who`), `grief`, `broken`, `tract` (`tract`), `conflict`, `ready`, `receipt`, `shelter` (`pct`). |
| `event` | `id`, `text`, `title?` | An event happens. A `choice` beat usually follows. |
| `choice` | `event`, `choices[{id,label,enabled,reason}]` | The same choices `availableActions` will return, for rendering with the event text. |
| `note` | `text`, `source`, `url` (may be `null`), `confidence` (`solid`, `likely`, `uncertain`, `invented`), and `event` or `about` (`"start"`, `"death"`) | The history note. Show the source and the link. When `confidence` is `uncertain` or `invented` the text already says so. |
| `arrive` | `place`, `label`, `date`, `text`, `passing?` | Reached a place. `passing: true` means passing through (Sandusky, Perrysburg, Marshall). |
| `death` | `who`, `name`, `age`, `cause`, `date`, `place`, `text` | Always followed by `letter`, then `note`. `text` is the factual line. |
| `letter` | `fiction: true`, `label`, `from`, `to`, `date`, `text`; from home also `sender`, `office` | A fictional letter. **Always show `label`** (it says the letter is fiction). `text` has `\n\n` paragraph breaks. Four kinds: after a death (the register below); a letter home the family writes or sends money in (`from` is the writer's name); a letter **from home** collected at a post office, where `from` is `"home"` and `sender` is the kin who wrote; and a letter from **kin settled west** (`from: "west"`, `sender` the relative), which brings the kin path's offer. |
| `end` | `outcome`, `won`, `tier`, `tierText`, `path`, `title`, `text`, `score`, `deaths[]`, `epilogue[{text,source,url,fiction?}]` | The ending. See below. |
| `error` | `message` | The action was not on offer. |

### The death register (user decision; keep this exact form)

A death always arrives as three beats in this order: `death` (a plain factual line: who, when, where, what the
family did), `letter` (labelled fiction), `note` (the history and its source). Render them plainly: no
tombstone art, no score, no player-written epitaph, nothing for the player to type, and no humour. The
family then loses days (a `narrate` beat with `cue: "grief"`). On the Detroit path the grief days stop on
16 May for the suspension news; the rest follow once it is answered, in a second `grief` line.

### The ending

`outcome` is one of `settled` (the win: land paid for and the cabin finished), `roofless` (land, but no
finished cabin when winter closed), `winter` (no land by winter), `deadline` (past 15 December without enough
coin), `stranded`, `orphaned` (the cabin stood, but no adult survived winter to hold it), `lost` (no one survived); a path adds its own (see "The paths"). `tier` is 0 (failed),
1 (arrived) or 2 (the full win); `tierText` says it in words, and the UI shows the words, never the number.
`path` is the path taken, or `null`. `won` is the main route's (land and a roof) or, on a path, tier 2.
`score` is a ledger, not a points total:
`{ acres, shelter: bool | null, alive, family, money (cents, value here), coin (cents), days }`; `shelter` is
`null` on a path with no cabin to raise (Detroit, home, kin). Show it as lines.
Do not add the deaths into any score. `epilogue` is sourced history (the Panic of 1837, statehood, the
Potawatomi); show each line with its source. Lines with `fiction: true` are what became of the family's ties
at home (and letters that went to the dead-letter office); show them apart from the history, with their
`source`, which says they are fiction.

## View (HUD)

```ts
{
  date: "1836-09-15", dateLabel: "Thursday, 15 September 1836",
  phase: "start" | "travel" | "town" | "office" | "claim" | "winter" | "lots" | "kin" | "home" | "over",
  place, placeLabel,
  travel: null | { leg, label, mode: "wagon"|"canal"|"steamer"|"stage"|"passage", unit: "miles"|"days", done, of, next, nextLabel, terrain, terrainLabel },  // done never falls below the last place passed: an event's lost miles stop there
  ticket: null | "packet" | "line-meals" | "line" | "cabin" | "deck",
  purse: { coin, valueHere, notes: [{ region: "ne"|"ny"|"mi"|"il", label, face, value, discount }] },  // cents; discount is a fraction; "il" = Illinois notes (the Chicago path)
  food: { rations, days, meals },   // days = how long the food lasts at today's family size; meals = the boat ticket feeds the family (packet, line boat with meals, cabin)
  morale, quinine,
  party: [{ id, name, age, role, sex, status: "well"|"sick"|"dead", illness, health, child, fatigue, tired: null|"tired"|"worn" }],
  surname, background,
  gear: { team: null|"oxen"|"horse", wagon, wagonCond, teamster, fatigue, tired, short },   // short: an ox gave out
  pace: "steady"|"hard"|"grueling", paceApplies,   // paceApplies: the family's own wagon is on the road
  fatigue: { tired, high },                         // the thresholds: "tired" at 40, "worn" (drive on stops) at 70
  ties: [{ id, label, purpose, detail, amount, sent, status: "open"|"sent"|"settled"|"lost", news }],  // "Left behind"; news once a letter told them; "sent" = sent by mail, no word yet whether it came
  postOffice,                                       // at a town or office with a post office
  deadline: { date: "1836-12-15", daysLeft, passed },
  snow: bool, winterWarning: null | daysLeft,   // snow: from the first snow to the thaw (1 April 1837); winterWarning on the main route and the Ohio path only
  path: null | { id, label },                   // the path taken (Phase B)
  lot: null | { price, paid, owed, market, offer, held, sold, soldFor, forfeit },   // the Chicago town lot, cents
  land: {
    looker,
    candidates[{ id, kind, label, miles, known, looked, lookerChecked, poor, surveyStyle, notes, walkNote, lookerNote, revealed }],
    applied, paid, acres, tract: null | { kind, landType, soilRate, label },
    shelter (0-100),
    cabin: { firstShelter, logs (0-100), courses (0-10), maxCourses, wallsDone, roof, roofKind, roofWork (0-100), roofed, chinked, floor, door, window, chimney, bee, movedIn, frozen, freezeDate, weather, timber, landType },
    receiverTakesNY, conflicts, exchanged, exchangeAcres, specOffer
  },
  decisions, over
}
```

The purse is the game's distinctive mechanic: show coin and each region's notes, with the face value and what
the notes are worth here (`value`), so the player sees paper lose value going west.

## Drive on (UI side, no engine change)

`ui/driveon.js` is DOM-free and offers "drive on until something happens" next to the one-day `go` action:

```js
import * as engine from "/games/engine/engine.js";
import { canDriveOn, driveOn } from "/games/michigan-fever/ui/driveon.js";
canDriveOn(engine, route, state);   // { ok, reason? }: refused with food at 3 days or less (unless the passage includes meals), money under $5, or someone sick below 35 health
driveOn(engine, route, state);      // { state, days: [{ beats, state, view }], reason }
driveOn(engine, route, state, { pace: "hard" });   // the pace rides on every day's go
```

It calls `step(route, state, "go")` day by day and stops after the first day whose beats include `event`,
`choice`, `arrive`, `death`, `letter`, `note`, `end`, `error` or `scene`, a `narrate` with cue `illness`,
`broken`, `grief`, `conflict` or `ready`, the first snow, low food, money or health, anyone (or the team)
reaching the high-fatigue mark `view.fatigue.high` (reason `"tired"`; it is also refused while someone is
that worn out, except aboard a canal boat or a steamer, where each day brings fatigue down), or the deadline
crossing 30, 14 or 7 days left; at most 30 days. The last day's beats are the ones that need the player; the UI plays
them in full. `test/driveon.test.mjs` checks that no earlier day needed input and that the result equals
pressing `go` the same number of times.

## Copy rules that apply to the UI

- `tools/lint-copy.py` lints visible text in `.html` files. It flags "really" and "actually" as intensifiers,
  so a static heading reading "What really happened" would fail it. Render that label from JS, or use "What
  happened" / "The history".
- Label each AI-generated scene image ("AI-generated illustration") and the letters as fiction (the `label`
  field does this).
- CSP: no inline `<script>`, no `on*=` attributes, no `eval`; same-origin files only. `index.html` here is a
  stub with the site nav already in place (`tools/check-pages.py` checks it); `ui/main.js` is a placeholder.

## Scenes

`SCENES` (exported from `route.js`) lists every key a `scene` beat can carry, each with a one-line
description for matching to art: `farm`, `road-vermont`, `town-albany`, `canal`, `town-buffalo`, `lake`,
`lake-storm`, `ohio-road`, `black-swamp`, `toledo-strip`, `town-detroit`, `territorial-road`, `land-office`,
`claim-track`, `claim`, `cabin`, and the paths' own: `winter-detroit`, `chicago-road`, `town-chicago`,
`lima-road`, `lima-office`, `road-home`, `home`, `kin-farm`. There is no new art: `SCENE_FALLBACK` (exported
from `route.js`) names the scene each path key stands for, and `ui/scene.js` `artFor` reads it.

The UI maps scene keys to the 13 paintings in `ui/scene.js` (`ART`, plus `NIGHT` for night variants). In a
tall window (aspect 4:5 or narrower) the painting takes the upper three quarters and pans between two
portrait points per painting (`PORTRAIT`), so figures at both sides come into frame; the manifest's
`focal_point` is used everywhere else.

## Data files (read-only for the UI)

- `data/numbers.json`: every game number, tagged `src` (with `source`, `url`, `confidence`) or `invented`
  (with a reason). A Sources or Credits screen can list the invented ones from here.
- `data/events.json`: the event deck (121 events), each with its note. Decks: `travel`, `town`, `office`,
  `claim`, `winter` (a week in a winter town), plus `chain` (follow-ups that only come by the schedule), `post`
  (the post office's own events) and `path` (the pivots' offers and confirms, the arrivals, and the path
  events the route schedules itself). Events that name Bronson carry a `path` condition, so they keep off
  the paths that never go there.
- `data/text.json` also holds the six home ties (`ties`), their letters and epilogue lines, and the letters
  home (`homeLetters`).

## Consequence chains (engine)

An event effect can schedule another event for later:

```json
{ "schedule": { "event": "chain-axle", "in": "#chain.axle.in", "unless": { "flag": "wheelMended" } } }
{ "schedule": { "event": "chain-loan-due", "in": { "at": "detroit" } } }
```

`in` is a number of days (a literal or `#number`) or `{ "at": place }` (a place the family stops at:
`route.places`; passing through does not count). The queue lives in `state.queue` (plain JSON, saved with the
game). When the route next asks for an event (or calls `ctx.fireDue()`), the first item that is due, whose
event's `when` holds and whose binders find someone, fires ahead of the random draw; the random draw still
happens unless it opened a choice. The route fires at most one queued item in a step: the day's draw (a day
on the road, in town or at the office, or the arrival) fires the queue once and then draws with
`ctx.drawEvent(deck, { due: false })`, so items counted in days fire at most one a day, and so does the
random draw. Items waiting for a place all fire while the family is there, one a step: a step in town that
fired none calls `ctx.fireDue({ atOnly: true })` once, and an action that leaves the town (a boat, the
overland road, the stage, setting out, going out to the claim) first fires the next one still waiting and,
if one fired, stays put: the family leaves on the next try. So a town with several waiting can show several
in one day, one a step; holding the family in town to keep "one a day" was the rule not chosen. If `unless`
holds by then, the item is dropped. Items whose `when` fails wait in the queue; the same
event is never queued twice at once. A chain event marked `"outfit": "team"` or `"wagon"` belongs to the
family's own outfit: selling the team, buying a new team and wagon, or a fresh yoke drops it from the queue.
`validateDeck` checks that the event exists, that `in` is days or a known place, and the `unless` condition,
for the deck and for the tie schedules in `text.json` (`route.schedules`). A loaded save is refused as damaged
if a queued item names an unknown event, has neither a due day nor a place, or has an `unless` that fails the
same condition check (`condErrors` in `engine/events.js`) or throws when evaluated; and if a letter's kind is
not `kin`, `news`, `outcome` or `lost`, or a tie's letter names a tie the family does not have. The UI never
reads the queue.

Two more engine hooks: an event weight can scale by a route curve (`{"base", "mul"?, "scale": "worn" |
"teamWorn"}`, the fatigue curve of the most tired person or of the team), and a choice's `next` event binds its
own variables fresh (the post office menu shows what is left now), inheriting only the others.
- `data/text.json`, `data/backgrounds.json`: narration, letters, endings, family defaults.

## The paths (P2 Phase B)

Halfway through, the family can change course. Each pivot is offered at its moment, opens a confirm (an
event whose first choice declines and whose text says there is no going back), and is one-way: once on a
path, no other pivot is offered. A path is one to three compact legs on the shared mechanics, its own
ending and a sourced epilogue (`data/text.json` `paths`), and its own tiers (`tiers`).

| path | pivot | legs and play | tier 1 | tier 2 |
|---|---|---|---|---|
| `detroit` | `pivot:detroit` at Detroit, from 1 Nov or when Bronson by 15 Dec looks unlikely | `week:work` / `week:rest` in a room by the night ($0.50 for the family), wages in Michigan notes ($1 a day, $2 skilled), winter flour at the scarcity price; the news of the suspension comes on 16 May 1837 (a winter week that reaches that day ends there, so the weekly turns never tell it late; grief days and a two-day wagon repair also stop on that day, the rest of them spent once the news is answered, and any step that reaches the day tells it ahead of anything else queued; news held up past 17 May is dropped) and offers to change Michigan notes for silver at 90 percent; after 17 May they pass at 25 percent off, and no exchange ever pays more than the notes pass for that day. From the thaw (1 Apr 1837), `spring`: the Territorial Road to Bronson, land in coin only | through the winter (the thaw) with a household | 40+ acres in coin by 30 Jun 1837 (the payment took no paper: a speculator's forty bought partly in notes is tier 1), no deaths |
| `chicago` | `pivot:chicago` at Detroit (road 254 mi with a team; else the $21 stage) or Buffalo (cabin $20 round the lakes) | a town lot in cash or on credit (a note at 10 percent, due 1 May 1837); values slide through the winter and fall to a tenth or twentieth once the Illinois banks suspend; buyers come some weeks; then prairie 9 miles out at $1.25 and a cabin, once the lot is sold or let go (no buyer comes out to a claim). Wages and a buyer's money are Illinois notes (`il`): at face until the Illinois banks suspend on 29 May 1837 (`bank.suspend.illinois`), then `disc.ilSuspended` off; the Detroit suspension does not touch them | reach Chicago with a household | a lot bought and sold before the thaw, farmland with a roof, no deaths. Holding the lot into 1837 is the trap. |
| `ohio` | `ohio-offer` on passing Perrysburg on the swamp road, then `pivot-ohio` | the track south to Lima (70 mi, invented); the Lima office (its own short queue, invented; no Michigan notes); the claim and the main route's rules (15 Dec, winter) | reach Lima with a household | land and a roof, no deaths |
| `home` | `pivot:home` at Buffalo, Detroit or Bronson | from Bronson the Territorial Road back first; then one passage home (from Detroit deck $3, or the $25 winter stage once the lakes close; from Buffalo only the line boat and the hill road); the passage is a travel leg whose `go` reads "Another day on the way home"; at home, `home-again`: pay what is owed, or keep it | home with a household | home before winter, no deaths, every tie seen to in time: paid (arrived by mail, in person, or on coming home) by its date. It rests on what the family did: a tie paid in time counts whatever came of it at home (a parent who died anyway, a sweetheart who married), and the epilogue still tells that outcome; a tie unpaid, or paid after its date, does not. Paid on arriving home on the tie's own date is in time (PC2, as `inTime`: arrives on or before the date) |
| `kin` | a letter from kin settled west (`kin.callP` of families; at Buffalo for the Maumee, at Detroit for Allen's Prairie and Brush Hill); read at the post office, it brings `kin-call`, then `pivot-kin`; refusing costs morale | the road (or the steamboat) to them; from 25 November (`date.lakeLate`) no boat goes to the Maumee: the confirm offers the Ohio road and the Black Swamp instead (choice `road`, leg `toMaumeeRoad`, the family's own wagon, no fare; shown disabled with its reason without a team), as `pivot:chicago` at Buffalo closes then; `kin-welcome`: their floor, work with them (if the letter offered it), or the 40 acres beside them at $5 an acre | arrive with a household | arrive before the snow, no deaths, land beside them or work with them |

Every path has its own `lost` (no one survived) and `stranded` endings in `text.json` `paths.<id>.endings`,
so no path's ending speaks of a claim it never had; the main route's are the fallback only for an outcome a
path does not name.

**Turning back (spec deviation, PC5, manager ruling).** The spec offers turning back "anywhere after
Albany"; the game offers `pivot:home` only in a town (Buffalo, Detroit) or at the Bronson office. Passage
home is bought in a town: on the road or the water the family must reach the next town first.

"Household" is at least one adult alive. On the paths that winter over (Detroit, Chicago) the game ends by
30 June 1837 (`path.end`); the main route's winter end applies only to the main route and the Ohio path.

The tier simulation (`test/tiers-*.test.mjs`) prints the table per strategy. The main route bands are over
1,500 careful games; each path's band is over the games that took the path (n is printed). The kin path ends
on arrival, so its games run about 50 decisions, under the 70-180 target; this is reported, not asserted.

## Pick land from the notes (Phase C1)

Arriving at Bronson (or Lima on the Ohio path) opens the office surveyor's book with open tracts (`via: "book"`),
whose pool size and share of prime dry tracts shrink with the date ("public lands are mostly taken up", Blois
p. 226; close-in unentered tracts are disproportionately wet or marsh). Each tract carries hidden truth
(`landType`: `prairie`, `burr_oak_plains`, `oak_openings`, `beech_maple`, `wet_prairie`, `marsh`; `soilRate`
1–3; `water`; `swampShare`; `seasonalMarsh`; `timber`; `yellowOpenings`; `surveyStyle`) and deterministic
1825–26 field notes (`mechanics/survey.js`) labelled fiction (`"Field notes written for the game in the style
of the 1825-26 Michigan surveys"`), in Mullett (`first/second/third rate`) or Sibley (`rich/good/poor`) style.
Real 1825–26 lines from Mullett (7 Nov. 1825, Climax Twp.) and Sibley (c. 1826, Comstock Twp.) appear only as
cited `"What really happened"` history notes (`text.officeNotes`, `confidence: "likely"`).

Honest misleading cues: notes are 10–11 years old in 1836; a seasonal marsh reads "measurably dry" in autumn
notes and dry-autumn walks without a looker (Blois p. 26); yellow openings soil looks second- or third-rate in
notes yet is first-rate wheat land (Blois p. 25). Players may enter from the notes alone (`apply`), walk out
(`walk:<id>`, costing days with rival-filing risk per Hubbard p. 95), hire a land looker (`hire-looker`, fee
invented per r4 §11, exposing seasonal marshes and yellow openings and lowering conflict odds), buy the
standing speculator offer (`buy-spec`, markup price, no wait), or after discovering a bad pick on the claim,
pay the $5 Vorce exchange fee (Durant p. 420) plus 3 days (`exchange`) to return to the office with an acreage
credit. Swamp share raises ague onset at the claim (`health.js`), timber and swamp shape `buildRate`
(`landoffice.js`), and soil rate and land type shape the settled epilogue.

In the browser, `ui/notebook.js` renders the Surveyor's Notebook when at the land office (`phase === "office"`),
one page per tract, with Prev/Next buttons and `[` / `]` or `ArrowLeft` / `ArrowRight` paging (no collision with
`1..9`, `Esc`, or `Space`). `test/land-notes.test.mjs` verifies C0 citations, schema v4, mechanics, purity, and
the 1,500-seed reading gap (`carefulReading` beats `nearestPick` by ≥ 8 percentage points on tier 2).

## Raise the cabin (Phase C2)

Wherever the game builds shelter (`phase === "claim"` on the main route, Ohio path, and Chicago prairie farm),
`mechanics/cabin.js` replaces the single abstract shelter counter with structured cabin stages while keeping
`state.land.shelter` synchronized (`0..100`, reaching `100` once walls and roof are up):

1. **First shelter:** sleep in the wagon (default, full cold exposure), throw up a pole or hillside shanty in an
   afternoon (`cabin:shanty`, 1 day; PC18 Lawrence p. 362, Kirkland p. 182), or share a neighbour's / colony house
   (`cabin:share`, zero cold at crowding illness risk; Calhoun 1877 p. 52, PC28 Barber pp. 213–214).
2. **Cut and haul logs:** anchored on Lawrence's 6 working days for two men (PC18 p. 364), faster on heavy timber
   and slower on thin burr-oak plains or open prairie; solo workers take an invented penalty (r4 §11). Hired hands
   cost $1/day with board (Comings 1831, Calhoun 1877 p. 82).
3. **Invite neighbours & raising bee:** a 1-day walk (`cabin:invite:whiskey` or `cabin:invite:coffee`; Van Buren in
   Durant pp. 89–90) schedules a raising bee. Whiskey brings a full crew with small injury risk (Kirkland p. 71);
   coffee and doughnuts avoids liquor injury but risks too few hands (Durant p. 90); head counts stay invented
   (r4 §11). A severe snowstorm can strand helpers (Dec 1835 Branch County, PC18 Lawrence p. 365). Raising hands may
   also be hired for $3 flat (Comings 1831). Rolling walls alone with the family (`build`) is slow and tiring.
4. **Roof (three sourced options):** bark or grass (`cabin:roof:bark`, 1 day, leaks and raises winter illness risk;
   PC32 Beal p. 238, Durant p. 89), oak shakes with weight poles (`cabin:roof:shakes`, no nails; PC32 Beal p. 238,
   PC18 Lawrence p. 372), or oak shingles (`cabin:roof:shingles`, nails at 15¢/lb per PC18 Lawrence p. 372, slowed
   in hard frost per pp. 364–365).
5. **Chinking & finishing:** wet clay chinking (`cabin:chink`, blocked once the seeded invented `freezeDate` arrives;
   PC32 Beal p. 238 + r4 §7 inference), puncheon floor (`cabin:floor`), plank door (`cabin:door`), oiled paper or glass
   window (`cabin:window:paper` / `cabin:window:glass`), and stick-and-clay chimney (`cabin:chimney`, small fire risk
   per PC32 Beal pp. 238–239).
6. **Tier 2 rule & move-in fallback:** Tier 2 shelter means walls and a roof up (`wallsDone && roof != null`) before
   winter closes. Families may move in unfinished (`cabin:move-in`, Kirkland pp. 72, 182), and if `winterDate` arrives
   with walls and roof already up, the outcome is `settled` (never `roofless`). Missing chinking, door, window,
   chimney, or a leaky bark roof raise winter illness and fatality risk (affecting `whole` = no deaths) and shape the
   settled epilogue.

In the browser, `ui/cabin.js` renders a CSP-safe code-drawn inline SVG (strictly `createElementNS`, no `innerHTML`)
showing the clearing, wagon/shanty/neighbour's house, log pile, 10 rising courses, clay chinking, roof type, door,
window, and stick-and-clay chimney with a compact status strip; `ui/actions.js` groups claim actions under "Choose
the roof", "Shelter and neighbours", and "Finish the cabin". `test/cabin-build.test.mjs` verifies every stage, save
validation, purity, and the 1,500-seed planning gap (`carefulBuild` beats `carelessBuild` by ≥ 8 percentage points
on tier 2).
