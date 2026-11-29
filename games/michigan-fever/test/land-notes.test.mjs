// Phase C0 (citations housekeeping) and Phase C1 ("Pick land from the notes"):
// deterministic 1825-26 field notes, honest misleading cues, office options
// (apply from notes, walk out with rival risk, hire looker, speculator markup,
// $5 Vorce exchange), date pool shrinkage, claim/health/epilogue consequences,
// schema v4 validation, purity, and the 1,500-seed reading-gap simulation.

import test from "node:test";
import assert from "node:assert/strict";
import { availableActions, makeCtx, newGame, step, view } from "../../engine/engine.js";
import { deserialize, serialize } from "../../engine/save.js";
import { isPlainJSON } from "../../engine/state.js";
import * as P from "../mechanics/purse.js";
import * as H from "../mechanics/health.js";
import * as L from "../mechanics/landoffice.js";
import * as S from "../mechanics/survey.js";
import { ROUTE_VERSION } from "../route.js";
import { loadRouteFromDisk, readData } from "./load.mjs";
import { simulate, tierSummary } from "./simulate.mjs";
import { scoreNotes } from "./strategies.mjs";

const route = loadRouteFromDisk();
const data = readData();
const num = route.num;

const LAWRENCE_372 = 'James H. Lawrence, "Pioneer Recollections", Michigan Pioneer and Historical Collections vol. 18 (1891), pp. 361-375, p. 372';

function deepFreeze(x) {
  if (x && typeof x === "object") {
    Object.freeze(x);
    for (const v of Object.values(x)) deepFreeze(v);
  }
  return x;
}

function started(bg = "vermont", seed = "c1") {
  const { state } = newGame(route, { seed });
  return step(route, state, { id: `start:${bg}` }).state;
}

function driveUntil(state, done, limit = 500) {
  for (let i = 0; i < limit && !state.over && !done(state); i++) {
    const acts = availableActions(route, state).filter((a) => a.enabled);
    const a = acts.find((x) => x.type === "choose") ?? acts.find((x) => x.id === "sell-team") ?? acts.find((x) => x.forward) ?? acts[0];
    state = step(route, state, a).state;
  }
  return state;
}

function atOffice(seed = "c1-off", bg = "vermont") {
  return driveUntil(started(bg, seed), (st) => st.phase === "office" && !st.pending);
}

// ---- C0: citations housekeeping ----------------------------------------------------

test("C0: PC18 p. 372 prices and notes are attributed to James H. Lawrence, values unchanged", () => {
  const byId = new Map(data.numbers.map((n) => [n.id, n]));
  assert.equal(byId.get("price.pork.lb").value, 0.25);
  assert.equal(byId.get("price.potatoes.bu").value, 1);
  assert.equal(byId.get("price.salt.barrel").value, 10);
  for (const id of ["price.pork.lb", "price.potatoes.bu", "price.salt.barrel"]) {
    assert.equal(byId.get(id).source, LAWRENCE_372, id);
  }
  for (const eid of ["claim-salt", "claim-mail"]) {
    const ev = data.events.find((e) => e.id === eid);
    assert.equal(ev.note.source, LAWRENCE_372, eid);
  }
  // No unqualified Pritchard "half a million in May 1836" claim anywhere in data.
  const all = JSON.stringify([data.numbers, data.events, data.text]);
  if (/half[- ]a?[- ]?million/i.test(all)) {
    assert.match(all, /certainly an exaggeration/i);
    assert.match(all, /2,043,866\.87/);
  }
  // Looker fee stays invented per r4 §11.
  assert.equal(byId.get("price.looker").tag, "invented");
  assert.match(byId.get("price.looker").note, /r4 §11|UNRESOLVED/i);
  // Vorce $5 exchange fee is sourced to Durant p. 420.
  assert.equal(byId.get("land.exchange.fee").tag, "src");
  assert.equal(byId.get("land.exchange.fee").value, 5);
  assert.match(byId.get("land.exchange.fee").source, /Durant.*420/i);
});

// ---- schema v4 and save validation -------------------------------------------------

test("schema: ROUTE_VERSION is 4, v3 saves are refused cleanly, and v4 C1 state round-trips and validates", () => {
  assert.equal(ROUTE_VERSION, 4);
  assert.equal(route.version, 4);
  const s = atOffice("v4-save");
  assert.ok(s.land.candidates.length >= 2, "office book populated on arrival");
  const saved = serialize(s);
  assert.equal(deserialize(route, saved).ok, true);

  const v3 = JSON.parse(saved);
  v3.routeVersion = 3;
  v3.state.routeVersion = 3;
  assert.deepEqual(deserialize(route, JSON.stringify(v3)), { ok: false, reason: "old route version" });

  // Malformed C1 land fields must be refused as damaged.
  for (const mutate of [
    (x) => { x.land.candidates[0].landType = "desert"; },
    (x) => { x.land.candidates[0].soilRate = 9; },
    (x) => { x.land.candidates[0].water = "ocean"; },
    (x) => { x.land.candidates[0].swampShare = 1.5; },
    (x) => { x.land.candidates[0].timber = "bamboo"; },
    (x) => { x.land.candidates[0].surveyStyle = "other"; },
    (x) => { x.land.candidates[0].looked = "yes"; },
    (x) => { x.land.candidates[0].notes = "not-an-object"; },
    (x) => { x.land.exchanged = "nope"; },
  ]) {
    const c = structuredClone(s);
    mutate(c);
    assert.deepEqual(deserialize(route, serialize(c)), { ok: false, reason: "damaged" });
  }
});

// ---- deterministic 1825-26 field notes and honest misleading cues ------------------

test("field notes: deterministic, 1825-26 format, fiction label, chains.links, bearing trees, Mullett and Sibley styles", () => {
  const tract = {
    id: "t1", kind: "openings", landType: "oak_openings", soilRate: 2, water: "stream",
    swampShare: 0.25, seasonalMarsh: false, timber: "good", miles: 8, yellowOpenings: false,
    surveyStyle: "mullett", poor: false, known: false, looked: false, lookerChecked: false, via: "book",
  };
  const a = S.generateFieldNotes(tract, "seed-notes-1", "bronson");
  const b = S.generateFieldNotes(tract, "seed-notes-1", "bronson");
  assert.deepEqual(a, b, "same tract + seed => identical notes");
  assert.equal(a.label, "Field notes written for the game in the style of the 1825-26 Michigan surveys");
  assert.match(a.header, /1825|1826/);
  assert.match(a.header, /T\.\s*\d+\s*[NS]\.\s*R\.\s*\d+\s*[EW]\./);
  assert.ok(a.lines.length >= 6);
  // Ascending chainages ending at 80.00.
  const chains = a.lines.map((l) => Number(l.ch));
  for (let i = 1; i < chains.length; i++) assert.ok(chains[i] >= chains[i - 1], `chains ascending: ${chains}`);
  assert.equal(chains[chains.length - 1], 80);
  // Bearing trees include diameter in inches, bearing, and links.
  const bt = a.lines.filter((l) => /\d+\s*in\.\s+[NS]\.\s*\d+/.test(l.text) && /lks\./.test(l.text));
  assert.ok(bt.length >= 2, "at least two bearing trees");
  // Swamp chains present when swampShare > 0.
  assert.ok(a.lines.some((l) => /Enter swamp/i.test(l.text)));
  assert.ok(a.lines.some((l) => /Leave swamp/i.test(l.text)));
  // Stream present when water === "stream".
  assert.ok(a.lines.some((l) => /Stream/i.test(l.text) && /course|crs\./i.test(l.text)));
  // Mullett style uses first/second/third rate.
  assert.match(a.closing, /first rate|second rate|third rate/i);

  // Sibley style uses rich/good/poor in words, not numbered rates.
  const sibley = S.generateFieldNotes({ ...tract, surveyStyle: "sibley", soilRate: 1, swampShare: 0, water: "spring" }, "seed-notes-2", "bronson");
  assert.match(sibley.closing, /rich|good|poor/i);
  assert.doesNotMatch(sibley.closing, /first rate|second rate|third rate/i);
  assert.ok(sibley.lines.some((l) => /spring/i.test(l.text)));

  // Prairie has mounds instead of bearing trees when timber === "none".
  const prairie = S.generateFieldNotes({
    ...tract, kind: "prairie", landType: "prairie", soilRate: 1, water: "none",
    swampShare: 0, timber: "none", surveyStyle: "mullett",
  }, "seed-notes-3", "bronson");
  assert.ok(prairie.lines.some((l) => /mound/i.test(l.text)));
  assert.match(prairie.closing, /prairie/i);
});

test("honest misleading cues: seasonal marsh reads measurably dry in autumn; yellow openings looks 2nd/3rd rate yet is 1st rate", () => {
  const marsh = {
    id: "t1", kind: "openings", landType: "marsh", soilRate: 3, water: "none",
    swampShare: 0.65, seasonalMarsh: true, timber: "thin", miles: 6, yellowOpenings: false,
    surveyStyle: "mullett", poor: true, known: false, looked: false, lookerChecked: false, via: "book",
  };
  const mNotes = S.generateFieldNotes(marsh, "sm-1", "bronson");
  const mText = `${mNotes.lines.map((l) => l.text).join(" ")} ${mNotes.closing}`;
  assert.match(mText, /measurably dry|dry at present|dry this/i, "seasonal marsh reads dry in dry autumn");
  assert.match(mText, /Tamk|Elm|Ash|marsh|low/i, "carries subtle honest cues");

  const yellow = {
    id: "t2", kind: "openings", landType: "oak_openings", soilRate: 1, water: "spring",
    swampShare: 0, seasonalMarsh: false, timber: "good", miles: 11, yellowOpenings: true,
    surveyStyle: "mullett", poor: false, known: false, looked: false, lookerChecked: false, via: "book",
  };
  const yNotes = S.generateFieldNotes(yellow, "yo-1", "bronson");
  assert.match(yNotes.closing, /second rate|third rate/i, "yellow openings looks 2nd/3rd rate in notes");
  assert.match(yNotes.closing, /yellow/i);
  assert.match(yNotes.closing, /Oak|Hickory/i);

  // Walking out on a seasonal marsh in dry autumn without a looker does NOT flag poor=true in view();
  // hiring a looker exposes both seasonal marsh and yellow openings.
  let s = atOffice("cue-walk");
  s.date = "1836-10-15";
  s.vars.snowDate = "1836-12-01";
  s.purse.coin = P.cents(200);
  s.land.candidates = [
    { ...marsh, notes: mNotes },
    { ...yellow, notes: yNotes },
  ];
  // Force rival not to steal and no pending office event blocking hire-looker.
  let walked = null;
  for (let i = 0; i < 40; i++) {
    const c = structuredClone(s);
    c.rng.s = (c.rng.s + i * 997) >>> 0;
    const r = step(route, c, "walk:t1");
    if (!r.state.pending && r.state.land.candidates.some((x) => x.id === "t1" && x.looked)) { walked = r.state; break; }
  }
  assert.ok(walked, "walked out to inspect t1");
  const vWalk = view(route, walked);
  const c1 = vWalk.land.candidates.find((x) => x.id === "t1");
  assert.equal(c1.looked, true);
  assert.equal(c1.lookerChecked, false);
  assert.equal(c1.poor, false, "seasonal marsh still appears dry on an autumn walk without a looker");
  assert.match(c1.walkNote, /dry|tamarack|ash/i);

  // Now hire a land looker: both seasonal marsh and yellow openings are exposed.
  const looked = step(route, walked, "hire-looker").state;
  const vLook = view(route, looked);
  const l1 = vLook.land.candidates.find((x) => x.id === "t1");
  const l2 = vLook.land.candidates.find((x) => x.id === "t2");
  assert.equal(l1.lookerChecked, true);
  assert.equal(l1.poor, true, "looker spots the seasonal marsh");
  assert.match(l1.lookerNote, /water|marsh|fever/i);
  assert.equal(l2.lookerChecked, true);
  assert.equal(l2.revealed.soilRate, 1, "looker recognizes yellow openings as 1st-rate soil");
  assert.match(l2.lookerNote, /yellow|wheat|first-rate/i);
});

test("real 1825-26 Mullett and Sibley quotes appear only in history notes with Preservica URLs and likely tag", () => {
  const { mullett, sibley } = data.text.officeNotes;
  assert.equal(mullett.confidence, "likely");
  assert.match(mullett.url, /^https:\/\/michigan\.access\.preservica\.com\//);
  assert.match(mullett.text, /37\.00 Enter swamp/);
  assert.match(mullett.source, /Mullett.*1825/i);
  assert.equal(sibley.confidence, "likely");
  assert.match(sibley.url, /^https:\/\/michigan\.access\.preservica\.com\//);
  assert.match(sibley.text, /Land rolling - Soil rich/);
  assert.match(sibley.source, /Sibley.*1826/i);

  // Arriving at Bronson emits a note beat carrying real 1825-26 field-note quotes.
  let s = driveUntil(started("vermont", "arr-note"), (st) => st.phase === "travel" && st.leg === "road");
  let sawSurveyNote = false;
  for (let i = 0; i < 60 && !s.over && s.phase !== "office"; i++) {
    const acts = availableActions(route, s).filter((a) => a.enabled);
    const a = acts.find((x) => x.type === "choose") ?? acts.find((x) => x.forward) ?? acts[0];
    const r = step(route, s, a);
    if (r.beats.some((b) => b.type === "note" && /Mullett|Sibley/.test(b.source))) sawSurveyNote = true;
    s = r.state;
  }
  assert.equal(s.phase, "office");
  assert.equal(sawSurveyNote, true, "reaching the land office delivers a real 1825-26 survey note to What really happened");
});

// ---- date-driven pool shrinkage ----------------------------------------------------

test("pool shrinks with date: early > mid > late book count, and prime share falls later in season", () => {
  const sample = (date) => {
    let total = 0;
    let prime = 0;
    let counts = [];
    for (let i = 0; i < 60; i++) {
      const s = started("vermont", `pool-${date}-${i}`);
      s.date = date;
      s.phase = "office";
      s.place = "bronson";
      const ctx = makeCtx(route, s);
      L.populateBook(ctx, { force: true });
      counts.push(s.land.candidates.length);
      for (const c of s.land.candidates) {
        total += 1;
        if (!c.poor) prime += 1;
      }
    }
    return { count: counts[0], primeShare: prime / total };
  };
  const early = sample("1836-10-10");
  const mid = sample("1836-11-01");
  const late = sample("1836-11-25");
  assert.equal(early.count, num("land.book.early"));
  assert.equal(mid.count, num("land.book.mid"));
  assert.equal(late.count, num("land.book.late"));
  assert.ok(early.count > mid.count && mid.count > late.count);
  assert.ok(early.primeShare > late.primeShare, `early ${early.primeShare.toFixed(2)} > late ${late.primeShare.toFixed(2)}`);
});

// ---- office options: walk + rival, speculator + PB6, Vorce $5 exchange -------------

test("walk out costs days, reveals tract, and risks a rival filing first (Hubbard)", () => {
  let sawRival = false;
  let sawWalked = false;
  let sawRivalNote = false;
  for (let i = 0; i < 40 && !(sawRival && sawWalked); i++) {
    const s = atOffice(`walk-rival-${i}`);
    s.purse.coin = P.cents(200);
    const cand = s.land.candidates[0];
    const walkAct = availableActions(route, s).find((a) => a.id === `walk:${cand.id}`);
    assert.ok(walkAct && walkAct.enabled && walkAct.days >= 1);
    const r = step(route, s, walkAct);
    assert.ok(r.state.day >= s.day + walkAct.days || r.state.over);
    if (r.beats.some((b) => b.cue === "conflict")) {
      sawRival = true;
      assert.ok(!r.state.land.candidates.some((c) => c.id === cand.id), "rival-taken tract removed");
      if (r.beats.some((b) => b.type === "note" && /Hubbard/.test(b.source))) sawRivalNote = true;
    } else if (r.state.land.candidates.some((c) => c.id === cand.id && c.looked)) {
      sawWalked = true;
    }
  }
  assert.ok(sawWalked, "walk out succeeds and reveals tract");
  assert.ok(sawRival, "rival occasionally files first during a walk-out");
  assert.ok(sawRivalNote, "Hubbard p. 95 note emitted on rival filing");
});

test("speculator markup buy: no queue wait, known dry tract, and accurate land.coin (PB6)", () => {
  const s = atOffice("spec-buy");
  assert.ok(s.land.specOffer, "office has a speculator offer");
  const specAct = availableActions(route, s).find((a) => a.id === "buy-spec");
  assert.ok(specAct, "buy-spec action offered");

  // Paid in paper -> land.coin is false.
  const paperState = structuredClone(s);
  paperState.purse = { coin: 0, notes: { ne: 0, ny: 0, mi: P.cents(600), il: 0 } };
  const rPaper = step(route, paperState, "buy-spec");
  assert.equal(rPaper.state.land.paid, true);
  assert.equal(rPaper.state.land.coin, false, "PB6: paid in paper");
  assert.equal(rPaper.state.land.tract.poor, false);
  assert.equal(rPaper.state.land.tract.known, true);

  // Paid wholly in coin -> land.coin is true.
  const coinState = structuredClone(s);
  coinState.purse = { coin: P.cents(600), notes: { ne: 0, ny: 0, mi: 0, il: 0 } };
  const rCoin = step(route, coinState, "buy-spec");
  assert.equal(rCoin.state.land.paid, true);
  assert.equal(rCoin.state.land.coin, true, "PB6: paid wholly in coin");
});

test("Vorce $5 exchange after a bad pick: costs $5 + days, returns to office with acreage credit, once only", () => {
  const s = atOffice("vorce-ex");
  s.purse = { coin: P.cents(200), notes: { ne: 0, ny: 0, mi: 0, il: 0 } };
  const badTract = {
    id: "t99", kind: "openings", landType: "marsh", soilRate: 3, water: "none",
    swampShare: 0.7, seasonalMarsh: false, timber: "thin", miles: 5, yellowOpenings: false,
    surveyStyle: "mullett", poor: true, known: false, looked: false, lookerChecked: false, via: "book",
  };
  badTract.notes = S.generateFieldNotes(badTract, "vorce-t99", "bronson");
  s.phase = "claim";
  s.place = "claim";
  s.land.paid = true;
  s.land.coin = true;
  s.land.acres = 80;
  s.land.tract = badTract;
  s.land.shelter = 10;

  const exAct = availableActions(route, s).find((a) => a.id === "exchange");
  assert.ok(exAct && exAct.enabled, "exchange offered on a poor claim");
  assert.equal(exAct.cost, P.cents(5));
  assert.equal(exAct.days, num("land.exchange.days"));

  const r = step(route, s, exAct);
  assert.equal(r.state.phase, "office");
  assert.equal(r.state.place, "bronson");
  assert.equal(r.state.land.paid, false);
  assert.equal(r.state.land.exchanged, true);
  assert.equal(r.state.land.exchangeAcres, 80);
  assert.equal(r.state.land.shelter, 0);
  assert.equal(s.purse.coin - r.state.purse.coin, P.cents(5));
  assert.ok(r.state.day >= s.day + num("land.exchange.days"));
  assert.ok(r.beats.some((b) => b.type === "note" && /Durant.*420/i.test(b.source)), "Vorce Durant p. 420 note emitted");

  // Re-entering for the replacement tract uses the 80-acre credit at $0 extra land cost.
  const repActs = availableActions(route, r.state).filter((a) => a.type === "apply" && a.tractId);
  assert.ok(repActs.length > 0 && repActs.every((a) => a.acres === 80 && a.cost === 0), "replacement entry uses credit at $0");

  // Once exchanged, exchange cannot be used a second time.
  const after = structuredClone(r.state);
  after.phase = "claim";
  after.place = "claim";
  after.land.paid = true;
  after.land.tract = badTract;
  assert.equal(availableActions(route, after).some((a) => a.id === "exchange"), false);
});

// ---- consequences: ague, buildRate, epilogue ---------------------------------------

test("consequences: swampShare raises ague risk, timber/swamp shape buildRate, land type shapes settled epilogue", () => {
  const base = atOffice("conseq");
  base.phase = "claim";
  base.place = "claim";
  base.date = "1836-10-15";
  base.vars.snowDate = "1836-12-01";
  base.land.paid = true;
  base.land.acres = 40;
  for (const p of base.party) { p.status = "well"; p.fatigue = 0; }

  const makeTract = (over) => ({
    id: "tx", kind: "openings", landType: "oak_openings", soilRate: 2, water: "stream",
    swampShare: 0, seasonalMarsh: false, timber: "good", miles: 8, yellowOpenings: false,
    surveyStyle: "mullett", poor: false, known: true, looked: true, lookerChecked: true, via: "book", ...over,
  });

  const dryState = structuredClone(base);
  dryState.land.tract = makeTract({ kind: "timber", landType: "beech_maple", timber: "heavy", soilRate: 1, swampShare: 0 });
  const openingsState = structuredClone(base);
  openingsState.land.tract = makeTract({ kind: "openings", landType: "oak_openings", timber: "good" });
  const plainsState = structuredClone(base);
  plainsState.land.tract = makeTract({ kind: "openings", landType: "burr_oak_plains", timber: "thin" });
  const prairieState = structuredClone(base);
  prairieState.land.tract = makeTract({ kind: "prairie", landType: "prairie", timber: "none", soilRate: 1 });
  const marshState = structuredClone(base);
  marshState.land.tract = makeTract({ kind: "openings", landType: "marsh", timber: "thin", soilRate: 3, swampShare: 0.7, poor: true });

  // Ague risk on marsh >> dry.
  const dryAgue = H.onsetRate(makeCtx(route, dryState), "ague", false, dryState.party[0]);
  const marshAgue = H.onsetRate(makeCtx(route, marshState), "ague", false, marshState.party[0]);
  assert.ok(marshAgue > dryAgue * 2.5, `marsh ague ${marshAgue} >> dry ${dryAgue}`);

  // Build rate: heavy timber > oak openings > burr-oak plains > prairie > marsh.
  const rTimber = L.buildRate(makeCtx(route, dryState));
  const rOpen = L.buildRate(makeCtx(route, openingsState));
  const rPlains = L.buildRate(makeCtx(route, plainsState));
  const rPrairie = L.buildRate(makeCtx(route, prairieState));
  const rMarsh = L.buildRate(makeCtx(route, marshState));
  assert.ok(rTimber > rOpen, `timber ${rTimber} > openings ${rOpen}`);
  assert.ok(rOpen > rPlains, `openings ${rOpen} > plains ${rPlains}`);
  assert.ok(rPlains > rPrairie, `plains ${rPlains} > prairie ${rPrairie}`);
  assert.ok(rOpen > rMarsh, `openings ${rOpen} > marsh ${rMarsh}`);

  // Settled epilogue reflects yellowOpenings vs marsh vs beech_maple.
  const finish = (st) => {
    const c = structuredClone(st);
    c.land.shelter = 99;
    const r = step(route, c, "build");
    return r.beats.find((b) => b.type === "end");
  };
  const yState = structuredClone(base);
  yState.land.tract = makeTract({ landType: "oak_openings", soilRate: 1, yellowOpenings: true });
  const endY = finish(yState);
  const endM = finish(marshState);
  const endT = finish(dryState);
  assert.match(endY.text, /yellow openings/i);
  assert.match(endM.text, /marsh|swamp/i);
  assert.match(endT.text, /walnut|sugar maple/i);
});

// ---- purity: deep-frozen state across C1 office/claim actions ----------------------

test("purity: C1 actions never mutate input state and keep plain JSON", () => {
  const s = atOffice("c1-pure");
  s.purse.coin = P.cents(400);
  const frozen = deepFreeze(structuredClone(s));
  const acts = availableActions(route, frozen);
  for (const id of [
    `walk:${s.land.candidates[0].id}`,
    "hire-looker",
    "buy-spec",
    `apply:${s.land.candidates[0].id}:40`,
    "explore",
    "plat",
  ]) {
    const a = acts.find((x) => x.id === id && x.enabled);
    assert.ok(a, `action ${id} enabled`);
    const r = step(route, frozen, a);
    assert.ok(isPlainJSON(r.state), `${id}: plain JSON`);
  }
});

// ---- heuristic sanity & 1,500-seed reading-gap simulation --------------------------

test("note-reading heuristic distinguishes sound timber/openings from swamps and seasonal marshes using only view() notes", () => {
  const good = {
    id: "g", miles: 12, known: false, looked: false, lookerChecked: false, poor: null,
    notes: S.generateFieldNotes({
      id: "g", kind: "timber", landType: "beech_maple", soilRate: 1, water: "spring",
      swampShare: 0, seasonalMarsh: false, timber: "heavy", miles: 12, yellowOpenings: false, surveyStyle: "mullett",
    }, "h-good", "bronson"),
  };
  const bad = {
    id: "b", miles: 5, known: false, looked: false, lookerChecked: false, poor: null,
    notes: S.generateFieldNotes({
      id: "b", kind: "openings", landType: "marsh", soilRate: 3, water: "none",
      swampShare: 0.7, seasonalMarsh: false, timber: "thin", miles: 5, yellowOpenings: false, surveyStyle: "mullett",
    }, "h-bad", "bronson"),
  };
  const seasonal = {
    id: "sm", miles: 6, known: false, looked: false, lookerChecked: false, poor: null,
    notes: S.generateFieldNotes({
      id: "sm", kind: "openings", landType: "marsh", soilRate: 3, water: "none",
      swampShare: 0.6, seasonalMarsh: true, timber: "thin", miles: 6, yellowOpenings: false, surveyStyle: "sibley",
    }, "h-sm", "bronson"),
  };
  assert.ok(scoreNotes(good) > scoreNotes(bad), `good ${scoreNotes(good)} > bad ${scoreNotes(bad)}`);
  assert.ok(scoreNotes(good) > scoreNotes(seasonal), `good ${scoreNotes(good)} > seasonal ${scoreNotes(seasonal)}`);
});

test("C1 reading gap (1,500 seeds): careful note-reading beats careless nearest-tract pick by >= 8 percentage points on tier 2", () => {
  const readRes = simulate(route, "carefulReading", 1500, "c1gap");
  const nearRes = simulate(route, "nearestPick", 1500, "c1gap");
  const rSum = tierSummary(readRes);
  const nSum = tierSummary(nearRes);
  const gap = (rSum.t2 - nSum.t2) * 100;
  console.log(`\nC1 reading gap (n=1500): carefulReading tier 2 ${(rSum.t2 * 100).toFixed(1)}% (tier >=1 ${(rSum.t1 * 100).toFixed(1)}%) vs nearestPick tier 2 ${(nSum.t2 * 100).toFixed(1)}% (tier >=1 ${(nSum.t1 * 100).toFixed(1)}%) — gap +${gap.toFixed(1)} pp`);
  assert.ok(gap >= 8, `reading gap ${gap.toFixed(1)} pp < 8 pp (carefulReading ${(rSum.t2 * 100).toFixed(1)}% vs nearestPick ${(nSum.t2 * 100).toFixed(1)}%)`);
});
