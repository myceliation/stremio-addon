// Real titles through the subtitle code, straight from Node (no Worker needed). Run from worker/: node test/subslive.mjs [fra]
// Prints each title's entries and how long the analysis took, to compare against Cloudflare's 10 ms CPU allowance.
import { readFileSync } from "node:fs";
// a stand-in for Cloudflare's cache, and the TMDB key from .dev.vars (needed for TV sources)
const mem = new Map();
globalThis.caches = { default: { match: async k => (mem.has(String(k)) ? new Response(mem.get(String(k))) : undefined), put: async (k, r) => { mem.set(String(k), await r.text()); } } };
let TMDB_KEY = ""; try { TMDB_KEY = (readFileSync(new URL("../.dev.vars", import.meta.url), "utf8").match(/^TMDB_KEY=(.+)$/m) || [])[1].trim(); } catch {}
const { subtitlesFor, SUB_STATS } = await import("../src/subtitles.js");
const langs = (process.argv[2] || "fra").split("+"), only = process.argv[3];
const TITLES = [
  ["movie", "tt0121164", "Corpse Bride: two French timings 33 s apart"],
  ["movie", "tt0107688", "Nightmare Before Christmas: 25 fps French made to fit 24 fps"],
  ["movie", "tt0133093", "The Matrix: 25 fps only, slowed version first"],
  ["movie", "tt0094721", "Beetlejuice"],
  ["series", "tt0903747:1:1", "Breaking Bad S01E01"],
  ["movie", "tt0327597", "Coraline"],
  ["series", "tt0386676:2:1", "The Office S02E01"], ["series", "tt0944947:1:1", "Game of Thrones S01E01"],
  ["series", "tt0108778:1:1", "Friends S01E01"], ["series", "tt5753856:1:1", "Dark S01E01"],
].filter(t => !only || t[0] === only);
for (const [type, id, what] of TITLES) {
  for (const k of Object.keys(SUB_STATS)) delete SUB_STATS[k];
  const t = performance.now();
  const out = await subtitlesFor({ TMDB_KEY }, { waitUntil() {} }, "https://x", { on: true, langs, per: 4, keys: {} }, type, id, "");
  console.log(`\n${what} (${id}): ${out.length} entries, ${(performance.now() - t).toFixed(0)} ms in all, analysis ${(SUB_STATS.analyse ?? 0).toFixed(1)} ms over ${SUB_STATS.files ?? 0} files`);
  for (const o of out) console.log("  " + o.label);
}
const none = await subtitlesFor({ TMDB_KEY }, { waitUntil() {} }, "https://x", { on: true, langs: ["tha"], per: 4, keys: {} }, "movie", "tt0121164", "");
console.log("\nNo Thai for Corpse Bride:", JSON.stringify(none));
