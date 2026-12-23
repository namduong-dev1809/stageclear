// Partner sites. The build fills the __*_BASE__ placeholders for each environment.
// StageClear reads each partner's published data file directly to re-check what an
// assistant relayed. These are plain GETs of public files: nothing from the plan is sent.
export const PARTNERS = {
  venue: {
    name: "Cedar Yard", role: "Venue (synthetic)", site: "https://cedar-yard-demo.github.io/",
    network: "https://cedar-yard-demo.github.io/cedar_yard", data: "https://cedar-yard-demo.github.io/data/tech-pack.json",
    shares: "Tech pack: circuits and breakers, mixer, distances, permit limits and hours.",
  },
  rental: {
    name: "Lone Star Backline", role: "AV rental (synthetic)", site: "https://lone-star-backline-demo.github.io/",
    network: "https://lone-star-backline-demo.github.io/lone_star_backline", data: "https://lone-star-backline-demo.github.io/data/catalog.json",
    shares: "Catalog with AC draw and stock; reservations open in its own window.",
  },
  city: {
    name: "Austin Sound Rules", role: "City rules digest (unofficial)", site: "https://austin-sound-rules-demo.github.io/",
    network: "https://austin-sound-rules-demo.github.io/austin_sound_rules", data: "https://austin-sound-rules-demo.github.io/data/rules.json",
    shares: "Chapter 9-2 limits and cut-off hours, quoted with section numbers and links.",
  },
};

/** Fetch one partner's published file. Throws with a readable reason when it cannot. */
export async function fetchPartnerData(key) {
  const p = PARTNERS[key];
  const res = await fetch(p.data, { cache: "no-store", credentials: "omit" });
  if (!res.ok) throw new Error(`${p.name} answered ${res.status} for its data file.`);
  return res.json();
}
