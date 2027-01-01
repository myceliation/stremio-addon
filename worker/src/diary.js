// Made for Guy.
// Mycelium's own film diary: ratings in half stars, reviews, and what you watched on which day. It stands on its own;
// Letterboxd is only a file you can bring in or take out. One diary entry per title per day.
import { insertMany, setMember, bump } from "./store.js";

export const cleanStars = v => { const n = Math.round(+v * 2) / 2; return n >= 0.5 ? Math.min(5, n) : 0; };
export const starText = n => "★".repeat(Math.floor(n || 0)) + ((n || 0) % 1 ? "½" : "");
export function cleanDay(v) {
  const m = /^((?:18|19|20)\d\d)-(\d\d)-(\d\d)$/.exec(String(v || ""));
  if (!m) return null;
  const d = new Date(v + "T00:00:00Z");
  return !isNaN(d) && d.toISOString().slice(0, 10) === v && d.getTime() < Date.now() + 36 * 36e5 ? v : null;
}
const text = (v, n) => String(v == null ? "" : v).replace(/\r\n?/g, "\n").trim().slice(0, n);
const cleanTags = v => [...new Set((Array.isArray(v) ? v : String(v || "").split(",")).map(x => text(x, 40).replace(/[,|]/g, " ").trim()).filter(Boolean))].slice(0, 20).join(",");
const REVIEW = 10000;
const db = env => env.DB;

/** The current rating and review of a title. Anything left out (undefined) stays as it was; nothing left = removed. */
export async function setRating(env, uid, id, type, { stars, review, spoiler }) {
  const old = await db(env).prepare("SELECT stars, review, spoiler FROM ratings WHERE uid=? AND id=?").bind(uid, id).first() || {};
  const s = stars === undefined ? old.stars || 0 : cleanStars(stars), r = review === undefined ? old.review || "" : text(review, REVIEW);
  const sp = spoiler === undefined ? old.spoiler || 0 : spoiler ? 1 : 0;
  if (!s && !r) await db(env).prepare("DELETE FROM ratings WHERE uid=? AND id=?").bind(uid, id).run();
  else await db(env).prepare("INSERT INTO ratings (uid, id, type, stars, review, spoiler, rated) VALUES (?,?,?,?,?,?,?) "
    + "ON CONFLICT(uid, id) DO UPDATE SET stars=excluded.stars, review=excluded.review, spoiler=excluded.spoiler, rated=excluded.rated")
    .bind(uid, id, type, s, r || null, sp, Date.now()).run();
  await bump(env, uid);
}

/** Adds (or changes) one day's entry. The newest entry is also the title's current rating and review. */
export async function saveEntry(env, uid, id, type, b) {
  const day = cleanDay(b.day);
  if (!day) return { error: "Pick the day you watched it (not in the future)." };
  if (b.was && b.was !== day && cleanDay(b.was)) await removeEntry(env, uid, id, b.was);
  await db(env).prepare("INSERT OR REPLACE INTO diary (uid, id, day, type, stars, review, rewatch, spoiler, tags, added) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .bind(uid, id, day, type, cleanStars(b.stars), text(b.review, REVIEW) || null, b.rewatch ? 1 : 0, b.spoiler ? 1 : 0, cleanTags(b.tags) || null, Date.now()).run();
  const newer = await db(env).prepare("SELECT 1 FROM diary WHERE uid=? AND id=? AND day>? LIMIT 1").bind(uid, id, day).first();
  if (!newer) await setRating(env, uid, id, type, { stars: b.stars, review: b.review, spoiler: b.spoiler });
  await setMember(env, uid, "watched", id, type, true);
  return { ok: true };
}
export const removeEntry = (env, uid, id, day) => db(env).prepare("DELETE FROM diary WHERE uid=? AND id=? AND day=?").bind(uid, id, day).run();
export const entriesOf = async (env, uid, id) =>
  (await db(env).prepare("SELECT day, stars, review, rewatch, spoiler, tags FROM diary WHERE uid=? AND id=? ORDER BY day DESC LIMIT 50").bind(uid, id).all()).results;

export async function diaryPage(env, uid, offset = 0) {
  return (await db(env).prepare("SELECT d.id, d.type, d.day, d.stars, d.review, d.rewatch, d.spoiler, d.tags, t.name, t.year, t.poster FROM diary d "
    + "LEFT JOIN titles t ON t.id=d.id WHERE d.uid=? ORDER BY d.day DESC, d.added DESC LIMIT 100 OFFSET ?").bind(uid, offset).all()).results;
}
const SORT = { stars: "r.stars DESC, r.rated DESC", low: "r.stars=0, r.stars ASC, r.rated DESC", newest: "r.rated DESC", year: "t.year DESC, r.stars DESC", name: "t.name COLLATE NOCASE" };
export async function ratingsPage(env, uid, { offset = 0, sort = "newest", reviews = false, stars = 0 } = {}) {
  return (await db(env).prepare(`SELECT r.id, r.type, r.stars, r.review, r.spoiler, r.rated, t.name, t.year, t.poster FROM ratings r LEFT JOIN titles t ON t.id=r.id
    WHERE r.uid=? ${reviews ? "AND r.review IS NOT NULL" : "AND r.stars>0"} ${stars ? "AND r.stars=" + cleanStars(stars) : ""} ORDER BY ${SORT[sort] || SORT.newest} LIMIT 100 OFFSET ?`)
    .bind(uid, offset).all()).results;
}
export async function stats(env, uid) {
  const year = String(new Date().getUTCFullYear());
  const [a, b, c] = await db(env).batch([
    db(env).prepare("SELECT COUNT(*) entries, SUM(day >= ?) thisYear, COUNT(DISTINCT id) titles FROM diary WHERE uid=?").bind(year + "-01-01", uid),
    db(env).prepare("SELECT stars, COUNT(*) n FROM ratings WHERE uid=? AND stars>0 GROUP BY stars ORDER BY stars").bind(uid),
    db(env).prepare("SELECT COUNT(*) n FROM ratings WHERE uid=? AND review IS NOT NULL").bind(uid)]);
  const hist = b.results, n = hist.reduce((x, r) => x + r.n, 0);
  return { ...a.results[0], thisYear: a.results[0].thisYear || 0, rated: n, reviews: c.results[0].n, average: n ? Math.round(10 * hist.reduce((x, r) => x + r.n * r.stars, 0) / n) / 10 : 0, hist };
}

// ── in Stremio ───────────────────────────────────────────────────────────────
/** The lines at the top of a title's page: your rating, when you saw it, your review, your own microgenres. */
export async function mineLines(env, uid, id) {
  const [r, d, l] = await db(env).batch([
    db(env).prepare("SELECT stars, review FROM ratings WHERE uid=? AND id=?").bind(uid, id),
    db(env).prepare("SELECT MAX(day) day, COUNT(*) n FROM diary WHERE uid=? AND id=?").bind(uid, id),
    db(env).prepare("SELECT l.name FROM lists l JOIN items i ON i.uid=l.uid AND i.list='l:'||l.lid WHERE l.uid=? AND l.mg=1 AND i.id=?").bind(uid, id)]);
  const x = r.results[0], w = d.results[0] || {}, out = [];
  const when = w.day ? "watched " + new Date(w.day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) + (w.n > 1 ? ` (${w.n} times)` : "") : "";
  if ((x && x.stars) || when) out.push("You: " + [x && starText(x.stars), when].filter(Boolean).join(" · "));
  if (x && x.review) out.push("“" + (x.review.length > 400 ? x.review.slice(0, 400).trimEnd() + "…" : x.review) + "”");
  if (l.results.length) out.push("✎ " + l.results.map(y => y.name).join(" · "));
  return out.join("\n");
}
export const STAR_CHOICES = ["★★★★★", "★★★★½ and up", "★★★★ and up", "★★★ and up", "★★½ and below", "With a review"];
const STAR_SQL = { "★★★★★": "r.stars=5", "★★★★½ and up": "r.stars>=4.5", "★★★★ and up": "r.stars>=4", "★★★ and up": "r.stars>=3", "★★½ and below": "r.stars>0 AND r.stars<=2.5", "With a review": "r.review IS NOT NULL" };
export const STAR_SORTS = ["Highest rated", "Latest rated", "Lowest rated", "Newest releases", "A–Z"];
const STAR_ORDER = { "Latest rated": SORT.newest, "Lowest rated": SORT.low, "Newest releases": SORT.year, "A–Z": SORT.name };
export async function ratedRow(env, uid, type, x, skip = 0) {
  const where = ["r.uid=?", "r.type=?"], args = [uid, type];
  if (STAR_SQL[x.genre]) where.push(STAR_SQL[x.genre]);
  if (x.and) { where.push("t.genres LIKE ?"); args.push(`%|${x.and}|%`); }
  const y = String(x.year || "");
  if (/^\d{3}0s$/.test(y)) { where.push("t.year LIKE ?"); args.push(y.slice(0, 3) + "%"); } else if (/^\d{4}$/.test(y)) { where.push("t.year=?"); args.push(y); }
  const r = await db(env).prepare(`SELECT r.id, r.stars, r.review, t.name, t.year, t.poster FROM ratings r LEFT JOIN titles t ON t.id=r.id WHERE ${where.join(" AND ")}
    ORDER BY ${STAR_ORDER[x.sort_by] || SORT.stars} LIMIT 100 OFFSET ?`).bind(...args, skip).all();
  return r.results.map(m => ({ id: m.id, type, name: m.name || m.id, posterShape: "poster", poster: m.poster || `https://images.metahub.space/poster/small/${m.id}/img`,
    releaseInfo: [starText(m.stars), m.year].filter(Boolean).join("  "), description: m.review || undefined }));
}

// ── Letterboxd files ─────────────────────────────────────────────────────────
/** Up to 100 diary entries and 100 ratings from a file. What Mycelium already has wins, unless "replace" is ticked. */
export async function importRows(env, uid, { entries = [], ratings = [], replace = false }) {
  const okId = x => /^tt\d+$/.test(x.id || ""), type = x => (x.type === "series" ? "series" : "movie"), at = Date.now();
  const e = entries.slice(0, 100).filter(x => okId(x) && cleanDay(x.day)), r = ratings.slice(0, 100).filter(x => okId(x) && (cleanStars(x.stars) || text(x.review, 1)));
  await insertMany(env, "diary", ["uid", "id", "day", "type", "stars", "review", "rewatch", "spoiler", "tags", "added"],
    e.map(x => [uid, x.id, x.day, type(x), cleanStars(x.stars), text(x.review, REVIEW) || null, x.rewatch ? 1 : 0, x.spoiler ? 1 : 0, cleanTags(x.tags) || null, at]),
    replace ? "ON CONFLICT(uid, id, day) DO UPDATE SET stars=excluded.stars, review=excluded.review, rewatch=excluded.rewatch, tags=excluded.tags, added=excluded.added"
      : "ON CONFLICT(uid, id, day) DO UPDATE SET stars=CASE WHEN diary.stars>0 THEN diary.stars ELSE excluded.stars END, review=COALESCE(diary.review, excluded.review), tags=COALESCE(diary.tags, excluded.tags)");
  await insertMany(env, "ratings", ["uid", "id", "type", "stars", "review", "spoiler", "rated"],
    r.map(x => [uid, x.id, type(x), cleanStars(x.stars), text(x.review, REVIEW) || null, x.spoiler ? 1 : 0, at]),
    replace ? "ON CONFLICT(uid, id) DO UPDATE SET stars=CASE WHEN excluded.stars>0 THEN excluded.stars ELSE ratings.stars END, review=COALESCE(excluded.review, ratings.review), rated=excluded.rated"
      : "ON CONFLICT(uid, id) DO UPDATE SET stars=CASE WHEN ratings.stars>0 THEN ratings.stars ELSE excluded.stars END, review=COALESCE(ratings.review, excluded.review)");
  await bump(env, uid);
  return { entries: e.length, ratings: r.length };
}

const cell = v => { const s = String(v == null ? "" : v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const HEAD = "imdbID,Title,Year,Rating,WatchedDate,Rewatch,Tags,Review";
/** Letterboxd's import format, films only, in files of under 900 KB. "since": only what was added or changed after that time. */
export async function letterboxdFiles(env, uid, since = 0) {
  const [d, r] = await db(env).batch([
    db(env).prepare("SELECT d.id, t.name, t.year, d.stars, d.day, d.rewatch, d.tags, d.review FROM diary d LEFT JOIN titles t ON t.id=d.id WHERE d.uid=? AND d.type='movie' AND d.added>? ORDER BY d.day").bind(uid, since),
    // rated or reviewed without a diary entry; or rated differently since the last entry (then the rating alone, so no review is doubled)
    db(env).prepare("SELECT r.id, t.name, t.year, r.stars, CASE WHEN EXISTS (SELECT 1 FROM diary d WHERE d.uid=r.uid AND d.id=r.id) THEN NULL ELSE r.review END review FROM ratings r LEFT JOIN titles t ON t.id=r.id WHERE r.uid=? AND r.type='movie' AND r.rated>? "
      + "AND COALESCE((SELECT d.stars FROM diary d WHERE d.uid=r.uid AND d.id=r.id ORDER BY d.day DESC LIMIT 1), -1) <> r.stars ORDER BY r.rated").bind(uid, since)]);
  const files = [], enc = new TextEncoder(); let cur = HEAD, size = 60;
  for (const x of [...d.results, ...r.results]) {
    const line = [x.id, x.name, x.year, x.stars || "", x.day || "", x.day ? (x.rewatch ? "true" : "false") : "", x.tags || "", x.review || ""].map(cell).join(",");
    const n = enc.encode(line).length + 1;
    if (size + n > 9e5) { files.push(cur); cur = HEAD; size = 60; }
    cur += "\n" + line; size += n;
  }
  if (cur !== HEAD) files.push(cur);
  return files;
}
/** For Trakt's importer (JSON, IMDb ids): each dated viewing of a film, then ratings of films and series. Trakt marks out of 10 and has no half-hidden dates, so noon is used. */
export async function traktFile(env, uid) {
  const [d, r] = await db(env).batch([
    db(env).prepare("SELECT id, day FROM diary WHERE uid=? AND type='movie' ORDER BY day").bind(uid),
    db(env).prepare("SELECT id, type, stars, rated FROM ratings WHERE uid=? AND stars>0 ORDER BY rated").bind(uid)]);
  const kind = t => (t === "series" ? "show" : "movie");
  return [...d.results.map(x => ({ imdb_id: x.id, type: "movie", watched_at: x.day + "T12:00:00Z" })),
    ...r.results.map(x => ({ imdb_id: x.id, type: kind(x.type), rating: Math.round(x.stars * 2), rated_at: new Date(x.rated || Date.now()).toISOString() }))];
}
/** Everything, series too, as one JSON file of your own. */
export async function backup(env, uid) {
  const [d, r] = await db(env).batch([
    db(env).prepare("SELECT d.id, d.type, t.name, t.year, d.day, d.stars, d.review, d.rewatch, d.spoiler, d.tags FROM diary d LEFT JOIN titles t ON t.id=d.id WHERE d.uid=? ORDER BY d.day").bind(uid),
    db(env).prepare("SELECT r.id, r.type, t.name, t.year, r.stars, r.review, r.spoiler, r.rated FROM ratings r LEFT JOIN titles t ON t.id=r.id WHERE r.uid=? ORDER BY r.rated").bind(uid)]);
  return { mycelium: "diary", version: 1, exported: new Date().toISOString(), entries: d.results, ratings: r.results };
}
