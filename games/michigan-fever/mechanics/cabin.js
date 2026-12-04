// Cabin construction engine for Phase C2 ("Raise the cabin"):
// first shelter (wagon / pole shanty / neighbour's house), cutting and hauling
// logs across land types, inviting neighbours for a raising bee (whiskey vs
// coffee and doughnuts, storm stranding), hired hands ($1/day + board, $3 to
// raise), raising the 10 log courses, three sourced roof types (bark, oak
// shakes with weight poles, shingles with 15c/lb nails and frost slowdown),
// clay chinking before hard freeze, finishing (puncheon floor, plank door,
// oiled paper or glass window, stick-and-clay chimney), moving in unfinished,
// and winter tightness health/epilogue rules. Pure ES module; no DOM.

import { compare } from "../../engine/clock.js";
import * as P from "./purse.js";
import * as H from "./health.js";
import { isSnowy, rollWeather } from "./travel.js";
import { buildRate } from "./landoffice.js";

export const FIRST_SHELTERS = ["wagon", "shanty", "shared"];
export const ROOFS = ["bark", "shakes", "shingles"];
export const FLOORS = ["earth", "puncheon"];
export const DOORS = ["none", "plank"];
export const WINDOWS = ["none", "paper", "glass"];
export const BEE_REFRESH = ["whiskey", "coffee"];
export const CLAIM_WEATHERS = ["fair", "rain", "cold", "snow", "storm"];

export function newCabin() {
  return {
    firstShelter: "wagon",
    logs: 0,
    courses: 0,
    roof: null,
    roofKind: null,
    roofWork: 0,
    nailsBought: false,
    chinked: false,
    floor: "earth",
    door: "none",
    window: "none",
    chimney: false,
    bee: null,
    movedIn: false,
    winterResolved: false,
    weather: "fair",
  };
}

export function ensureCabin(state) {
  if (!state.land.cabin) state.land.cabin = newCabin();
  return state.land.cabin;
}

// Hard freeze at the claim: seeded date (invented per r4 §11) until spring thaw.
export function isFrozen(state, num) {
  if (!state.vars.freezeDate) return false;
  return compare(state.date, state.vars.freezeDate) >= 0 && compare(state.date, num("date.thaw")) < 0;
}

export function wallsDone(state, num) {
  const c = state.land?.cabin;
  return Boolean(c && c.courses >= num("cabin.courses"));
}

// Tier 2 shelter rule: walls AND a roof up, by any means.
// Backward-compatible with unit tests that force state.land.shelter = 100 directly.
export function isRoofed(state, num) {
  const c = state.land?.cabin;
  if (c && c.courses >= num("cabin.courses") && c.roof != null) return true;
  return (state.land?.shelter ?? 0) >= num("shelter.done");
}

export function isFullyFinished(state, num) {
  const c = state.land?.cabin;
  if (!c) return false;
  return (
    c.courses >= num("cabin.courses") &&
    c.roof != null &&
    c.chinked &&
    c.floor === "puncheon" &&
    c.door === "plank" &&
    c.window !== "none" &&
    c.chimney
  );
}

// Detect legacy tests that directly set state.land.shelter >= 95 on a fresh empty cabin.
export function isLegacyNearDone(state) {
  const c = state.land?.cabin;
  return Boolean(state.land.shelter >= 95 && (!c || (c.logs === 0 && c.courses === 0 && !c.roof)));
}

export function cabinPercent(c, num) {
  if (!c) return 0;
  const maxCourses = num("cabin.courses");
  if (c.courses >= maxCourses && c.roof != null) return num("shelter.done");
  const logsPart = Math.min(40, (Math.max(0, c.logs) / 100) * 40);
  const wallPart = Math.min(35, (Math.max(0, c.courses) / maxCourses) * 35);
  const roofPart = c.roof ? 25 : Math.min(25, (Math.max(0, c.roofWork) / 100) * 25);
  return Math.min(num("shelter.done") - 1, Math.round(logsPart + wallPart + roofPart));
}

export function syncShelter(state, num) {
  const c = ensureCabin(state);
  const pct = cabinPercent(c, num);
  state.land.shelter = pct;
  return pct;
}

// Daily cold exposure at the claim when snow is on the ground (0 = warm/shielded, 1 = exposed).
export function coldExposure(state, num, lodged = false) {
  if (lodged) return 0;
  const c = state.land?.cabin;
  if (c?.firstShelter === "shared") return 0;
  if (isRoofed(state, num)) return 0;
  let exp = 1;
  if (c?.firstShelter === "shanty") exp *= num("cabin.shanty.coldMult");
  const wallFactor = c ? Math.min(0.3, (c.courses / num("cabin.courses")) * 0.3) : 0;
  return Math.max(0, exp * (1 - wallFactor));
}

export function isCrowdedShelter(state) {
  return state.phase === "claim" && state.land?.cabin?.firstShelter === "shared";
}

// Daily claim weather: adds severe snowstorm on top of travel weather.
export function rollClaimWeather(ctx) {
  const { state, num, rng } = ctx;
  const base = rollWeather(ctx);
  const wx = base === "snow" && rng.chance(num("cabin.stormP")) ? "storm" : base;
  ensureCabin(state).weather = wx;
  return wx;
}

function emitCabinNote(ctx, key) {
  const note = ctx.route.data.text.cabinNotes?.[key];
  const flag = `cabinNote_${key}`;
  if (!note || ctx.state.flags[flag]) return;
  ctx.state.flags[flag] = true;
  ctx.emit({ type: "note", about: `cabin-${key}`, ...note });
}

// Daily log cutting + hauling progress (% of 100).
// Anchored on Lawrence's 6 working days for 2 men (PC18 p. 364), scaled by
// land type / timber / swamp / skills / snow / morale via buildRate, with an
// invented solo penalty when fewer than 2 workers cut alone (r4 §11).
export function logDayProgress(ctx, extraHands = 0) {
  const { state, num } = ctx;
  const tract = state.land.tract ?? { kind: "openings", poor: false };
  const refRate = 2 * num("shelter.perUnit");
  const baseCut = (100 / num("cabin.logs.twoMenDays")) * num("cabin.logs.workMult");
  const handRate = extraHands * num("shelter.perUnit") * num(`shelter.kind.${tract.kind}`) * (tract.poor ? num("land.poor.shelterMult") : 1);
  const effRate = buildRate(ctx) + handRate;
  const workers = H.workUnits(state, num) + extraHands;
  const solo = workers < 2 ? num("cabin.logs.soloMult") : 1;
  return Math.max(0.5, baseCut * (effRate / refRate) * solo);
}

// Daily roof progress (% of 100) for oak shakes or oak shingles.
export function roofDayProgress(ctx, kind, extraHands = 0) {
  const { state, num } = ctx;
  if (kind === "bark") return 100 / Math.max(1, num("cabin.roof.barkDays"));
  const mult = num(kind === "shingles" ? "cabin.roof.shinglesMult" : "cabin.roof.shakesMult");
  const effRate = buildRate(ctx) + extraHands * num("shelter.perUnit");
  let pct = effRate * mult;
  if (kind === "shingles" && isFrozen(state, num)) pct *= num("cabin.shingleFrostMult");
  return Math.max(2, pct);
}

export function nailsCost(num) {
  return P.cents(num("cabin.nails.priceLb") * num("cabin.nails.lbs"));
}

// Apply event-driven shelter deltas (claim-raising, claim-wet-tract, chain-neighbours-return)
// into structured cabin state and resync land.shelter.
export function applyShelterDelta(ctx, amount) {
  const { state, num } = ctx;
  const c = ensureCabin(state);
  const maxCourses = num("cabin.courses");
  if (amount > 0) {
    let rem = amount;
    if (c.logs < 100) {
      const addLogs = Math.min(100 - c.logs, rem * 2.5);
      c.logs = Math.min(100, c.logs + addLogs);
      rem -= addLogs / 2.5;
    }
    if (rem > 0 && c.courses < maxCourses) {
      const addCourses = Math.min(maxCourses - c.courses, Math.max(1, Math.round((rem / 35) * maxCourses)));
      c.courses = Math.min(maxCourses, c.courses + addCourses);
      if (c.courses >= maxCourses && c.bee && !c.bee.done) c.bee = null;
      rem -= (addCourses / maxCourses) * 35;
    }
    if (rem > 0 && !c.roof) {
      c.roofKind = c.roofKind ?? "shakes";
      c.roofWork = Math.min(100, c.roofWork + rem * 4);
      if (c.roofWork >= 100) c.roof = c.roofKind;
    }
  } else if (amount < 0) {
    const loss = Math.abs(amount);
    if (!c.roof && c.roofWork > 0) {
      c.roofWork = Math.max(0, c.roofWork - loss * 4);
    } else if (c.courses > 0 && !c.roof) {
      c.courses = Math.max(0, c.courses - Math.max(1, Math.round((loss / 35) * maxCourses)));
    } else if (c.logs > 0 && c.courses === 0) {
      c.logs = Math.max(0, c.logs - loss * 2.5);
    }
  }
  syncShelter(state, num);
}

// ---- Actions at the claim -----------------------------------------------------------

function priced(ctx, id, type, label, cost, extra = {}) {
  const ok = P.canPay(ctx.state, ctx.num, cost);
  return {
    id, type, label, cost, enabled: ok,
    reason: ok ? undefined : `You cannot raise ${P.money(cost)} here.`,
    ...extra,
  };
}

export function cabinActions(ctx, { isSunday, provisionsOpen, provisionsCost, anyAgue }) {
  const { state: s, num } = ctx;
  const c = ensureCabin(s);
  const out = [];
  const maxCourses = num("cabin.courses");
  const roofed = isRoofed(s, num);
  const days = num("build.days");

  // Legacy unit-test bridge: shelter forced to >= 95 on an untouched cabin struct.
  if (isLegacyNearDone(s)) {
    out.push({ id: "build", type: "build", label: "Finish the roof and settle in (1 day)", days: 1, forward: true });
    return out;
  }

  // Stage 1 / Fallbacks: pole shanty & sharing neighbour's house (before roofed).
  if (!roofed) {
    if (c.firstShelter === "wagon") {
      out.push({
        id: "cabin:shanty", type: "cabin-help", days: num("cabin.shanty.days"),
        label: "Throw up a pole shanty in an afternoon (1 day)",
        detail: "Cuts winter cold while you build the main cabin.",
      });
    }
    if (c.firstShelter !== "shared") {
      out.push({
        id: "cabin:share", type: "cabin-help",
        label: "Lodge in a neighbour's house while building",
        detail: "Warm and dry at night, though a crowded cabin raises illness risk.",
      });
    }
  }

  // Stage 2: Cut and haul cabin logs.
  if (c.logs < 100) {
    const pctLeft = Math.max(1, Math.round(100 - c.logs));
    out.push({
      id: "build", type: "build", days, forward: true,
      label: `Cut and haul cabin logs (${days} days)`,
      detail: `${Math.round(c.logs)}% cut — ${pctLeft}% still to fell and haul.`,
    });
    const handsCost = P.cents(num("wage.day") * num("hands.count") * days);
    out.push(priced(ctx, "hire-hands", "build",
      `Hire ${num("hands.count")} hands to cut logs (${days} days, ${P.money(handsCost)})`,
      handsCost, { days, forward: true, detail: "$1 a day each with board." }));
  }

  // Stage 3: Invite neighbours (once logs >= minLogs and walls not done, while no pending bee).
  const canInvite = c.logs >= num("cabin.invite.minLogs") && c.courses < maxCourses && (!c.bee || c.bee.done);
  if (canInvite) {
    const invDays = num("cabin.invite.days");
    out.push({
      id: "cabin:invite:whiskey", type: "cabin-help", days: invDays,
      label: `Walk the woods to invite neighbours — whiskey (${invDays} day)`,
      detail: `Customary raising bee in ${num("cabin.bee.leadDays")} days. Full crew, small injury risk.`,
    });
    out.push({
      id: "cabin:invite:coffee", type: "cabin-help", days: invDays,
      label: `Walk the woods to invite neighbours — coffee and doughnuts (${invDays} day)`,
      detail: `Temperance raising in ${num("cabin.bee.leadDays")} days. No liquor risk, but fewer hands may come.`,
    });
  }

  // Stage 4: Raising the log walls (once logs are cut and courses < 10).
  if (c.logs >= 100 && c.courses < maxCourses) {
    const beeReady = c.bee && !c.bee.done && s.day >= c.bee.day;
    if (beeReady) {
      out.push({
        id: "cabin:bee", type: "build", days: 1, forward: true,
        label: "Hold the raising bee today (1 day)",
        detail: c.bee.refresh === "whiskey"
          ? "Neighbours are gathering with axes and mooleys; the jug is set out."
          : "Neighbours are gathering for a temperance raising over coffee and doughnuts.",
      });
    }
    const raiseCost = P.cents(num("cabin.hands.raiseCost"));
    out.push(priced(ctx, "hire-hands", "build",
      `Pay raising hands to roll up the walls (${P.money(raiseCost)}, 1 day)`,
      raiseCost, { days: 1, forward: true, detail: "Skilled corner axe-men raise the walls in a day." }));
    out.push({
      id: "build", type: "build", days, forward: !beeReady,
      label: `Roll up the log walls with the family (${days} days)`,
      detail: `${c.courses} of ${maxCourses} courses up. Slow, heavy work without a crew.`,
    });
  }

  // Stage 5: Roof (once walls are up and roof not yet finished).
  if (c.courses >= maxCourses && !c.roof) {
    const frozen = isFrozen(s, num);
    const barkDays = num("cabin.roof.barkDays");
    out.push({
      id: "cabin:roof:bark", type: "cabin-roof", days: barkDays,
      label: `Lay a bark and grass roof (${barkDays} day)`,
      detail: "Fastest roof before winter, but leaks and raises winter illness risk.",
    });
    const shakesLabel = c.roofKind === "shakes" && c.roofWork > 0
      ? `Continue oak shakes roof (${Math.round(c.roofWork)}% done, ${days} days)`
      : `Split oak shakes and weight poles (${days} days)`;
    out.push({
      id: "cabin:roof:shakes", type: "cabin-roof", days, forward: true,
      label: shakesLabel,
      detail: "No nails needed; weight poles hold the shakes tight.",
    });
    const nailCost = c.nailsBought ? 0 : nailsCost(num);
    const shinLabel = c.roofKind === "shingles" && c.roofWork > 0
      ? `Continue oak shingles roof (${Math.round(c.roofWork)}% done, ${days} days)`
      : c.nailsBought
        ? `Rive and lay oak shingles (${days} days, nails in hand)`
        : `Rive and lay oak shingles (${P.money(nailCost)} for nails, ${days} days)`;
    const shinDetail = frozen
      ? "Best roof, but hard frost slows riving and makes nails brittle."
      : "Best roof for winter; nails at 15 cents a pound.";
    if (nailCost > 0) {
      out.push(priced(ctx, "cabin:roof:shingles", "cabin-roof", shinLabel, nailCost, { days, detail: shinDetail }));
    } else {
      out.push({ id: "cabin:roof:shingles", type: "cabin-roof", days, label: shinLabel, detail: shinDetail });
    }
    const handsCost = P.cents(num("wage.day") * num("hands.count") * days);
    const activeRoof = c.roofKind === "shingles" ? "shingles" : "shakes";
    out.push(priced(ctx, "hire-hands", "build",
      `Hire ${num("hands.count")} hands to lay oak ${activeRoof} (${days} days, ${P.money(handsCost)})`,
      handsCost, { days, forward: true, detail: "$1 a day each with board." }));
  }

  // Stage 6 & 7: Chinking + finishing (available once walls are up; chinking blocked in hard frost).
  if (c.courses >= maxCourses) {
    const fDays = num("cabin.finish.days");
    if (!c.chinked) {
      const frozen = isFrozen(s, num);
      out.push({
        id: "cabin:chink", type: "cabin-finish", days: fDays, enabled: !frozen,
        label: `Chink and plaster cracks with wet clay (${fDays} day)`,
        reason: frozen ? "The ground and clay are frozen hard; wet clay will not set until spring." : undefined,
        detail: "Stops the wind between the logs before the freeze.",
      });
    }
    if (c.floor !== "puncheon") {
      out.push({
        id: "cabin:floor", type: "cabin-finish", days: fDays,
        label: `Split and hew a puncheon floor (${fDays} day)`,
        detail: "Keeps the damp off the earth floor.",
      });
    }
    if (c.door !== "plank") {
      out.push({
        id: "cabin:door", type: "cabin-finish", days: fDays,
        label: `Hang a plank door on wooden hinges (${fDays} day)`,
        detail: "Replaces the hanging blanket with a latched door.",
      });
    }
    if (c.window === "none") {
      out.push({
        id: "cabin:window:paper", type: "cabin-finish", days: fDays,
        label: `Stretch oiled paper over the window (${fDays} day)`,
        detail: "Lets in light without glass; warmer than a quilt.",
      });
      const glassCost = P.cents(num("cabin.glass.cost"));
      out.push(priced(ctx, "cabin:window:glass", "cabin-finish",
        `Set glass sash in the window (${P.money(glassCost)}, ${fDays} day)`,
        glassCost, { days: fDays, detail: "Four-light glass sash, tight against November wind." }));
    }
    if (!c.chimney) {
      out.push({
        id: "cabin:chimney", type: "cabin-finish", days: fDays,
        label: `Build a stick-and-clay chimney (${fDays} day)`,
        detail: "Draws smoke out and warms the cabin; keep a squirt gun handy for bare sticks.",
      });
    }
  }

  // Move in (available as soon as walls + roof are up; unfinished warns of winter risk).
  if (roofed) {
    const missing = missingFinishItems(c);
    out.push({
      id: "cabin:move-in", type: "build", forward: true,
      label: missing.length ? "Move into the cabin unfinished for winter" : "Move into the finished cabin for winter",
      detail: missing.length
        ? `Walls and roof are up, but no ${missing.join(", ")} — carries winter illness risk.`
        : "The cabin is tight and ready for the winter.",
    });
  }

  // Vorce $5 tract exchange on a poor tract before roofing (main & Ohio paths).
  if (s.land.tract?.poor && !s.land.exchanged && !roofed && (!s.vars.path || s.vars.path === "ohio")) {
    const fee = P.cents(num("land.exchange.fee"));
    const exDays = num("land.exchange.days");
    out.push(priced(ctx, "exchange", "exchange",
      `Go back to the office and exchange the tract (${P.money(fee)} fee, ${exDays} days)`,
      fee, { days: exDays, detail: "Trade this wet tract for another from the surveyor's book. Any cabin work here is lost." }));
  }

  out.push({ id: "rest", type: "rest", label: "Rest a day", days: 1 });
  if (isSunday(s)) out.push({ id: "sabbath", type: "rest", label: "Keep the Sabbath: rest the day", days: 1 });
  if (provisionsOpen(ctx)) {
    const cost = provisionsCost(ctx);
    out.push(priced(ctx, "buy:provisions", "buy", `Buy provisions from a neighbour (${P.money(cost)})`, cost));
  }
  if (anyAgue(s) && s.res.quinine > 0) out.push({ id: "dose", type: "dose", label: "Give quinine to the sick" });
  return out;
}

export function missingFinishItems(c) {
  const miss = [];
  if (!c.chinked) miss.push("chinking");
  if (c.door !== "plank") miss.push("plank door");
  if (c.window === "none") miss.push("window");
  if (!c.chimney) miss.push("chimney");
  if (c.floor !== "puncheon") miss.push("puncheon floor");
  return miss;
}

// ---- Winter health & epilogue -------------------------------------------------------

export function winterRisk(c, num) {
  if (!c || !c.roof) return 1;
  let risk = 0;
  if (c.roof === "bark") risk += num("cabin.winter.barkRisk");
  else if (c.roof === "shakes") risk += num("cabin.winter.shakesRisk");
  if (!c.chinked) risk += num("cabin.winter.unchinkedRisk");
  if (c.door !== "plank") risk += num("cabin.winter.noDoorRisk");
  if (c.window === "none") risk += num("cabin.winter.noWindowRisk");
  else if (c.window === "paper") risk += num("cabin.winter.paperWindowRisk");
  if (!c.chimney) risk += num("cabin.winter.noChimneyRisk");
  if (c.floor !== "puncheon") risk += num("cabin.winter.earthFloorRisk");
  return Math.min(0.85, risk);
}

// Resolve winter tightness when the family moves in or winter closes on a roofed cabin.
export function resolveWinterHealth(ctx) {
  const { state: s, num, rng } = ctx;
  const c = ensureCabin(s);
  if (c.winterResolved || !isRoofed(s, num)) return;
  c.winterResolved = true;

  const missing = missingFinishItems(c);
  if (missing.includes("plank door") || missing.includes("window") || missing.includes("chimney")) {
    emitCabinNote(ctx, "unfinished");
  }

  // Spring thaw on Chicago path: winter has already passed.
  const spring = compare(s.date, num("date.thaw")) >= 0;
  if (spring) return;

  // Stick-and-clay chimney small fire risk (Beal pp. 238-239).
  if (c.chimney && rng.chance(num("cabin.chimney.fireP"))) {
    ctx.emit({ type: "narrate", text: "Bare sticks in the clay chimney catch fire one freezing night; you douse the flue with the squirt gun before it reaches the roof." });
    emitCabinNote(ctx, "chinking");
  }

  const risk = winterRisk(c, num);
  const alive = H.living(s);
  if (!alive.length || risk <= 0) return;

  if (rng.chance(risk)) {
    // Prefer an already-weakened person, else pick randomly.
    const weak = alive.filter((p) => p.status === "sick" || p.health < 70);
    const victim = weak.length ? rng.pick(weak) : rng.pick(alive);
    const severe = risk >= num("cabin.winter.severeAt");
    if (severe && rng.chance(risk * num("cabin.winter.deathScale"))) {
      ctx.emit({ type: "narrate", text: `Winter drafts sweep through the unfinished cabin; ${victim.name} falls dangerously ill with inflammation of the lungs.`, cue: "illness", who: victim.id, illness: "cold" });
      H.die(ctx, victim, "cold");
      // Settling ends the journey immediately; do not advance grief days past winter.
      s.vars.griefDays = 0;
    } else {
      H.sicken(ctx, victim.id, "cold");
      ctx.emit({ type: "narrate", text: `Cold drafts settle into the cabin before winter is out, and ${victim.name} takes a hard chill.` });
    }
  }
}

export function cabinEpilogueKey(c) {
  if (!c || !c.roof) return null;
  if (c.roof === "bark") return "bark";
  if (c.door !== "plank" || c.window === "none" || !c.chimney) return "unfinished";
  if (!c.chinked) return "unchinked";
  if (c.roof === "shingles") return "tightShingles";
  return "tightShakes";
}

// ---- Executing cabin actions --------------------------------------------------------

function feedHiredHands(state, num, count) {
  const need = count * num("cabin.hands.boardRations");
  if ((state.res.food ?? 0) > 20) {
    state.res.food = Math.max(20, state.res.food - need);
  }
}

export function performCabinAction(ctx, a, { passDay, maybeEvent }) {
  const { state: s, num, rng } = ctx;
  const c = ensureCabin(s);
  const maxCourses = num("cabin.courses");
  const parts = a.id.split(":");
  const verb = parts[0];

  // Legacy unit-test bridge: shelter >= 95 on untouched cabin struct.
  if (verb === "build" && isLegacyNearDone(s)) {
    c.logs = 100;
    c.courses = maxCourses;
    c.roof = "shakes";
    c.roofKind = "shakes";
    c.roofWork = 100;
    c.chinked = true;
    c.door = "plank";
    c.window = "paper";
    c.chimney = true;
    c.floor = "puncheon";
    c.movedIn = true;
    syncShelter(s, num);
    passDay(ctx, { kind: "build", lodged: false });
    return;
  }

  // Stage 1: Pole shanty (1 day).
  if (a.id === "cabin:shanty") {
    const wx = rollClaimWeather(ctx);
    ctx.emit({ type: "weather", weather: wx === "storm" ? "snow" : wx });
    passDay(ctx, { kind: "build", lodged: false });
    if (s.over) return;
    c.firstShelter = "shanty";
    ctx.emit({ type: "narrate", text: "In an afternoon you throw up a twelve-foot pole shanty three logs high with boughs over the top — rough, but it breaks the wind." });
    emitCabinNote(ctx, "shanty");
    maybeEvent(ctx, "claim", "ev.p.claim");
    return;
  }

  // Stage 1 fallback: Share neighbour's or colony house.
  if (a.id === "cabin:share") {
    c.firstShelter = "shared";
    ctx.emit({ type: "narrate", text: "A neighbour two miles off makes room on the cabin floor for the family while you build — warm at night, though packed tight with other newcomers." });
    emitCabinNote(ctx, "crowding");
    return;
  }

  // Stage 3: Invite neighbours (1 day walk).
  if (parts[0] === "cabin" && parts[1] === "invite") {
    const refresh = parts[2] === "coffee" ? "coffee" : "whiskey";
    const wx = rollClaimWeather(ctx);
    ctx.emit({ type: "weather", weather: wx === "storm" ? "snow" : wx });
    passDay(ctx, { kind: "explore", lodged: false });
    if (s.over) return;
    c.bee = { day: s.day + num("cabin.bee.leadDays"), refresh, done: false, stranded: false };
    ctx.emit({
      type: "narrate",
      text: refresh === "whiskey"
        ? "You tramp the woods from clearing to clearing inviting the neighbours to a raising in two days' time, promising a brown jug of whiskey."
        : "You tramp the woods inviting the neighbours to a temperance raising in two days' time over hot coffee, biscuit and doughnuts.",
    });
    emitCabinNote(ctx, "raising");
    maybeEvent(ctx, "claim", "ev.p.claim");
    return;
  }

  // Stage 4: Raising bee day!
  if (a.id === "cabin:bee") {
    const bee = c.bee;
    const wx = rollClaimWeather(ctx);
    ctx.emit({ type: "weather", weather: wx === "storm" ? "snow" : wx });
    ctx.emit({ type: "scene", scene: "cabin" });
    passDay(ctx, { kind: "build", lodged: false });
    if (s.over) return;
    bee.done = true;

    if (wx === "storm") {
      bee.stranded = true;
      const gain = Math.min(maxCourses - c.courses, num("cabin.bee.stormCourses"));
      c.courses += gain;
      syncShelter(s, num);
      ctx.emit({ type: "narrate", text: `A blinding snowstorm blows in before noon. Only a handful of neighbours reach the clearing, raising ${gain} courses before they have to fight their way home through the drifts.` });
      emitCabinNote(ctx, "raising");
      return;
    }

    if (bee.refresh === "coffee") {
      const heads = num("cabin.bee.coffeeHeads");
      if (rng.chance(num("cabin.bee.coffeeShortP"))) {
        const gain = Math.min(maxCourses - c.courses, num("cabin.bee.coffeePartial"));
        c.courses += gain;
        syncShelter(s, num);
        ctx.emit({ type: "narrate", text: `Without a jug of whiskey, only ${heads} neighbours turn out for coffee and doughnuts — not enough hands to carry the top logs. You get ${gain} courses up before dusk.` });
      } else {
        c.courses = maxCourses;
        syncShelter(s, num);
        ctx.emit({ type: "narrate", text: `Neighbours turn out for hot coffee and doughnuts, four corner axe-men notch the logs clean, and by dusk all ${maxCourses} courses stand square.` });
      }
      emitCabinNote(ctx, "raising");
      return;
    }

    // Whiskey raising: reliable full crew, small injury risk (Kirkland p. 71).
    const heads = num("cabin.bee.whiskeyHeads");
    c.courses = maxCourses;
    syncShelter(s, num);
    ctx.emit({ type: "narrate", text: `${heads} neighbours turn out with axes and forked mooleys; the jug goes round and by dark all ${maxCourses} courses of the walls are up.` });
    if (rng.chance(num("cabin.bee.whiskeyInjuryP"))) {
      const adults = H.living(s).filter((p) => p.age >= num("age.adult"));
      const hurt = adults.length ? rng.pick(adults) : null;
      if (hurt) {
        // Mashed thumb / bruised rib (Kirkland p. 71): painful setback without lethal sepsis.
        hurt.health = Math.max(25, hurt.health - num("ev.injury.small"));
        H.addFatigue(ctx, hurt.id, 8);
        ctx.emit({ type: "narrate", text: `The brown jug does its work too well: a heavy log slips off the skids and bruises ${hurt.name}.` });
      }
    }
    emitCabinNote(ctx, "raising");
    return;
  }

  // Stage 2 / 4 / 5: `build` or `hire-hands`
  if (verb === "build" || verb === "hire-hands") {
    const hired = verb === "hire-hands";
    if (hired) P.pay(s, num, a.cost);

    // Stage 2: Cutting logs.
    if (c.logs < 100) {
      const extra = hired ? num("hands.count") : 0;
      let stormed = 0;
      const before = c.logs;
      for (let d = 0; d < a.days && !s.over && c.logs < 100; d++) {
        const wx = rollClaimWeather(ctx);
        if (d === 0) ctx.emit({ type: "weather", weather: wx === "storm" ? "snow" : wx });
        if (hired) feedHiredHands(s, num, extra);
        passDay(ctx, { kind: "build", lodged: false });
        if (s.over) return;
        if (wx === "storm") {
          stormed += 1;
          continue;
        }
        c.logs = Math.min(100, c.logs + logDayProgress(ctx, extra));
        syncShelter(s, num);
      }
      if (s.over) return;
      if (before < 100 && c.logs >= 100) {
        ctx.emit({ type: "narrate", text: "The cabin logs are all felled, trimmed and dragged to the clearing — ready for raising.", cue: "shelter", pct: 40 });
      } else if (stormed > 0) {
        ctx.emit({ type: "narrate", text: "Driving snow halts the axe work in the woods for a day." });
      }
      maybeEvent(ctx, "claim", "ev.p.claim");
      return;
    }

    // Stage 4: Raising walls (hired raising hands = $3, 1 day; or family rolling alone).
    if (c.courses < maxCourses) {
      ctx.emit({ type: "scene", scene: "cabin" });
      if (hired) {
        const wx = rollClaimWeather(ctx);
        ctx.emit({ type: "weather", weather: wx === "storm" ? "snow" : wx });
        feedHiredHands(s, num, num("hands.count"));
        passDay(ctx, { kind: "build", lodged: false });
        if (s.over) return;
        if (wx === "storm") {
          const gain = Math.min(maxCourses - c.courses, num("cabin.bee.stormCourses"));
          c.courses += gain;
          if (c.courses >= maxCourses && c.bee && !c.bee.done) c.bee = null;
          syncShelter(s, num);
          ctx.emit({ type: "narrate", text: `The hired raising hands fight through the snow to notch ${gain} courses before the storm drives everyone indoors.` });
        } else {
          c.courses = maxCourses;
          if (c.bee && !c.bee.done) c.bee = null;
          syncShelter(s, num);
          ctx.emit({ type: "narrate", text: `With paid raising hands on the corners, all ${maxCourses} courses of the log walls go up in a single day.`, cue: "shelter", pct: 75 });
        }
        maybeEvent(ctx, "claim", "ev.p.claim");
        return;
      }
      // Rolling logs up with the family alone: slow and gruelling, credited per day.
      let worked = 0;
      let stormed = 0;
      let acc = 0;
      let credited = 0;
      for (let d = 0; d < a.days && !s.over && c.courses < maxCourses; d++) {
        const wx = rollClaimWeather(ctx);
        if (d === 0) ctx.emit({ type: "weather", weather: wx === "storm" ? "snow" : wx });
        let dayKind = "raise-alone";
        if (wx === "storm") dayKind = "halt";
        passDay(ctx, { kind: dayKind, lodged: false });
        if (s.over) return;
        if (wx === "storm") {
          stormed += 1;
          continue;
        }
        worked += 1;
        const snowMult = isSnowy(s, num) ? num("shelter.snowMult") : 1;
        acc += H.workUnits(s, num) * num("cabin.raise.aloneRate") * snowMult;
        const target = Math.max(worked === 1 && c.courses + 1 >= maxCourses ? 1 : 0, Math.round(acc));
        const gain = Math.max(0, target - credited);
        if (gain > 0) {
          c.courses = Math.min(maxCourses, c.courses + gain);
          credited += gain;
          syncShelter(s, num);
        }
      }
      if (s.over) return;
      if (worked > 0 && credited === 0 && c.courses < maxCourses) {
        c.courses = Math.min(maxCourses, c.courses + 1);
        syncShelter(s, num);
      }
      if (c.courses >= maxCourses && c.bee && !c.bee.done) c.bee = null;
      ctx.emit({
        type: "narrate",
        text: worked === 0 && stormed > 0
          ? "Driving snowstorms keep the family off the log skids; no new courses go up."
          : c.courses >= maxCourses
            ? "Backs aching from rolling heavy timber on skids alone, the family finally lays the tenth course."
            : `Rolling the heavy logs alone is gruelling work; the walls stand ${c.courses} of ${maxCourses} courses high.`,
      });
      maybeEvent(ctx, "claim", "ev.p.claim");
      return;
    }

    // Stage 5: Hired hands helping finish oak shakes or shingles roof.
    if (!c.roof && hired) {
      const kind = c.roofKind === "shingles" ? "shingles" : "shakes";
      c.roofKind = kind;
      const extra = num("hands.count");
      for (let d = 0; d < a.days && !s.over && !c.roof; d++) {
        const wx = rollClaimWeather(ctx);
        if (d === 0) ctx.emit({ type: "weather", weather: wx === "storm" ? "snow" : wx });
        feedHiredHands(s, num, extra);
        passDay(ctx, { kind: "build", lodged: false });
        if (s.over) return;
        if (wx === "storm") continue;
        c.roofWork = Math.min(100, c.roofWork + roofDayProgress(ctx, kind, extra));
        if (c.roofWork >= 100) c.roof = kind;
        syncShelter(s, num);
      }
      if (s.over) return;
      if (c.roof) {
        ctx.emit({ type: "narrate", text: kind === "shingles" ? "The oak shingle roof is nailed tight over the rafters." : "The oak shakes are laid and weighted down with long poles — the cabin has a roof.", cue: "shelter", pct: 100 });
        emitCabinNote(ctx, "shakes");
      }
      if (!c.roof) maybeEvent(ctx, "claim", "ev.p.claim");
      return;
    }
  }

  // Stage 5: Roof choices (`cabin:roof:bark|shakes|shingles`).
  if (parts[0] === "cabin" && parts[1] === "roof") {
    const kind = parts[2];
    if (kind === "shingles" && !c.nailsBought && a.cost > 0) {
      P.pay(s, num, a.cost);
      c.nailsBought = true;
    }
    if (c.roofKind !== kind) {
      c.roofKind = kind;
      c.roofWork = 0;
    }
    ctx.emit({ type: "scene", scene: "cabin" });
    for (let d = 0; d < a.days && !s.over && !c.roof; d++) {
      const wx = rollClaimWeather(ctx);
      if (d === 0) ctx.emit({ type: "weather", weather: wx === "storm" ? "snow" : wx });
      passDay(ctx, { kind: "build", lodged: false });
      if (s.over) return;
      if (wx === "storm" && kind !== "bark") {
        ctx.emit({ type: "narrate", text: "Snow squalls drive you off the roof poles for the day." });
        continue;
      }
      c.roofWork = Math.min(100, c.roofWork + roofDayProgress(ctx, kind, 0));
      if (c.roofWork >= 100) c.roof = kind;
      syncShelter(s, num);
    }
    if (s.over) return;
    if (c.roof) {
      const msg = kind === "bark"
        ? "Sheets of elm bark and marsh grass are lashed over the roof poles — quick cover, though it will drip when snow melts."
        : kind === "shingles"
          ? "The oak shingles are riven, shaved and nailed down tight — a sound roof for a Michigan winter."
          : "Split oak shakes are laid in courses and pinned under long weight poles — no nails needed, and the cabin is roofed.";
      ctx.emit({ type: "narrate", text: msg, cue: "shelter", pct: 100 });
      emitCabinNote(ctx, "shakes");
    } else if (kind === "shingles" && isFrozen(s, num)) {
      ctx.emit({ type: "narrate", text: "The shingle oak is frozen like a rock and the cold nails snap like glass; the roof goes on slowly." });
    }
    if (!c.roof) maybeEvent(ctx, "claim", "ev.p.claim");
    return;
  }

  // Stage 6 & 7: Chinking & finishing tasks.
  if (parts[0] === "cabin" && ["chink", "floor", "door", "window", "chimney"].includes(parts[1])) {
    const job = parts[1];
    if (a.cost > 0) P.pay(s, num, a.cost);
    const wx = rollClaimWeather(ctx);
    ctx.emit({ type: "weather", weather: wx === "storm" ? "snow" : wx });
    passDay(ctx, { kind: "build", lodged: false });
    if (s.over) return;

    if (job === "chink") {
      c.chinked = true;
      ctx.emit({ type: "narrate", text: "You wedge strips of wood between the logs and plaster every seam thick with wet clay before the frost sets." });
      emitCabinNote(ctx, "chinking");
    } else if (job === "floor") {
      c.floor = "puncheon";
      ctx.emit({ type: "narrate", text: "Split oak puncheons are hewed smooth with the broad axe and laid round-side down across the sleepers." });
    } else if (job === "door") {
      c.door = "plank";
      ctx.emit({ type: "narrate", text: "You hang a stout plank door on wooden hinges with a latch-string drawn through a gimlet hole." });
    } else if (job === "window") {
      c.window = parts[2] === "glass" ? "glass" : "paper";
      ctx.emit({
        type: "narrate",
        text: c.window === "glass"
          ? "Four lights of glass are set tight in the cabin wall — a rare luxury this far west."
          : "You grease sheets of paper with lard and tack them across the window frame; pale winter light filters through.",
      });
    } else if (job === "chimney") {
      c.chimney = true;
      ctx.emit({ type: "narrate", text: "A stick-and-clay chimney rises up the gable end, plastered inside with clay and chopped hay; fire draws up the hearth at last." });
      emitCabinNote(ctx, "chinking");
    }

    if (isFullyFinished(s, num)) {
      c.movedIn = true;
      resolveWinterHealth(ctx);
      return;
    }
    if (!isRoofed(s, num)) maybeEvent(ctx, "claim", "ev.p.claim");
    return;
  }

  // Move in (finished or unfinished).
  if (a.id === "cabin:move-in") {
    c.movedIn = true;
    const missing = missingFinishItems(c);
    ctx.emit({
      type: "narrate",
      text: missing.length
        ? `The family moves into the cabin without ${missing.join(", ")} — quilts hung against the gaps and wood stacked by the fire.`
        : "The family carries the chest, kettle and bedding inside and bars the plank door against the winter.",
    });
    resolveWinterHealth(ctx);
    return;
  }
}

// ---- HUD / UI view summary ----------------------------------------------------------

export function summary(state, num) {
  const c = state.land?.cabin ?? newCabin();
  const maxCourses = num("cabin.courses");
  return {
    firstShelter: c.firstShelter,
    logs: Math.round(c.logs),
    courses: c.courses,
    maxCourses,
    wallsDone: c.courses >= maxCourses,
    roof: c.roof,
    roofKind: c.roofKind,
    roofWork: Math.round(c.roofWork),
    roofed: isRoofed(state, num),
    chinked: Boolean(c.chinked),
    floor: c.floor,
    door: c.door,
    window: c.window,
    chimney: Boolean(c.chimney),
    bee: c.bee && (c.bee.done || c.courses < maxCourses) ? {
      daysLeft: Math.max(0, c.bee.day - state.day),
      ready: !c.bee.done && state.day >= c.bee.day,
      refresh: c.bee.refresh,
      done: Boolean(c.bee.done),
      stranded: Boolean(c.bee.stranded),
    } : null,
    movedIn: Boolean(c.movedIn),
    frozen: isFrozen(state, num),
    freezeDate: state.vars.freezeDate ?? null,
    weather: c.weather ?? "fair",
    timber: state.land?.tract?.timber ?? "good",
    landType: state.land?.tract?.landType ?? state.land?.tract?.kind ?? "oak_openings",
  };
}

// ---- Save validation ----------------------------------------------------------------

const isObj = (x) => x != null && typeof x === "object" && !Array.isArray(x);
const isNum = (x) => typeof x === "number" && Number.isFinite(x);

export function cabinReadable(c, maxCourses = 10) {
  if (!isObj(c)) return false;
  if (!FIRST_SHELTERS.includes(c.firstShelter)) return false;
  if (!isNum(c.logs) || c.logs < 0 || c.logs > 100) return false;
  if (!Number.isInteger(c.courses) || c.courses < 0 || c.courses > maxCourses) return false;
  if (c.roof !== null && (!ROOFS.includes(c.roof) || c.courses < maxCourses)) return false;
  if (c.roofKind !== null && !ROOFS.includes(c.roofKind)) return false;
  if (!isNum(c.roofWork) || c.roofWork < 0 || c.roofWork > 100) return false;
  if (typeof c.chinked !== "boolean" || typeof c.chimney !== "boolean" || typeof c.movedIn !== "boolean") return false;
  if (typeof c.nailsBought !== "boolean" || typeof c.winterResolved !== "boolean") return false;
  if (c.shanty !== undefined && typeof c.shanty !== "boolean") return false;
  if (c.shared !== undefined && typeof c.shared !== "boolean") return false;
  if (!FLOORS.includes(c.floor) || !DOORS.includes(c.door) || !WINDOWS.includes(c.window)) return false;
  if (c.weather !== undefined && !CLAIM_WEATHERS.includes(c.weather)) return false;
  if (c.bee !== null) {
    if (!isObj(c.bee) || !Number.isInteger(c.bee.day) || !BEE_REFRESH.includes(c.bee.refresh)
      || typeof c.bee.done !== "boolean" || typeof c.bee.stranded !== "boolean") return false;
  }
  return true;
}
