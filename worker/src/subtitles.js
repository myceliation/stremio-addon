// Synced subtitles, served by Mycelium itself, so one install link covers PC, phone and TV.
// Stremio asks /{token}/subtitles/{type}/{id}/{extra}.json; extra carries videoHash, videoSize and filename.
// Every subtitle for the title is a candidate, in every language. Files in other languages serve as timing
// references (only the times lines start are compared), so a lone French file can be checked against a dozen
// English, Spanish or Polish ones. Each entry's label says what it is and what was changed.
import { PAL, align as align0, mapper, retime, starts } from "./subsync.js";
export const SUB_STATS = {};
const align = (a, b) => { SUB_STATS.aligns = (SUB_STATS.aligns || 0) + 1; return align0(a, b); };
import { spend, room, cacheGet, cachePut, json, CORS } from "./util.js";
import { tmdb } from "./tmdb.js";

// Languages by the three-letter code the OpenSubtitles feed uses (French is "fra", not "fre").
export const SUB_LANGS = {
  ara: "Arabic", bul: "Bulgarian", zho: "Chinese", hrv: "Croatian", ces: "Czech", dan: "Danish", nld: "Dutch", eng: "English",
  est: "Estonian", fin: "Finnish", fra: "French", deu: "German", ell: "Greek", heb: "Hebrew", hin: "Hindi", hun: "Hungarian",
  ind: "Indonesian", ita: "Italian", jpn: "Japanese", kor: "Korean", nor: "Norwegian", fas: "Persian", pol: "Polish",
  por: "Portuguese", pob: "Portuguese (Brazil)", ron: "Romanian", rus: "Russian", srp: "Serbian", slk: "Slovak", slv: "Slovenian",
  spa: "Spanish", swe: "Swedish", tha: "Thai", tur: "Turkish", ukr: "Ukrainian", vie: "Vietnamese",
};
const SHORT = {
  ara: "AR", bul: "BG", zho: "ZH", hrv: "HR", ces: "CS", dan: "DA", nld: "NL", eng: "EN", est: "ET", fin: "FI", fra: "FR", deu: "DE",
  ell: "EL", heb: "HE", hin: "HI", hun: "HU", ind: "ID", ita: "IT", jpn: "JA", kor: "KO", nor: "NO", fas: "FA", pol: "PL", por: "PT",
  pob: "PT-BR", ron: "RO", rus: "RU", srp: "SR", slk: "SK", slv: "SL", spa: "ES", swe: "SV", tha: "TH", tur: "TR", ukr: "UK", vie: "VI",
};
export const SUB_MAX_LANGS = 3;
export const SUB_DEFAULTS = { on: false, langs: [], per: 4 };
// Optional sites that need a free key of the viewer's own (as SubSense does). Each key falls back to the site's
// Worker secret (env), if the person running Mycelium set one.
export const SUB_KEYS = [
  { id: "subdl", name: "SubDL", env: "SUBDL_KEY", signup: "https://subdl.com/panel/register", note: "Free account; the key is under API in your panel." },
  { id: "subsource", name: "SubSource", env: "SUBSOURCE_KEY", signup: "https://www.subsource.net/api", note: "Free key. Saved now; Mycelium starts searching SubSource in an update." },
  { id: "wyzie", name: "Wyzie Subs", env: "WYZIE_KEY", signup: "https://store.wyzie.io/redeem", note: "Free key, 1,000 searches a day. Saved now; Mycelium starts using it in an update." },
];
const MASK = "\u2022\u2022\u2022\u2022";
const KEY_RE = /^[A-Za-z0-9_\-.]{8,128}$/;

/**
 * The subtitle part of a user's settings, cleaned. Off until a language is chosen.
 * Keys: a value that starts with the mask (what the settings page was shown) keeps the saved key; empty removes it.
 */
export function cleanSubs(s, old) {
  const x = s && typeof s === "object" ? s : {}, was = (old && old.keys) || {};
  const langs = [...new Set((Array.isArray(x.langs) ? x.langs : []).filter(l => SUB_LANGS[l]))].slice(0, SUB_MAX_LANGS);
  const per = Math.round(+x.per) || SUB_DEFAULTS.per;
  const keys = {};
  for (const { id } of SUB_KEYS) {
    const v = String((x.keys || {})[id] ?? "").trim();
    if (v.startsWith(MASK)) { if (was[id]) keys[id] = was[id]; }
    else if (KEY_RE.test(v)) keys[id] = v;
  }
  return { on: !!x.on && langs.length > 0, langs, per: Math.min(8, Math.max(1, per)), keys };
}
/** Settings as sent back to the settings page: keys shown only as "••••" and their last 4 characters. */
export const maskSubs = s => (s && s.keys ? { ...s, keys: Object.fromEntries(Object.entries(s.keys).map(([k, v]) => [k, MASK + String(v).slice(-4)])) } : s);
const keyFor = (env, subs, id) => (subs.keys || {})[id] || env[SUB_KEYS.find(k => k.id === id).env] || "";

const OS_FEED = "https://opensubtitles-v3.strem.io/subtitles/";
const OS_FILE = /^https:\/\/(subs\d{0,2})\.strem\.io\/[a-z]{2}\/download\/subencoding-stremio-utf8\/src-api\/file\/(\d{1,12})$/;
const osUrl = (host, file) => `https://${host}.strem.io/en/download/subencoding-stremio-utf8/src-api/file/${file}`;
const sdUrl = id => `https://dl.subdl.com/subtitle/${id}.zip`;
const GD = "https://api.gestdown.info", gdUrl = id => `${GD}/subtitles/download/${id}`;
const MAX_REFS = 8, OWN_FILES = 3, MAX_TIMINGS = 4, MAX_GROUPS = 6, WORK = 20, WAIT = 4000, FIRST = 5000;

async function get(url, ms = WAIT) {
  spend();
  const r = await fetch(url, { signal: AbortSignal.timeout(ms), cf: { cacheEverything: true, cacheTtl: 86400 } });
  if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);   // never the whole address: it may hold a key
  return r;
}

// ── sources ──────────────────────────────────────────────────────────────────
// Each gives candidates: { key, src, lang, name, hash, hi?, url | zip }. key is what the retime link carries.

/** OpenSubtitles, through Stremio's public feed. No key. m: "h" means the file matched this video's hash. */
async function openSubtitles(type, id, extra) {
  const d = await (await get(`${OS_FEED}${type}/${encodeURIComponent(id)}${extra ? "/" + extra : ""}.json`, 6000)).json();
  return (d.subtitles || []).flatMap(s => {
    const m = OS_FILE.exec(s.url || "");
    if (!m) return [];
    return [{ key: `${m[1]}-${m[2]}`, src: "OpenSubtitles", lang: String(s.lang || "und"), hash: s.m === "h", url: osUrl(m[1], m[2]),
      name: `${s.movieReleaseName || ""} ${s.subtitleFileName && s.subtitleFileName !== s.movieReleaseName + ".srt" ? s.subtitleFileName : ""}`.trim() }];
  });
}

const BY_SHORT = Object.fromEntries(Object.entries(SHORT).map(([k, v]) => [v, k]));
const BY_NAME = Object.fromEntries(Object.entries(SUB_LANGS).map(([k, v]) => [v.toLowerCase(), k]));
const langFrom = (short, name) => BY_SHORT[String(short || "").toUpperCase().replace("BR_PT", "PT-BR")] || BY_NAME[String(name || "").toLowerCase()] || "und";

/** SubDL. Needs the SUBDL_KEY secret (free account at subdl.com); skipped without it. Files come zipped. */
async function subdl(key, type, id) {
  if (!key) return [];
  const [imdb, season, episode] = id.split(":");
  const q = new URLSearchParams({ api_key: key, imdb_id: imdb, type: type === "series" ? "tv" : "movie", subs_per_page: "30" });
  if (season) { q.set("season_number", season); q.set("episode_number", episode || "1"); }
  const d = await (await get("https://api.subdl.com/api/v1/subtitles?" + q, 6000)).json();
  return (d.subtitles || []).flatMap(s => {
    const m = /^\/subtitle\/(\d{1,12}-\d{1,12})\.zip$/.exec(s.url || "");
    return m ? [{ key: `sd-${m[1]}`, src: "SubDL", lang: langFrom(s.language, s.lang), hash: false, hi: !!s.hi, zip: sdUrl(m[1]),
      name: `${s.release_name || ""} ${s.name && s.name !== s.release_name ? s.name : ""}`.trim() }] : [];
  });
}

// Gestdown: Addic7ed's TV subtitles through a public API, no key. Found by the show's TVDB number, which TMDB gives.
const GD_LANG = { pob: "Portuguese (Brazilian)" };
async function gestdown(env, type, id, langs) {
  const [imdb, season, episode] = id.split(":");
  if (type !== "series" || !season || !episode || !env.TMDB_KEY) return [];
  let show = null;
  try { show = await cacheGet("gd:show:" + imdb); } catch { /* no cache */ }
  if (!show) {
    const tv = ((await tmdb(env, `/find/${imdb}`, { external_source: "imdb_id" }, null, 30 * 86400)).tv_results || [])[0];
    const tvdb = tv && (await tmdb(env, `/tv/${tv.id}/external_ids`, {}, null, 30 * 86400)).tvdb_id;
    show = tvdb ? (((await (await get(`${GD}/shows/external/tvdb/${tvdb}`, 5000)).json()).shows || [])[0] || {}).id || "none" : "none";
    try { await cachePut("gd:show:" + imdb, show, 30 * 86400); } catch { /* no cache */ }
  }
  if (show === "none") return [];
  const want = [...new Set([...langs, "eng"])].filter(l => SUB_LANGS[l]);
  const lists = await Promise.allSettled(want.map(async l => {
    const d = await (await get(`${GD}/subtitles/get/${show}/${season}/${episode}/${encodeURIComponent(GD_LANG[l] || SUB_LANGS[l])}`, 5000)).json();
    return (d.matchingSubtitles || []).filter(x => x.completed !== false && /^[A-Za-z0-9]{10,40}$/.test(x.subtitleId || "")).slice(0, 6).map(x => ({
      key: `gd-${x.subtitleId}`, src: "Addic7ed", lang: l, hash: false, hi: !!x.hearingImpaired, url: gdUrl(x.subtitleId),
      name: "addic7ed-" + [x.version, ...(x.qualities || [])].filter(Boolean).join("-").replace(/[\s._]+/g, "-").replace(/[^A-Za-z0-9-]/g, "") }));
  }));
  return lists.flatMap(r => (r.status === "fulfilled" ? r.value : []));
}

// ── reading files ────────────────────────────────────────────────────────────
const CP1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ";
/** Bytes to text: UTF-8 when the bytes are valid UTF-8, UTF-16 with its byte-order mark, otherwise Windows-1252. */
export function decodeText(b) {
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder("utf-16le").decode(b);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { /* not UTF-8 */ }
  let out = "";
  for (let i = 0; i < b.length; i += 4096) {
    let s = ""; for (let j = i; j < Math.min(b.length, i + 4096); j++) { const c = b[j]; s += c >= 0x80 && c < 0xA0 ? CP1252[c - 0x80] : String.fromCharCode(c); }
    out += s;
  }
  return out;
}

/** The first .srt or .vtt file inside a zip, as text. */
export async function unzipFirst(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error("not a zip");
  for (let p = v.getUint32(e + 16, true), n = v.getUint16(e + 10, true); n > 0 && p + 46 <= b.length; n--) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true);
    const at = v.getUint32(p + 42, true), name = String.fromCharCode(...b.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (!/\.(srt|vtt)$/i.test(name) || /__MACOSX/.test(name)) continue;
    if (size > 3e6 || (method !== 0 && method !== 8)) throw new Error("unusable zip entry");
    const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), data = b.subarray(start, start + size);
    if (method === 0) return decodeText(data);
    const out = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
    return decodeText(new Uint8Array(out));
  }
  throw new Error("no subtitle file in the zip");
}

// strem.io converts to UTF-8 itself; other sites send whatever the uploader saved, so the bytes are decoded here
const textOf = async (c, ms) => c.url ? (OS_FILE.test(c.url) ? (await get(c.url, ms)).text() : decodeText(new Uint8Array(await (await get(c.url, ms)).arrayBuffer())))
  : unzipFirst(await (await get(c.zip, ms)).arrayBuffer());
/** Hearing-impaired files describe sounds: [door slams], (laughs), ♪. */
const hearing = text => { const cues = (text.match(/-->/g) || []).length; return cues > 0 && (text.match(/^\s*(?:-\s*)?[[(♪]/gm) || []).length / cues > 0.06; };

// ── names ────────────────────────────────────────────────────────────────────
const words = s => new Set((s || "").toLowerCase().replace(/\.(mkv|mp4|avi|srt|sub|vtt)\b/g, " ").split(/[^a-z0-9]+/).filter(w => w.length > 2 && !/^(19|20)\d\d$/.test(w)));
const partial = c => /\bcd ?[1-4]\b|\bpart ?[12]\b/i.test(c.name.replace(/[._-]/g, " "));
const HD = /blu-?ray|bd-?rip|br-?rip|web-?(dl|rip)?\b|remux|2160p|1080p|720p|\b4k\b/i;
/** The video's frame rate from its file name: 25 for PAL and DVD copies, 24 (23.976) for Blu-ray and web, null when it doesn't say. */
export function fpsOf(name) {
  if (/\bpal\b|25 ?fps/i.test(name)) return 25;
  if (HD.test(name)) return 24;
  if (/\bdvd/i.test(name)) return 25;
  return null;
}
const FORMAT = /^(blu-?ray|bd-?rip|br-?rip|bd-?remux|remux|web-?dl|web-?rip|web|hdtv|pdtv|dsr|dvd-?rip|dvd-?scr|dvd[59r]?|hd-?rip|tv-?rip|vhs-?rip|uhd|hdr|imax|amzn|nf|dsnp|hmax|atvp|pal|ntsc|unrated|extended|remastered|criterion)$/i;
const RES = /^(\d{3,4}p|4k)$/i;
const PRETTY = { bluray: "BluRay", "blu-ray": "BluRay", webdl: "WEB-DL", "web-dl": "WEB-DL", hdtv: "HDTV", remux: "Remux", web: "WEB" };
const NOT_GROUP = /^(x26[45]|h26[45]|hevc|avc|xvid|divx|aac\d*|ac3|dts|ddp?\d*|srt|eng|fre|fra|french|vostfr|multi|sdh|hi|cd\d)$/i;
/** "corpse.bride.2005.fs.dvdrip.xvid-imbt" → "DVDRip imbt": only the parts that say which copy, never the title. */
export function releaseOf(name, common = new Set()) {
  const first = (name || "").split(/\s+/)[0].replace(/\.(srt|vtt|sub|mkv|mp4|avi)$/i, "");
  const out = [], add = t => { if (t && !out.some(o => o.toLowerCase() === t.toLowerCase())) out.push(t); };
  for (const t of first.split(/[._\s[\]()]+/).flatMap(x => (FORMAT.test(x) ? [x] : x.split("-")))) {
    if (FORMAT.test(t)) add(PRETTY[t.toLowerCase()] || (/rip$/i.test(t) ? t.slice(0, -3).replace(/-/g, "").toUpperCase() + "Rip" : t.toUpperCase()));
    else if (RES.test(t)) add(t.toLowerCase());
  }
  const g = /-([A-Za-z0-9]{2,12})$/.exec(first);
  if (g && !NOT_GROUP.test(g[1]) && !FORMAT.test(g[1]) && !common.has(g[1].toLowerCase())) add(g[1]);
  return out.slice(0, 4).join(" ").slice(0, 28);
}

// ── working out the timings (the slow part; cached per title) ─────────────────

/** Do two files already share a timeline? Cheap check before the full comparison. */
function same(A, B) {
  let hit = 0, n = 0; const step = Math.max(1, A.length >> 6);
  for (let i = 0, j = 0; i < A.length; i += step) { while (j < B.length - 1 && B[j] < A[i] - 0.3) j++; n++; if (Math.abs(B[j] - A[i]) <= 0.3) hit++; }
  return hit / n > 0.85;
}
const ID = () => ({ speed: 1, parts: [[0, 0]] });
const round = m => m && { speed: +m.speed.toFixed(6), parts: m.parts.map(([a, o]) => [+a.toFixed(2), +o.toFixed(2)]) };

/**
 * Groups every downloaded file, in any language, by timing: each group is one known copy of the film.
 * files: [{ key, at, hi }]; own: keys of files in the user's languages.
 * Returns plain data (cached as JSON): timings with their files and speed relative to the first, how each timing's
 * timeline maps from the first's (rel), three sample times for comparing timings (probe), and for each own file
 * how it maps onto each timing (fit).
 */
export function analyse(files, own) {
  let work = 0;
  const cmp = (a, b) => { work++; return align(a, b); };
  const timings = [], tried = new Map();   // file key → Map(timing index → how the file maps onto that timing)
  // references first, so the copies of the film are known before the viewer's own files are placed among them;
  // references stop when the work budget runs out, the viewer's files are always placed
  const order = [...files.filter(f => !own.has(f.key)), ...files.filter(f => own.has(f.key))];
  for (const f of order) {
    if (!own.has(f.key) && work >= WORK) continue;
    const seen = new Map(); tried.set(f.key, seen);
    let home = null;
    for (const [i, t] of timings.entries()) {
      if (same(f.at, t.ref.at)) { seen.set(i, ID()); home = t; break; }
      const m = cmp(f.at, t.ref.at); seen.set(i, m);
      if (m && m.speed === 1 && m.parts.length === 1 && Math.abs(m.parts[0][1]) < 0.7) { home = t; break; }
    }
    if (home) home.files.push(f.key);
    else if (timings.length < MAX_GROUPS) {
      // back: how this copy's timeline maps onto the first copy's (from the comparison just made)
      const first = timings.length ? seen.get(0) : ID();
      timings.push({ ref: f, files: [f.key], rate: first ? first.speed : 1, back: first || null });
      seen.set(timings.length - 1, ID());
    }
  }
  const T0 = timings[0] && timings[0].ref.at;
  const fit = {}, hi = {};
  for (const f of order) if (own.has(f.key)) {
    const seen = tried.get(f.key) || new Map();
    hi[f.key] = !!f.hi;
    fit[f.key] = timings.map((t, i) => {
      const m = seen.has(i) ? seen.get(i) : cmp(f.at, t.ref.at);
      return m ? { m: round(m), score: +(m.score ?? 1).toFixed(3) } : null;
    });
  }
  SUB_STATS.work = work;
  return {
    timings: timings.map(t => ({ files: t.files, rate: +t.rate.toFixed(6) })),
    back: timings.map(t => round(t.back)),
    probe: T0 ? [0.05, 0.5, 0.95].map(k => T0[Math.floor(T0.length * k)]) : [],
    fit, hi,
  };
}

/** The other way round: a time in the first copy → the same moment in this copy. */
const invert = m => y => { let k = 0; for (let i = 1; i < m.parts.length; i++) if (m.parts[i][0] * m.speed + m.parts[i][1] <= y) k = i; return (y - m.parts[k][1]) / m.speed; };

/** Would two timings put the same speech within a second of each other, from start to end? */
function close(A, a, b) {
  if (a === b) return true;
  const ra = A.back[a], rb = A.back[b];
  if (!ra || !rb) return false;
  const x = invert(ra), y = invert(rb);
  return A.probe.every(p => Math.abs(x(p) - y(p)) < 1);
}

// ── retime links ─────────────────────────────────────────────────────────────
const pack = m => [m.speed.toFixed(6), ...m.parts.flatMap(([a, o]) => [a.toFixed(2), o.toFixed(2)])].join("~");
export function unpack(s) {
  const n = String(s).split("~").map(Number);
  if (n.length < 3 || n.length > 121 || n.length % 2 === 0 || n.some(x => !Number.isFinite(x)) || n[0] < 0.8 || n[0] > 1.25) return null;
  const parts = []; for (let i = 1; i < n.length; i += 2) parts.push([n[i], n[i + 1]]);
  return { speed: n[0], parts };
}
const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };

// ── labels ───────────────────────────────────────────────────────────────────
const MINUS = "\u2212";
const secs = x => { const a = Math.abs(x); return a < 10 ? a.toFixed(1).replace(/\.0$/, "") : a.toFixed(0); };
/** What was done to the file, in a few words: "unchanged", "shifted −0.4 s", "made for 25 fps, slowed 4%", "2 cuts". */
export function change(m) {
  const out = [], s = m.speed;
  if (Math.abs(s - PAL) < 0.002) out.push("made for 25 fps, slowed 4%");
  else if (Math.abs(s - 1 / PAL) < 0.002) out.push("made for 24 fps, sped up 4%");
  else if (Math.abs(s - 1) > 0.0005) out.push(`${s > 1 ? "slowed" : "sped up"} ${(Math.abs(s - 1) * 100).toFixed(Math.abs(s - 1) < 0.01 ? 1 : 0)}%`);
  const offs = m.parts.map(p => p[1]);
  if (m.parts.length === 1 && Math.abs(offs[0]) >= 0.1) out.push(`shifted ${offs[0] < 0 ? MINUS : "+"}${secs(offs[0])} s`);
  if (m.parts.length > 1) out.push(`${m.parts.length - 1} cut${m.parts.length > 2 ? "s" : ""}`);
  return out.length ? out.join(", ") : "unchanged";
}

/** "FR · 1 · Best match · BluRay 1080p · 24 fps · shifted −0.4 s · OpenSubtitles", kept near 60 characters for TV. */
export function label({ lang, n, verdict, release, fps, did, flags = [], src }) {
  // "made for 25 fps, slowed 4%" already says the speed, so the fps part is left out then
  const head = [SHORT[lang] || lang.toUpperCase(), String(n), verdict], tail = [...(/fps/.test(did) ? [] : [fps]), did, ...flags, src];
  let rel = release || "";
  const make = () => [...head, ...(rel ? [rel] : []), ...tail].join(" · ");
  while (make().length > 90 && rel) rel = rel.split(" ").slice(0, -1).join(" ");
  return make();
}

// ── the handler ──────────────────────────────────────────────────────────────

/** Everything Stremio needs for one title: [{ id, url, lang, label }], best guess first in each language. */
export async function subtitlesFor(env, ctx, origin, subs, type, id, extra) {
  const { langs, per } = subs;
  const q = new URLSearchParams(extra || "");
  const vname = q.get("filename") || "", video = { fps: fpsOf(vname), words: words(vname) };
  const got = await Promise.allSettled([openSubtitles(type, id, extra), subdl(keyFor(env, subs, "subdl"), type, id), gestdown(env, type, id, langs)]);
  const cands = got.flatMap(g => (g.status === "fulfilled" ? g.value : []));
  const seenKeys = new Set(), all = cands.filter(c => !seenKeys.has(c.key) && seenKeys.add(c.key));
  if (!all.some(c => langs.includes(c.lang))) return [];

  // words every file shares are the title; the rest say which copy a file was made for
  const tally = new Map(); for (const c of all) for (const w of words(c.name)) tally.set(w, (tally.get(w) || 0) + 1);
  const common = new Set([...tally].filter(([, n]) => n > all.length * 0.6).map(([w]) => w));
  for (const w of words(vname)) if ((tally.get(w) || 0) > all.length * 0.6) common.add(w);
  for (const c of all) { c.like = 0; for (const w of words(c.name)) if (video.words.has(w) && !common.has(w)) c.like++; }
  const order = (a, b) => (b.hash - a.hash) || (partial(a) - partial(b)) || (b.like - a.like);
  const own = langs.flatMap(l => all.filter(c => c.lang === l).sort(order).slice(0, OWN_FILES));
  const ownKeys = new Set(own.map(c => c.key));
  // references: every other file, English first (it has the widest choice of releases), one per release name, so the
  // sample covers as many copies of the film as possible. Chosen without looking at the video, so viewers share the work.
  const pool = all.filter(c => !ownKeys.has(c.key) && !partial(c)).sort((a, b) => ((a.lang !== "eng") - (b.lang !== "eng")) || a.key.localeCompare(b.key));
  const refs = [], names = new Set();
  for (const c of pool) {
    const k = [...words(c.name)].filter(w => !common.has(w)).sort().join();
    if (!names.has(k) && refs.length < MAX_REFS) { names.add(k); refs.push(c); }
  }
  while (refs.length && !room(own.length + refs.length + 3)) refs.pop();     // stay inside the 50-subrequest limit
  const chosen = [...refs, ...own];
  const ck = `subs:a3:${type}:${id}:${fnv(chosen.map(c => c.key).sort().join() + "|" + [...ownKeys].sort().join())}`;

  let A = null, interim = false;
  try { A = await cacheGet(ck); } catch { /* no cache (tests) */ }
  if (!A) A = await firstLook();
  if (!A) {   // the first look is slow: send the plain list now, and keep working so the next opening has it checked
    interim = true;
    A = { timings: [], back: [], probe: [], fit: {}, hi: {} };
  }
  const out = choose(A, Object.fromEntries(all.map(c => [c.key, c])), video, langs, per, origin, own, common, interim);
  if (interim) out.interim = true;
  return out;

  async function firstLook() {
    const work = check();
    const late = new Promise(r => setTimeout(() => r(null), FIRST));
    const A1 = await Promise.race([work, late]);
    if (!A1) try { ctx.waitUntil(work.catch(() => null)); } catch { /* tests */ }
    return A1;
  }
  async function check() {
    let A;
    const load = async c => {
      try {
        const text = await textOf(c, ownKeys.has(c.key) ? 6000 : WAIT), at = starts(text);
        return at.length >= 40 ? { key: c.key, at, hi: c.hi || hearing(text) || /\b(sdh|hi|cc)\b/i.test(c.name.replace(/[._-]/g, " ")) } : null;
      } catch { return null; }
    };
    const files = (await Promise.all(chosen.map(load))).filter(Boolean);
    const t0 = performance.now();
    A = analyse(files, ownKeys);
    SUB_STATS.analyse = performance.now() - t0; SUB_STATS.files = files.length; SUB_STATS.timings = A.timings.length;   // for test/subslive.mjs (Workers freeze the clock)
    // keep it for later viewers only if every file in the viewer's languages arrived; a slow site must not leave a
    // half-finished result (shown as "Not checked") in place for a month
    const gotOwn = files.filter(f => ownKeys.has(f.key)).length;
    if (gotOwn === ownKeys.size && files.length >= chosen.length - 2) {
      try { await cachePut(ck, A, 30 * 86400, ctx); } catch { /* no cache (tests) */ }
    }
    return A;
  }
}

/** The cheap part, done for every request: rank the timings for this video and write the entries. */
export function choose(A, byKey, video, langs, per, origin, own, common, interim = false) {
  const T = A.timings.map((t, i) => ({ ...t, i, cs: t.files.map(k => byKey[k]).filter(Boolean) }));
  const flat = T.flatMap(t => t.cs);
  const slow = Math.min(...T.map(t => t.rate));
  // rate > 1 means "must be slowed down to match the first", so the smallest rate is the slowest copy: film speed
  const mixed = T.some(t => t.rate / slow > 1.03);
  const named25 = flat.filter(c => /\bpal\b|25 ?fps/i.test(c.name)).length > flat.length / 2;
  const known = mixed || named25 || flat.some(c => HD.test(c.name));       // otherwise the speed is only a guess
  for (const t of T) {
    t.pal = mixed ? t.rate / slow > 1.03 : named25;
    t.hash = t.cs.some(c => c.hash);
    t.rank = t.cs.length + 4 * Math.max(0, ...t.cs.map(c => c.like)) + (t.hash ? 100 : 0)
      + (video.fps ? (t.pal === (video.fps === 25) ? 30 : 0) : (t.pal ? 0 : 20))
      + (video.fps === 24 && t.cs.some(c => HD.test(c.name)) ? 3 : 0);
  }
  const top = T.sort((a, b) => b.rank - a.rank).slice(0, MAX_TIMINGS);
  const fpsName = pal => (!known ? "speed unknown" : pal ? "25 fps" : "24 fps");
  const out = [];
  for (const lang of langs) {
    const mine = Object.keys(A.fit).map(k => byKey[k]).filter(c => c && c.lang === lang);
    const rows = [];
    for (const t of top) {
      let best = null;
      for (const c of mine) {
        const f = A.fit[c.key][t.i];
        if (!f) continue;
        const v = f.score + c.like * 0.05 - (f.m.parts.length - 1) * 0.02 + (c.hash && t.files.includes(c.key) ? 1 : 0) - (partial(c) ? 0.5 : 0);
        if (!best || v > best.v) best = { c, m: f.m, v };
      }
      if (best && !rows.some(r => r.t.pal === t.pal && close(A, r.t.i, t.i))) rows.push({ ...best, t });
    }
    const base = rows[0], used = new Set(), mineOut = [];
    const add = (c, m, verdict, pal, fpsText = fpsName(pal)) => {
      const key = `${c.key}/${pack(m)}`;
      if (used.has(key) || mineOut.length >= per) return;
      used.add(key);
      const flags = [...(A.hi[c.key] ? ["SDH"] : []), ...(partial(c) ? ["part"] : [])];
      mineOut.push({ id: `myc.${lang}.${c.key}.${fnv(pack(m))}`, lang, url: `${origin}/s/${c.key}/${pack(m)}.srt`,
        label: label({ lang, n: mineOut.length + 1, verdict, release: releaseOf(c.name, common), fps: fpsText, did: change(m), flags, src: c.src }) });
    };
    const scaled = (m, k) => ({ speed: m.speed * k, parts: m.parts.map(([a, o]) => [a, o * k]) });
    // Only 25 fps files exist but the video isn't marked as 25 fps: the slowed version is the likely fit, so it goes first.
    if (base && base.t.pal && video.fps !== 25 && rows.every(r => r.t.pal)) add(base.c, scaled(base.m, PAL), "Best guess", false, "for 24 fps");
    for (const r of rows) {
      let verdict = r.t.hash && r.c.hash ? "Hash match" : "Best match";
      if (r !== base) {
        const ra = A.back[base.t.i], rb = A.back[r.t.i], p = A.probe[0];
        const d = ra && rb && p != null ? invert(rb)(p) - invert(ra)(p) : null;
        verdict = r.t.pal !== base.t.pal ? "Other speed" : d == null ? "Other copy" : Math.abs(d) < 1 ? "Other cut"
          : `Starts ${secs(d)} s ${d > 0 ? "later" : "earlier"}`;
      }
      add(r.c, r.m, verdict, r.t.pal);
    }
    // Every file found runs at one speed: offer the other too, since the feed may simply not have it.
    if (base && !rows.some(r => r.t.pal !== base.t.pal)) {
      if (base.t.pal || !known) add(base.c, scaled(base.m, PAL), "Other speed", false, "for 24 fps");
      if (!base.t.pal || !known) add(base.c, scaled(base.m, 1 / PAL), "Other speed", true, "for 25 fps");
    }
    if (!base) for (const c of own.filter(x => x.lang === lang)) add(c, ID(), interim ? "Still checking" : "Not checked", false, interim ? "reopen the menu in a minute" : "nothing to compare with");
    out.push(...mineOut);
  }
  return out;
}

const ID_RE = /^tt\d{1,10}(?::\d{1,4}){0,2}$/;
/** GET /{token}/subtitles/{type}/{id}[/{extra}].json */
export async function subtitlesRoute(env, ctx, origin, settings, type, id, extra) {
  if ((type !== "movie" && type !== "series") || !ID_RE.test(id)) return json({ subtitles: [], error: "unknown title" }, 404);
  const subs = cleanSubs(settings.subs, settings.subs);
  if (!subs.on) return json({ subtitles: [] }, 200, { "cache-control": "max-age=300" });
  try {
    const subtitles = await subtitlesFor(env, ctx, origin, subs, type, id, extra);
    const age = subtitles.interim ? 30 : subtitles.length ? 600 : 120;   // a half-done list must not stick in the player
    return json({ subtitles }, 200, { "cache-control": `max-age=${age}` });
  } catch (e) {
    console.error("subtitles", e && e.stack || e);
    return json({ subtitles: [] }, 200, { "cache-control": "no-store" });
  }
}

const RETIME = /^\/s\/(?:(subs\d{0,2})-(\d{1,12})|sd-(\d{1,12}-\d{1,12})|gd-([A-Za-z0-9]{10,40}))\/([-\d.~]{5,2000})\.srt$/;
/** GET /s/{file}/{timing}.srt: the file rewritten with new times. Holds no user data, so no token. */
export async function retimeRoute(req, url, ctx) {
  const m = RETIME.exec(url.pathname);
  if (!m) return new Response("No such subtitle link.", { status: 404, headers: CORS });
  const map = unpack(m[5]);
  if (!map) return new Response("The timing in this link is not valid.", { status: 400, headers: CORS });
  const cacheKey = url.origin + url.pathname;
  try { spend(); const hit = await caches.default.match(cacheKey); if (hit) return hit; } catch { /* no cache */ }
  let text;
  const src = m[1] ? { url: osUrl(m[1], m[2]) } : m[3] ? { zip: sdUrl(m[3]) } : { url: gdUrl(m[4]) };
  try { text = await textOf(src, 12000); }
  catch { return new Response("The subtitle site did not answer. Try again in a minute.", { status: 502, headers: CORS }); }
  const res = new Response(retime(text, map), { headers: { ...CORS, "content-type": "application/x-subrip; charset=utf-8", "cache-control": "public, max-age=604800" } });
  try { if (room(1)) { spend(); ctx.waitUntil(caches.default.put(cacheKey, res.clone())); } } catch { /* no cache */ }
  return res;
}
