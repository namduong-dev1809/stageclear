// StageClear's deterministic checks. Pure functions, no DOM, no network: tests run them in Node.
// The LLM never decides pass/fail; it only relays what partners said, and this code
// re-checks every relayed number against the partner's own published file.
import { evaluateSound, weekdayOf, toMinutes, clock } from "./sound-rules.js";

const round1 = (n) => Math.round(n * 10) / 10;

/** Total AC current of one gear line, or null while it has no amps (an unchosen rental). */
export function lineAmps(g) {
  return typeof g.amps === "number" ? round1(g.amps * g.qty) : null;
}

/** Normalize the venue's published tech pack (snake_case JSON) into what the checks use. */
export function venueFacts(pack) {
  return {
    name: pack.venue,
    volts: pack.power.supply_volts,
    maxLoadPercent: pack.power.max_load_percent,
    circuits: pack.power.circuits.map((c) => ({ id: c.id, label: c.label, breakerAmps: c.breaker_amps, zone: c.for })),
    console: { inputs: pack.console.inputs, phantom: pack.console.phantom_inputs, aux: pack.console.aux_sends },
    propertyLineM: pack.site.stage_to_property_line_m,
    fohM: pack.site.foh_distance_from_stage_m,
    residential: pack.site.residential_distance,
    district: pack.site.district,
    use: pack.site.use,
    permitDbA: pack.permit.limit_dba,
    permitEnds: pack.permit.ends,
  };
}

/** Per-circuit load: amps vs the venue's planning limit (breaker x max load %). */
export function circuitLoads(gear, venue) {
  return venue.circuits.map((c) => {
    const lines = gear.filter((g) => g.circuit === c.id);
    const known = lines.filter((g) => lineAmps(g) !== null);
    const amps = round1(known.reduce((s, g) => s + lineAmps(g), 0));
    const limitAmps = round1(c.breakerAmps * venue.maxLoadPercent / 100);
    const pending = lines.filter((g) => lineAmps(g) === null).map((g) => g.item);
    return {
      id: c.id, label: c.label, breakerAmps: c.breakerAmps, limitAmps, amps,
      percentOfBreaker: Math.round(100 * amps / c.breakerAmps),
      items: lines.map((g) => g.id), pending,
      pass: amps <= limitAmps && pending.length === 0,
    };
  });
}

/** Gear on a circuit the venue reserves for another use (house rule), e.g. a speaker on the lighting truss. */
export function zoneProblems(gear, venue) {
  const zoneOf = Object.fromEntries(venue.circuits.map((c) => [c.id, c.zone]));
  return gear.filter((g) => zoneOf[g.circuit] !== g.zone)
    .map((g) => `${g.item} is on circuit ${g.circuit} (${zoneOf[g.circuit] || "unknown"}), but it needs a ${g.zone} circuit.`);
}

/** Mixer inputs, phantom-powered inputs and monitor sends vs the console in use. */
export function consoleCheck(plan, venue, rentalConsoles = []) {
  let inputs = venue.console.inputs, phantom = venue.console.phantom, aux = venue.console.aux;
  const using = [];
  for (const r of rentalConsoles) {
    if (r.id === "console_24") { inputs = r.adds_inputs; phantom = r.phantom_inputs; aux = r.aux_sends; using.push(r.name); }
  }
  let needInputs = plan.inputs.length;
  for (const r of rentalConsoles) {
    if (r.id === "line_mixer_8") { needInputs -= r.adds_inputs; using.push(r.name); }
  }
  const needPhantom = plan.inputs.filter((i) => i.phantom).length;
  return {
    needInputs, inputs, needPhantom, phantom, needAux: plan.monitorMixes, aux, using,
    pass: needInputs <= inputs && needPhantom <= phantom && plan.monitorMixes <= aux,
  };
}

/**
 * Conservative level at the property line from the planned front-of-house level.
 * Inverse-square only (-20·log10(d2/d1)): no air absorption, no barriers, no ground
 * effect, so real readings are usually lower. Shown as an estimate, never as proof.
 */
export function soundCheck(fohDbA, venue, limitDbA) {
  const drop = 20 * Math.log10(venue.propertyLineM / venue.fohM);
  const atLine = round1(fohDbA - drop);
  const maxFoh = Math.floor((limitDbA + drop) * 10) / 10;
  return {
    fohDbA, fohM: venue.fohM, propertyLineM: venue.propertyLineM, dropDb: round1(drop),
    estimateDbA: atLine, limitDbA, maxFohDbA: maxFoh, pass: fohDbA <= maxFoh,
    assumptions: "Point source at the stage, free field: -20·log10(distance ratio). No air, barrier or ground loss, so this over-estimates.",
  };
}

/** Earliest of the city's cut-off and the venue permit's cut-off for the show's weekday. */
export function timeCheck(plan, venue, city) {
  const day = weekdayOf(plan.date);
  const permitEnd = venue.permitEnds[day];
  const ends = [permitEnd, city.endsAt].filter(Boolean).sort((a, b) => toMinutes(a) - toMinutes(b));
  const endsAt = ends[0];
  return {
    weekday: day, planEnd: plan.end, permitEnd, cityEnd: city.endsAt, endsAt, endsAtText: clock(endsAt),
    pass: toMinutes(plan.end) <= toMinutes(endsAt) && city.problems.every((p) => !p.startsWith("No sound permit")),
  };
}

/** Greedy rebalance: biggest loads first, each to the allowed circuit with the most headroom. */
export function suggestCircuits(gear, venue) {
  const left = Object.fromEntries(venue.circuits.map((c) => [c.id, c.breakerAmps * venue.maxLoadPercent / 100]));
  const zone = Object.fromEntries(venue.circuits.map((c) => [c.id, c.zone]));
  const moves = [];
  const sorted = [...gear].filter((g) => lineAmps(g) !== null).sort((a, b) => lineAmps(b) - lineAmps(a));
  for (const g of sorted) {
    const options = Object.keys(left).filter((id) => zone[id] === g.zone).sort((a, b) => left[b] - left[a]);
    const best = options.find((id) => left[id] >= lineAmps(g));
    if (!best) return { ok: false, reason: `${g.item} (${lineAmps(g)} A) fits on no ${g.zone} circuit.` };
    left[best] = round1(left[best] - lineAmps(g));
    if (best !== g.circuit) moves.push({ gearId: g.id, from: g.circuit, to: best });
  }
  return { ok: true, moves };
}

/** The largest single load the venue allows on any circuit of a zone. */
export function biggestCircuitLimit(venue, zone) {
  return Math.max(...venue.circuits.filter((c) => c.zone === zone).map((c) => round1(c.breakerAmps * venue.maxLoadPercent / 100)));
}

/**
 * Re-check what the agent relayed from partners against the partners' published files.
 * Every relayed number must equal the published one. A mismatch is a blocked claim.
 *
 * :param claims: {venue?: {...}, city?: {...}, rental?: [{itemId, ampsEach?, claim?}]}
 * :param truth: {venue, city, catalog} normalized facts from the published files.
 * :return: {verified: [text], blocked: [text], refused: [text]}. refused = gear no stage circuit can
 *   carry; it is never in the plan, so it does not hold the plan back.
 */
export function verifyClaims(claims, truth) {
  const verified = [], blocked = [], refused = [];
  const same = (label, said, real, unit = "") => {
    if (said === undefined || said === null) return;
    if (Number(said) === Number(real) || String(said) === String(real)) verified.push(`${label}: ${said}${unit} matches the published value.`);
    else blocked.push(`${label}: the assistant relayed ${said}${unit}, but the partner's published file says ${real}${unit}.`);
  };
  const v = claims.venue || {};
  if (truth.venue) {
    same("Venue supply voltage", v.supplyVolts, truth.venue.volts, " V");
    same("Venue max load", v.maxLoadPercent, truth.venue.maxLoadPercent, "%");
    for (const c of v.circuits || []) {
      const real = truth.venue.circuits.find((x) => x.id === c.id);
      if (!real) blocked.push(`Circuit ${c.id}: the venue publishes no such circuit.`);
      else same(`Circuit ${c.id} breaker`, c.breakerAmps, real.breakerAmps, " A");
    }
    same("Venue mixer inputs", v.consoleInputs, truth.venue.console.inputs);
    same("Venue permit limit", v.permitLimitDbA, truth.venue.permitDbA, " dBA");
    same("Stage to property line", v.propertyLineM, truth.venue.propertyLineM, " m");
  }
  const c = claims.city || {};
  if (truth.city) {
    same("City sound limit", c.limitDbA, truth.city.limitDbA, " dBA");
    const sameTime = c.endsAt && toMinutes(c.endsAt) % 1440 === toMinutes(truth.city.endsAt) % 1440;
    if (c.endsAt) same("City cut-off", sameTime ? truth.city.endsAt : c.endsAt, truth.city.endsAt);
  }
  for (const r of claims.rental || []) {
    const item = truth.catalog?.items.find((x) => x.id === r.itemId);
    if (!item) { blocked.push(`Rental item ${r.itemId}: Lone Star Backline publishes no such item.`); continue; }
    same(`${item.name} draw`, r.ampsEach, item.amps_each, " A");
    if (r.claim && truth.venue) {
      const limit = biggestCircuitLimit(truth.venue, "stage");
      if (item.category !== "console" && item.amps_each > limit) refused.push(`${item.name} (the assistant relayed: "${r.claim}"): it draws ${item.amps_each} A at ${truth.venue.volts} V; the biggest stage circuit at ${truth.venue.name} allows ${limit} A.`);
    }
  }
  return { verified, blocked, refused };
}

/**
 * Run every check on the plan with verified partner facts.
 *
 * :param plan: The event plan (with gear already holding chosen rental items).
 * :param pack: The venue's published tech pack. :param rules: The city's rules table.
 * :param catalog: The rental's published catalog. :param claims: What the agent relayed, or {}.
 */
export function runAllChecks(plan, pack, rules, catalog, claims = {}) {
  const venue = venueFacts(pack);
  const day = weekdayOf(plan.date);
  const city = evaluateSound(rules, { weekday: day, use: venue.use, district: venue.district, residential: venue.residential, start: plan.start, end: plan.end });
  if (!city.ok) return { ok: false, reason: city.reason };
  const rentalConsoles = (plan.rentals || []).map((r) => catalog.items.find((i) => i.id === r.itemId)).filter((i) => i && i.category === "console");
  const power = circuitLoads(plan.gear, venue);
  const zones = zoneProblems(plan.gear, venue);
  const mixer = consoleCheck(plan, venue, rentalConsoles);
  const limitDbA = Math.min(city.limitDbA, venue.permitDbA);
  const sound = soundCheck(plan.fohTargetDbA, venue, limitDbA);
  sound.cityDbA = city.limitDbA; sound.permitDbA = venue.permitDbA;
  const time = timeCheck(plan, venue, city);
  const claimCheck = verifyClaims(claims, { venue, city, catalog });
  const powerPass = power.every((c) => c.pass) && zones.length === 0;
  const fixes = [];
  if (!powerPass) {
    const s = suggestCircuits(plan.gear, venue);
    if (s.ok && s.moves.length) fixes.push({ type: "apply_rebalance", text: "Move " + s.moves.map((m) => `${m.gearId} ${m.from}→${m.to}`).join(", ") });
    for (const c of power.filter((p) => p.pending.length)) fixes.push({ type: "use_rental", text: `Choose a rental for: ${c.pending.join(", ")} (circuit ${c.id} has ${round1(c.limitAmps - c.amps)} A free).` });
  }
  if (!mixer.pass) fixes.push({ type: "use_rental", text: `Need ${mixer.needInputs} inputs, ${mixer.inputs} available: rent a 24-channel mixer (console_24) or a line submixer (line_mixer_8).` });
  if (!sound.pass) fixes.push({ type: "set_foh_level", text: `Set the front-of-house target to ${sound.maxFohDbA} dBA or lower.` });
  if (!time.pass) fixes.push({ type: "set_end", text: `End amplified sound by ${time.endsAtText}` });
  const allClear = powerPass && mixer.pass && sound.pass && time.pass && claimCheck.blocked.length === 0;
  return {
    ok: true, weekday: day, allClear,
    power, zoneProblems: zones, mixer, sound, time,
    city: { limitDbA: city.limitDbA, endsAt: city.endsAt, endsAtText: city.endsAtText, applied: city.applied.map((a) => a.section), problems: city.problems },
    claims: claimCheck, fixes,
  };
}
