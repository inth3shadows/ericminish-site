// Code-drawn cabin panel + status strip for Phase C2 ("Raise the cabin").
// Built strictly with createElementNS("http://www.w3.org/2000/svg", ...) and el()
// — zero innerHTML, zero inline script, CSP-safe. Compact and responsive at both
// desktop (1280x800) and mobile (375x812) so action buttons remain visible.

import { el } from "./dom.js";

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    node.setAttribute(k, String(v));
  }
  for (const c of children.flat()) {
    if (c) node.append(c);
  }
  return node;
}

function drawTrees(svg, timber, snowy) {
  if (timber === "none") {
    // Open prairie grass tufts on horizon.
    for (const x of [24, 58, 96, 286, 304]) {
      svg.append(svgEl("path", {
        d: `M${x} 112 l-2 -6 M${x} 112 l1 -7 M${x + 2} 112 l3 -5`,
        stroke: snowy ? "#8a9299" : "#6c7648",
        "stroke-width": 1.2,
        fill: "none",
      }));
    }
    return;
  }
  const spots = timber === "heavy"
    ? [[18, 92, 16], [42, 86, 18], [70, 90, 15], [108, 92, 14], [282, 88, 17], [302, 84, 19]]
    : timber === "good"
      ? [[26, 92, 14], [84, 94, 13], [288, 90, 15], [306, 95, 12]]
      : [[34, 96, 11], [294, 94, 12]];
  for (const [x, y, r] of spots) {
    svg.append(
      svgEl("rect", { x: x - 2, y, width: 4, height: 112 - y, fill: "#4a3828" }),
      svgEl("ellipse", { cx: x, cy: y - 4, rx: r * 0.72, ry: r * 0.62, fill: snowy ? "#4c5957" : "#3b4c32" }),
    );
    if (snowy) {
      svg.append(svgEl("ellipse", { cx: x, cy: y - 8, rx: r * 0.52, ry: r * 0.25, fill: "#d8dfe4", opacity: 0.75 }));
    }
  }
}

function drawFirstShelter(svg, kind, snowy) {
  if (kind === "wagon") {
    // Covered emigrant wagon on the left edge of the clearing.
    svg.append(
      svgEl("path", { d: "M18 106 Q18 86 36 86 Q54 86 54 106 Z", fill: "#d6cab4", stroke: "#8f836f", "stroke-width": 1 }),
      svgEl("rect", { x: 16, y: 105, width: 40, height: 8, rx: 1, fill: "#694a30" }),
      svgEl("circle", { cx: 24, cy: 115, r: 5.5, fill: "none", stroke: "#4d3522", "stroke-width": 1.8 }),
      svgEl("circle", { cx: 48, cy: 115, r: 5.5, fill: "none", stroke: "#4d3522", "stroke-width": 1.8 }),
    );
  } else if (kind === "shanty") {
    // Low 3-log pole shanty with boughs over the roof.
    for (let i = 0; i < 3; i++) {
      svg.append(svgEl("rect", { x: 18, y: 110 - i * 4.5, width: 38, height: 4, rx: 1.5, fill: "#755234", stroke: "#3e2a18", "stroke-width": 0.7 }));
    }
    svg.append(svgEl("polygon", { points: "14,99 38,89 60,99", fill: snowy ? "#cdd6dc" : "#4d5936", stroke: "#3a3326", "stroke-width": 0.9 }));
  } else if (kind === "shared") {
    // Neighbour's distant lit cabin.
    svg.append(
      svgEl("rect", { x: 20, y: 97, width: 34, height: 17, fill: "#6b4c32", stroke: "#3c2919", "stroke-width": 0.8 }),
      svgEl("polygon", { points: "17,97 37,86 57,97", fill: snowy ? "#d8dfe5" : "#4d3e30" }),
      svgEl("rect", { x: 33, y: 102, width: 7, height: 6, fill: "#f0c975" }),
      svgEl("path", { d: "M48 87 Q51 80 47 74", stroke: "#cbd2d6", "stroke-width": 1.4, fill: "none", opacity: 0.7 }),
    );
  }
}

function drawLogPile(svg, logsPct) {
  const count = Math.min(6, Math.ceil((logsPct / 100) * 6));
  if (count <= 0) return;
  const coords = [
    [76, 114], [84, 114], [92, 114],
    [80, 108], [88, 108],
    [84, 102],
  ];
  for (let i = 0; i < count; i++) {
    const [cx, cy] = coords[i];
    svg.append(
      svgEl("rect", { x: cx - 3, y: cy - 3, width: 22, height: 6, rx: 2, fill: "#7c5737", stroke: "#412b18", "stroke-width": 0.7 }),
      svgEl("circle", { cx, cy, r: 3, fill: "#c6a477", stroke: "#412b18", "stroke-width": 0.7 }),
    );
  }
}

function drawCabin(svg, cab, snowy) {
  const x0 = 128;
  const w = 128;
  const baseY = 117;
  const maxC = cab.maxCourses || 10;
  const courseH = 6.2;

  // Clearing foundation / puncheon floor sill.
  if (cab.floor === "puncheon") {
    svg.append(svgEl("rect", { x: x0 - 2, y: baseY - 2, width: w + 4, height: 4, fill: "#b38c5d", stroke: "#4e3922", "stroke-width": 0.7 }));
  } else {
    svg.append(svgEl("line", { x1: x0 - 4, y1: baseY + 1, x2: x0 + w + 4, y2: baseY + 1, stroke: "#5c4a38", "stroke-width": 1.2, "stroke-dasharray": "4 3" }));
  }

  // Horizontal log courses with notched projecting corners.
  const courses = Math.min(maxC, cab.courses || 0);
  for (let i = 0; i < courses; i++) {
    const y = baseY - (i + 1) * courseH;
    const tone = i % 2 === 0 ? "#7c5636" : "#6f4c2f";
    svg.append(
      svgEl("rect", { x: x0 - 5, y, width: w + 10, height: courseH - 0.6, rx: 2, fill: tone, stroke: "#3b2615", "stroke-width": 0.7 }),
      svgEl("circle", { cx: x0 - 3, cy: y + courseH / 2 - 0.3, r: 2.1, fill: "#b99366" }),
      svgEl("circle", { cx: x0 + w + 3, cy: y + courseH / 2 - 0.3, r: 2.1, fill: "#b99366" }),
    );
    if (cab.chinked && i > 0) {
      svg.append(svgEl("line", { x1: x0 + 2, y1: y + courseH - 0.5, x2: x0 + w - 2, y2: y + courseH - 0.5, stroke: "#c9b38c", "stroke-width": 1.2 }));
    }
  }

  const wallTopY = baseY - courses * courseH;

  // Doorway (visible once walls reach 5 courses).
  if (courses >= 5) {
    const dx = x0 + 26;
    const dw = 24;
    const dh = Math.min(34, courses * courseH - 4);
    const dy = baseY - dh;
    if (cab.door === "plank") {
      svg.append(
        svgEl("rect", { x: dx, y: dy, width: dw, height: dh, fill: "#936c45", stroke: "#352212", "stroke-width": 1 }),
        svgEl("line", { x1: dx + 8, y1: dy, x2: dx + 8, y2: baseY, stroke: "#4a321b", "stroke-width": 0.7 }),
        svgEl("line", { x1: dx + 16, y1: dy, x2: dx + 16, y2: baseY, stroke: "#4a321b", "stroke-width": 0.7 }),
        svgEl("rect", { x: dx + 1, y: dy + 6, width: 4, height: 2.2, fill: "#3c2a19" }),
        svgEl("rect", { x: dx + 1, y: baseY - 9, width: 4, height: 2.2, fill: "#3c2a19" }),
        svgEl("circle", { cx: dx + dw - 4, cy: dy + dh / 2, r: 1.4, fill: "#dfd0b2" }),
      );
    } else {
      // Open doorway or hanging blanket.
      svg.append(
        svgEl("rect", { x: dx, y: dy, width: dw, height: dh, fill: "#1b1612", stroke: "#3b2615", "stroke-width": 0.9 }),
        svgEl("path", { d: `M${dx} ${dy} L${dx + dw} ${dy} L${dx + dw - 3} ${baseY - 4} Q${dx + dw / 2} ${baseY - 7} ${dx + 2} ${baseY - 2} Z`, fill: "#5a463a", opacity: 0.72 }),
      );
    }
  }

  // Window (visible once walls reach 6 courses).
  if (courses >= 6) {
    const wx = x0 + 78;
    const wy = baseY - 34;
    const ww = 22;
    const wh = 16;
    if (cab.window === "glass") {
      svg.append(
        svgEl("rect", { x: wx, y: wy, width: ww, height: wh, fill: "#e8d29a", stroke: "#3a2717", "stroke-width": 1.2 }),
        svgEl("line", { x1: wx + ww / 2, y1: wy, x2: wx + ww / 2, y2: wy + wh, stroke: "#3a2717", "stroke-width": 1 }),
        svgEl("line", { x1: wx, y1: wy + wh / 2, x2: wx + ww, y2: wy + wh / 2, stroke: "#3a2717", "stroke-width": 1 }),
      );
    } else if (cab.window === "paper") {
      svg.append(
        svgEl("rect", { x: wx, y: wy, width: ww, height: wh, fill: "#d9bd82", opacity: 0.88, stroke: "#3a2717", "stroke-width": 1.1 }),
      );
    } else {
      svg.append(
        svgEl("rect", { x: wx, y: wy, width: ww, height: wh, fill: "#1d1713", stroke: "#3a2717", "stroke-width": 1 }),
      );
    }
  }

  // Roof (rafters while in progress, full bark / shakes / shingles when done).
  const peakY = wallTopY - 30;
  const roofLeft = x0 - 10;
  const roofRight = x0 + w + 10;
  const roofMid = x0 + w / 2;

  if (cab.roof) {
    const fill = cab.roof === "bark" ? "#544532" : cab.roof === "shingles" ? "#775639" : "#674b31";
    svg.append(svgEl("polygon", {
      points: `${roofLeft},${wallTopY + 1} ${roofMid},${peakY} ${roofRight},${wallTopY + 1}`,
      fill,
      stroke: "#2d1f14",
      "stroke-width": 1.1,
    }));
    if (cab.roof === "shakes") {
      // Weight poles across the oak shakes.
      for (const frac of [0.32, 0.62, 0.86]) {
        const y = peakY + (wallTopY - peakY) * frac;
        const inset = (1 - frac) * (w / 2 + 10);
        svg.append(svgEl("line", {
          x1: roofLeft + inset - 3, y1: y, x2: roofRight - inset + 3, y2: y,
          stroke: "#a58156", "stroke-width": 1.6, "stroke-linecap": "round",
        }));
      }
    } else if (cab.roof === "shingles") {
      for (const frac of [0.25, 0.45, 0.65, 0.85]) {
        const y = peakY + (wallTopY - peakY) * frac;
        const inset = (1 - frac) * (w / 2 + 10);
        svg.append(svgEl("line", {
          x1: roofLeft + inset + 2, y1: y, x2: roofRight - inset - 2, y2: y,
          stroke: "#46311f", "stroke-width": 0.9, "stroke-dasharray": "5 3",
        }));
      }
    } else if (cab.roof === "bark") {
      svg.append(svgEl("path", {
        d: `M${roofLeft + 18} ${wallTopY - 7} Q${roofMid} ${peakY + 10} ${roofRight - 16} ${wallTopY - 6}`,
        stroke: "#7b6c4a", "stroke-width": 1.3, fill: "none", "stroke-dasharray": "7 4",
      }));
    }
    if (snowy) {
      svg.append(svgEl("polyline", {
        points: `${roofLeft + 4},${wallTopY - 1} ${roofMid},${peakY} ${roofRight - 4},${wallTopY - 1}`,
        fill: "none", stroke: "#e2e9ee", "stroke-width": 2.4, "stroke-linecap": "round", "stroke-linejoin": "round",
      }));
    }
  } else if (cab.wallsDone && cab.roofWork > 0) {
    // Rafters & partial roof work.
    svg.append(
      svgEl("line", { x1: roofLeft + 4, y1: wallTopY, x2: roofMid, y2: peakY, stroke: "#8f6d48", "stroke-width": 1.6 }),
      svgEl("line", { x1: roofRight - 4, y1: wallTopY, x2: roofMid, y2: peakY, stroke: "#8f6d48", "stroke-width": 1.6 }),
    );
    const progY = wallTopY - ((wallTopY - peakY) * Math.min(95, cab.roofWork)) / 100;
    const inset = ((wallTopY - progY) / (wallTopY - peakY)) * (w / 2 + 6);
    svg.append(svgEl("polygon", {
      points: `${roofLeft + 4},${wallTopY} ${roofLeft + 4 + inset},${progY} ${roofRight - 4 - inset},${progY} ${roofRight - 4},${wallTopY}`,
      fill: "#6a4f34", opacity: 0.72,
    }));
  }

  // Stick-and-clay chimney on right gable.
  if (cab.chimney) {
    const cx = x0 + w - 2;
    const cy = peakY + 4;
    const ch = baseY - cy;
    svg.append(
      svgEl("rect", { x: cx, y: cy, width: 14, height: ch, rx: 1, fill: "#9e8162", stroke: "#413021", "stroke-width": 0.9 }),
    );
    for (let y = cy + 6; y < baseY - 4; y += 6) {
      svg.append(svgEl("line", { x1: cx, y1: y, x2: cx + 14, y2: y, stroke: "#5c422a", "stroke-width": 0.9 }));
    }
    svg.append(
      svgEl("path", { d: `M${cx + 6} ${cy - 2} Q${cx + 10} ${cy - 10} ${cx + 5} ${cy - 18}`, stroke: "#d9dfe2", "stroke-width": 1.6, fill: "none", opacity: 0.72 }),
      svgEl("path", { d: `M${cx + 9} ${cy - 5} Q${cx + 14} ${cy - 13} ${cx + 11} ${cy - 21}`, stroke: "#d9dfe2", "stroke-width": 1.2, fill: "none", opacity: 0.5 }),
    );
  }
}

function drawWeather(svg, wx, snowy) {
  if (wx === "rain") {
    for (let x = 22; x < 310; x += 26) {
      svg.append(svgEl("line", { x1: x, y1: 12, x2: x - 6, y2: 32, stroke: "#a8bfd4", "stroke-width": 0.9, opacity: 0.55 }));
    }
  } else if (wx === "snow" || wx === "storm" || snowy) {
    const count = wx === "storm" ? 28 : 14;
    for (let i = 0; i < count; i++) {
      const x = (i * 37 + 15) % 308;
      const y = (i * 23 + 9) % 108;
      svg.append(svgEl("circle", { cx: x, cy: y, r: wx === "storm" ? 1.5 : 1.1, fill: "#edf3f7", opacity: wx === "storm" ? 0.85 : 0.6 }));
    }
  }
}

function buildCabinSvg(cab, snowy) {
  const skyFill = cab.weather === "storm"
    ? "#26303c"
    : snowy || cab.weather === "snow"
      ? "#313b47"
      : cab.weather === "rain"
        ? "#2d353d"
        : "#2b2824";
  const groundFill = snowy ? "#c7d1d8" : "#3b432b";
  const label = `Cabin progress: ${cab.logs}% logs cut, ${cab.courses} of ${cab.maxCourses} log courses, ${cab.roof ? `${cab.roof} roof` : "no roof yet"}`;
  const svg = svgEl("svg", {
    class: "mf-cabin-svg",
    viewBox: "0 0 320 132",
    role: "img",
    "aria-label": label,
  });
  svg.append(
    svgEl("rect", { x: 0, y: 0, width: 320, height: 112, fill: skyFill }),
    svgEl("rect", { x: 0, y: 110, width: 320, height: 22, fill: groundFill }),
  );
  drawTrees(svg, cab.timber, snowy);
  drawFirstShelter(svg, cab.firstShelter, snowy);
  drawLogPile(svg, cab.logs);
  drawCabin(svg, cab, snowy);
  drawWeather(svg, cab.weather, snowy);
  return svg;
}

function roofLabel(cab) {
  if (cab.roof === "bark") return "Bark roof";
  if (cab.roof === "shakes") return "Oak shakes";
  if (cab.roof === "shingles") return "Oak shingles";
  if (cab.roofWork > 0 && cab.roofKind) return `${cab.roofWork}% ${cab.roofKind}`;
  return "None";
}

function shelterLabel(cab) {
  if (cab.firstShelter === "shanty") return "Pole shanty";
  if (cab.firstShelter === "shared") return "Neighbour's house";
  return "Wagon";
}

export function createCabinPanel(parent) {
  const box = el("section", { class: "mf-cabin", id: "mf-cabin", "aria-label": "Raising the cabin", hidden: true });
  parent.append(box);

  let collapsed = false;
  let lastView = null;

  function render(v, { pending = false } = {}) {
    lastView = v;
    const cab = v?.land?.cabin;
    const show = Boolean(v && !v.over && !pending && v.phase === "claim" && cab);
    if (!show) {
      box.hidden = true;
      return;
    }

    const toggle = el("button", {
      class: "mf-nb-btn mf-nb-toggle",
      type: "button",
      "aria-expanded": String(!collapsed),
    }, collapsed ? "Show cabin" : "Hide");
    toggle.addEventListener("click", () => {
      collapsed = !collapsed;
      render(lastView);
    });

    const stage = cab.roofed
      ? "Roofed — ready to move in or finish"
      : cab.wallsDone
        ? "Walls up — roof next"
        : cab.logs >= 100
          ? `Logs ready — raising (${cab.courses}/${cab.maxCourses})`
          : `Cutting logs (${cab.logs}%)`;

    const head = el("div", { class: "mf-cabin-head" },
      el("span", { class: "mf-nb-title" }, "The cabin"),
      el("span", { class: "mf-cabin-stage" }, stage),
      toggle,
    );

    if (collapsed) {
      box.replaceChildren(head);
      box.hidden = false;
      return;
    }

    const items = [
      ["Logs", cab.logs >= 100 ? "All cut" : `${cab.logs}%`],
      ["Walls", `${cab.courses} / ${cab.maxCourses}`],
      ["Roof", roofLabel(cab)],
      ["Chinking", cab.chinked ? "Clay set" : cab.frozen ? "Clay frozen" : "Unchinked"],
      ["Shelter", shelterLabel(cab)],
    ];
    if (cab.bee) {
      const beeText = cab.bee.done
        ? cab.bee.stranded ? "Stranded by snow" : "Held"
        : cab.bee.ready ? `Ready today (${cab.bee.refresh})` : `In ${cab.bee.daysLeft}d (${cab.bee.refresh})`;
      items.push(["Raising bee", beeText]);
    }
    if (cab.wallsDone) {
      const fin = [
        cab.floor === "puncheon" ? "puncheon" : "earth floor",
        cab.door === "plank" ? "plank door" : "no door",
        cab.window === "glass" ? "glass" : cab.window === "paper" ? "oiled paper" : "no window",
        cab.chimney ? "chimney" : "no chimney",
      ];
      items.push(["Finish", fin.join(" · ")]);
    }

    const stats = el("dl", { class: "mf-cabin-stats" });
    for (const [k, val] of items) {
      stats.append(el("dt", {}, k), el("dd", {}, val));
    }

    const body = el("div", { class: "mf-cabin-body" },
      el("div", { class: "mf-cabin-svg-wrap" }, buildCabinSvg(cab, Boolean(v.snow))),
      stats,
    );

    box.replaceChildren(head, body);
    box.hidden = false;
  }

  function hide() {
    box.hidden = true;
  }

  return { el: box, render, hide };
}
