// Phase C2 ("Raise the cabin" minigame):
// first shelter (wagon / pole shanty / neighbour's house), log cutting across land
// types & solo penalty, neighbour raising bee (whiskey vs coffee & doughnuts, storm
// stranding), hired hands ($1/day + $3 raising hands), walls raising, 3 roof types
// (bark, oak shakes, shingles with 15c/lb nails & frost slowdown), clay chinking
// blocked after hard freeze, finishing (floor, door, window, chimney), move-in
// unfinished fallback, Tier 2 walls+roof rule, winter health & epilogue, save
// validation, deep-frozen purity, and the 1,500-seed C2 planning-gap simulation.

import test from "node:test";
import assert from "node:assert/strict";
import { availableActions, makeCtx, newGame, step, view } from "../../engine/engine.js";
import { deserialize, serialize } from "../../engine/save.js";
import { isPlainJSON } from "../../engine/state.js";
import * as P from "../mechanics/purse.js";
import * as C from "../mechanics/cabin.js";
import * as Pa from "../mechanics/paths.js";
import { arrange } from "../ui/actions.js";
import { loadRouteFromDisk, readData } from "./load.mjs";
import { simulate, tierSummary } from "./simulate.mjs";

const route = loadRouteFromDisk();
const data = readData();
const num = route.num;

function deepFreeze(x) {
  if (x && typeof x === "object") {
    Object.freeze(x);
    for (const v of Object.values(x)) deepFreeze(v);
  }
  return x;
}

function claimState(seed = "c2", over = {}) {
  const { state } = newGame(route, { seed });
  const s = step(route, state, { id: "start:vermont" }).state;
  s.phase = "claim";
  s.place = "claim";
  s.leg = null;
  s.flags.reachedBronson = true;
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
  s.land.acres = 40;
  s.land.shelter = 0;
  s.land.cabin = C.newCabin();
  s.land.tract = {
    id: "t1",
    kind: over.kind ?? "openings",
    landType: over.landType ?? "oak_openings",
    soilRate: over.soilRate ?? 2,
    water: "stream",
    swampShare: over.swampShare ?? 0,
    seasonalMarsh: false,
    timber: over.timber ?? "good",
    miles: 8,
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

// ---- C2 data & citations ------------------------------------------------------------

test("C2 numbers: sourced r4 figures carry citations & URLs; r4 §11 UNRESOLVED items stay invented", () => {
  const byId = new Map(data.numbers.map((n) => [n.id, n]));
  assert.equal(byId.get("cabin.logs.twoMenDays").tag, "src");
  assert.equal(byId.get("cabin.logs.twoMenDays").value, 6);
  assert.match(byId.get("cabin.logs.twoMenDays").source, /Lawrence.*364/i);

  assert.equal(byId.get("cabin.hands.raiseCost").tag, "src");
  assert.equal(byId.get("cabin.hands.raiseCost").value, 3);
  assert.match(byId.get("cabin.hands.raiseCost").source, /Calhoun.*82/i);

  assert.equal(byId.get("cabin.nails.priceLb").tag, "src");
  assert.equal(byId.get("cabin.nails.priceLb").value, 0.15);
  assert.match(byId.get("cabin.nails.priceLb").source, /Lawrence.*372/i);

  assert.equal(byId.get("cabin.invite.days").tag, "src");
  assert.equal(byId.get("cabin.shanty.days").tag, "src");

  for (const id of [
    "cabin.logs.soloMult",
    "cabin.bee.whiskeyHeads",
    "cabin.bee.coffeeHeads",
    "cabin.freezeOffset.min",
    "cabin.freezeOffset.max",
  ]) {
    assert.equal(byId.get(id).tag, "invented", `${id} must stay invented`);
    assert.match(byId.get(id).note, /r4 §11|UNRESOLVED/i, `${id} note cites r4 §11`);
  }
});

// ---- Stage 1: First shelter (wagon vs shanty vs neighbour's house) ------------------

test("Stage 1: pole shanty built in 1 day cuts cold exposure; sharing neighbour's house eliminates cold at crowding risk", () => {
  const s = claimState("shanty", { date: "1836-11-22", snowDate: "1836-11-20", freezeDate: "1836-11-20", winterDate: "1836-12-08" });
  assert.equal(s.land.cabin.firstShelter, "wagon");
  const wagonCold = C.coldExposure(s, num, false);
  assert.equal(wagonCold, 1);

  const shantyAct = availableActions(route, s).find((a) => a.id === "cabin:shanty");
  assert.ok(shantyAct && shantyAct.enabled && shantyAct.days === 1);
  const rShanty = step(route, s, shantyAct);
  assert.equal(rShanty.state.land.cabin.firstShelter, "shanty");
  assert.ok(rShanty.beats.some((b) => b.type === "note" && /Lawrence|Kirkland/.test(b.source)));
  const shantyCold = C.coldExposure(rShanty.state, num, false);
  assert.ok(shantyCold < wagonCold && shantyCold > 0, `shanty cold ${shantyCold} < wagon ${wagonCold}`);

  const shareAct = availableActions(route, s).find((a) => a.id === "cabin:share");
  assert.ok(shareAct && shareAct.enabled);
  const rShare = step(route, s, shareAct);
  assert.equal(rShare.state.land.cabin.firstShelter, "shared");
  assert.equal(C.coldExposure(rShare.state, num, false), 0, "neighbour's house shields from cold");
  assert.equal(C.isCrowdedShelter(rShare.state), true, "neighbour's house carries crowding illness risk");
  assert.ok(rShare.beats.some((b) => b.type === "note" && /Calhoun|Barber/.test(b.source)));
});

// ---- Stage 2: Cut logs (timber vs openings vs prairie, hired hands, solo penalty) ---

test("Stage 2: log cutting is faster on heavy timber than prairie; hired hands speed cutting; solo worker is slower", () => {
  const timberS = claimState("logs-t", { kind: "timber", landType: "beech_maple", timber: "heavy" });
  const openS = claimState("logs-o", { kind: "openings", landType: "oak_openings", timber: "good" });
  const prairieS = claimState("logs-p", { kind: "prairie", landType: "prairie", timber: "none" });
  const soloS = claimState("logs-s", { kind: "openings", landType: "oak_openings", timber: "good" });
  for (let i = 1; i < soloS.party.length; i++) soloS.party[i].status = "dead"; // 1 able adult alone

  const rTimber = C.logDayProgress(makeCtx(route, timberS), 0);
  const rOpen = C.logDayProgress(makeCtx(route, openS), 0);
  const rPrairie = C.logDayProgress(makeCtx(route, prairieS), 0);
  const rHands = C.logDayProgress(makeCtx(route, openS), num("hands.count"));
  const rSolo = C.logDayProgress(makeCtx(route, soloS), 0);

  assert.ok(rTimber > rOpen, `timber ${rTimber} > openings ${rOpen}`);
  assert.ok(rOpen > rPrairie, `openings ${rOpen} > prairie ${rPrairie}`);
  assert.ok(rHands > rOpen, `with hands ${rHands} > alone ${rOpen}`);
  assert.ok(rSolo < rOpen * 0.4, `solo ${rSolo} << family ${rOpen}`);

  // Stepping build advances cabin.logs and keeps land.shelter synced (0..40 for logs).
  const after = step(route, openS, "build").state;
  assert.ok(after.land.cabin.logs > 0);
  assert.ok(after.land.shelter > 0 && after.land.shelter <= 40);

  // Hiring hands costs $1/day per hand + board rations.
  const hireAct = availableActions(route, openS).find((a) => a.id === "hire-hands");
  assert.equal(hireAct.cost, P.cents(num("wage.day") * num("hands.count") * num("build.days")));
  const afterHire = step(route, openS, hireAct).state;
  assert.equal(openS.purse.coin - afterHire.purse.coin, hireAct.cost);
  assert.ok(afterHire.land.cabin.logs > after.land.cabin.logs, "hired hands cut more logs");
});

// ---- Stage 3 & 4: Invite neighbours, raising bee (whiskey/coffee/storm), $3 hands ---

test("Stage 3 & 4: inviting neighbours costs 1 day; whiskey vs coffee raising bee; snowstorm stranding; $3 raising hands", () => {
  const s = claimState("bee-base");
  s.land.cabin.logs = 100;
  s.land.shelter = 40;

  // Whiskey invite takes 1 day and sets bee.day.
  const invW = availableActions(route, s).find((a) => a.id === "cabin:invite:whiskey");
  assert.ok(invW && invW.enabled && invW.days === 1);
  const rInvW = step(route, s, invW);
  const afterInvW = rInvW.state;
  assert.equal(afterInvW.land.cabin.bee.refresh, "whiskey");
  assert.equal(afterInvW.land.cabin.bee.done, false);
  assert.ok(afterInvW.land.cabin.bee.day > afterInvW.day);

  // Wait until bee.day and run whiskey bee across seeds to see full raise + occasional injury.
  let sawFullW = false;
  let sawInjW = false;
  let sawNoteW = rInvW.beats.some((b) => b.type === "note" && /Durant|Kirkland/.test(b.source));
  for (let i = 0; i < 40; i++) {
    const c = structuredClone(afterInvW);
    c.day = c.land.cabin.bee.day;
    c.pending = null;
    c.rng.s = (c.rng.s + i * 7919) >>> 0;
    const r = step(route, c, "cabin:bee");
    if (r.state.land.cabin.courses === num("cabin.courses")) sawFullW = true;
    if (r.state.party.some((p) => p.illness?.kind === "injury" || p.health < 100)) sawInjW = true;
    if (r.beats.some((b) => b.type === "note" && /Durant|Kirkland/.test(b.source))) sawNoteW = true;
  }
  assert.ok(sawFullW, "whiskey bee raises all 10 courses");
  assert.ok(sawInjW, "whiskey bee carries injury risk (Kirkland p. 71)");
  assert.ok(sawNoteW, "raising bee emits sourced history note");

  // Coffee & doughnuts: no whiskey injury, but occasional short crew / partial raising.
  const invC = availableActions(route, s).find((a) => a.id === "cabin:invite:coffee");
  const afterInvC = step(route, s, invC).state;
  assert.equal(afterInvC.land.cabin.bee.refresh, "coffee");
  let sawFullC = false;
  let sawShortC = false;
  let sawInjC = false;
  for (let i = 0; i < 40; i++) {
    const c = structuredClone(afterInvC);
    c.day = c.land.cabin.bee.day;
    c.pending = null;
    c.rng.s = (c.rng.s + i * 3571) >>> 0;
    const r = step(route, c, "cabin:bee");
    if (r.state.land.cabin.courses === num("cabin.courses")) sawFullC = true;
    else if (r.state.land.cabin.courses > 0) sawShortC = true;
    if (r.state.party.some((p) => p.illness?.kind === "injury")) sawInjC = true;
  }
  assert.ok(sawFullC && sawShortC, "coffee raising sometimes succeeds, sometimes draws too few hands");
  assert.equal(sawInjC, false, "temperance raising has no whiskey injury");

  // Snowstorm stranding during raising bee (Dec 1835 Branch County, PC18 Lawrence p. 365).
  let sawStranded = false;
  for (let i = 0; i < 50 && !sawStranded; i++) {
    const c = structuredClone(afterInvW);
    c.date = "1836-11-22";
    c.vars.snowDate = "1836-11-20";
    c.vars.winterDate = "1836-12-08";
    c.day = c.land.cabin.bee.day;
    c.pending = null;
    c.rng.s = (c.rng.s + i * 2713) >>> 0;
    const r = step(route, c, "cabin:bee");
    if (r.state.land.cabin.bee.stranded) sawStranded = true;
  }
  assert.ok(sawStranded, "snowstorm can strand raising neighbours");

  // Hired raising hands: $3 flat (Comings 1831), raises walls in 1 day.
  const raiseHands = availableActions(route, s).find((a) => a.id === "hire-hands");
  assert.equal(raiseHands.cost, P.cents(3));
  assert.equal(raiseHands.days, 1);
  const rRaise = step(route, s, raiseHands);
  assert.equal(s.purse.coin - rRaise.state.purse.coin, P.cents(3));
  assert.equal(rRaise.state.land.cabin.courses, num("cabin.courses"));
  assert.equal(rRaise.state.land.shelter, 75);

  // Rolling logs alone without neighbours or raising hands is slower and more tiring.
  const alone = step(route, s, "build").state;
  assert.ok(alone.land.cabin.courses > 0 && alone.land.cabin.courses < num("cabin.courses"), `alone raised ${alone.land.cabin.courses} courses (< 10)`);
  assert.ok(alone.party[0].fatigue > 0, "rolling logs alone tires the family");
});

// ---- Stage 5: Roofs (bark, oak shakes, shingles w/ 15c/lb nails & frost slowdown) ---

test("Stage 5: bark roof finishes in 1 day; oak shakes cost $0; shingles charge 15c/lb nails and slow in hard frost", () => {
  const s = claimState("roof", { date: "1836-10-25", snowDate: "1836-11-20", freezeDate: "1836-11-18" });
  s.land.cabin.logs = 100;
  s.land.cabin.courses = num("cabin.courses");
  s.land.shelter = 75;

  // Bark roof: 1 day, immediately roofed.
  const barkAct = availableActions(route, s).find((a) => a.id === "cabin:roof:bark");
  assert.ok(barkAct && barkAct.enabled && barkAct.days === 1);
  const rBark = step(route, s, barkAct);
  assert.equal(rBark.state.land.cabin.roof, "bark");
  assert.equal(rBark.state.land.shelter, 100);
  assert.equal(rBark.state.over, null, "roofing does not force immediate end before finishing/move-in");

  // Oak shakes: $0 nails, moderate progress.
  const shakesAct = availableActions(route, s).find((a) => a.id === "cabin:roof:shakes");
  assert.ok(shakesAct && shakesAct.enabled && !shakesAct.cost);
  let sh = s;
  for (let i = 0; i < 6 && !sh.land.cabin.roof && !sh.over; i++) {
    const a = availableActions(route, sh).find((x) => x.id === "cabin:roof:shakes" || x.type === "choose");
    sh = step(route, sh, a).state;
  }
  assert.equal(sh.land.cabin.roof, "shakes");
  assert.equal(sh.purse.coin, s.purse.coin, "oak shakes require no nails");

  // Oak shingles: charges nails at 15c/lb once, and frost slows progress.
  const nailCost = P.cents(num("cabin.nails.priceLb") * num("cabin.nails.lbs"));
  const shinAct = availableActions(route, s).find((a) => a.id === "cabin:roof:shingles");
  assert.ok(shinAct && shinAct.enabled && shinAct.cost === nailCost);
  const warmShin = step(route, s, shinAct).state;
  assert.equal(s.purse.coin - warmShin.purse.coin, nailCost, "nails charged at 15c/lb");

  const frostS = claimState("roof-frost", { date: "1836-11-22", snowDate: "1836-11-20", freezeDate: "1836-11-18", winterDate: "1836-12-10" });
  frostS.land.cabin.logs = 100;
  frostS.land.cabin.courses = num("cabin.courses");
  frostS.land.shelter = 75;
  const warmRate = C.roofDayProgress(makeCtx(route, s), "shingles", 0);
  const frostRate = C.roofDayProgress(makeCtx(route, frostS), "shingles", 0);
  assert.ok(frostRate < warmRate, `frost shingle rate ${frostRate} < warm ${warmRate}`);
});

// ---- Stage 6 & 7: Chinking before/after freeze + floor, door, window, chimney -------

test("Stage 6 & 7: clay chinking works before freezeDate and is blocked after; finishing actions update cabin state", () => {
  const warm = claimState("chink-warm", { date: "1836-11-10", freezeDate: "1836-11-18", snowDate: "1836-11-20", winterDate: "1836-12-05" });
  warm.land.cabin.logs = 100;
  warm.land.cabin.courses = num("cabin.courses");
  warm.land.cabin.roof = "shakes";
  warm.land.cabin.roofWork = 100;
  warm.land.shelter = 100;

  const chinkWarm = availableActions(route, warm).find((a) => a.id === "cabin:chink");
  assert.ok(chinkWarm && chinkWarm.enabled, "chinking enabled before hard freeze");
  let s = step(route, warm, chinkWarm).state;
  assert.equal(s.land.cabin.chinked, true);

  // After hard freeze, chinking is disabled with frost explanation.
  const cold = structuredClone(warm);
  cold.date = "1836-11-19";
  const chinkCold = availableActions(route, cold).find((a) => a.id === "cabin:chink");
  assert.ok(chinkCold && chinkCold.enabled === false, "chinking disabled after hard freeze");
  assert.match(chinkCold.reason, /froze|clay/i);

  // Finishing: puncheon floor, plank door, oiled paper or glass window, stick-and-clay chimney.
  const stepCalm = (st, id) => {
    st.pending = null;
    return step(route, st, id).state;
  };
  s = stepCalm(s, "cabin:floor");
  assert.equal(s.land.cabin.floor, "puncheon");
  s = stepCalm(s, "cabin:door");
  assert.equal(s.land.cabin.door, "plank");
  const paperCopy = stepCalm(structuredClone(s), "cabin:window:paper");
  assert.equal(paperCopy.land.cabin.window, "paper");
  const glassBefore = s.purse.coin;
  s = stepCalm(s, "cabin:window:glass");
  assert.equal(s.land.cabin.window, "glass");
  assert.equal(glassBefore - s.purse.coin, P.cents(num("cabin.glass.cost")));
  // Building the last item (chimney) completes the cabin cleanly.
  const doneRes = step(route, s, "cabin:chimney");
  assert.equal(doneRes.state.land.cabin.chimney, true);
  assert.equal(doneRes.state.over?.outcome, "settled");
});

// ---- Tier 2 rule, move-in unfinished, winter arrival, winter health & epilogue ------

test("Tier 2 rule: walls + roof up counts as settled (even if winterDate arrives or moving in unfinished); unfinished raises winter risk", () => {
  // 1. Moving in unfinished: walls + bark roof only, no chinking/door/window/chimney.
  const s = claimState("unfin");
  s.land.cabin.logs = 100;
  s.land.cabin.courses = num("cabin.courses");
  s.land.cabin.roof = "bark";
  s.land.cabin.roofWork = 100;
  s.land.shelter = 100;

  const moveAct = availableActions(route, s).find((a) => a.id === "cabin:move-in");
  assert.ok(moveAct && moveAct.enabled);
  const rMove = step(route, s, moveAct);
  assert.equal(rMove.state.over?.outcome, "settled", "moving in unfinished counts as settled");
  assert.ok(rMove.beats.some((b) => b.type === "note" && /Kirkland/.test(b.source)), "Kirkland unfinished-cabin note emitted");
  const endBeat = rMove.beats.find((b) => b.type === "end");
  assert.match(endBeat.text, /bark|door|window|chimney|quilt/i, "epilogue reflects unfinished/bark cabin state");

  // 2. If winterDate arrives while walls + roof are ALREADY up, endOf treats it as settled (NEVER roofless!).
  const wRoof = claimState("winter-roofed", { date: "1836-12-04", snowDate: "1836-11-19", freezeDate: "1836-11-18", winterDate: "1836-12-05" });
  wRoof.land.cabin.logs = 100;
  wRoof.land.cabin.courses = num("cabin.courses");
  wRoof.land.cabin.roof = "shakes";
  wRoof.land.cabin.roofWork = 100;
  wRoof.land.cabin.chinked = true;
  wRoof.land.shelter = 100;
  const rWinterRoof = step(route, wRoof, "cabin:door");
  assert.equal(rWinterRoof.state.over?.outcome, "settled", "winterDate with walls+roof already up is settled, never roofless");

  // 3. If winterDate arrives BEFORE roof is up, outcome is roofless.
  const wNoRoof = claimState("winter-noroof", { date: "1836-12-04", snowDate: "1836-11-19", freezeDate: "1836-11-18", winterDate: "1836-12-05" });
  wNoRoof.land.cabin.logs = 100;
  wNoRoof.land.cabin.courses = num("cabin.courses");
  wNoRoof.land.shelter = 75;
  const rWinterNoRoof = step(route, wNoRoof, "rest");
  assert.equal(rWinterNoRoof.state.over?.outcome, "roofless");

  // 4. Winter risk comparison: unfinished bark cabin suffers winter illness/deaths far more often than tight shakes cabin.
  let barkDeaths = 0;
  let tightDeaths = 0;
  for (let i = 0; i < 120; i++) {
    const b = claimState(`wr-b-${i}`);
    b.land.cabin.logs = 100;
    b.land.cabin.courses = num("cabin.courses");
    b.land.cabin.roof = "bark";
    b.land.cabin.roofWork = 100;
    b.land.shelter = 100;
    const rb = step(route, b, "cabin:move-in");
    if (rb.state.party.some((p) => p.status === "dead")) barkDeaths += 1;

    const t = claimState(`wr-t-${i}`);
    t.land.cabin.logs = 100;
    t.land.cabin.courses = num("cabin.courses");
    t.land.cabin.roof = "shakes";
    t.land.cabin.roofWork = 100;
    t.land.cabin.chinked = true;
    t.land.cabin.door = "plank";
    t.land.cabin.chimney = true;
    t.land.cabin.window = "paper";
    t.land.shelter = 100;
    const rt = step(route, t, "cabin:move-in");
    if (rt.state.party.some((p) => p.status === "dead")) tightDeaths += 1;
  }
  assert.ok(barkDeaths >= 15, `unfinished bark winter deaths ${barkDeaths} should be substantial`);
  assert.equal(tightDeaths, 0, `tight chinked shakes cabin had ${tightDeaths} winter deaths`);
  assert.equal(Pa.tierOf(wRoof, num, "settled"), 2);
});

// ---- Save/load validation & deep-frozen purity --------------------------------------

test("save/load validation and deep-frozen purity for C2 cabin state", () => {
  const s = claimState("c2-save");
  s.land.cabin.logs = 60;
  s.land.cabin.firstShelter = "shanty";
  s.land.cabin.bee = { day: s.day + 2, refresh: "whiskey", done: false, stranded: false };
  const saved = serialize(s);
  assert.equal(deserialize(route, saved).ok, true);

  for (const mutate of [
    (x) => { x.land.cabin = "bad"; },
    (x) => { x.land.cabin.firstShelter = "tent"; },
    (x) => { x.land.cabin.logs = 150; },
    (x) => { x.land.cabin.courses = -1; },
    (x) => { x.land.cabin.roof = "tin"; },
    (x) => { x.land.cabin.floor = "marble"; },
    (x) => { x.land.cabin.door = "oak"; },
    (x) => { x.land.cabin.window = "stained"; },
    (x) => { x.land.cabin.chinked = "yes"; },
    (x) => { x.land.cabin.chimney = 1; },
    (x) => { x.land.cabin.bee = { day: "soon", refresh: "rum", done: false, stranded: false }; },
    (x) => { x.vars.freezeDate = "not-a-date"; },
  ]) {
    const c = structuredClone(s);
    mutate(c);
    assert.deepEqual(deserialize(route, serialize(c)), { ok: false, reason: "damaged" });
  }

  // Deep-frozen purity across C2 actions.
  const frozen = deepFreeze(structuredClone(claimState("c2-pure")));
  for (const id of ["build", "hire-hands", "cabin:shanty", "cabin:share", "rest"]) {
    const a = availableActions(route, frozen).find((x) => x.id === id && x.enabled);
    assert.ok(a, `action ${id} offered`);
    const r = step(route, frozen, a);
    assert.ok(isPlainJSON(r.state), `${id}: plain JSON`);
  }

  // Action bar stays uncluttered (<= 5 top items) across all cabin stages.
  for (const [label, patch] of [
    ["logs", {}],
    ["walls", { logs: 100, courses: 0 }],
    ["roof", { logs: 100, courses: 10 }],
    ["roofed", { logs: 100, courses: 10, roof: "shakes", roofWork: 100 }],
  ]) {
    const st = claimState(`ui-${label}`);
    Object.assign(st.land.cabin, patch);
    const top = arrange(availableActions(route, st));
    assert.ok(top.length <= 5, `${label} stage has ${top.length} top items (max 5)`);
  }
});

// ---- C2 Planning-gap simulation (1,500 seeds) ---------------------------------------

test("C2 planning gap (1,500 seeds): careful cabin planning beats careless building by >= 8 percentage points on tier 2", () => {
  const planRes = simulate(route, "carefulBuild", 1500, "c2gap");
  const rashRes = simulate(route, "carelessBuild", 1500, "c2gap");
  const pSum = tierSummary(planRes);
  const rSum = tierSummary(rashRes);
  const gap = (pSum.t2 - rSum.t2) * 100;
  console.log(`\nC2 planning gap (n=1500): carefulBuild tier 2 ${(pSum.t2 * 100).toFixed(1)}% (tier >=1 ${(pSum.t1 * 100).toFixed(1)}%) vs carelessBuild tier 2 ${(rSum.t2 * 100).toFixed(1)}% (tier >=1 ${(rSum.t1 * 100).toFixed(1)}%) — gap +${gap.toFixed(1)} pp`);
  assert.ok(gap >= 8, `planning gap ${gap.toFixed(1)} pp < 8 pp (carefulBuild ${(pSum.t2 * 100).toFixed(1)}% vs carelessBuild ${(rSum.t2 * 100).toFixed(1)}%)`);
});
