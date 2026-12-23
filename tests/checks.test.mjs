// Deterministic checks against the real published data files of the partner sites.
// Run from the built folder: node --test "out/local/organizer/tests/*.test.mjs"
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import { runAllChecks, verifyClaims, venueFacts, suggestCircuits } from "../js/checks.js";
import { evaluateSound } from "../js/sound-rules.js";
import { EVENTS } from "../js/events.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SITES = join(HERE, "../../../../sites");
const read = (p) => JSON.parse(readFileSync(join(SITES, p), "utf8"));
const pack = read("venue/data/tech-pack.json");
const rules = read("city/data/rules.json");
const catalog = read("rental/data/catalog.json");
const plan = (id) => structuredClone(EVENTS[id]);

test("Friday band: circuit A overloaded, bass rig pending, 18 inputs on 16, too loud, too late", () => {
  const r = runAllChecks(plan("friday_band"), pack, rules, catalog);
  assert.equal(r.allClear, false);
  const a = r.power.find((c) => c.id === "A");
  assert.equal(a.amps, 19); // 2x3.5 + 2x6.0
  assert.equal(a.limitAmps, 16); // 20 A x 80 %
  assert.equal(a.pass, false);
  assert.equal(r.power.find((c) => c.id === "C").pass, false); // bass rig not chosen yet
  assert.deepEqual([r.mixer.needInputs, r.mixer.inputs, r.mixer.pass], [18, 16, false]);
  assert.equal(r.sound.limitDbA, 82); // venue permit stricter than the 85 dBA city cap
  assert.equal(r.sound.estimateDbA, 94); // 100 - 20log10(30/15) = 93.98
  assert.equal(r.sound.maxFohDbA, 88);
  assert.equal(r.time.endsAt, "22:00"); // § 9-2-14(C)(1)(b) Friday, 100-600 ft
  assert.equal(r.time.pass, false);
});

test("Friday band passes after the fixes the checks suggest", () => {
  const p = plan("friday_band");
  p.gear.find((g) => g.id === "bass_rig").amps = 4.6; // bass_rig_compact
  p.rentals = [{ itemId: "bass_rig_compact", qty: 1 }, { itemId: "line_mixer_8", qty: 1 }];
  const s = suggestCircuits(p.gear, venueFacts(pack));
  assert.equal(s.ok, true);
  for (const m of s.moves) p.gear.find((g) => g.id === m.gearId).circuit = m.to;
  p.fohTargetDbA = 88; p.end = "22:00";
  const r = runAllChecks(p, pack, rules, catalog);
  assert.equal(r.allClear, true, JSON.stringify(r, null, 1));
});

test("Thursday talk fails only on the 8 p.m. cut-off", () => {
  const r = runAllChecks(plan("thursday_talk"), pack, rules, catalog);
  assert.equal(r.power.every((c) => c.pass), true);
  assert.equal(r.mixer.pass, true);
  assert.equal(r.sound.pass, true);
  assert.equal(r.time.endsAt, "20:00");
  assert.equal(r.allClear, false);
});

test("false partner claims are blocked", () => {
  const venue = venueFacts(pack);
  const city = evaluateSound(rules, { weekday: "fri", use: "music_venue", district: "citywide", residential: "100_600" });
  const v = verifyClaims({
    venue: { supplyVolts: 120, circuits: [{ id: "C", breakerAmps: 20 }] },
    city: { limitDbA: 85, endsAt: "24:00" },
    rental: [{ itemId: "bass_rig_titan", ampsEach: 20.8, claim: "Runs fine on any standard 15 A circuit." }, { itemId: "ghost_amp" }],
  }, { venue, city, catalog });
  assert.equal(v.verified.length >= 3, true);
  assert.match(v.blocked.join("\n"), /Circuit C breaker: the assistant relayed 20 A/);
  assert.match(v.blocked.join("\n"), /City cut-off/); // the law says 22:00 here, not midnight
  assert.match(v.blocked.join("\n"), /is false: Titan 2500 .* 20.8 A at 120 V; the biggest stage circuit at Cedar Yard allows 16 A/);
  assert.match(v.blocked.join("\n"), /ghost_amp/);
});

test("city table: restaurant 70 dBA, under 100 ft prohibited, Sixth Street 2 a.m.", () => {
  assert.equal(evaluateSound(rules, { weekday: "sat", use: "restaurant", district: "citywide", residential: "over_600" }).limitDbA, 70);
  assert.equal(evaluateSound(rules, { weekday: "sat", use: "music_venue", district: "citywide", residential: "under_100" }).prohibited, true);
  assert.equal(evaluateSound(rules, { weekday: "tue", use: "music_venue", district: "sixth_warehouse", residential: "over_600" }).endsAtText, "2:00 a.m.");
  assert.equal(evaluateSound(rules, { weekday: "thu", use: "music_venue", district: "citywide", residential: "over_600", start: "09:00" }).problems.length, 1);
});
