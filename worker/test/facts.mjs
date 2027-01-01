// Made for Guy. The weekly update from Wikidata, with a made-up Wikidata, TMDB and database. Run from worker/: node test/facts.mjs
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { syncFacts, factItems, readPairs } from "../src/factsync.js";
import { FACT_MAP } from "../src/factmap.js";
import { MG_BY_ID } from "../src/microgenres.js";
for (const [q, [m, s]] of Object.entries(FACT_MAP)) { assert(!m || (MG_BY_ID[m] && MG_BY_ID[m].type === "movie"), q + " " + m); assert(!s || (MG_BY_ID[s] && MG_BY_ID[s].type === "series"), q + " " + s); }
const sql = new DatabaseSync(":memory:"); for (const f of readdirSync("migrations").sort()) sql.exec(readFileSync("migrations/" + f, "utf8"));
const st = (q, a = []) => ({ bind: (...b) => st(q, b), all: async () => ({ results: sql.prepare(q).all(...a) }), run: async () => sql.prepare(q).run(...a), first: async () => sql.prepare(q).get(...a) || null });
const env = { TMDB_KEY: "x", DB: { prepare: q => st(q), batch: async xs => { for (const x of xs) await x.run(); } } };
const [Q, [film, show]] = Object.entries(FACT_MAP).find(([, v]) => v[0] && v[1]); let wd = 0, down = false;
globalThis.fetch = async url => { url = String(url);
  if (/sparql|qlever/.test(url)) { wd++; if (down) return new Response("", { status: 429 }); return new Response(`?i\t?x\n"tt0000011"\t<http://www.wikidata.org/entity/${Q}>\n"tt0000012"\t<http://www.wikidata.org/entity/${Q}>\n"tt0000013"\t<http://www.wikidata.org/entity/Q1>\n"nm0000014"\t<http://www.wikidata.org/entity/${Q}>\n`); }
  if (/tt0000011/.test(url)) return Response.json({ movie_results: [{ title: "A film", release_date: "2027-02-03", genre_ids: [18] }] });
  return Response.json({ movie_results: [], tv_results: [{ name: "A show", first_air_date: "2027-01-01", origin_country: ["GB"], genre_ids: [35] }] }); };
assert.equal(readPairs(`tt0000011\t<http://www.wikidata.org/entity/${Q}>`).length, 1);
const t0 = Date.now(); let r = await syncFacts(env, t0); assert.equal(r.listed, 2); assert.equal(r.added, 2, JSON.stringify(r));
assert.deepEqual(await factItems(env, film), [["tt0000011", "A film", "2027", "", "18"]]); assert.deepEqual(await factItems(env, show), [["tt0000012", "A show", "2027", "GB", "35"]]);
for (let i = 1; i < 4; i++) { r = await syncFacts(env, t0 + i); assert.equal(r.added, 0, "nothing twice"); } assert.equal(wd, 4);
r = await syncFacts(env, t0 + 5); assert.equal(r.asked, undefined, "once a week each"); assert.equal(wd, 4);
down = true; r = await syncFacts(env, t0 + 8 * 86400e3); assert.equal(r.error, 429); r = await syncFacts(env, t0 + 8 * 86400e3 + 1); assert.equal(wd, 8, "two services, then the next question");
console.log("All weekly-update checks passed.", Object.keys(FACT_MAP).length, "Wikidata items lead to a row.");
