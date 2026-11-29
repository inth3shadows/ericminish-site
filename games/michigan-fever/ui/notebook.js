// Surveyor's Notebook UI for Phase C1 ("Pick land from the notes"): renders one
// page per candidate tract in 1825-26 field-note format, with prev/next buttons
// and keyboard paging ([ / ] or ArrowLeft / ArrowRight, no collision with 1..9,
// Esc, or Space). Pure DOM construction via el() — no innerHTML, CSP-safe.

import { el } from "./dom.js";

export function createNotebook(parent) {
  const box = el("section", { class: "mf-notebook", id: "mf-notebook", "aria-label": "Surveyor's field notes", hidden: true });
  parent.append(box);

  let currentId = null;
  let lastView = null;
  let collapsed = false;

  function render(v, { pending = false } = {}) {
    lastView = v;
    const cands = v?.land?.candidates ?? [];
    const show = Boolean(v && !v.over && !pending && v.phase === "office" && !v.land.paid && cands.length > 0 && cands.some((c) => c.notes));
    if (!show) {
      box.hidden = true;
      return;
    }
    const readable = cands.filter((c) => c.notes);
    let idx = readable.findIndex((c) => c.id === currentId);
    if (idx < 0) idx = 0;
    const cand = readable[idx];
    currentId = cand.id;
    const n = cand.notes;

    const prev = el("button", { class: "mf-nb-btn", type: "button", "aria-label": "Previous tract" }, "Prev");
    const next = el("button", { class: "mf-nb-btn", type: "button", "aria-label": "Next tract" }, "Next");
    if (readable.length <= 1) {
      prev.setAttribute("disabled", "");
      next.setAttribute("disabled", "");
    }
    prev.addEventListener("click", () => turn(-1));
    next.addEventListener("click", () => turn(1));

    const toggle = el("button", { class: "mf-nb-btn mf-nb-toggle", type: "button", "aria-expanded": String(!collapsed) }, collapsed ? "Show notes" : "Hide");
    toggle.addEventListener("click", () => {
      collapsed = !collapsed;
      render(lastView);
    });

    const head = el("div", { class: "mf-nb-head" },
      el("span", { class: "mf-nb-title" }, "Surveyor's book"),
      el("div", { class: "mf-nb-pager" },
        prev,
        el("span", { class: "mf-nb-count" }, `${idx + 1} / ${readable.length}`),
        next,
        toggle,
      ),
    );

    if (collapsed) {
      box.replaceChildren(head);
      box.hidden = false;
      return;
    }

    const badges = [`${cand.miles} miles out`];
    if (v.land.applied?.tract === cand.id) badges.push("Applied");
    if (cand.lookerChecked) badges.push("Looker's report");
    else if (cand.looked) badges.push("Walked");

    const lines = el("dl", { class: "mf-nb-lines" });
    for (const row of n.lines ?? []) {
      lines.append(
        el("dt", { class: "mf-nb-ch" }, row.ch),
        el("dd", { class: "mf-nb-remark" }, row.text),
      );
    }

    const bodyNodes = [
      el("p", { class: "mf-nb-fiction" }, n.label),
      el("div", { class: "mf-nb-meta" },
        el("p", { class: "mf-nb-header" }, n.header),
        el("p", { class: "mf-nb-badges" }, badges.join(" · ")),
      ),
      lines,
      el("p", { class: "mf-nb-closing" }, n.closing),
    ];
    if (cand.walkNote) {
      bodyNodes.push(el("p", { class: "mf-nb-report mf-nb-walk" }, el("strong", {}, "On the ground: "), cand.walkNote));
    }
    if (cand.lookerNote) {
      bodyNodes.push(el("p", { class: "mf-nb-report mf-nb-looker" }, el("strong", {}, "Land looker: "), cand.lookerNote));
    }
    if (readable.length > 1) {
      bodyNodes.push(el("p", { class: "mf-nb-hint" }, "Keys: [ and ] or Left and Right arrows turn pages."));
    }

    box.replaceChildren(head, el("div", { class: "mf-nb-body" }, ...bodyNodes));
    box.hidden = false;
  }

  function turn(delta) {
    const readable = (lastView?.land?.candidates ?? []).filter((c) => c.notes);
    if (readable.length <= 1) return false;
    const idx = Math.max(0, readable.findIndex((c) => c.id === currentId));
    const nextIdx = (idx + delta + readable.length) % readable.length;
    currentId = readable[nextIdx].id;
    collapsed = false;
    render(lastView);
    return true;
  }

  function hide() {
    box.hidden = true;
  }

  function visible() {
    return !box.hidden;
  }

  return { el: box, render, turn, hide, visible };
}
