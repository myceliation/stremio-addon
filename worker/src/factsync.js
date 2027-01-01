// Made for Guy. Keeps the channel, place and author rows up to date: once a week each, it asks Wikidata (CC0) for new titles with
// a channel, a setting or a book's author, and a few at a time it looks them up on TMDB and adds them to the row.
import { FACT_MAP } from "./factmap.js";
import { tmdbRaw } from "./tmdb.js";
import { room, spend } from "./util.js";
const WEEK = 7 * 86400e3, SINCE = 300 * 86400e3, PER_RUN = 20, MOST = 1500;
const ASK = { channel: "?s wdt:P449 ?x", place: "?s wdt:P840 ?x", book: "?s wdt:P144/wdt:P50 ?x", series: "?s wdt:P144/wdt:P179/wdt:P50 ?x" };
const query = (k, from) => `PREFIX wdt: <http://www.wikidata.org/prop/direct/> PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT DISTINCT ?i ?x WHERE { ${ASK[k]} . ?s wdt:P345 ?i . { ?s wdt:P577 ?d } UNION { ?s wdt:P580 ?d } FILTER(?d >= "${from}T00:00:00Z"^^xsd:dateTime) } LIMIT 6000`;

/** "tt…" and "Q…" pairs from either service's table, only for the rows we have. */
export function readPairs(text) {
  const out = new Map();
  for (const l of String(text).split("\n")) { const m = /(tt\d{5,10})\b.*?\/(Q\d+)\b/.exec(l); if (m && FACT_MAP[m[2]]) out.set(m[1] + m[2], [m[1], m[2]]); }
  return [...out.values()].slice(0, MOST);
}

export async function syncFacts(env, now = Date.now()) {
  const db = env.DB, state = new Map((await db.prepare("SELECT k, v FROM fact_state").all()).results.map(r => [r.k, r.v]));
  const due = Object.keys(ASK).filter(k => now - (state.get(k) || 0) >= WEEK).sort((a, b) => (state.get(a) || 0) - (state.get(b) || 0))[0], out = {};
  if (due) {
    // marked first: a service that is down is asked again next week, not every few hours
    await db.prepare("INSERT INTO fact_state (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(due, now).run();
    const q = query(due, new Date(now - SINCE).toISOString().slice(0, 10)); out.asked = due;
    for (const host of ["https://query.wikidata.org/sparql?", "https://qlever.dev/api/wikidata?"]) {
      spend();
      const r = await fetch(host + new URLSearchParams({ query: q }), { headers: { accept: "text/tab-separated-values", "user-agent": "Mycelium/1.0 (github.com/myceliation; weekly list for a Stremio add-on)" } }).catch(() => null);
      if (!r || !r.ok) { out.error = r ? r.status : "no answer"; continue; }
      const pairs = readPairs(await r.text()); delete out.error; out.listed = pairs.length;
      if (pairs.length) await db.prepare("INSERT INTO fact_seen (imdb, q) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?) WHERE true ON CONFLICT DO NOTHING").bind(JSON.stringify(pairs)).run();
      break;
    }
  }
  const todo = (await db.prepare("SELECT imdb, group_concat(q) q FROM fact_seen WHERE done=0 GROUP BY imdb LIMIT ?").bind(PER_RUN).all()).results;
  out.added = 0;
  for (const t of todo) {
    if (!room(4)) break;
    let f; try { f = await tmdbRaw(env, `/find/${t.imdb}`, { external_source: "imdb_id" }); } catch (e) { out.error = String(e.message || e); break; }   // TMDB is down: the rest waits
    const tv = (f.tv_results || [])[0], x = (f.movie_results || [])[0] || tv, sql = [db.prepare("UPDATE fact_seen SET done=1 WHERE imdb=?").bind(t.imdb)];
    if (x) for (const row of new Set(t.q.split(",").map(q => (FACT_MAP[q] || [])[x === tv ? 1 : 0]).filter(Boolean))) {
      sql.push(db.prepare("INSERT INTO fact_items (row, imdb, name, year, cc, g, added) VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING")
        .bind(row, t.imdb, x.title || x.name || "", String(x.release_date || x.first_air_date || "").slice(0, 4), (x.origin_country || []).join("|"), (x.genre_ids || []).join("|"), now)); out.added++;
    }
    await db.batch(sql);
  }
  return out;
}

/** What the weekly update has added to one row, newest first. */
export async function factItems(env, row) {
  try { return ((await env.DB.prepare("SELECT imdb, name, year, cc, g FROM fact_items WHERE row=? ORDER BY added DESC, year DESC LIMIT 500").bind(row).all()).results || []).map(r => [r.imdb, r.name, r.year, r.cc, r.g]); }
  catch { return []; }
}
