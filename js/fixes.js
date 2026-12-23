// One plan change, worked out on a copy. The confirmation dialog and the change itself both
// use fixPlan, so the visitor confirms exactly what runs. Pure: no DOM, no network.
import { venueFacts, suggestCircuits, biggestCircuitLimit } from "./checks.js";
import { clock, toMinutes } from "./sound-rules.js";

const NEEDS_FILES = new Set(["move", "apply_rebalance", "use_rental", "remove_rental"]);
export const needsFiles = (fix) => NEEDS_FILES.has(fix.type);

const no = (label, reason) => ({ ok: false, label, reason });

/**
 * :param plan: The current plan; it is not modified.
 * :param fix: {type, gearId?, circuit?, dba?, time?, itemId?}.
 * :param files: {pack, catalog} as published by the partners, or null when not read yet.
 * :return: {ok: true, plan, label} with the changed copy, or {ok: false, label, reason}.
 */
export function fixPlan(plan, fix, files) {
  const p = structuredClone(plan);
  if (needsFiles(fix) && !files) return no("Change gear or circuits", "The partners' published files have not been read yet. Run the checks first.");
  const venue = files && venueFacts(files.pack);

  if (fix.type === "move") {
    const g = p.gear.find((x) => x.id === fix.gearId);
    const label = `Move ${g?.item || fix.gearId} to circuit ${fix.circuit}`;
    if (!g) return no(label, `No gear with id ${fix.gearId}.`);
    if (!venue.circuits.some((c) => c.id === fix.circuit)) return no(label, `${venue.name} publishes no circuit ${fix.circuit}.`);
    g.circuit = fix.circuit;
    return { ok: true, plan: p, label };
  }
  if (fix.type === "set_foh_level") {
    const label = `Set the front-of-house target to ${fix.dba} dBA (now ${p.fohTargetDbA})`;
    if (!(fix.dba >= 60 && fix.dba <= 115)) return no(label, "Front-of-house target must be 60-115 dBA.");
    p.fohTargetDbA = fix.dba;
    return { ok: true, plan: p, label };
  }
  if (fix.type === "set_end") {
    const label = `End the show at ${clock(fix.time)} (now ${clock(p.end)})`;
    // Hours 24-29 mean after midnight, as in the city's table.
    if (!/^([01]?\d|2\d):[0-5]\d$/.test(fix.time || "") || toMinutes(fix.time) <= toMinutes(p.start)) return no(label, "End time must be HH:MM after the start.");
    p.end = fix.time;
    return { ok: true, plan: p, label };
  }
  if (fix.type === "apply_rebalance") {
    const s = suggestCircuits(p.gear, venue);
    if (!s.ok) return no("Move gear between circuits", s.reason);
    if (!s.moves.length) return no("Move gear between circuits", "No move is needed.");
    const moved = s.moves.map((m) => {
      const g = p.gear.find((x) => x.id === m.gearId);
      g.circuit = m.to;
      return `${g.item} ${m.from}→${m.to}`;
    });
    return { ok: true, plan: p, label: `Move between circuits: ${moved.join(", ")}` };
  }

  const item = files.catalog.items.find((i) => i.id === fix.itemId);
  if (fix.type === "remove_rental") {
    const label = `Remove rental ${item?.name || fix.itemId}`;
    if (!p.rentals.some((r) => r.itemId === fix.itemId)) return no(label, `${fix.itemId} is not in the plan.`);
    p.rentals = p.rentals.filter((r) => r.itemId !== fix.itemId);
    p.gear = p.gear.filter((g) => g.id !== fix.itemId);
    for (const g of p.gear.filter((x) => x.rentalId === fix.itemId)) { g.amps = null; delete g.rentalId; g.item = `${g.item.split(":")[0]} (to rent)`; }
    return { ok: true, plan: p, label };
  }
  if (fix.type === "use_rental") {
    let label = `Add rental ${item ? `${item.name} (${item.amps_each} A, $${item.price_per_day}/day)` : fix.itemId}`;
    if (!item) return no(label, `Lone Star Backline publishes no item ${fix.itemId}.`);
    if (p.rentals.some((r) => r.itemId === item.id)) return no(label, `${item.name} is already in the plan.`);
    const limit = biggestCircuitLimit(venue, "stage");
    if (item.category !== "console" && item.amps_each > limit) {
      return no(label, `${item.name} draws ${item.amps_each} A at ${venue.volts} V, but the biggest stage circuit at ${venue.name} allows ${limit} A (${venue.maxLoadPercent}% of its breaker). StageClear will not add it, whatever its listing says: "${item.notes}"`);
    }
    // Only a gear line that waits for this kind of rental may take its amps.
    const target = p.gear.find((g) => g.needsRental === item.category && (fix.gearId ? g.id === fix.gearId : g.amps === null));
    if (item.category === "backline" && !target) return no(label, "No gear line in the plan waits for this kind of rental.");
    if (target) {
      if (target.rentalId) {
        label += `, instead of ${p.rentals.find((r) => r.itemId === target.rentalId)?.name || target.rentalId}`;
        p.rentals = p.rentals.filter((r) => r.itemId !== target.rentalId);
      }
      target.amps = item.amps_each; target.rentalId = item.id;
      target.item = `${target.item.replace(/ \(to rent\)$/, "").split(":")[0]}: ${item.name}`;
    } else if (item.amps_each > 0) {
      // A rented mixer sits at front of house; other rented gear starts on circuit A until the checks move it.
      const foh = item.category === "console";
      p.gear.push({ id: item.id, item: `${item.name} (rented)`, qty: 1, amps: item.amps_each, circuit: foh ? "F" : "A", zone: foh ? "foh" : "stage", rentalId: item.id, x: foh ? 62 : 40, y: foh ? 116 : 70 });
    }
    p.rentals.push({ itemId: item.id, qty: 1, name: item.name, pricePerDay: item.price_per_day });
    return { ok: true, plan: p, label };
  }
  return no(String(fix.type), `Unknown fix type ${fix.type}.`);
}

/** Try a list in order, each on the result of the one before. A refused fix changes nothing. */
export function previewFixes(plan, fixes, files) {
  let current = plan;
  return fixes.map((fix) => {
    const r = fixPlan(current, fix, files);
    if (r.ok) current = r.plan;
    return r;
  });
}
