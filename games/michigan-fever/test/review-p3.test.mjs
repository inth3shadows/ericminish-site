// Phase C dual-review fixes (round 10, .review/add-michigan-fever.md): C-F1..C-F11.
// Written tests-first before the fixes.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { availableActions, makeCtx, newGame, step, view } from "../../engine/engine.js";
import { eligible, validateDeck } from "../../engine/events.js";
import { deserialize, serialize } from "../../engine/save.js";
import { createRng, cursor } from "../../engine/rng.js";
import * as P from "../mechanics/purse.js";
import * as C from "../mechanics/cabin.js";
import * as L from "../mechanics/landoffice.js";
import * as S from "../mechanics/survey.js";
import * as Pa from "../mechanics/paths.js";
import { arrange } from "../ui/actions.js";
import { createRoute } from "../route.js";
import { loadRouteFromDisk, readData } from "./load.mjs";
import { STRATEGIES } from "./strategies.mjs";

const route = loadRouteFromDisk();
const num = route.num;
const API_MD = fileURLToPath(new URL("../API.md", import.meta.url));

function routeWith(changes) {
  const d = readData();
  d.numbers = d.numbers.map((n) => (n.id in changes ? { ...n, value: changes[n.id] } : n));
  return createRoute(d);
}
const QUIET = Object.fromEntries(readData().numbers.filter((n) => /^(ague\.base\.|dys\.base|cholera\.base|ev\.p\.)/.test(n.id)).map((n) => [n.id, 0]));
const calm = routeWith(QUIET);

function started(seed = "p3", r = route, bg = "vermont") {
  const { state } = newGame(r, { seed });
  return step(r, state, { id: `start:${bg}` }).state;
}

function claimState(seed = "p3-claim", over = {}, r = route) {
  const s = started(seed, r, over.bg ?? "vermont");
  s.phase = "claim";
  s.place = "claim";
  s.leg = null;
  s.flags.reachedBronson = true;
  if (over.path) s.vars.path = over.path;
  if (over.path === "ohio") s.flags.reachedLima = true;
  if (over.path === "chicago") s.flags.reachedChicago = true;
  s.date = over.date ?? "1836-10-20";
  s.vars.snowDate = over.snowDate ?? "1836-11-20";
  s.vars.freezeDate = over.freezeDate ?? "1836-11-18";
  s.vars.winterDate = over.winterDate ?? "1836-12-05";
  s.purse = { coin: P.cents(over.coin ?? 120), notes: { ne: 0, ny: 0, mi: 0, il: 0 } };
  s.res.food = over.food ?? 800;
  s.res.morale = 80;
  s.queue = [];
  s.pending = null;
  for (const p of s.party) {
    p.status = "well";
    p.illness = null;
    p.health = 100;
    p.fatigue = 0;
  }
  s.land.paid = true;
  s.land.coin = true;
  s.land.acres = over.acres ?? 40;
  s.land.shelter = 0;
  s.land.cabin = C.newCabin();
  s.land.tract = {
    id: "t1",
    kind: over.kind ?? "openings",
    landType: over.landType ?? "oak_openings",
    soilRate: over.soilRate ?? 2,
    water: "stream",
    swampShare: over.swampShare ?? 0,
    seasonalMarsh: Boolean(over.seasonalMarsh),
    timber: over.timber ?? "good",
    miles: over.miles ?? 8,
    yellowOpenings: false,
    surveyStyle: "mullett",
    poor: Boolean(over.poor),
    known: true,
    looked: true,
    lookerChecked: true,
    discovered: true,
    via: "book",
    walkNote: null,
    lookerNote: null,
    notes: null,
  };
  return s;
}

function officeState(seed = "p3-off", r = route) {
  let s = started(seed, r);
  for (let i = 0; i < 400 && !s.over && !(s.phase === "office" && !s.pending); i++) {
    const acts = availableActions(r, s).filter((a) => a.enabled);
    const a = acts.find((x) => x.type === "choose") ?? acts.find((x) => x.id === "sell-team") ?? acts.find((x) => x.forward) ?? acts[0];
    s = step(r, s, a).state;
  }
  assert.equal(s.phase, "office");
  return s;
}

// ---- C-F1: Vorce $5 exchange past 15 Dec ------------------------------------------

test("C-F1: Vorce $5 exchange landing past 15 Dec does not trigger false deadline loss", () => {
  const s = claimState("wdate-4", {
    date: "1836-12-13",
    snowDate: "1836-12-01",
    freezeDate: "1836-12-02",
    winterDate: "1836-12-18",
    coin: 15,
    poor: true,
  }, calm);
  const ex = availableActions(calm, s).find((a) => a.id === "exchange");
  assert.ok(ex && ex.enabled, "exchange action offered on poor tract");
  const r = step(calm, s, ex);
  assert.equal(r.state.date, "1836-12-16", "exchange lands past 15 Dec");
  assert.equal(r.state.over, null, `must not end as ${r.state.over?.outcome}`);
  assert.equal(r.state.phase, "office");
  assert.equal(r.state.land.exchangeAcres, 40);

  // Can apply for replacement land at $0 past 15 Dec.
  const applyAct = availableActions(calm, r.state).find((a) => a.type === "apply" && a.enabled);
  assert.ok(applyAct && applyAct.cost === 0, "free exchange apply offered past 15 Dec");
  const r2 = step(calm, r.state, applyAct);
  assert.equal(r2.state.over, null);
});

test("C-F1: stranded() exempts exchangeAcres > 0 from office explore $50 check", () => {
  const s = officeState("cf1-strand", calm);
  s.date = "1836-11-10";
  s.vars.winterDate = "1836-12-28";
  s.land.paid = false;
  s.land.applied = null;
  s.land.ready = false;
  s.land.candidates = [];
  s.land.specOffer = null;
  s.land.exchangeAcres = 40;
  s.land.exchangeCoin = true;
  s.purse = { coin: 0, notes: { ne: 0, ny: 0, mi: 0, il: 0 } };
  // Only children alive, so stranded() hinges directly on line 1268's forward explore exemption.
  for (const p of s.party) if (p.age >= num("age.adult")) { p.status = "dead"; p.died = { date: "1836-11-01", leg: "road", place: "bronson", cause: "dysentery" }; }
  const r = step(calm, s, "rest");
  assert.equal(r.state.over, null, `must not strand with exchangeAcres > 0: got ${r.state.over?.outcome}`);
});

// ---- C-F2: Tighten v4 save validation ---------------------------------------------

test("C-F2: tightened v4 save validation rejects malformed land/cabin/date fields and accepts valid saves", () => {
  const off = officeState("cf2-off", calm);
  assert.equal(deserialize(calm, serialize(off)).ok, true);

  // Valid kinSettle("land") save (paid: true, tract: null, flags.kinLand: true) must still load.
  const kin = started("cf2-kin", calm);
  kin.vars.path = "kin";
  kin.flags.kinLand = true;
  kin.land.paid = true;
  kin.land.tract = null;
  kin.land.acres = 40;
  assert.equal(deserialize(calm, serialize(kin)).ok, true, "kinLand save with tract === null stays valid");

  // Office mutations that must be rejected as "damaged".
  const officeBad = [
    ["invalid winterDate", (x) => { x.vars.winterDate = "not-a-date"; }],
    ["invalid snowDate", (x) => { x.vars.snowDate = "1836-13-45"; }],
    ["applied non-object", (x) => { x.land.applied = "t1"; }],
    ["applied nonexistent cand", (x) => { x.land.applied = { cand: "missing-id", acres: 40 }; }],
    ["applied zero acres", (x) => { x.land.applied = { cand: x.land.candidates[0].id, acres: 0 }; }],
    ["negative queue", (x) => { x.land.queue = -1; }],
    ["non-boolean ready", (x) => { x.land.ready = "yes"; }],
    ["non-boolean paid", (x) => { x.land.paid = 1; }],
    ["paid without tract or kinLand", (x) => { x.land.paid = true; x.land.tract = null; }],
    ["notes.lines non-object", (x) => { x.land.candidates[0].notes.lines = [null]; }],
    ["notes.lines bad row", (x) => { x.land.candidates[0].notes.lines = [{ ch: 10, text: "x" }]; }],
    ["notes missing section", (x) => { delete x.land.candidates[0].notes.section; }],
    ["notes missing township", (x) => { delete x.land.candidates[0].notes.township; }],
    ["notes missing year", (x) => { delete x.land.candidates[0].notes.year; }],
    ["specOffer negative price", (x) => { x.land.specOffer.price = -5; }],
    ["specOffer zero acres", (x) => { x.land.specOffer.acres = 0; }],
    ["specOffer negative miles", (x) => { x.land.specOffer.miles = -2; }],
    ["specOffer bad landType", (x) => { x.land.specOffer.landType = "desert"; }],
    ["non-boolean exchangeCoin", (x) => { x.land.exchangeCoin = "yes"; }],
    ["negative exchangeAcres", (x) => { x.land.exchangeAcres = -40; }],
  ];
  for (const [label, mutate] of officeBad) {
    const c = structuredClone(off);
    mutate(c);
    assert.deepEqual(deserialize(calm, serialize(c)), { ok: false, reason: "damaged" }, `office: ${label}`);
  }

  // Claim / cabin mutations that must be rejected as "damaged".
  const cl = claimState("cf2-cl", {}, calm);
  assert.equal(deserialize(calm, serialize(cl)).ok, true);
  const claimBad = [
    ["paid with null tract on claim", (x) => { x.land.paid = true; x.land.tract = null; x.flags.kinLand = true; }],
    ["roof set with courses < 10", (x) => { x.land.cabin.courses = 5; x.land.cabin.roof = "shakes"; }],
    ["non-boolean winterResolved", (x) => { x.land.cabin.winterResolved = "no"; }],
    ["non-boolean nailsBought", (x) => { x.land.cabin.nailsBought = 1; }],
  ];
  for (const [label, mutate] of claimBad) {
    const c = structuredClone(cl);
    mutate(c);
    assert.deepEqual(deserialize(calm, serialize(c)), { ok: false, reason: "damaged" }, `claim: ${label}`);
  }
});

// ---- C-F3: Sole surviving adult dying in resolveWinterHealth ----------------------

test("C-F3: sole surviving adult dying in resolveWinterHealth on move-in never yields settled/won:true/tier:0", () => {
  for (const path of [null, "ohio", "chicago"]) {
    let hit = null;
    for (let i = 0; i < 80 && !hit; i++) {
      const s = claimState(`last-adult-${path ?? "main"}-${i}`, {
        path,
        date: "1836-11-28",
        snowDate: "1836-11-15",
        freezeDate: "1836-11-16",
        winterDate: "1836-12-10",
      }, calm);
      // Leave exactly 1 surviving adult (weakened so resolveWinterHealth targets them) + surviving children.
      let keptAdult = false;
      for (const p of s.party) {
        if (p.age >= num("age.adult")) {
          if (!keptAdult) {
            keptAdult = true;
            p.health = 40;
            p.status = "sick";
            p.illness = { kind: "cold", days: 2 };
          } else {
            p.status = "dead";
            p.died = { date: "1836-11-01", leg: "road", place: "bronson", cause: "dysentery" };
          }
        }
      }
      s.land.cabin.logs = 100;
      s.land.cabin.courses = num("cabin.courses");
      s.land.cabin.roof = "bark";
      s.land.cabin.roofKind = "bark";
      s.land.cabin.roofWork = 100;
      s.land.shelter = 100;
      const r = step(calm, s, "cabin:move-in");
      if (!Pa.household(r.state, num) && r.state.party.some((p) => p.status !== "dead")) {
        hit = r;
      }
    }
    assert.ok(hit, `found sole-adult winter death case on path=${path ?? "main"}`);
    const end = hit.beats.find((b) => b.type === "end");
    assert.ok(end, "end beat emitted");
    assert.equal(hit.state.over.tier, 0);
    assert.equal(hit.state.over.won, false, "won must be false when tier === 0");
    assert.equal(end.won, false);
    assert.notEqual(end.outcome, "settled", "must not claim settled when no adult survives");
    assert.notEqual(end.outcome, "prairie-farm", "must not claim prairie-farm when no adult survives");
    assert.doesNotMatch(end.title, /^Settled|A farm on the prairie/i);
    assert.doesNotMatch(end.text, /will winter on their own claim/i);
    assert.doesNotMatch(end.tierText, /never reached/i, `tierText must not contradict arrival: ${end.tierText}`);
  }
});

// ---- C-F4: arrange() never exceeds MAX_TOP = 5 ------------------------------------

test("C-F4: arrange() never exceeds 5 top-level items at Bronson, Buffalo, Detroit, Lima, claim, or across 40 simulated games", () => {
  // Fresh Bronson arrival (previously 6 items!).
  const bronson = officeState("cf4-bronson", calm);
  const topB = arrange(availableActions(calm, bronson));
  assert.ok(topB.length <= 5, `fresh Bronson has ${topB.length} top items: ${topB.map((x) => x.group ?? x.id).join(", ")}`);
  assert.ok(topB.some((x) => x.group === "land"), "Enter land group stays top-level at Bronson");

  // Bronson with teamShort + ague + quinine.
  const bronsonBusy = structuredClone(bronson);
  bronsonBusy.flags.teamShort = true;
  bronsonBusy.gear.team = "oxen";
  bronsonBusy.party[0].status = "sick";
  bronsonBusy.party[0].illness = { kind: "ague", days: 1 };
  bronsonBusy.res.quinine = 1;
  const topBusy = arrange(availableActions(calm, bronsonBusy));
  assert.ok(topBusy.length <= 5, `busy Bronson has ${topBusy.length} top items`);

  // Buffalo late without team (4 forward actions + pivot + town groups).
  const buf = started("cf4-buf", calm);
  buf.phase = "town";
  buf.place = "buffalo";
  buf.leg = null;
  buf.date = "1836-11-28";
  buf.gear.team = null;
  buf.gear.wagon = false;
  buf.vars.visit = { place: "buffalo", used: {}, since: buf.day };
  const topBuf = arrange(availableActions(calm, buf));
  assert.ok(topBuf.length <= 5, `late Buffalo has ${topBuf.length} top items`);

  // Across 40 full simulated games (careful, carefulOhio, carefulDetroit, carefulChicago).
  const names = ["careful", "carefulOhio", "carefulDetroit", "carefulChicago"];
  let checkedSteps = 0;
  for (let i = 0; i < 40; i++) {
    const name = names[i % names.length];
    const seed = `cf4-sim-${i}`;
    const rng = cursor(createRng(`player-${seed}`));
    let { state } = newGame(route, { seed });
    for (let n = 0; !state.over && n < 500; n++) {
      const acts = availableActions(route, state);
      const top = arrange(acts, { pace: state.vars.pace });
      assert.ok(top.length <= 5, `${seed} (${name}) phase=${state.phase} place=${state.place} has ${top.length} top items: ${top.map((x) => x.group ?? x.id).join(", ")}`);
      checkedSteps += 1;
      const a = STRATEGIES[name](route, state, acts, { seedIndex: i, rng });
      state = step(route, state, a).state;
    }
  }
  assert.ok(checkedSteps > 1000, `checked ${checkedSteps} steps`);
});

// ---- C-F5: Chicago farm:* & off-speculator tract fields + settle() exchange cleanup

test("C-F5: Chicago farm:* and off-speculator populate tract fields, and settle() clears exchange state", () => {
  // Chicago farm:40
  const chi = started("cf5-chi", calm);
  chi.vars.path = "chicago";
  chi.flags.reachedChicago = true;
  chi.place = "chicago";
  chi.phase = "lots";
  chi.date = "1837-04-10";
  chi.purse = { coin: P.cents(200), notes: { ne: 0, ny: 0, mi: 0, il: 0 } };
  chi.vars.visit = { place: "chicago", used: {}, since: chi.day };
  const rChi = step(calm, chi, "farm:40");
  const tChi = rChi.state.land.tract;
  assert.equal(tChi.landType, "prairie");
  assert.equal(tChi.timber, "none");
  assert.equal(tChi.soilRate, 1);
  assert.equal(tChi.swampShare, 0);
  assert.equal(tChi.seasonalMarsh, false);
  assert.equal(tChi.yellowOpenings, false);
  assert.ok(S.WATER_TYPES.includes(tChi.water));
  assert.equal(view(calm, rChi.state).land.cabin.timber, "none");
  assert.equal(view(calm, rChi.state).land.cabin.landType, "prairie");
  assert.equal(L.epilogueKey(tChi), "prairie");

  // off-speculator buyTract during an active exchange
  const off = officeState("cf5-spec", calm);
  off.purse.coin = P.cents(400);
  off.land.exchangeAcres = 40;
  off.land.exchangeCoin = true;
  const ctx = makeCtx(calm, off);
  calm.effects.buyTract({ kind: "openings", price: 5, acres: 40 }, ctx, {});
  assert.equal(off.land.tract.landType, "oak_openings");
  assert.equal(off.land.tract.timber, "good");
  assert.equal(off.land.tract.soilRate, 1);
  assert.equal(off.land.tract.swampShare, 0);
  assert.equal(off.land.tract.seasonalMarsh, false);
  assert.equal(off.land.tract.yellowOpenings, false);
  assert.ok(S.WATER_TYPES.includes(off.land.tract.water));
  assert.equal(L.epilogueKey(off.land.tract), "oak_openings");
  assert.equal(off.land.exchangeAcres, 0, "settle() clears stale exchangeAcres");
  assert.equal(off.land.exchangeCoin, false, "settle() clears stale exchangeCoin");
});

// ---- C-F6: Stale pending raising bee after walls reach 10 courses -----------------

test("C-F6: finishing walls via hired hands or rolling alone clears unheld raising bee; summary suppresses stale bee", () => {
  const s = claimState("cf6-bee", {}, calm);
  s.land.cabin.logs = 100;
  s.land.shelter = 40;
  const invited = step(calm, s, "cabin:invite:whiskey").state;
  assert.ok(invited.land.cabin.bee && !invited.land.cabin.bee.done);

  // Raise walls with $3 hired raising hands before holding the bee.
  const afterHands = step(calm, invited, "hire-hands").state;
  assert.equal(afterHands.land.cabin.courses, num("cabin.courses"));
  assert.equal(view(calm, afterHands).land.cabin.bee, null, "unheld bee suppressed after walls complete via hired hands");

  // Raise walls by rolling alone from 9 courses.
  const nearDone = structuredClone(invited);
  nearDone.land.cabin.courses = num("cabin.courses") - 1;
  const afterAlone = step(calm, nearDone, "build").state;
  assert.equal(afterAlone.land.cabin.courses, num("cabin.courses"));
  assert.equal(view(calm, afterAlone).land.cabin.bee, null, "unheld bee suppressed after walls complete alone");

  // Even on a state where courses === 10 with an unheld bee object, summary suppresses it; held bee stays visible.
  const stale = claimState("cf6-stale", {}, calm);
  stale.land.cabin.logs = 100;
  stale.land.cabin.courses = num("cabin.courses");
  stale.land.cabin.bee = { day: stale.day, refresh: "whiskey", done: false, stranded: false };
  assert.equal(C.summary(stale, num).bee, null);
  stale.land.cabin.bee.done = true;
  assert.equal(C.summary(stale, num).bee?.done, true);
});

// ---- C-F7: Seasonal marsh walk label stays honest & unspoiled ---------------------

test("C-F7: walking a seasonal marsh without a looker does not spoil the dry-autumn cue with wet prairie", () => {
  const marsh = {
    id: "t1", kind: "openings", landType: "marsh", soilRate: 3, water: "none",
    swampShare: 0.65, seasonalMarsh: true, timber: "thin", miles: 6, yellowOpenings: false,
    surveyStyle: "mullett", poor: true, known: true, looked: true, lookerChecked: false,
    discovered: false, via: "book",
    notes: { label: S.FICTION_LABEL, header: "h", style: "mullett", year: 1825, township: "T. 2 S. R. 10 W.", section: "Sec. 4", lines: [], closing: "c" },
  };
  const label = L.candidateLabel(marsh);
  assert.doesNotMatch(label, /wet|marsh|swamp/i, `label must not spoil seasonal marsh: ${label}`);
  assert.match(label, /looks dry/i);

  const s = officeState("cf7-view", calm);
  s.land.candidates = [marsh];
  const v = view(calm, s);
  assert.notEqual(v.land.candidates[0].revealed.landType, "wet_prairie", "revealed view must not leak wet_prairie");
});

// ---- C-F8: Rolling logs alone credits progress per day ----------------------------

test("C-F8: rolling logs alone breaks early after 1 day when 1 course remains", () => {
  const s = claimState("cf8-alone", { date: "1836-10-20", snowDate: "1836-11-25", winterDate: "1836-12-10" }, calm);
  s.land.cabin.logs = 100;
  s.land.cabin.courses = num("cabin.courses") - 1;
  s.land.shelter = 71;
  const r = step(calm, s, "build");
  assert.equal(r.state.land.cabin.courses, num("cabin.courses"));
  assert.equal(r.state.day - s.day, 1, `should stop after 1 day, took ${r.state.day - s.day} days`);
  assert.equal(r.state.party[0].fatigue, num("cabin.raise.aloneFatigue"), "only 1 day of raise-alone fatigue");
});

// ---- C-F9: Shingle nails label & all-storm solo raising ---------------------------

test("C-F9: shingle label omits $0.00 when nailsBought && roofWork === 0; all-storm solo raising avoids raise-alone fatigue and narrates halt", () => {
  const s = claimState("cf9-nails", {}, calm);
  s.land.cabin.logs = 100;
  s.land.cabin.courses = num("cabin.courses");
  s.land.cabin.nailsBought = true;
  s.land.cabin.roofWork = 0;
  const shin = availableActions(calm, s).find((a) => a.id === "cabin:roof:shingles");
  assert.ok(shin && shin.enabled);
  assert.doesNotMatch(shin.label, /\$0\.00/, `label should not show $0.00: ${shin.label}`);
  assert.match(shin.label, /nails in hand/i);

  // Find a snowy seed where both days of solo build roll storm.
  let stormHit = null;
  for (let i = 0; i < 200 && !stormHit; i++) {
    const st = claimState(`cf9-storm-${i}`, {
      date: "1836-11-22",
      snowDate: "1836-11-15",
      freezeDate: "1836-11-16",
      winterDate: "1836-12-15",
    }, calm);
    st.land.cabin.logs = 100;
    st.land.cabin.courses = 4;
    st.land.shelter = 54;
    const r = step(calm, st, "build");
    if (!r.state.over && r.state.land.cabin.courses === 4) {
      stormHit = { before: st, res: r };
    }
  }
  assert.ok(stormHit, "found all-storm solo raising batch");
  assert.ok(stormHit.res.state.party[0].fatigue < num("cabin.raise.aloneFatigue"), `must not apply raise-alone fatigue on storm days: got ${stormHit.res.state.party[0].fatigue}`);
  const narr = stormHit.res.beats.filter((b) => b.type === "narrate").map((b) => b.text).join(" ");
  assert.match(narr, /storm|snow/i, `all-storm batch should narrate storm halt: ${narr}`);
});

// ---- C-F10: claim-raising event condition -----------------------------------------

test("C-F10: claim-raising only fires once logs are cut and walls are still under 10 courses", () => {
  assert.deepEqual(validateDeck(route), []);
  const ev = route.eventIndex.get("claim-raising");
  assert.ok(ev);

  // Cutting logs (logs < 100, shelter >= 25): must NOT be eligible.
  const cutting = claimState("cf10-cut", {}, calm);
  cutting.land.cabin.logs = 75;
  cutting.land.cabin.courses = 0;
  cutting.land.shelter = 30;
  assert.equal(eligible(ev, makeCtx(route, cutting)), false, "claim-raising must not fire while cutting logs");

  // Raising walls (logs === 100, courses < 10): eligible.
  const walls = claimState("cf10-walls", {}, calm);
  walls.land.cabin.logs = 100;
  walls.land.cabin.courses = 3;
  walls.land.shelter = 50;
  assert.equal(eligible(ev, makeCtx(route, walls)), true, "claim-raising eligible while raising walls");

  // Roof stage (courses === 10): must NOT be eligible.
  const roof = claimState("cf10-roof", {}, calm);
  roof.land.cabin.logs = 100;
  roof.land.cabin.courses = num("cabin.courses");
  roof.land.shelter = 75;
  assert.equal(eligible(ev, makeCtx(route, roof)), false, "claim-raising must not fire after walls are done");
});

// ---- C-F11: API.md doc accuracy ---------------------------------------------------

test("C-F11: API.md documents cabin/freezeDate in loadGame and shingles continuation in hire-hands", () => {
  const doc = readFileSync(API_MD, "utf8");
  const loadLine = doc.split("\n").find((l) => l.includes("`loadGame(route, { slot })`"));
  assert.ok(loadLine, "loadGame row present");
  assert.match(loadLine, /cabin/, "loadGame row mentions cabin");
  assert.match(loadLine, /freezeDate/, "loadGame row mentions freezeDate");

  const buildLine = doc.split("\n").find((l) => l.includes("`build`, `cabin-help`"));
  assert.ok(buildLine, "claim actions row present");
  assert.match(buildLine, /shingles/, "hire-hands description mentions continuing oak shingles");
});
