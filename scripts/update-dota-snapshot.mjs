// Regenerates src/data/dota-build-matchup-snapshot.json from OpenDota.
// Run from a machine whose IP is not rate-limited by OpenDota (the Worker
// egress IPs are), then commit the updated JSON. Usage: node scripts/update-dota-snapshot.mjs
import { writeFile } from "node:fs/promises";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function getJson(url) {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(url + " -> " + response.status);
  return response.json();
}

const heroesPayload = await getJson("https://cdn.jsdelivr.net/npm/dotaconstants/build/heroes.json");
const heroes = Array.isArray(heroesPayload) ? heroesPayload : Object.values(heroesPayload);
const out = {};
for (const hero of heroes) {
  try {
    const popularity = await getJson(`https://api.opendota.com/api/heroes/${hero.id}/itemPopularity`);
    const matchups = await getJson(`https://api.opendota.com/api/heroes/${hero.id}/matchups`);
    const trimmedPopularity = {};
    for (const [phase, items] of Object.entries(popularity)) {
      if (items && typeof items === "object") {
        trimmedPopularity[phase] = Object.fromEntries(
          Object.entries(items).sort((a, b) => b[1] - a[1]).slice(0, 5),
        );
      }
    }
    const ranked = matchups
      .filter((row) => row.games_played >= 20)
      .sort((a, b) => b.wins / b.games_played - a.wins / a.games_played);
    const selected = ranked.length <= 12 ? ranked : [...ranked.slice(0, 6), ...ranked.slice(-6)];
    out[String(hero.id)] = {
      popularity: trimmedPopularity,
      matchups: selected.map((row) => ({
        hero_id: row.hero_id,
        games_played: row.games_played,
        wins: row.wins,
      })),
    };
  } catch (error) {
    console.warn("skip", hero.id, String(error));
  }
  await sleep(150);
}
const snapshot = {
  generatedAt: new Date().toISOString().slice(0, 10),
  source: "OpenDota itemPopularity + matchups snapshot",
  heroes: out,
};
await writeFile("src/data/dota-build-matchup-snapshot.json", JSON.stringify(snapshot));
console.log("saved", Object.keys(out).length, "heroes");
