// Made for Guy.
// The genre mixer's own lists. TMDB can only cross its own tags, so "folk horror comedy" or "witches" used to be read
// word by word. Here every microgenre's name is known, and its titles are on file (the mix_rows table, made from
// mixrows.sql), so any two microgenres can be crossed. "Surprise me" picks a crossing at random.
import { cacheGet, cachePut } from "./util.js";
import { MG_BY_ID } from "./microgenres.js";

/** One way to write a name: lower case, no accents or signs, each word without its plural ending. */
export const mixWords = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f'’]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean)
  .map(w => w.length < 4 || /(ss|us|is|\d0s)$/.test(w) ? w : w.endsWith("ies") && w.length > 5 ? w.slice(0, -3) + "y" : /(ch|sh|x|ss|zz)es$/.test(w) ? w.slice(0, -2) : w.replace(/s$/, ""));

async function rowData(env, row) {
  const key = "mixrow:19:" + row, hit = await cacheGet(key);
  if (hit) return hit;
  let out = [];
  try {
    const r = await env.DB.prepare("SELECT data FROM mix_rows WHERE row=? ORDER BY part").bind(row).all();
    for (const x of r.results || []) out = out.concat(JSON.parse(x.data));
  } catch { return []; }                          // the table isn't loaded: the mixer still works from TMDB alone
  if (out.length) await cachePut(key, out, 6 * 3600);
  return out;
}
const item = ([id, name, year, c, g]) => ({ id, name, year, meta: [c || "", g || ""] });

/** The titles that are in every one of these microgenres, best known first. */
export async function crossing(env, ids) {
  const lists = (await Promise.all(ids.map(id => rowData(env, id)))).sort((a, b) => a.length - b.length);
  if (!lists.length || !lists[0].length) return [];
  const place = lists.slice(1).map(l => new Map(l.map((x, i) => [x[0], i])));
  return lists[0].map((x, i) => ({ x, at: place.reduce((n, p) => n + (p.has(x[0]) ? p.get(x[0]) : Infinity), i) }))
    .filter(y => y.at < Infinity).sort((a, b) => a.at - b.at).map(y => item(y.x));
}

/** Which of our microgenres a search names (longest names first), and the words left over. */
export async function namedGenres(env, q, type) {
  const names = new Map(await rowData(env, "*names|" + type));
  const raw = String(q || "").split(/[^\p{L}\p{N}'’&+-]+/u).filter(Boolean);
  const w = raw.flatMap((r, i) => mixWords(r).map(k => ({ k, i }))), used = new Set(), ids = [];
  if (!names.size || !w.length) return { ids, left: q };
  for (let n = Math.min(6, w.length); n > 0 && ids.length < 4; n--)
    for (let i = 0; i + n <= w.length && ids.length < 4; i++) {
      const part = w.slice(i, i + n);
      if (part.some((_, j) => used.has(i + j))) continue;
      const id = names.get(part.map(x => x.k).join(" "));
      if (!id || !MG_BY_ID[id] || ids.includes(id)) continue;
      ids.push(id); part.forEach((_, j) => used.add(i + j));
    }
  const gone = new Set([...used].map(j => w[j].i));
  return { ids, left: raw.filter((_, i) => !gone.has(i)).join(" ") };
}

/** A random crossing of two microgenres: { a, b, items }. "genre" (a TMDB genre id) keeps to crossings made mostly of that genre. */
export async function surprise(env, type, genre = null) {
  const pairs = (await rowData(env, "*pairs|" + type)).filter(p => MG_BY_ID[p[0]] && MG_BY_ID[p[1]] && (!genre || String(p[3]).split("|").includes(String(genre))));
  for (let i = 0; i < 3 && pairs.length; i++) {
    const [a, b] = pairs[Math.floor(Math.random() * pairs.length)], items = await crossing(env, [a, b]);
    if (items.length >= 3) return { a, b, items };
  }
  return null;
}
