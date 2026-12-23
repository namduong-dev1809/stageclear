// StageClear organizer page. The plan stays in this tab; the assistant reads it through
// website_get_event_plan, which leaves out the private fields. All pass/fail comes from
// checks.js on data re-read from each partner's own published file.
import { EVENTS } from "./events.js";
import { PARTNERS, fetchPartnerData } from "./partners.js";
import { runAllChecks, lineAmps } from "./checks.js";
import { needsFiles, previewFixes } from "./fixes.js";
import { weekdayOf, clock } from "./sound-rules.js";

const CIRCUIT_COLORS = { A: "#2563eb", B: "#7c3aed", C: "#0f766e", L: "#b45309", F: "#475569" };
const DAY_NAMES = { sun: "Sunday", mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday" };
const REF_PATTERN = /^LSB-[A-Z0-9]{4,8}$/;
const $ = (sel) => document.querySelector(sel);

/** Small DOM builder. Text is always set with textContent, never parsed as HTML. */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v !== false && v !== null && v !== undefined) el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}

const state = { eventId: "friday_band", plan: null, version: 0, undo: [], check: null, locked: null, log: [], blockedNote: "", mismatches: new Set() };

function loadEvent(id) {
  state.eventId = id;
  state.plan = { ...structuredClone(EVENTS[id]), rentals: [] };
  state.version += 1; state.undo = []; state.check = null; state.locked = null; state.blockedNote = ""; state.mismatches = new Set();
  $("#rental-ref").value = "";
  note(`Loaded sample: ${EVENTS[id].title}.`);
  render();
}

function note(text) {
  state.log.unshift({ at: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), text });
  state.log = state.log.slice(0, 12);
}

/** Replace the plan with a changed copy: keep the old one for undo, bump the version, drop the old check. */
function change(plan, text) {
  state.undo.push(state.plan);
  state.plan = plan;
  state.version += 1; state.check = null; state.blockedNote = "";
  note(text);
}

/** Partners the visitor agreed to contact: on a consent card, or by pressing a control here that reads them. */
const allowedPartners = new Set();
/** The partner files as last read. A dialog and the change it confirms both use this copy; every check reads them again. */
let partnerFiles = null;

async function loadPartnerFiles() {
  const waiting = Object.keys(PARTNERS).filter((k) => !allowedPartners.has(k)).map((k) => PARTNERS[k].name);
  if (waiting.length) return { ok: false, reason: `The visitor has not agreed to contact ${waiting.join(", ")} yet, so nothing was read or changed. Ask each of them with its partner tool first (the visitor sees a card), or the visitor can press "Check now".` };
  const keys = ["venue", "city", "rental"];
  const results = await Promise.allSettled(keys.map(fetchPartnerData));
  const failed = results.map((r, i) => (r.status === "rejected" ? PARTNERS[keys[i]].name : null)).filter(Boolean);
  if (failed.length) return { ok: false, reason: `Could not read the published file of ${failed.join(", ")}, so nothing can be verified. Nothing was changed.` };
  const [pack, rules, catalog] = results.map((r) => r.value);
  partnerFiles = { ok: true, pack, rules, catalog };
  return partnerFiles;
}

/** What the assistant may know about the plan. Private fields stay out. */
function publicPlan() {
  const p = state.plan;
  return {
    event: p.title, venue: p.venue, date: p.date, weekday: weekdayOf(p.date), start: p.start, end: p.end,
    fohTargetDbA: p.fohTargetDbA, monitorMixesNeeded: p.monitorMixes,
    gear: p.gear.map((g) => ({ id: g.id, item: g.item, qty: g.qty, ampsEach: g.amps, circuit: g.circuit, kind: g.zone, ...(g.needsRental ? { needsRental: g.needsRental } : {}) })),
    inputsNeeded: p.inputs.length, phantomInputsNeeded: p.inputs.filter((i) => i.phantom).length,
    rentals: p.rentals,
    version: state.version,
    lastCheck: state.check ? { version: state.check.version, allClear: state.check.result.allClear } : null,
    locked: state.locked ? { reference: state.locked.rentalReference || null, at: state.locked.at } : null,
    privateFieldsNotShared: Object.keys(p.private),
    partnerPages: Object.fromEntries(Object.values(PARTNERS).map((x) => [x.name, x.site])),
  };
}

/** Compact result for the model: numbers and verdicts only. */
function compact(r) {
  return {
    allClear: r.allClear,
    power: r.power.map((c) => `${c.id} ${c.label}: ${c.amps} A of ${c.limitAmps} A allowed (${c.breakerAmps} A breaker) ${c.pass ? "PASS" : "FAIL"}${c.pending.length ? `, pending: ${c.pending.join(", ")}` : ""}`),
    zoneProblems: r.zoneProblems,
    mixer: `${r.mixer.needInputs} inputs needed / ${r.mixer.inputs} available, phantom ${r.mixer.needPhantom}/${r.mixer.phantom}, monitor mixes ${r.mixer.needAux}/${r.mixer.aux} ${r.mixer.pass ? "PASS" : "FAIL"}`,
    sound: `Estimate at property line ${r.sound.estimateDbA} dBA vs limit ${r.sound.limitDbA} dBA (city ${r.sound.cityDbA}, venue permit ${r.sound.permitDbA}) ${r.sound.pass ? "PASS" : "FAIL"}; max front-of-house target ${r.sound.maxFohDbA} dBA. ${r.sound.assumptions}`,
    curfew: `Plan ends ${clock(r.time.planEnd)}; sound must stop by ${r.time.endsAtText} (city ${clock(r.time.cityEnd)}, permit ${clock(r.time.permitEnd)}) ${r.time.pass ? "PASS" : "FAIL"}`,
    citySections: r.city.applied,
    claimsVerified: r.claims.verified.length,
    claimsBlocked: r.claims.blocked,
    gearRefused: r.claims.refused,
    fixes: r.fixes.map((f) => f.text),
  };
}

export const App = { page: {
  /** Record the visitor's OK for one partner host, or for all three when no host is given. */
  allowPartners(host) {
    for (const [key, p] of Object.entries(PARTNERS)) if (!host || new URL(p.site).host === host) allowedPartners.add(key);
    renderRentalPicker();
  },

  getPlan() { return { ok: true, ...publicPlan() }; },

  /** Re-read the partners' files, verify the relayed claims, run every check. */
  async runChecks(claims = {}) {
    const files = await loadPartnerFiles();
    if (!files.ok) { state.blockedNote = files.reason; render(); return files; }
    const result = runAllChecks(state.plan, files.pack, files.rules, files.catalog, claims);
    if (!result.ok) return result;
    state.check = { version: state.version, result, at: new Date().toISOString() };
    for (const text of result.claims.blocked) state.mismatches.add(text);
    const relayed = result.claims.verified.length + result.claims.blocked.length;
    note(`Checks run${relayed ? `: ${result.claims.verified.length} relayed facts verified, ${result.claims.blocked.length} blocked` : " on the partners' published files"}. ${result.allClear ? "All clear." : "Problems found."}`);
    render();
    return { ok: true, version: state.version, ...compact(result) };
  },

  /** Apply a list in order. A refused fix changes nothing and is shown to the visitor; the rest still run. */
  async applyFixes(fixes) {
    if (state.locked) return { ok: false, reason: "The advancing sheet is locked; nothing can change." };
    if (fixes.some(needsFiles) && !partnerFiles) {
      const version = state.version;
      const files = await loadPartnerFiles();
      if (!files.ok) return files;
      if (state.locked || state.version !== version) return { ok: false, reason: "The plan changed while the partner files loaded, so nothing was applied. Read the plan and try again." };
    }
    const results = previewFixes(state.plan, fixes, partnerFiles);
    for (const r of results) if (r.ok) change(r.plan, `${r.label}.`);
    const applied = results.filter((r) => r.ok).map((r) => r.label);
    const refused = results.filter((r) => !r.ok).map((r) => ({ change: r.label, reason: r.reason }));
    if (refused.length) {
      state.blockedNote = refused.map((r) => `Not done: ${r.change}. ${r.reason}`).join(" ");
      note(`Refused: ${refused.map((r) => r.change).join("; ")}.`);
    }
    render();
    return {
      ok: applied.length > 0, applied, refused, version: state.version,
      ...(applied.length ? { note: "Plan changed. Run website_run_checks again before locking." } : { reason: refused.map((r) => r.reason).join(" ") }),
    };
  },

  /** One change the visitor makes on the page. A failure is shown beside the checks. */
  async visitorFix(fix) {
    const r = await App.page.applyFixes([fix]);
    if (!r.ok && !r.refused) { state.blockedNote = r.reason; render(); }
  },

  /** What the confirmation dialog lists: the same preview that applyFixes then applies. */
  fixDetails(fixes) {
    if (state.locked) return { refusal: "The advancing sheet is locked; nothing can change." };
    const results = previewFixes(state.plan, fixes, partnerFiles);
    if (partnerFiles && results.every((r) => !r.ok)) return { refusal: results.map((r) => r.reason).join(" ") };
    return Object.fromEntries(results.map((r, i) => [`Change ${i + 1}`, r.ok ? r.label : `Will not run: ${r.label}. ${r.reason}`]));
  },

  /** Read-only check for the lock: same version, a passing check, a rental reference when gear is rented. */
  checkLock(args) {
    if (state.locked) return { ok: false, reason: "The sheet is already locked." };
    if (args.expectedVersion !== state.version) return { ok: false, reason: `The plan changed (version ${state.version}); read it and run the checks again.` };
    if (!state.check || state.check.version !== state.version) return { ok: false, reason: "Run website_run_checks on this version first." };
    if (!state.check.result.allClear) return { ok: false, reason: "The checks are not all clear: " + state.check.result.fixes.map((f) => f.text).join(" ") };
    if (state.plan.rentals.length && !REF_PATTERN.test(args.rentalReference || "")) return { ok: false, reason: "The plan rents gear: reserve it with Lone Star Backline first and pass its reference (LSB-...)." };
    return { ok: true };
  },

  lockSheet(args) {
    const c = App.page.checkLock(args);
    if (!c.ok) return c;
    state.locked = { at: new Date().toISOString(), version: state.version, rentalReference: (state.plan.rentals.length && args.rentalReference) || null };
    note("Advancing sheet locked.");
    render();
    return { ok: true, locked: true, version: state.version, rentalReference: state.locked.rentalReference, summary: `${state.plan.title}, ${state.plan.date} ${state.plan.start}-${state.plan.end}, all checks clear.` };
  },

  lockDetails(args) {
    const c = App.page.checkLock(args);
    if (!c.ok) return { refusal: c.reason };
    const p = state.plan;
    return {
      "Event": `${p.title} at ${p.venue}`,
      "When": `${p.date} (${weekdayOf(p.date)}), ${clock(p.start)} to ${clock(p.end)}`,
      "Checks": "Power, mixer, sound at property line and curfew all clear on verified partner data",
      "Rentals": p.rentals.length ? `${p.rentals.map((r) => r.name).join(", ")} (reference ${args.rentalReference}, as entered: StageClear does not check it with the shop)` : "none",
      ...(state.mismatches.size ? { "Wrong figures caught earlier": `${[...state.mismatches].join(" ")} The checks use the published figures.` } : {}),
      "After locking": "No more edits to this plan. Loading a sample show starts over.",
    };
  },
} };

/* ---------- rendering ---------- */

function render() {
  const p = state.plan;
  $("#event-picker").value = state.eventId;
  renderSummary(p); renderGear(p); renderPlot(p); renderChecks(); renderLog();
  $("#undo").disabled = !state.undo.length || !!state.locked;
}

function renderSummary(p) {
  $("#ev-title").textContent = p.title;
  $("#ev-when").textContent = `${p.date} (${DAY_NAMES[weekdayOf(p.date)]}) · ${clock(p.start)} – ${clock(p.end)} · ${p.venue}`;
  $("#ev-foh").textContent = `${p.fohTargetDbA} dBA at front of house`;
  $("#ev-inputs").textContent = `${p.inputs.length} inputs (${p.inputs.filter((i) => i.phantom).length} phantom) · ${p.monitorMixes} monitor mixes`;
  $("#ev-private").replaceChildren(...Object.entries(p.private).map(([k, v]) => h("li", {}, h("span", { class: "muted", text: k.replace(/([A-Z])/g, " $1").toLowerCase() + ": " }), v)));
}

function renderGear(p) {
  const rows = p.gear.map((g) => h("tr", {},
    h("td", {}, h("span", { class: "dot", style: `background:${CIRCUIT_COLORS[g.circuit] || "#999"}` }), " ", g.item),
    h("td", { class: "num", text: g.qty }),
    h("td", { class: "num", text: g.amps === null ? "?" : g.amps.toFixed(1) }),
    h("td", { class: "num", text: lineAmps(g) === null ? "?" : lineAmps(g).toFixed(1) }),
    h("td", { text: g.circuit }),
  ));
  $("#gear-body").replaceChildren(...rows);
  $("#rental-list").textContent = p.rentals.length ? "Rentals in plan: " + p.rentals.map((r) => r.name).join("; ") : "No rentals in the plan yet.";
}

function renderPlot(p) {
  const NS = "http://www.w3.org/2000/svg";
  const s = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; return e; };
  const svg = $("#plot");
  const kids = [
    s("rect", { x: 1, y: 1, width: 98, height: 100, rx: 3, fill: "#111827" }),
    s("text", { x: 50, y: 52, "text-anchor": "middle", fill: "#374151", "font-size": 6, "font-weight": 700 }, "STAGE"),
    s("text", { x: 50, y: 108, "text-anchor": "middle", fill: "#6b7280", "font-size": 3.4 }, "audience · front of house 15 m"),
    s("rect", { x: 40, y: 111, width: 20, height: 9, rx: 1.5, fill: "none", stroke: "#94a3b8", "stroke-dasharray": "1.5 1" }),
  ];
  for (const g of p.gear) {
    const color = CIRCUIT_COLORS[g.circuit] || "#999";
    const grp = s("g", { role: "img", "aria-label": `${g.item}, circuit ${g.circuit}` });
    grp.append(s("circle", { cx: g.x, cy: g.y, r: 4.2, fill: color, stroke: "#fff", "stroke-width": 0.6 }));
    grp.append(s("text", { x: g.x, y: g.y + 1.4, "text-anchor": "middle", fill: "#fff", "font-size": 3.6, "font-weight": 700 }, g.circuit));
    grp.append(s("text", { x: Math.min(82, Math.max(18, g.x)), y: g.y + 8, "text-anchor": "middle", fill: g.y > 104 ? "#334155" : "#e5e7eb", "font-size": 3 }, g.item.split(/[:(+]/)[0].trim().slice(0, 22)));
    kids.push(grp);
  }
  svg.replaceChildren(...kids);
}

function tile(id, title, pass, big, detail) {
  const el = $(id);
  el.className = "tile " + (pass === null ? "wait" : pass ? "ok" : "bad");
  el.replaceChildren(
    h("div", { class: "tile-head" }, h("span", { text: title }), h("span", { class: "status " + (pass === null ? "wait" : pass ? "ok" : "bad"), text: pass === null ? "not checked" : pass ? "PASS" : "FAIL" })),
    h("div", { class: "tile-big", text: big }),
    h("div", { class: "tile-detail small", text: detail }),
  );
}

function renderChecks() {
  const c = state.check && state.check.version === state.version ? state.check.result : null;
  $("#blocked-note").hidden = !state.blockedNote;
  $("#blocked-note").textContent = state.blockedNote;
  if (!c) {
    for (const [id, t] of [["#t-power", "Power"], ["#t-mixer", "Mixer"], ["#t-sound", "Sound at property line"], ["#t-time", "Curfew"]]) tile(id, t, null, "–", "Press “Check now” or ask the assistant.");
    $("#claims").replaceChildren(); $("#fixes").replaceChildren();
    $("#check-state").textContent = state.check ? "The plan changed since the last check." : "Not checked yet.";
  } else {
    const worst = c.power.reduce((a, b) => (b.amps / b.limitAmps > a.amps / a.limitAmps ? b : a));
    const powerPass = c.power.every((x) => x.pass) && !c.zoneProblems.length;
    tile("#t-power", "Power", powerPass, `${worst.amps} / ${worst.limitAmps} A`,
      c.power.map((x) => `${x.id}: ${x.amps}/${x.limitAmps} A${x.pending.length ? " (pending)" : ""}`).join(" · ") + (c.zoneProblems.length ? " · " + c.zoneProblems.join(" ") : "") + ` · limit = breaker × 80%, 120 V`);
    tile("#t-mixer", "Mixer", c.mixer.pass, `${c.mixer.needInputs} / ${c.mixer.inputs} inputs`,
      `Phantom ${c.mixer.needPhantom}/${c.mixer.phantom} · monitor mixes ${c.mixer.needAux}/${c.mixer.aux}${c.mixer.using.length ? " · with " + c.mixer.using.join(", ") : " · house mixer"}`);
    tile("#t-sound", "Sound at property line", c.sound.pass, `${c.sound.estimateDbA} / ${c.sound.limitDbA} dBA`,
      `Estimate from ${c.sound.fohDbA} dBA at ${c.sound.fohM} m to the property line at ${c.sound.propertyLineM} m (−${c.sound.dropDb} dB, inverse-square, no other losses: conservative). Limit = stricter of city ${c.sound.cityDbA} and venue permit ${c.sound.permitDbA} dBA.`);
    tile("#t-time", "Curfew", c.time.pass, `ends ${clock(c.time.planEnd)} / ${c.time.endsAtText}`,
      `City (${c.city.applied.join(", ")}) ${clock(c.time.cityEnd)} · venue permit ${clock(c.time.permitEnd)} on ${DAY_NAMES[c.time.weekday]}.`);
    const claims = [
      ...c.claims.blocked.map((t) => h("li", { class: "claim bad" }, h("strong", { text: "Blocked " }), t)),
      ...c.claims.refused.map((t) => h("li", { class: "claim bad" }, h("strong", { text: "Refused " }), t)),
      ...c.claims.verified.map((t) => h("li", { class: "claim ok" }, h("strong", { text: "Verified " }), t)),
    ];
    $("#claims").replaceChildren(...(claims.length ? [h("h3", { text: "What the assistant relayed from partners" }), h("ul", { class: "claims" }, claims)] : []));
    $("#fixes").replaceChildren(...(c.fixes.length ? [h("h3", { text: "Fixes the checks suggest" }), h("ul", {}, c.fixes.map((f) => h("li", {}, f.text, " ", fixButton(f, c))))] : []));
    $("#check-state").textContent = c.allClear ? "All clear on verified partner data. You can lock the sheet." : "Problems found. Fix them, then check again.";
  }
  const lock = state.check && state.check.version === state.version && state.check.result.allClear && !state.locked;
  $("#lock").disabled = !lock;
  $("#locked").hidden = !state.locked;
  if (state.locked) $("#locked").textContent = `Advancing sheet locked at ${new Date(state.locked.at).toLocaleString()}${state.locked.rentalReference ? `, rental reference ${state.locked.rentalReference}` : ""}.`;
  renderRentalPicker();
}

function fixButton(f, c) {
  if (state.locked) return null;
  if (f.type === "apply_rebalance") return h("button", { class: "secondary small-btn", onclick: () => App.page.visitorFix({ type: "apply_rebalance" }), text: "Apply" });
  if (f.type === "set_foh_level") return h("button", { class: "secondary small-btn", onclick: () => App.page.visitorFix({ type: "set_foh_level", dba: c.sound.maxFohDbA }), text: "Apply" });
  if (f.type === "set_end") return h("button", { class: "secondary small-btn", onclick: () => App.page.visitorFix({ type: "set_end", time: c.time.endsAt }), text: "Apply" });
  return null;
}

let catalogCache = null;
const LOAD_CATALOG = "load-catalog";
async function renderRentalPicker() {
  const sel = $("#rental-pick");
  if (!allowedPartners.has("rental")) {
    sel.replaceChildren(h("option", { value: "", text: "Add a rental item…" }), h("option", { value: LOAD_CATALOG, text: "Load the catalog from Lone Star Backline", selected: true }));
    return;
  }
  if (!catalogCache) {
    try { catalogCache = await fetchPartnerData("rental"); } catch { sel.replaceChildren(h("option", { text: "Rental catalog unavailable" })); return; }
  }
  if (sel.options.length > 2) return;
  sel.replaceChildren(h("option", { value: "", text: "Add a rental item…" }), ...catalogCache.items.filter((i) => i.category !== "accessory").map((i) => h("option", { value: i.id, text: `${i.name} — ${i.amps_each} A, $${i.price_per_day}/day` })));
}

function renderLog() {
  $("#log").replaceChildren(...state.log.map((l) => h("li", {}, h("span", { class: "muted", text: l.at + " " }), l.text)));
}

function renderPartners() {
  $("#partners").replaceChildren(...Object.values(PARTNERS).map((p) => h("div", { class: "card partner" },
    h("div", { class: "muted small", text: p.role }), h("h3", {}, h("a", { href: p.site, target: "_blank", rel: "noopener", text: p.name })),
    h("p", { class: "small", text: p.shares }),
    h("code", { class: "small", text: p.network.replace(/^https?:\/\//, "") }))));
}

export function initPage() {
  $("#event-picker").addEventListener("change", (e) => {
    if ((state.undo.length || state.locked) && !window.confirm("Load another sample show? Your changes and any locked sheet for this one are discarded.")) { e.target.value = state.eventId; return; }
    loadEvent(e.target.value);
  });
  $("#check-now").addEventListener("click", () => { App.page.allowPartners(); App.page.runChecks({}); });
  $("#undo").addEventListener("click", () => { if (!state.undo.length) return; state.plan = state.undo.pop(); state.version += 1; state.check = null; state.blockedNote = ""; note("Undid the last change."); render(); });
  // A button, not "change": arrow keys fire "change" on every option they pass.
  $("#rental-add").addEventListener("click", async () => {
    const id = $("#rental-pick").value;
    if (!id) return;
    App.page.allowPartners();
    if (id !== LOAD_CATALOG) { $("#rental-pick").value = ""; await App.page.visitorFix({ type: "use_rental", itemId: id }); }
  });
  $("#lock").addEventListener("click", () => {
    const args = { expectedVersion: state.version, rentalReference: $("#rental-ref").value.trim().toUpperCase() || undefined };
    const d = App.page.lockDetails(args);
    if (d.refusal) { state.blockedNote = d.refusal; render(); return; }
    if (window.confirm("Lock the advancing sheet? No more edits after this.\n\n" + Object.entries(d).map(([k, v]) => `${k}: ${v}`).join("\n"))) App.page.lockSheet(args);
  });
  renderPartners();
  loadEvent(new URLSearchParams(location.search).get("event") === "thursday_talk" ? "thursday_talk" : "friday_band");
  if (new URLSearchParams(location.search).has("demo")) { App.page.allowPartners(); App.page.runChecks({}); }
}
