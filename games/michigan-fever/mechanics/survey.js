// Deterministic 1825-26 Michigan (and NW Ohio) GLO surveyor's field-note
// generator for Phase C1 ("Pick land from the notes"). No DOM, no Date.now,
// no Math.random: uses its own mulberry32 cursor seeded from the tract seed so
// generated notes are reproducible and never disturb state.rng.

import { createRng, cursor } from "../../engine/rng.js";

export const FICTION_LABEL = "Field notes written for the game in the style of the 1825-26 Michigan surveys";

export const LAND_TYPES = ["prairie", "burr_oak_plains", "oak_openings", "beech_maple", "wet_prairie", "marsh"];
export const LAND_TYPE_LABEL = {
  prairie: "dry prairie",
  burr_oak_plains: "burr-oak plains",
  oak_openings: "oak openings",
  beech_maple: "beech and maple timber",
  wet_prairie: "wet prairie",
  marsh: "tamarack marsh",
};
export const WATER_TYPES = ["spring", "stream", "none"];
export const TIMBER_TYPES = ["heavy", "good", "thin", "none"];
export const SURVEY_STYLES = ["mullett", "sibley"];

const BRONSON_TOWNSHIPS = [
  "T. 2 S. R. 10 W.", "T. 3 S. R. 9 W.", "T. 3 S. R. 8 W.", "T. 4 S. R. 10 W.",
  "T. 1 S. R. 11 W.", "T. 2 S. R. 12 W.", "T. 3 S. R. 11 W.", "T. 1 N. R. 10 W.",
];
const LIMA_TOWNSHIPS = [
  "T. 3 S. R. 6 E.", "T. 4 S. R. 7 E.", "T. 2 S. R. 5 E.", "T. 4 S. R. 6 E.",
];
const SURVEY_DATES = [
  { month: "Oct.", year: 1825 }, { month: "Nov.", year: 1825 },
  { month: "May", year: 1826 }, { month: "June", year: 1826 },
  { month: "Aug.", year: 1826 }, { month: "Sept.", year: 1826 },
];
const DRY_SURVEY_DATES = [
  { month: "Aug.", year: 1826 }, { month: "Sept.", year: 1826 }, { month: "Oct.", year: 1825 },
];
const COURSES = ["S.W.", "S.E.", "N.W.", "W.", "S."];

function fmtCh(n) {
  return n.toFixed(2).padStart(5, "0");
}

function treeSpecies(tract, rng, inSwamp = false) {
  if (inSwamp) return rng.pick(["Tamk", "Elm", "B. Ash"]);
  switch (tract.landType) {
    case "beech_maple":
      if (tract.soilRate === 1) return rng.pick(["B. Walnut", "Whitewood", "Sugar Maple", "W. Ash", "Lynn"]);
      if (tract.soilRate === 2) return rng.pick(["Beech", "Sugar Maple", "W. Ash", "Lynn"]);
      return rng.pick(["Soft Maple", "Beech", "Elm"]);
    case "oak_openings":
      return rng.pick(tract.yellowOpenings ? ["Burr Oak", "W. Oak", "Hickory", "Y. Oak"] : ["W. Oak", "B. Oak", "Y. Oak", "Hickory"]);
    case "burr_oak_plains":
      return rng.pick(["Burr Oak", "W. Oak", "Hickory"]);
    case "wet_prairie":
      return rng.pick(["Elm", "B. Ash", "Willow"]);
    case "marsh":
      return rng.pick(["Tamk", "Elm", "B. Ash"]);
    default:
      return rng.pick(["W. Oak", "Burr Oak"]);
  }
}

function bearingTree(tract, rng, inSwamp = false) {
  const sp = treeSpecies(tract, rng, inSwamp);
  const diam = inSwamp ? rng.int(6, 12) : tract.timber === "heavy" ? rng.int(14, 28) : rng.int(8, 20);
  const ns = rng.pick(["N.", "S."]);
  const ew = rng.pick(["E.", "W."]);
  const deg = rng.int(4, 82);
  const links = tract.timber === "thin" ? rng.int(65, 240) : rng.int(14, 68);
  return `${sp} ${diam} in. ${ns} ${deg}° ${ew} ${links} lks.`;
}

function closingLine(tract, rng) {
  const style = tract.surveyStyle === "sibley" ? "sibley" : "mullett";
  const rateWord = tract.soilRate === 1 ? "first rate" : tract.soilRate === 2 ? "second rate" : "third rate";
  const sibleySoil = tract.soilRate === 1 ? "rich" : tract.soilRate === 2 ? "good" : "poor";

  // Honest misleading cue (Blois p. 25): yellow openings soil looks 2nd/3rd rate yet is 1st-rate wheat soil.
  if (tract.yellowOpenings) {
    if (style === "sibley") return "Land rolling - Soil yellow, looks poor - Timber Burr Oak, W. Oak & Hickory";
    const looks = rng.pick(["second rate", "third rate"]);
    return `Land rolling ${looks}, yellow sandy soil; timber Burr Oak, W. Oak & Hickory`;
  }

  // Honest misleading cue (Blois p. 26): seasonal marsh reads measurably dry in late summer/autumn.
  if (tract.seasonalMarsh) {
    if (style === "sibley") return "Land level, low grass, measurably dry this month - Edge Tamk, Elm & B. Ash";
    return "Land level second rate low meadow, measurably dry; edge Tamk & Elm";
  }

  switch (tract.landType) {
    case "prairie":
      return style === "sibley"
        ? "Land level & rich - Dry prairie, no timber"
        : `Land level ${rateWord} dry prairie; no timber`;
    case "burr_oak_plains":
      return style === "sibley"
        ? `Land level & ${sibleySoil} - Thinly timbered with Burr Oak`
        : `Land level ${rateWord} thinly timbered with Burr Oak`;
    case "oak_openings":
      return style === "sibley"
        ? `Land rolling - Soil ${sibleySoil} - Timber W. & Y. Oak & Hickory`
        : `Land rolling ${rateWord} timber B. W. & Y. Oak`;
    case "beech_maple":
      if (tract.soilRate === 1) {
        return style === "sibley"
          ? "Land rolling - Soil rich - Heavy timber Sugar Maple, B. Walnut, Whitewood & W. Ash"
          : "Land rolling first rate heavy timber Sugar Maple, B. Walnut & W. Ash";
      }
      if (tract.soilRate === 2) {
        return style === "sibley"
          ? "Land rolling and good - Heavy timber Beech, Sugar Maple & Lynn"
          : "Land rolling second rate heavy timber Beech, Sugar Maple & Lynn";
      }
      return style === "sibley"
        ? "Land level, soil poor grey sand - Timber Soft Maple & Beech"
        : "Land level third rate grey sand; timber Soft Maple & Beech";
    case "wet_prairie":
      return style === "sibley"
        ? "Land level, low and poor - Wet prairie, wild grass"
        : "Land level third rate wet prairie, wild grass";
    case "marsh":
    default:
      return style === "sibley"
        ? "Land low and poor - Swamp and marsh, timber Tamk, Elm & B. Ash"
        : "Land low third rate swamp and marsh; timber Tamk, Elm & B. Ash";
  }
}

// Generate deterministic 1825-26 field notes from a tract's hidden truth.
export function generateFieldNotes(tract, seed, place = "bronson") {
  const rng = cursor(createRng(`survey:${seed}:${tract.id}`));
  const style = tract.surveyStyle === "sibley" ? "sibley" : "mullett";
  const townships = place === "lima" ? LIMA_TOWNSHIPS : BRONSON_TOWNSHIPS;
  const township = rng.pick(townships);
  const secA = rng.int(1, 35);
  const secB = secA + 1;
  const dir = rng.pick(["North", "East"]);
  const when = tract.seasonalMarsh ? rng.pick(DRY_SURVEY_DATES) : rng.pick(SURVEY_DATES);
  const header = `${dir} between sec. ${secA} & ${secB}, ${township} — ${when.month} ${when.year}`;
  const section = `Sec. ${secA}`;

  const raw = [];
  const sw = Math.max(0, Math.min(1, tract.swampShare ?? 0));
  let swStart = -1;
  let swEnd = -1;
  if (sw > 0.05) {
    const span = Math.max(6, Math.min(68, Math.round(sw * 80)));
    const maxStart = Math.max(6, 74 - span);
    swStart = rng.int(6, maxStart);
    swEnd = Math.min(79.5, swStart + span);
    const kindWord = tract.landType === "marsh" || tract.landType === "wet_prairie" ? "marsh" : "swamp";
    if (tract.seasonalMarsh) {
      raw.push({ ch: swStart, ord: 1, text: "Enter low marsh, measurably dry" });
      raw.push({ ch: swEnd, ord: 3, text: "Leave low marsh" });
    } else {
      raw.push({ ch: swStart, ord: 1, text: `Enter ${kindWord}` });
      raw.push({ ch: swEnd, ord: 3, text: `Leave ${kindWord}` });
    }
  }
  const inSwamp = (ch) => swStart >= 0 && ch >= swStart && ch <= swEnd;

  // Prairie entry or line trees.
  if (tract.timber === "none") {
    raw.push({ ch: rng.int(4, 14) + rng.int(0, 95) / 100, ord: 1, text: tract.landType === "wet_prairie" ? "Enter wet prairie, wild grass" : "Enter dry prairie, deep grass" });
  } else {
    const nTrees = tract.timber === "heavy" ? 3 : tract.timber === "good" ? 2 : 1;
    const slots = [
      rng.int(8, 22) + rng.int(0, 95) / 100,
      rng.int(25, 36) + rng.int(0, 95) / 100,
      rng.int(52, 71) + rng.int(0, 95) / 100,
    ];
    for (let i = 0; i < nTrees; i++) {
      const ch = slots[i];
      const sp = treeSpecies(tract, rng, inSwamp(ch));
      const d = inSwamp(ch) ? rng.int(6, 12) : tract.timber === "heavy" ? rng.int(14, 28) : rng.int(8, 20);
      raw.push({ ch, ord: 1, text: style === "sibley" ? `A ${sp} ${d} in.` : `${sp} ${d} in.` });
    }
  }

  // Water feature (stream or spring).
  if (tract.water === "stream") {
    const ch = rng.int(16, 68) + rng.int(0, 95) / 100;
    const width = rng.int(8, 24);
    const crs = rng.pick(COURSES);
    raw.push({
      ch,
      ord: 2,
      text: style === "sibley" ? `A Stream ${width} lks. crs. ${crs}` : `Stream ${width} lks. wide, course ${crs}`,
    });
  } else if (tract.water === "spring") {
    const ch = rng.int(15, 65) + rng.int(0, 95) / 100;
    raw.push({ ch, ord: 2, text: "Fresh spring of pure water" });
  }

  // Quarter-section corner at 40.00.
  const qSwamp = inSwamp(40);
  if (tract.timber === "none") {
    raw.push({ ch: 40, ord: 2, text: "Set post ¼ sec. corner, mound 2½ ft. high, 4 ft. sq., charcoal" });
  } else {
    raw.push({ ch: 40, ord: 2, text: "Set post ¼ sec. corner" });
    raw.push({ ch: 40, ord: 2.1, text: bearingTree(tract, rng, qSwamp) });
    raw.push({ ch: 40, ord: 2.2, text: bearingTree(tract, rng, qSwamp) });
  }

  // Section corner at 80.00.
  const eSwamp = inSwamp(80);
  if (tract.timber === "none") {
    raw.push({ ch: 80, ord: 4, text: `Set post corner to sec. ${secA} & ${secB}, mound 2½ ft. high, stone` });
  } else {
    raw.push({ ch: 80, ord: 4, text: `Set post corner to sec. ${secA} & ${secB}` });
    raw.push({ ch: 80, ord: 4.1, text: bearingTree(tract, rng, eSwamp) });
    raw.push({ ch: 80, ord: 4.2, text: bearingTree(tract, rng, eSwamp) });
  }

  raw.sort((a, b) => a.ch - b.ch || a.ord - b.ord);
  const lines = raw.map((r) => ({ ch: fmtCh(r.ch), text: r.text }));

  return {
    label: FICTION_LABEL,
    header,
    style,
    year: when.year,
    township,
    section,
    lines,
    closing: closingLine(tract, rng),
  };
}

// What the family sees when walking out to look at the tract themselves (no looker).
// Honest misleading cues (Blois pp. 25-26): a seasonal marsh looks dry in dry autumn;
// yellow openings soil looks thin to an untrained eye.
export function walkReport(tract, { snowy = false } = {}) {
  const water = tract.water === "spring" ? " A clear spring runs on the slope."
    : tract.water === "stream" ? " A stream crosses the line."
    : " No surface water on the tract; you will need a well.";
  if (tract.seasonalMarsh && !snowy) {
    return `Dry grass across the flat today, easy walking — though tamarack and black ash stand along the low edge.${water}`;
  }
  if (tract.yellowOpenings) {
    return `Light yellow sandy loam under white and burr oaks and hickory. It looks thinner than black prairie sod.${water}`;
  }
  switch (tract.landType) {
    case "marsh":
      return `Standing water and soft mire across much of the ground, thick with tamarack and elm. Fever country.${water}`;
    case "wet_prairie":
      return `Low wild meadow with water standing in the swales — hay ground, too wet for wheat or a dry cabin site.${water}`;
    case "prairie":
      return `Open dry prairie, deep black sod; no trees for cabin logs or fence rails.${water}`;
    case "burr_oak_plains":
      return `Level burr-oak plains, dry and open like an orchard; good soil, though cabin timber is thin.${water}`;
    case "oak_openings":
      return `Rolling dry oak openings with enough oak for a cabin and no underbrush to clear.${water}`;
    case "beech_maple":
      return tract.soilRate === 3
        ? `Heavy soft-maple and beech timber over grey sand; plenty of logs, thin soil.${water}`
        : `Heavy timber of beech, sugar maple and walnut on dry ground — logs at hand for the cabin, though clearing fields will be slow work.${water}`;
    default:
      return `Dry ground.${water}`;
  }
}

// What a hired land looker tells you about the tract (sees through seasonal marsh & yellow openings).
export function lookerReport(tract) {
  const swPct = Math.round((tract.swampShare ?? 0) * 100);
  if (tract.seasonalMarsh) {
    return `Do not trust the dry grass: that low flat stands under water till June (${swPct}% marsh). Fever ground.`;
  }
  if (tract.yellowOpenings) {
    return "Yellow openings under burr oak and hickory look poor to an eastern eye, but they are first-rate wheat land and dry underfoot.";
  }
  if (tract.poor) {
    return tract.landType === "wet_prairie"
      ? `Low wet prairie (${swPct}% wet): good for wild hay, poor for a cabin and prone to ague.`
      : tract.landType === "marsh"
      ? `Swamp and tamarack marsh (${swPct}% wet): leave it alone.`
      : "Thin third-rate soil over grey sand; plenty of timber, poor crops.";
  }
  const rate = tract.soilRate === 1 ? "first-rate" : "sound second-rate";
  const extra = tract.timber === "heavy" ? "heavy timber right where you need cabin logs"
    : tract.timber === "none" ? "open prairie — rich soil, no timber for logs"
    : tract.timber === "thin" ? "open burr-oak plains, thin on cabin logs"
    : "dry oak openings, timber enough for a cabin";
  return `Sound ground: ${rate} soil, ${extra}${swPct > 0 ? `, only a small low piece — ${swPct}% wet` : ", dry throughout"}.`;
}
