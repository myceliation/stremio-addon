// Offline checks for synced subtitles, with made-up dialogue, so no subtitle files are stored here.
// Run from worker/: node test/subs.mjs
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { align, mapper, retime, starts, PAL } from "../src/subsync.js";
import { unpack, change, label, releaseOf, fpsOf, cleanSubs, maskSubs, unzipFirst, decodeText, analyse, choose, subtitlesRoute, retimeRoute } from "../src/subtitles.js";

let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const film = []; for (let t = 60; t < 5400; t += 1.2 + rnd() ** 3 * 22) film.push(t);
// a "translation": 15% of lines missing, some extra, starts off by up to 0.25 s
const translate = a => a.filter(() => rnd() > 0.15).flatMap(t => [t + (rnd() - 0.5) * 0.5, ...(rnd() > 0.85 ? [t + 1.1] : [])]).sort((x, y) => x - y);
const other = translate(film);
const worst = (T, undo, name) => {
  const m = align(T, film); assert(m, name + ": no match"); const at = mapper(m);
  const e = T.map(t => Math.abs(at(t) - undo(t))).sort((a, b) => a - b), p = e[Math.floor(e.length * 0.97)];
  assert(p < 0.5, `${name}: off by ${p}`); console.log("ok", name, `97% of lines within ${p.toFixed(2)} s`);
};
worst(other.map(t => t + 33), t => t - 33, "33 s late");
worst(other.map(t => t / PAL), t => t * PAL, "25 fps file on a 24 fps copy");
worst(other.map(t => t * PAL), t => t / PAL, "24 fps file on a 25 fps copy");
worst(other.map(t => (t > 2500 ? t + 15 : t)), t => (t > 2515 ? t - 15 : t), "extra 15 s scene halfway");
const stranger = []; for (let t = 30; t < 5400; t += 1.2 + rnd() ** 3 * 22) stranger.push(t);
assert.equal(align(stranger, film), null); console.log("ok different film is refused");

const srt = "\uFEFF1\r\n00:00:01,000 --> 00:00:02,000\r\nÉté\r\n<i>deux</i>\r\n\r\n2\r\n00:00:03,500 --> 00:00:04,000\r\n1984\r\n\r\n3\r\n00:00:09,000 --> 00:00:10,000\r\nSupport us: www.opensubtitles.org\r\n";
assert.deepEqual(starts(srt), [1, 3.5, 9]);
assert.equal(retime(srt, { speed: 1, parts: [[0, 2]] }), "1\n00:00:03,000 --> 00:00:04,000\nÉté\n<i>deux</i>\n\n2\n00:00:05,500 --> 00:00:06,000\n1984\n");
assert.equal(unpack("9~0~0"), null); assert.equal(unpack("1~0"), null); assert.equal(unpack("1~x~0"), null); assert(unpack("1.042708~0.00~-1.42"));
console.log("ok rewriting and link checks");

// ── labels ──
assert.equal(change({ speed: 1, parts: [[0, 0]] }), "unchanged");
assert.equal(change({ speed: 1, parts: [[0, -0.42]] }), "shifted \u22120.4 s");
assert.equal(change({ speed: 1, parts: [[0, 33]] }), "shifted +33 s");
assert.equal(change({ speed: PAL, parts: [[0, 0]] }), "made for 25 fps, slowed 4%");
assert.equal(change({ speed: 1 / PAL, parts: [[0, 1]] }), "made for 24 fps, sped up 4%, shifted +1 s");
assert.equal(change({ speed: 1, parts: [[0, 0], [2500, 15], [4000, 20]] }), "2 cuts");
const common = new Set(["corpse", "bride"]);
assert.equal(releaseOf("corpse.bride.2005.fs.dvdrip.xvid-imbt", common), "DVDRip imbt");
assert.equal(releaseOf("Corpse.Bride.2005.1080p.BluRay.x264-SiNNERS", common), "1080p BluRay SiNNERS");
const l = label({ lang: "fra", n: 2, verdict: "Starts 33 s later", release: "DVDRip iMBT", fps: "25 fps", did: "made for 25 fps, slowed 4%", src: "OpenSubtitles" });
assert.equal(l, "FR · 2 · Starts 33 s later · DVDRip iMBT · made for 25 fps, slowed 4% · OpenSubtitles");
assert(label({ lang: "fra", n: 1, verdict: "Best match", release: "A Very Long Release Name Here", fps: "24 fps", did: "made for 25 fps, slowed 4%", flags: ["SDH"], src: "OpenSubtitles" }).length <= 90);
assert.equal(fpsOf("Movie.2005.1080p.WEB-DL.mkv"), 24); assert.equal(fpsOf("Movie.PAL.DVD9"), 25); assert.equal(fpsOf("movie.mkv"), null);
console.log("ok labels:", l);

// ── settings and keys ──
assert.deepEqual(cleanSubs({ on: true, langs: ["fra", "xxx", "fra", "eng", "spa", "deu"], per: 99 }), { on: true, langs: ["fra", "eng", "spa"], per: 8, keys: {} });
assert.equal(cleanSubs({ on: true, langs: [] }).on, false, "on with no language stays off");
assert.equal(cleanSubs(undefined).on, false);
const saved = cleanSubs({ on: true, langs: ["fra"], keys: { subdl: "abcdefgh1234", wyzie: "bad key!" } });
assert.deepEqual(saved.keys, { subdl: "abcdefgh1234" });
const shown = maskSubs(saved); assert(!JSON.stringify(shown).includes("abcdefgh"), "key leaks to the page"); assert(shown.keys.subdl.endsWith("1234"));
assert.deepEqual(cleanSubs({ ...shown }, saved).keys, { subdl: "abcdefgh1234" }, "masked value keeps the saved key");
assert.deepEqual(cleanSubs({ ...shown, keys: { subdl: "" } }, saved).keys, {}, "empty removes it");
console.log("ok settings and keys");

// ── zip and text encodings ──
const zipOf = (name, bytes) => {
  const data = deflateRawSync(bytes), n = Buffer.from(name), lh = Buffer.alloc(30), ch = Buffer.alloc(46), e = Buffer.alloc(22);
  lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(bytes.length, 22); lh.writeUInt16LE(n.length, 26);
  ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(bytes.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(0, 42);
  const cdAt = 30 + n.length + data.length;
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 8); e.writeUInt16LE(1, 10); e.writeUInt32LE(46 + n.length, 12); e.writeUInt32LE(cdAt, 16);
  return new Uint8Array(Buffer.concat([lh, n, data, ch, n, e]));
};
assert.equal(await unzipFirst(zipOf("film.fr.srt", Buffer.from(srt, "utf8"))), srt.slice(1));
assert.equal(await unzipFirst(zipOf("film.fr.srt", Buffer.from([0x45, 0x74, 0xE9, 0x20, 0x80]))), "Eté €", "Windows-1252 file");
assert.equal(decodeText(new Uint8Array(Buffer.from("Été", "utf8"))), "Été");
console.log("ok zip and encodings");

// ── choosing: a lone 25 fps French file against English 24 fps references ──
const fr25 = translate(film).map(t => t / PAL), en = [translate(film), translate(film), translate(film).map(t => t + 0.1)];
const files = [...en.map((at, i) => ({ key: `subs5-${i + 1}`, at })), { key: "subs5-9", at: fr25 }];
const t0 = performance.now(), A = analyse(files, new Set(["subs5-9"])), ms = performance.now() - t0;
const byKey = {
  "subs5-1": { key: "subs5-1", lang: "eng", name: "Film.2001.1080p.BluRay.x264-GRP", like: 0, src: "OpenSubtitles" },
  "subs5-2": { key: "subs5-2", lang: "eng", name: "Film.2001.WEB-DL.NTb", like: 0, src: "OpenSubtitles" },
  "subs5-3": { key: "subs5-3", lang: "eng", name: "Film.2001.720p.BRRip", like: 0, src: "OpenSubtitles" },
  "subs5-9": { key: "subs5-9", lang: "fra", name: "Film.2001.FRENCH.DVDRip.XviD-iMBT", like: 0, src: "OpenSubtitles" },
};
const out = choose(A, byKey, { fps: 24, words: new Set() }, ["fra"], 4, "https://x", [byKey["subs5-9"]], new Set(["film"]));
assert(out.length >= 1 && out.length <= 4, "entries per language respected");
assert.match(out[0].label, /^FR · 1 · Best (match|guess) · .*made for 25 fps, slowed 4%/, out[0].label);
assert.match(out[0].url, /^https:\/\/x\/s\/subs5-9\/1\.042\d+~/);
assert.equal(new Set(out.map(o => o.id)).size, out.length, "ids are unique");
console.log("ok lone 25 fps file is slowed first:", out[0].label, `(analysis ${ms.toFixed(1)} ms)`);

// ── bad input never gives a 500 ──
const ctx = { waitUntil() {} };
assert.equal((await subtitlesRoute({}, ctx, "https://x", { subs: { on: true, langs: ["fra"] } }, "movie", "nonsense", "")).status, 404);
assert.equal((await subtitlesRoute({}, ctx, "https://x", { subs: { on: true, langs: ["fra"] } }, "cat", "tt0121164", "")).status, 404);
const off = await subtitlesRoute({}, ctx, "https://x", { subs: { on: true, langs: ["zzz"] } }, "movie", "tt0121164", "");
assert.equal(off.status, 200); assert.deepEqual((await off.json()).subtitles, [], "unknown language: empty list");
const r = p => retimeRoute(new Request("https://x" + p), new URL("https://x" + p), ctx);
assert.equal((await r("/s/subs5-123/9~0~0.srt")).status, 400);
assert.equal((await r("/s/subs5-123/1~zz.srt")).status, 404);
assert.equal((await r("/s/evil.com-1/1~0~0.srt")).status, 404);
console.log("ok bad input: 400 and 404, never 500");
console.log("\nAll subtitle checks passed.");
