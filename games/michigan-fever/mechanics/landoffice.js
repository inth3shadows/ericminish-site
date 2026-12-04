// The land office at Bronson (and Lima on the Ohio path): reading the 1825-26
// surveyor's field notes, walking out to inspect a tract (with rival risk),
// hiring a land looker, buying speculator land at a markup, handing in
// descriptions at the window, the queue and conflicting claims, paying the
// Receiver, exchanging a bad tract for $5 (Vorce 1834), and raising a shelter
// on the claim before winter. No DOM.

import { compare } from "../../engine/clock.js";
import { createRng, cursor } from "../../engine/rng.js";
import * as P from "./purse.js";
import { workUnits } from "./health.js";
import { isSnowy } from "./travel.js";
import * as S from "./survey.js";

export const KIND_LABEL = { openings: "oak openings", prairie: "prairie", timber: "heavy timber" };

export function newLand() {
  return {
    looker: false, candidates: [], nextId: 1, applied: null, queue: 0, ready: false,
    paid: false, coin: false, acres: 0, tract: null, claimMiles: 0, shelter: 0,
    receiverNY: null, platUsed: false, conflicts: 0,
    bookPopulated: false, exchanged: false, exchangeAcres: 0, exchangeCoin: false,
    specOffer: null,
  };
}

export const SIZES = ["land.acres.small", "land.acres.mid", "land.acres.large"];

// Whether the player believes this tract is poor from what they know so far.
// Walking out in dry autumn without a looker does NOT reveal a seasonal marsh (Blois p. 26).
export function apparentPoor(c) {
  if (!c.known) return null;
  if (c.discovered || c.lookerChecked || !c.seasonalMarsh) return Boolean(c.poor);
  return false;
}

export function candidateLabel(c) {
  if (!c.notes) {
    const quality = !c.known ? "sight unseen" : c.poor ? "low and wet" : "dry, good soil";
    return `${KIND_LABEL[c.kind]}, ${c.miles} miles out, ${quality}`;
  }
  const typeLabel = S.LAND_TYPE_LABEL[c.landType] ?? KIND_LABEL[c.kind];
  if (c.discovered) {
    const q = c.poor ? "low and wet" : c.soilRate === 1 ? "dry, first-rate soil" : "dry, sound soil";
    return `${typeLabel}, ${c.miles} miles out, ${q}`;
  }
  if (!c.known) return `${c.notes.section}, ${c.notes.township}, ${c.miles} miles out (${c.notes.year} notes)`;
  if (c.lookerChecked) {
    const q = c.poor ? "low and wet" : c.soilRate === 1 ? "dry, first-rate" : "dry, fair soil";
    return `${typeLabel}, ${c.miles} miles out, ${q}`;
  }
  const shownType = c.seasonalMarsh ? "low meadow" : typeLabel;
  return `${shownType}, ${c.miles} miles out, ${apparentPoor(c) ? "low and wet" : "looks dry"}`;
}

// Build a full C1 candidate tract with hidden attributes and deterministic 1825-26 field notes.
// Uses its own deterministic cursor for sub-attributes so callers like genCandidate
// preserve exact draw counts on state.rng.
export function buildTract(ctx, { id, miles, poor, via, kind: givenKind = null, forceLandType = null }) {
  const { state, num } = ctx;
  const rng = cursor(createRng(`tract:${state.seed}:${state.day}:${id}:${via}`));
  let landType, kind, soilRate, timber, swampShare, seasonalMarsh, yellowOpenings, water;

  if (poor) {
    landType = forceLandType ?? (rng.chance(0.65) ? "marsh" : "wet_prairie");
    kind = givenKind ?? (landType === "wet_prairie" ? "prairie" : "openings");
    soilRate = 3;
    timber = landType === "wet_prairie" ? "none" : "thin";
    swampShare = landType === "marsh" ? rng.int(50, 80) / 100 : rng.int(35, 60) / 100;
    seasonalMarsh = rng.chance(num("land.seasonalMarshP"));
    yellowOpenings = false;
    water = rng.weighted([[1, "stream"], [3, "none"]]);
  } else {
    kind = givenKind ?? rng.weighted([
      [num("land.w.openings"), "openings"],
      [num("land.w.prairie"), "prairie"],
      [num("land.w.timber"), "timber"],
    ]);
    if (forceLandType) {
      landType = forceLandType;
      kind = landType === "prairie" ? "prairie" : landType === "beech_maple" ? "timber" : "openings";
    } else if (kind === "openings") {
      landType = rng.chance(0.4) ? "burr_oak_plains" : "oak_openings";
    } else if (kind === "timber") {
      landType = "beech_maple";
    } else {
      landType = "prairie";
    }
    if (landType === "beech_maple") {
      timber = "heavy";
      soilRate = rng.weighted([[3, 1], [5, 2], [2, 3]]);
      yellowOpenings = false;
    } else if (landType === "oak_openings") {
      timber = "good";
      yellowOpenings = rng.chance(num("land.yellowOpeningsP"));
      soilRate = yellowOpenings ? 1 : (rng.chance(0.35) ? 1 : 2);
    } else if (landType === "burr_oak_plains") {
      timber = "thin";
      yellowOpenings = false;
      soilRate = rng.chance(0.75) ? 1 : 2;
    } else {
      timber = "none";
      yellowOpenings = false;
      soilRate = 1;
    }
    swampShare = rng.chance(0.25) ? rng.int(8, 18) / 100 : 0;
    seasonalMarsh = false;
    water = kind === "prairie"
      ? rng.weighted([[1, "spring"], [2, "stream"], [4, "none"]])
      : rng.weighted([[2, "spring"], [4, "stream"], [2, "none"]]);
  }

  const surveyStyle = rng.chance(0.5) ? "mullett" : "sibley";
  const looked = via === "alone" || via === "looker" || via === "tip" || via === "speculator";
  const lookerChecked = via === "looker" || via === "speculator" || (looked && state.land.looker);
  const known = looked || lookerChecked;

  const c = {
    id, kind, landType, soilRate, water, swampShare, seasonalMarsh, timber, miles,
    yellowOpenings, surveyStyle, poor: Boolean(poor), known, looked, lookerChecked,
    discovered: via === "speculator", via,
    walkNote: null, lookerNote: null, notes: null,
  };
  c.notes = S.generateFieldNotes(c, `${state.seed}:${state.day}:${id}`, state.place);
  if (looked) c.walkNote = S.walkReport(c, { snowy: isSnowy(state, num) });
  if (lookerChecked) c.lookerNote = S.lookerReport(c);
  return c;
}

export function genCandidate(ctx, via) {
  const { state, num, rng } = ctx;
  // Keep the exact 3 draws on state.rng (kind, poor, miles) so event-triggered
  // tips like chain-cousin never shift downstream state.rng for other paths (PB2).
  const kind = rng.weighted([
    [num("land.w.openings"), "openings"],
    [num("land.w.prairie"), "prairie"],
    [num("land.w.timber"), "timber"],
  ]);
  const poorP = num(`land.poorP.${via}`);
  const poor = rng.chance(poorP);
  const miles = rng.int(num("mi.claimMin"), num("mi.claimMax"));
  const id = `t${state.land.nextId++}`;
  return buildTract(ctx, { id, kind, miles, poor, via });
}

export function addCandidate(ctx, via) {
  const land = ctx.state.land;
  if (land.candidates.length >= ctx.num("land.maxCandidates")) return null;
  const c = genCandidate(ctx, via);
  land.candidates.push(c);
  ctx.emit({ type: "narrate", text: `A tract to consider: ${candidateLabel(c)}.`, cue: "tract", tract: c.id });
  return c;
}

// Populate the land office's surveyor's book with open tracts on arrival (or after an exchange).
// Pool size and prime-tract share shrink with the date ("public lands are mostly taken up", Blois p. 226).
// Close-in unentered tracts are more often wet/marsh because settlers entered the dry close land first.
export function populateBook(ctx, { force = false } = {}) {
  const { state, num } = ctx;
  const land = state.land;
  if (!force && land.bookPopulated) return;
  // Use a dedicated deterministic cursor so opening the office book never shifts state.rng
  // for families that turn back home at Bronson without entering land (PB2).
  const rng = cursor(createRng(`book:${state.seed}:${state.date}:${state.place}:${land.nextId}`));
  const bctx = { ...ctx, rng };
  const late = compare(state.date, num("land.book.lateDate")) >= 0;
  const mid = !late && compare(state.date, num("land.book.midDate")) >= 0;
  const count = late ? num("land.book.late") : mid ? num("land.book.mid") : num("land.book.early");
  const primeP = late ? num("land.prime.late") : mid ? num("land.prime.mid") : num("land.prime.early");

  const minMi = num("mi.claimMin");
  const maxMi = num("mi.claimMax");
  const milesList = [];
  for (let i = 0; i < count; i++) {
    const lo = i === 0 ? minMi : Math.min(maxMi, minMi + 4 + Math.floor(((maxMi - minMi - 4) * (i - 1)) / Math.max(1, count - 1)));
    const hi = i === 0 ? Math.min(maxMi, minMi + 3) : Math.min(maxMi, lo + 5);
    milesList.push(rng.int(lo, Math.max(lo, hi)));
  }
  milesList.sort((a, b) => a - b);

  const created = [];
  for (let i = 0; i < count; i++) {
    const miles = milesList[i];
    const close = miles <= minMi + 4;
    const farScale = late ? 0.85 : mid ? 0.75 : 0.7;
    const badP = close
      ? Math.min(0.9, (1 - primeP) + num("land.closeBadBoost"))
      : Math.max(0.1, (1 - primeP) * farScale);
    const poor = rng.chance(badP);
    const id = `t${land.nextId++}`;
    const c = buildTract(bctx, { id, miles, poor, via: "book" });
    if (land.looker) {
      c.lookerChecked = true;
      c.known = true;
      c.lookerNote = S.lookerReport(c);
    }
    created.push(c);
  }
  land.candidates = created;
  land.bookPopulated = true;

  // Standing speculator offer at the office: known dry land at a markup, no queue wait.
  const isPrairie = rng.chance(0.3);
  land.specOffer = {
    kind: isPrairie ? "prairie" : "openings",
    landType: isPrairie ? "prairie" : "oak_openings",
    acres: num("land.acres.small"),
    price: num(isPrairie ? "spec.price.prairie" : "spec.price.openings"),
    miles: rng.int(minMi, Math.min(maxMi, minMi + 3)),
  };
}

export function walkDays(c, num) {
  return Math.max(1, Math.round((c.miles ?? num("mi.claimMin")) / num("land.walk.milesPerDay")));
}

// Walk out to inspect a candidate tract: reveals condition on the ground (with
// seasonal-marsh / yellow-openings honesty if no looker) and risks a rival filing first (Hubbard p. 95).
export function walkOut(ctx, candId) {
  const { state, num, rng } = ctx;
  const land = state.land;
  const cand = land.candidates.find((c) => c.id === candId);
  if (!cand) return { stolen: false, cand: null };

  const rivalP = num("land.walk.rivalP") * (land.looker ? num("land.looker.conflictMult") : 1);
  if (rng.chance(rivalP)) {
    land.conflicts += 1;
    land.candidates = land.candidates.filter((c) => c.id !== candId);
    ctx.emit({ type: "narrate", text: "When you get back to the window, a more wary applicant has been beforehand with you: that tract is already entered.", cue: "conflict" });
    if (!state.flags.rivalNoteSeen && ctx.route.data.text.officeNotes?.rival) {
      state.flags.rivalNoteSeen = true;
      ctx.emit({ type: "note", about: "rival", ...ctx.route.data.text.officeNotes.rival });
    }
    return { stolen: true, cand: null };
  }

  cand.looked = true;
  cand.known = true;
  cand.walkNote = S.walkReport(cand, { snowy: isSnowy(state, num) });
  if (land.looker) {
    cand.lookerChecked = true;
    cand.lookerNote = S.lookerReport(cand);
  }
  ctx.emit({ type: "narrate", text: cand.lookerNote ? `${cand.walkNote} Your looker adds: ${cand.lookerNote}` : cand.walkNote });
  return { stolen: false, cand };
}

// Hiring a land looker: inspects every tract currently in mind (revealing seasonal marsh
// and yellow openings) and lowers rival/conflict risk going forward.
export function hireLooker(ctx) {
  const land = ctx.state.land;
  land.looker = true;
  for (const c of land.candidates) {
    c.lookerChecked = true;
    c.known = true;
    c.lookerNote = S.lookerReport(c);
  }
}

export function exploreDay(ctx) {
  const { state, num, rng } = ctx;
  const found = rng.chance(num(state.land.looker ? "land.find.looker" : "land.find.alone"));
  if (found) addCandidate(ctx, state.land.looker ? "looker" : "alone");
  else ctx.emit({ type: "narrate", text: "A day walking section lines turns up nothing worth entering." });
}

export const landCost = (num, acres) => P.cents(num("price.land") * acres);

export function beforeDeadline(state, num) {
  return compare(state.date, num("date.deadline")) <= 0;
}

// The Receiver at Lima (the Ohio path) takes no Michigan paper: distant notes,
// like New England's at Bronson (invented; r3 §7 has no Lima office rules).
export function tenderFor(state, num, acres) {
  return P.landTender(state, num, acres, state.land.receiverNY === true, beforeDeadline(state, num), state.place !== "lima");
}

export function apply(ctx, candId, acres) {
  const { state, num, rng } = ctx;
  const land = state.land;
  const effAcres = land.exchangeAcres > 0 ? land.exchangeAcres : acres;
  land.applied = { cand: candId, acres: effAcres };
  // Lima (the Ohio path) is a small office in the woods with its own, shorter wait.
  const lima = state.place === "lima";
  land.queue = rng.int(num(lima ? "land.queue.lima.min" : "land.queue.min"), num(lima ? "land.queue.lima.max" : "land.queue.max"));
  if (land.receiverNY == null) land.receiverNY = rng.chance(num("receiver.nyP"));
  ctx.emit({ type: "narrate", text: `You hand in the description of ${effAcres} acres at the window. The clerk says to come back.` });
  if (land.exchangeAcres === 0 && state.purse.notes.ny > 0) {
    ctx.emit({ type: "narrate", text: land.receiverNY
      ? "Word at the window is that this Receiver will take New York paper from an actual settler."
      : "Word at the window is that this Receiver will not take New York paper." });
  }
}

export function queueDay(ctx) {
  const { state, num, rng } = ctx;
  const land = state.land;
  if (!land.applied || land.ready) return;
  land.queue -= 1;
  if (land.queue > 0) return;
  const cand = land.candidates.find((c) => c.id === land.applied.cand);
  const baseP = num(cand.kind === "prairie" ? "land.conflict.prairie" : "land.conflict.p");
  const unverified = !cand.looked && !cand.lookerChecked ? num("land.conflict.unseenMult") : 1;
  const p = Math.min(0.85, baseP * unverified * (land.looker ? num("land.looker.conflictMult") : 1));
  if (rng.chance(p)) {
    land.conflicts += 1;
    land.candidates = land.candidates.filter((c) => c.id !== cand.id);
    land.applied = null;
    ctx.emit({ type: "narrate", text: "The clerk calls you back: another man entered that tract before you. You will have to choose again.", cue: "conflict" });
  } else {
    land.ready = true;
    ctx.emit({ type: "narrate", text: land.exchangeAcres > 0
      ? "Your exchanged description has cleared. The clerk has the new certificate ready."
      : "Your description has cleared. The Receiver will take your money.", cue: "ready" });
  }
}

export function withdraw(ctx) {
  const land = ctx.state.land;
  land.applied = null;
  land.ready = false;
  land.queue = 0;
}

export function pay(ctx, useNotes) {
  const { state, num } = ctx;
  const land = state.land;
  const { acres, cand } = land.applied;
  const tract = land.candidates.find((c) => c.id === cand);
  if (land.exchangeAcres > 0) {
    const exAcres = land.exchangeAcres;
    const exCoin = land.exchangeCoin === true;
    land.exchangeAcres = 0;
    land.exchangeCoin = false;
    settle(ctx, tract, exAcres, exCoin);
    ctx.emit({ type: "narrate", text: `The clerk writes your exchanged receipt for ${exAcres} acres.`, cue: "receipt" });
    return true;
  }
  const cost = landCost(num, acres);
  const face = P.noteFace(state);
  const ok = P.payLand(state, num, cost, { useNotes, tender: tenderFor(state, num, acres) });
  if (!ok) return false;
  settle(ctx, tract, acres, P.noteFace(state) === face);
  ctx.emit({ type: "narrate", text: `The Receiver counts out ${P.money(cost)} and writes your receipt for ${acres} acres.`, cue: "receipt" });
  return true;
}

// Buy the standing speculator offer at the office: known dry land, no queue wait.
// Records land.coin accurately (PB6: coin-only true iff no paper notes spent).
export function buySpeculator(ctx) {
  const { state, num } = ctx;
  const offer = state.land.specOffer;
  if (!offer) return false;
  const cost = P.cents(offer.price * offer.acres);
  const face = P.noteFace(state);
  if (!P.pay(state, num, cost)) return false;
  const coin = P.noteFace(state) === face;
  withdraw(ctx);
  const id = `t${state.land.nextId++}`;
  const tract = {
    id, kind: offer.kind, landType: offer.landType, soilRate: 1, water: "stream",
    swampShare: 0, seasonalMarsh: false, timber: offer.kind === "prairie" ? "none" : "good",
    miles: offer.miles, yellowOpenings: false, surveyStyle: "mullett",
    poor: false, known: true, looked: true, lookerChecked: true, discovered: true,
    via: "speculator", walkNote: null, lookerNote: null, notes: null,
  };
  tract.notes = S.generateFieldNotes(tract, `${state.seed}:${state.day}:${id}`, state.place);
  tract.walkNote = S.walkReport(tract, { snowy: isSnowy(state, num) });
  tract.lookerNote = S.lookerReport(tract);
  settle(ctx, tract, offer.acres, coin);
  ctx.emit({ type: "narrate", text: `You pay ${P.money(cost)} and take the speculator's deed for ${offer.acres} acres of ${S.LAND_TYPE_LABEL[offer.landType]}.`, cue: "receipt" });
  return true;
}

// `coin`: the land was paid for wholly in coin, no paper (the Detroit path's tier 2, PB6).
export function settle(ctx, tract, acres, coin) {
  const land = ctx.state.land;
  land.paid = true;
  land.coin = coin === true;
  land.acres = acres;
  land.tract = tract;
  land.claimMiles = tract.miles;
  land.candidates = [];
  land.applied = null;
  land.ready = false;
  land.exchangeAcres = 0;
  land.exchangeCoin = false;
  if (!tract.known && !tract.notes) {
    tract.known = true;
    tract.discovered = true;
    ctx.emit({ type: "narrate", text: tract.poor
      ? "When you reach it, the tract you bought from the plat turns out low and wet."
      : "The tract you bought from the plat turns out dry and sound." });
  }
}

// Reveal the hidden truth of a tract when the family actually reaches the claim.
export function revealOnClaim(ctx) {
  const tract = ctx.state.land.tract;
  if (!tract || tract.discovered) return;
  const wasUnseen = !tract.looked && !tract.lookerChecked;
  const wasFooledMarsh = tract.seasonalMarsh && !tract.lookerChecked;
  tract.discovered = true;
  tract.known = true;
  tract.looked = true;
  if (wasFooledMarsh) {
    ctx.emit({ type: "narrate", text: "Rain settles in the hollows as you stake the cabin: the flat that looked dry is a seasonal marsh." });
  } else if (wasUnseen && tract.poor) {
    ctx.emit({ type: "narrate", text: "When you reach it, the tract you entered from the old notes turns out low and wet." });
  } else if (wasUnseen && tract.yellowOpenings) {
    ctx.emit({ type: "narrate", text: "The yellow soil looks light, yet the burr oaks and hickory stand stout: good wheat ground after all." });
  } else if (wasUnseen) {
    ctx.emit({ type: "narrate", text: "The tract you entered from the notes turns out dry and sound." });
  }
}

// Exchange a bad tract after discovering it on the claim: $5 fee (Vorce 1834, Durant p. 420),
// returns the family to the land office with an acreage credit to pick another tract.
export function finishExchange(ctx) {
  const { state } = ctx;
  const land = state.land;
  const office = state.vars.path === "ohio" ? "lima" : "bronson";
  land.exchangeAcres = land.acres;
  land.exchangeCoin = land.coin === true;
  land.exchanged = true;
  land.paid = false;
  land.tract = null;
  land.shelter = 0;
  land.applied = null;
  land.ready = false;
  land.candidates = [];
  state.phase = "office";
  state.place = office;
  state.leg = null;
  state.vars.visit = { place: office, used: {}, since: state.day };
  populateBook(ctx, { force: true });
  ctx.emit({ type: "scene", scene: office === "lima" ? "lima-office" : "land-office" });
  ctx.emit({ type: "narrate", text: "You pay the five-dollar fee at the window and turn back to the surveyor's book to pick another tract." });
  if (ctx.route.data.text.officeNotes?.exchange) {
    ctx.emit({ type: "note", about: "exchange", ...ctx.route.data.text.officeNotes.exchange });
  }
}

export function buildRate(ctx) {
  const { state, num } = ctx;
  const tract = state.land.tract;
  let rate = num("shelter.perUnit") * workUnits(state, num) * num(`shelter.kind.${tract.kind}`);
  if (tract.timber === "thin") rate *= num("shelter.thinTimberMult");
  if (tract.poor) rate *= num("land.poor.shelterMult");
  if ((tract.swampShare ?? 0) > 0) rate *= Math.max(0.5, 1 - tract.swampShare * num("land.swamp.shelterPenalty"));
  if (state.vars.skills.includes("clearing")) rate *= num("skill.clearing");
  if (state.vars.skills.includes("tools")) rate *= num("skill.tools");
  if (isSnowy(state, num)) rate *= num("shelter.snowMult");
  const floor = num("morale.floorMult");
  rate *= floor + (1 - floor) * ((state.res.morale ?? 0) / 100);
  return rate;
}

export function addShelter(ctx, amount) {
  const land = ctx.state.land;
  const before = land.shelter;
  land.shelter = Math.min(ctx.num("shelter.done"), land.shelter + amount);
  for (const mark of [25, 50, 75]) {
    if (before < mark && land.shelter >= mark) {
      ctx.emit({ type: "narrate", text: ctx.route.data.text.shelterMarks[String(mark)], cue: "shelter", pct: mark });
    }
  }
}

// Tailored epilogue key from soil rate & land type for the settled ending.
export function epilogueKey(tract) {
  if (!tract?.landType) return null;
  if (tract.yellowOpenings) return "yellowOpenings";
  if (tract.landType === "marsh") return tract.seasonalMarsh ? "seasonal_marsh" : "marsh";
  if (tract.landType === "wet_prairie") return "wet_prairie";
  if (tract.landType === "beech_maple") return tract.soilRate === 3 ? "beech_maple_poor" : "beech_maple_good";
  return tract.landType;
}

function revealedView(c) {
  if (!c.known) return null;
  if (!c.landType) return null;
  if (c.lookerChecked || c.discovered) {
    return { landType: c.landType, soilRate: c.soilRate, water: c.water, timber: c.timber, swampShare: c.swampShare };
  }
  // Walked without a looker: seasonal marsh appears dry; yellow openings looks 2nd-rate.
  return {
    landType: c.seasonalMarsh ? "prairie" : c.landType,
    soilRate: c.yellowOpenings ? 2 : c.soilRate,
    water: c.water,
    timber: c.timber,
    swampShare: c.seasonalMarsh ? 0 : c.swampShare,
  };
}

export function summary(state, num) {
  const land = state.land;
  const applied = land.applied && land.candidates.find((c) => c.id === land.applied.cand);
  return {
    looker: land.looker,
    candidates: land.candidates.map((c) => ({
      id: c.id,
      kind: c.kind,
      label: candidateLabel(c),
      miles: c.miles,
      known: c.known,
      looked: Boolean(c.looked),
      lookerChecked: Boolean(c.lookerChecked),
      poor: apparentPoor(c),
      surveyStyle: c.surveyStyle ?? null,
      notes: c.notes ?? null,
      walkNote: c.walkNote ?? null,
      lookerNote: c.lookerNote ?? null,
      revealed: revealedView(c),
    })),
    applied: applied ? { tract: applied.id, acres: land.applied.acres, label: candidateLabel(applied), queueDays: land.ready ? 0 : land.queue, ready: land.ready } : null,
    paid: land.paid,
    acres: land.acres,
    tract: land.tract ? {
      kind: land.tract.kind,
      landType: land.tract.landType ?? null,
      soilRate: land.tract.soilRate ?? null,
      label: candidateLabel(land.tract),
    } : null,
    shelter: Math.round(land.shelter),
    receiverTakesNY: land.receiverNY,
    conflicts: land.conflicts,
    exchanged: Boolean(land.exchanged),
    exchangeAcres: land.exchangeAcres ?? 0,
    specOffer: land.specOffer ? { ...land.specOffer, total: P.cents(land.specOffer.price * land.specOffer.acres) } : null,
  };
}
