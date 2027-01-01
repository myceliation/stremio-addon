// Made for Guy. The film diary, with a made-up database and made-up films: no real account is used. Run: node test/diary.mjs
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import worker from "../src/index.js";
import * as S from "../src/store.js";
import { cleanStars, cleanDay, starText, STAR_CHOICES, STAR_SORTS } from "../src/diary.js";
import { parseCsv, csvCandidates } from "../src/extract.js";

const sql = new DatabaseSync(":memory:");
for (const f of readdirSync("migrations").sort()) sql.exec(readFileSync("migrations/" + f, "utf8"));
const st = (q, a = []) => ({ bind: (...b) => st(q, b), first: async () => sql.prepare(q).get(...a) || null,
  all: async () => ({ results: sql.prepare(q).all(...a) }), run: async () => sql.prepare(q).run(...a) });
const DB = { prepare: q => st(q), batch: async xs => { const o = []; for (const x of xs) o.push(await x.all()); return o; } };
const env = { DB, SECRET: "test-secret-test-secret-test-secret", HISTORY_KEY: "test-secret-test-secret-test-secret", TMDB_KEY: "x" };
const site = "https://example.test";
globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
const FILMS = { tt0084787: ["The Thing", "1982"], tt0070917: ["The Wicker Man", "1973"], tt0063522: ["Rosemary's Baby", "1968"], tt0903747: ["Breaking Bad", "2008"] };
globalThis.fetch = async url => {
  const id = (String(url).match(/tt\d+/) || [])[0], f = FILMS[id];
  if (String(url).includes("cinemeta") && f) return Response.json({ meta: { id, type: id === "tt0903747" ? "series" : "movie", name: f[0], releaseInfo: f[1], year: f[1], genres: ["Horror"], description: "Plot." } });
  return Response.json({}, { status: 404 });
};
const u = await S.createUser(env), other = await S.createUser(env);
const call = async (path, body, who = u) => { const w = []; const r = await worker.fetch(new Request(`${site}/${who.token}/${path}`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}), env, { waitUntil: p => w.push(p) }); await Promise.all(w); return r; };
const j = async (...a) => (await call(...a)).json();
const settings = () => JSON.parse(sql.prepare("SELECT settings FROM users WHERE uid=?").get(u.uid).settings);

// values
assert.deepEqual([0, .2, .5, 3.4, 4.75, 9, "x"].map(cleanStars), [0, 0, .5, 3.5, 5, 5, 0]);
assert.equal(starText(4.5), "★★★★½"); assert.equal(starText(.5), "½");
assert.equal(cleanDay("2025-02-30"), null); assert.equal(cleanDay("2999-01-01"), null); assert.equal(cleanDay("2025-02-28"), "2025-02-28");
console.log("ok stars and dates are checked");

// rating, review, diary
let hasRow = async () => (await j("manifest.json")).catalogs.some(c => c.id === "rated");
assert.equal(await hasRow(), false);
let r = await j("api/rate", { id: "tt0084787", type: "movie", stars: 4.5 });
assert.equal(r.mine.s, 4.5); assert.equal(await hasRow(), true); assert.equal(settings().hasRatings, true);
r = await j("api/diary", { id: "tt0084787", type: "movie", day: "2025-10-31", stars: 4.5, review: "Cold, \"wet\" and\nbrilliant.", tags: "halloween, snow, snow", rewatch: true });
assert.equal(r.entries.length, 1); assert.equal(r.entries[0].tags, "halloween,snow"); assert(r.lists.includes("watched"));
r = await j("api/diary", { id: "tt0084787", type: "movie", day: "2020-01-05", stars: 3, review: "First time." });
assert.equal(r.entries.length, 2); assert.equal(r.mine.s, 4.5, "an older entry doesn't change today's rating");
r = await j("api/rate", { id: "tt0084787", type: "movie", stars: 5 });
assert.match(r.mine.r, /brilliant/, "a tap on the stars keeps the review");
r = await j("api/diary", { id: "tt0084787", type: "movie", day: "2020-01-06", was: "2020-01-05", stars: 3, review: "First time." });
assert.deepEqual(r.entries.map(e => e.day), ["2025-10-31", "2020-01-06"]);
assert.equal((await call("api/diary", { id: "tt0084787", type: "movie", day: "2999-01-01" })).status, 400);
r = await j("api/rate", { id: "tt0070917", type: "movie", review: "No stars, just words." });
assert.equal(r.mine.s, 0); assert.match(r.mine.r, /just words/);
await j("api/diary", { id: "tt0903747", type: "series", day: "2024-03-03", stars: 5, review: "" });
assert.equal((await j("api/diary")).length, 3); assert.equal((await j("api/ratings?reviews=1")).length, 2); assert.equal((await j("api/ratings?sort=low")).length, 2);
const s = await j("api/diary/stats"); assert.equal(s.entries, 3); assert.equal(s.rated, 2); assert.equal(s.average, 5);
assert.equal((await j("api/diary", null, other)).length, 0); console.log("ok rate, review, log, edit, statistics; other people see nothing");

// in Stremio
const meta = (await j("meta/movie/tt0084787.json")).meta;
assert(meta.description.startsWith("You: ★★★★★ · watched 31 Oct 2025 (2 times)\n“Cold,"), meta.description); assert(meta.description.includes("Plot."));
assert(!(await j("meta/movie/tt0084787.json", null, other)).meta.description.includes("You:"));
const row = async x => (await j(`catalog/movie/rated${x ? "/" + x : ""}.json`)).metas.map(m => m.id);
assert.deepEqual(await row(), ["tt0084787", "tt0070917"]); assert.deepEqual(await row("genre=" + encodeURIComponent("★★★★ and up")), ["tt0084787"]);
for (const g of STAR_CHOICES) for (const o of STAR_SORTS) await row(`genre=${encodeURIComponent(g)}&and=Horror&year=1980s&sort_by=${encodeURIComponent(o)}`);
assert.match((await j("stream/movie/tt0084787.json")).streams[0].title, /★★★★★/); console.log("ok title page, stream line and the My ratings row");

// own microgenres
const l = await j("api/lists", { name: "Snowbound dread", mg: true }); await j("api/member", { id: "tt0084787", type: "movie", list: "l:" + l.lid, on: true });
const all = await j("allservices/movie/manifest.json"); assert.deepEqual(all.catalogs[0].extra[0].options, ["Snowbound dread"]);
assert.deepEqual((await j("allservices/movie/catalog/movie/mgf.mine/microgenre=Snowbound%20dread.json")).metas.map(m => m.id), ["tt0084787"]);
assert.match((await j("meta/movie/tt0084787.json")).meta.description, /✎ Snowbound dread/); assert.equal((await j("api/lists")).find(x => x.mg).n, 1);
assert(!(await j("manifest.json")).catalogs.some(c => c.id === "l:" + l.lid)); console.log("ok a microgenre filled by hand");

// out to Letterboxd, and back in
let out = await j("api/diary/letterboxd", { all: true }); const rows = parseCsv(out.files[0]);
assert.equal(rows.length, 4); assert.deepEqual(rows.map(x => x.WatchedDate), ["2020-01-06", "2025-10-31", "", ""]);
assert.equal(rows[2].Rating + rows[2].Review, "5", "a rating changed after the diary entry goes out on its own");
assert.equal(rows[1].Rating, "4.5"); assert.equal(rows[1].Rewatch, "true"); assert.equal(rows[1].Review, "Cold, \"wet\" and\nbrilliant."); assert.equal(rows[3].Rating, "");
assert.equal((await j("api/diary/letterboxd", {})).files.length, 0); await new Promise(z => setTimeout(z, 5));
await j("api/diary", { id: "tt0063522", type: "movie", day: "2025-11-01", stars: 4 });
out = await j("api/diary/letterboxd", {}); assert.equal(parseCsv(out.files[0]).length, 1); console.log("ok Letterboxd file: everything, and only what is new");
const entry = { id: "tt0063522", type: "movie", day: "2025-11-01", stars: 1, review: "From the file", tags: "a" };
await j("api/diary/import", { entries: [entry, { ...entry, day: "2019-05-05" }, { id: "bad", day: "x" }], ratings: [{ id: "tt0063522", type: "movie", stars: 1, review: "From the file" }] });
r = await j("api/state?ids=tt0063522"); assert.equal(r.tt0063522.rating.s, 4); assert.equal(r.tt0063522.rating.r, "From the file", "gaps are filled, your own stays");
await j("api/diary/import", { ratings: [{ id: "tt0063522", type: "movie", stars: 1 }], replace: true });
assert.equal((await j("api/state?ids=tt0063522")).tt0063522.rating.s, 1); assert.equal((await j("api/diary")).length, 5);
const many = Array.from({ length: 100 }, (_, i) => ({ id: "tt" + (1000000 + i), type: "movie", day: "2020-01-01", stars: 3, review: "é".repeat(9000) }));
await j("api/diary/import", { entries: many }); out = await j("api/diary/letterboxd", { all: true });
assert(out.files.length > 1 && out.files.every(f => new TextEncoder().encode(f).length < 1e6 && f.startsWith("imdbID,"))); console.log("ok bringing in fills gaps, replaces only when asked; big files are split");
assert.deepEqual(csvCandidates('Name,Year,Rating\nX,2000,3.5\nY,2001,\n').map(x => x.stars), [3.5, null]);

// Trakt: an export ZIP (made here, in the shape of Trakt's records) is read in the browser; the file for Trakt has dated films and marks out of 10
{ const { diaryScript } = await import("../src/diarypages.js"), { deflateRawSync } = await import("node:zlib");
  const src = diaryScript({ token: "t", js: JSON.stringify, common: "" }), pick = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
  const { unzip, readTrakt } = new Function(pick("async function unzip", "const say=") + pick("function readTrakt", "async function shelve") + "return{unzip,readTrakt}")();
  const ids = (imdb, trakt) => ({ trakt, slug: "x", imdb, tmdb: 1 }), M = { title: "The Thing", year: 1982, ids: ids("tt0084787", 9) }, S1 = { title: "Breaking Bad", year: 2008, ids: ids("tt0903747", 1) };
  const inZip = { "someone/watched/history-1.json": [{ id: 1, watched_at: "2024-10-31T22:10:00.000Z", action: "watch", type: "movie", movie: M }, { id: 2, watched_at: "2024-11-01T20:00:00.000Z", type: "episode", episode: { season: 1, number: 1, ids: {} }, show: S1 }],
    "someone/ratings/movies.json": [{ rated_at: "2024-11-01T00:00:00.000Z", rating: 9, type: "movie", movie: M }], "someone/ratings/shows.json": [{ rated_at: "2024-11-01T00:00:00.000Z", rating: 10, type: "show", show: S1 }],
    "someone/lists/watchlist.json": [{ rank: 1, listed_at: "2024-01-01T00:00:00.000Z", type: "movie", movie: { title: "The Wicker Man", year: 1973, ids: ids("tt0070917", 3) } }, { listed_at: "2024-01-01T00:00:00.000Z", type: "movie", movie: { title: "No number", ids: { trakt: 5 } } }], "someone/readme.txt": "no" };
  const parts = [], dir = []; let at = 0;
  for (const [n, v] of Object.entries(inZip)) { const name = Buffer.from(n), data = deflateRawSync(Buffer.from(JSON.stringify(v))), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(name.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, name, data); dir.push(c, name); at += 30 + name.length + data.length; }
  const cd = Buffer.concat(dir), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(dir.length / 2, 10); end.writeUInt32LE(at, 16);
  const zip = Buffer.concat([...parts, cd, end]), files = await unzip(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.length), /\.json$/);
  assert.equal(Object.keys(files).length, 4); const g = readTrakt(files);
  assert.deepEqual(g.E, [{ id: "tt0084787", type: "movie", name: "The Thing", day: "2024-10-31" }]); assert.deepEqual(g.R.map(x => [x.id, x.type, x.stars]), [["tt0084787", "movie", 4.5], ["tt0903747", "series", 5]]);
  assert.deepEqual(g.W.map(x => x.id), ["tt0070917"]); assert.equal(g.noId, 1);
  const t = (await j("api/diary/trakt", {})).rows, a = t.find(x => x.watched_at && x.imdb_id === "tt0084787"), b = t.find(x => x.type === "movie" && x.rating && x.imdb_id === "tt0084787");
  assert.match(a.watched_at, /^\d{4}-\d\d-\d\dT12:00:00Z$/); assert(b.rating >= 1 && b.rating <= 10 && Number.isInteger(b.rating)); assert(!t.some(x => x.type === "show" && x.watched_at));
  console.log("ok Trakt: its export is read, and a file for it is made"); }

// share page: off until asked
const sharePage = async () => { const w = []; return (await worker.fetch(new Request(`${site}/u/${u.share}`), env, { waitUntil: p => w.push(p) })).text(); };
assert(!(await sharePage()).includes("just words")); const me = await S.userByShare(env, u.share); me.settings.shareReviews = true; await S.saveSettings(env, me);
assert((await sharePage()).includes("just words")); console.log("ok reviews stay private until shared");
for (const p of ["diary", "act/movie/tt0084787", "configure"]) { const t = await (await call(p)).text(); for (const m of t.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(`return async()=>{${m[1]}}`); }
console.log("ok pages' scripts are valid"); const bk = await j("api/export?format=diary"); assert(bk.entries.length > 100 && bk.ratings.length >= 4);

await S.deleteUser(env, u); for (const t of ["diary", "ratings", "items", "lists"]) assert.equal(sql.prepare(`SELECT COUNT(*) n FROM ${t} WHERE uid=?`).get(u.uid).n, 0);
console.log("ok deleting an account deletes its diary\n\nAll diary checks passed.");
