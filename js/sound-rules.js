// Evaluates the Austin sound-rules table (city/data/rules.json) for one show.
// Shared code: the build copies this same file into the city site and the organizer site,
// so each origin runs its own copy and never imports code from another origin.

export const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/**
 * Minutes after midnight of the show day. Times before 06:00 count as after midnight
 * (00:30 -> 24:30), so a late finish sorts after 23:00. "24:00"-"29:59" are accepted.
 */
export function toMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ""));
  if (!m) return NaN;
  let minutes = Number(m[1]) * 60 + Number(m[2]);
  if (Number(m[1]) < 6) minutes += 24 * 60;
  return minutes;
}

/** "26:00" -> "2:00 a.m.", "22:30" -> "10:30 p.m.", "24:00" -> "midnight". */
export function clock(hhmm) {
  const total = toMinutes(hhmm) % (24 * 60);
  if (Number.isNaN(total)) return String(hhmm);
  if (total === 0) return "midnight";
  const h = Math.floor(total / 60), mm = String(total % 60).padStart(2, "0");
  const h12 = ((h + 11) % 12) + 1;
  return `${h12}:${mm} ${h < 12 ? "a.m." : "p.m."}`;
}

/** Weekday key ("fri") of an ISO date ("2027-01-15"), or "" when invalid. */
export function weekdayOf(isoDate) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? "" : WEEKDAYS[d.getUTCDay()];
}

const matches = (applies, query) => Object.entries(applies || {})
  .every(([key, allowed]) => allowed.includes(query[key]));

/**
 * Apply the table to a query. The strictest matching limit and the earliest matching
 * cut-off win. Pure function: same table + query, same answer, on any origin.
 *
 * :param table: Parsed rules.json.
 * :param query: {weekday: "fri", use: "music_venue"|"restaurant",
 *   district: "citywide"|"sixth_warehouse"|"red_river",
 *   residential: "over_600"|"100_600"|"under_100", start?: "20:00", end?: "23:30"}
 * :return: {ok, limitDbA, endsAt, prohibited, applied: [{section, quote, url}], problems}
 */
export function evaluateSound(table, query) {
  if (!WEEKDAYS.includes(query.weekday)) return { ok: false, reason: "weekday must be one of " + WEEKDAYS.join(", ") };
  const applied = [];
  let limitDbA = Infinity, endsAt = null, prohibited = false;
  for (const rule of table.rules) {
    if (!matches(rule.applies, query)) continue;
    applied.push({ section: rule.section, quote: rule.quote, note: rule.note || "", url: table.sources[rule.source]?.url || "" });
    if (rule.prohibited) prohibited = true;
    if (typeof rule.limit_dba === "number") limitDbA = Math.min(limitDbA, rule.limit_dba);
    const end = rule.ends?.[query.weekday];
    if (end && (endsAt === null || toMinutes(end) < toMinutes(endsAt))) endsAt = end;
  }
  if (!Number.isFinite(limitDbA)) return { ok: false, reason: "No limit in the table matches this use and district." };
  const problems = [];
  if (prohibited) problems.push("No sound permit can be issued within 100 feet of residential property (§ 9-2-14(B)).");
  if (query.start && toMinutes(query.start) < toMinutes(table.earliest_start.time)) {
    problems.push(`Amplified sound starts no earlier than ${clock(table.earliest_start.time)} (${table.earliest_start.section}).`);
  }
  if (query.end && endsAt && toMinutes(query.end) > toMinutes(endsAt)) {
    problems.push(`Amplified sound must stop by ${clock(endsAt)} on this day; the plan ends at ${clock(query.end)}.`);
  }
  return {
    ok: true, limitDbA, endsAt, endsAtText: endsAt ? clock(endsAt) : "", prohibited,
    measuredAt: table.measurement.point, weighting: "dBA",
    applied, problems,
  };
}
