// Made for Guy. Automatic updates, with a made-up database and a made-up Stremio: no real account is used. Run: node test/autoupdate.mjs
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import worker from "../src/index.js";
import { BUILD } from "../src/build.js";
import * as S from "../src/store.js";

const sql = new DatabaseSync(":memory:");
for (const f of readdirSync("migrations").sort()) sql.exec(readFileSync("migrations/" + f, "utf8"));
const st = (q, a = []) => ({ bind: (...b) => st(q, b), first: async () => sql.prepare(q).get(...a) || null,
  all: async () => ({ results: sql.prepare(q).all(...a) }), run: async () => sql.prepare(q).run(...a) });
const DB = { prepare: q => st(q), batch: async xs => { const o = []; for (const x of xs) o.push(await (x.__raw || x).all()); return o; } };
const env = { DB, SECRET: "test-secret-test-secret-test-secret", HISTORY_KEY: "test-secret-test-secret-test-secret", TMDB_KEY: "x" };

const site = "https://example.test", accounts = {}; let sets = 0;
globalThis.fetch = async (url, o) => {
  const b = JSON.parse(o.body);
  if (!String(url).startsWith("https://api.strem.io/")) throw new Error("unexpected request " + url);
  const acc = accounts[b.authKey];
  if (!acc) return Response.json({ error: { message: "Session does not exist" } });
  if (/addonCollectionGet$/.test(url)) return Response.json({ result: { addons: structuredClone(acc.addons) } });
  if (/addonCollectionSet$/.test(url)) { acc.addons = b.addons; sets++; return Response.json({ result: { success: true } }); }
  return Response.json({ result: { _id: "u" } });
};
const other = n => ({ transportUrl: `https://${n}.test/manifest.json`, manifest: { id: "org." + n, name: n, version: "1.0.0" } });
const old = t => ({ transportUrl: `${site}/${t}/manifest.json`, manifest: { id: "community.myceliation.mycelium", name: "Mycelium", version: "0.12.0" } });
async function person(name, settings, addons) {
  const u = await S.createUser(env); Object.assign(u.settings, settings);
  await S.saveSettings(env, u);
  sql.prepare("UPDATE users SET auth_enc=? WHERE uid=?").run(await S.seal(env, name), u.uid);
  if (addons) accounts[name] = { addons: addons(u.token) };
  return u;
}
let clock = Date.now();
const tick = async () => { const w = []; await worker.scheduled({ cron: "*/10 6,18 * * *", scheduledTime: clock }, env, { waitUntil: p => w.push(p) }); await Promise.all(w); };
const settings = u => JSON.parse(sql.prepare("SELECT settings FROM users WHERE uid=?").get(u.uid).settings);
const mainOf = n => accounts[n].addons.find(a => a.manifest.id === "community.myceliation.mycelium");

// no "origin" is saved for any of them: that was the bug
const a = await person("keyA", { autoBuild: "old" }, t => [other("cinemeta"), old(t), other("torrents")]);
await tick();
assert.notEqual(mainOf("keyA").manifest.version, "0.12.0"); assert.equal(settings(a).autoBuild, BUILD);
assert(accounts.keyA.addons.length > 10); assert(accounts.keyA.addons.every(x => /^https:\/\/(example|cinemeta|torrents)\.test\//.test(x.transportUrl)));
assert.equal(accounts.keyA.addons[0].manifest.name, "cinemeta"); assert.equal(accounts.keyA.addons.at(-1).manifest.name, "torrents");
assert(!accounts.keyA.addons.some(x => x.transportUrl.includes("/subs/")));
console.log("ok updated in place, other add-ons kept in order:", accounts.keyA.addons.length, "add-ons");
let n = sets; await tick(); assert.equal(sets, n); console.log("ok nothing more to do for the same version");
// copies made before December 2026 had three Home rows nobody chose: an update takes them out, and leaves chosen ones
await person("keyR", { autoBuild: "old", microgenres: ["folk-horror", "cerebral-70s-scifi", "korean-thrillers"] }, t => [old(t)]);
await person("keyQ", { autoBuild: "old", microgenres: ["folk-horror"] }, t => [old(t)]); await tick();
const homeRows = k => mainOf(k).manifest.catalogs.filter(c => c.id.startsWith("mg.")).map(c => c.id);
assert.deepEqual(homeRows("keyR"), []); assert.deepEqual(homeRows("keyQ"), ["mg.folk-horror"]); console.log("ok the old default rows go, chosen rows stay");

await person("keyB", { autoBuild: "old" }, () => [other("cinemeta"), old("someothercopy")]);
await person("keyC", { autoBuild: "old" }, () => [other("cinemeta")]);
await person("keyD", { autoBuild: "old", autoUpdate: false }, t => [old(t)]);
await person("keyE", {}, t => [old(t)]);
n = sets; await tick(); await tick(); assert.equal(sets, n);
console.log("ok left alone: another copy, removed, opted out, never used the install button");

const f = await person("keyF", { autoBuild: "old" });
await tick(); assert.equal(settings(f).autoBuild, "old"); await tick(); await tick(); assert.equal(settings(f).autoBuild, BUILD);
console.log("ok an ended sign-in is tried three times, then rests until the next version");

const g = await person("keyG", { autoBuild: "changed", subs: { on: true, langs: ["fra"], per: 4 } }, t => [old(t)]);
await tick(); assert(accounts.keyG.addons.some(x => x.transportUrl === `${site}/${g.token}/subs/manifest.json`));
console.log("ok subtitles turned on: the separate add-on is added");
for (let i = 0; i < 9; i++) await person("many" + i, { autoBuild: "old" }, t => [old(t)]);
await tick(); await tick(); await tick(); await tick();
assert([...Array(9).keys()].every(i => mainOf("many" + i).manifest.version !== "0.12.0")); console.log("ok a queue is worked through");
const sh = await person("keyS", { autoBuild: "old" }, () => []); const code = await S.shortCode(env, sh);
assert.match(code, /^[a-z2-9]{10}$/); assert.equal((await S.userByToken(env, code)).uid, sh.uid); assert.equal(await S.shortCode(env, await S.userByToken(env, sh.token)), code);
accounts.keyS.addons = [other("cinemeta"), old(code)]; await tick(); await tick();
assert.equal(accounts.keyS.addons.filter(x => x.manifest.id === "community.myceliation.mycelium").length, 1); assert.notEqual(mainOf("keyS").manifest.version, "0.12.0");
console.log("ok a copy installed by its short link is updated too, without doubles");
// the install button: the connected account, or another one that stays unconnected
accounts.keySister = { addons: [other("cinemeta"), old("someothercopy")] };
const press = async body => (await worker.fetch(new Request(`${site}/${sh.token}/api/addon-order`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), env, { waitUntil: () => {} })).json();
assert.equal((await press({ where: "top", other: true })).needCode, true);
const inst = await press({ where: "top", other: true, keep: true, authKey: "keySister".padEnd(24, "x") }); assert.equal(inst.ok, false);
accounts["keySister".padEnd(24, "x")] = accounts.keySister;
const inst2 = await press({ where: "top", other: true, keep: true, authKey: "keySister".padEnd(24, "x") }); assert(inst2.ok && inst2.checked && !inst2.kept);
assert.equal(accounts.keySister.addons.filter(x => x.manifest.id === "community.myceliation.mycelium").length, 1);
assert.equal(await S.authKeyOf(env, await S.userByToken(env, sh.token)), "keyS"); assert.equal((await press({ where: "top" })).checked, true);
console.log("ok installing into another account replaces the old version there and leaves the connection alone");
console.log("\nAll update checks passed.");

// the usage total on the setup page
const get = async p => { const w = []; const r = await worker.fetch(new Request(site + p), env, { waitUntil: x => w.push(x) }); await Promise.all(w); return r; };
const seen = u => sql.prepare("SELECT seen FROM users WHERE uid=?").get(u.uid).seen, day = Math.floor(Date.now() / 864e5);
await get(`/${a.token}/manifest.json`); assert.equal(seen(a), null, "opening settings or a manifest is not use");
globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
await get(`/${a.token}/catalog/movie/list.library.json`); await get(`/${g.token}/library/movie/catalog/movie/list.library.json`);
assert.equal(seen(a), day); assert.equal(seen(g), day);
sql.prepare("UPDATE users SET seen=? WHERE uid=?").run(day - 7, f.uid);      // eight days ago counting today: not in the week
const w = []; await worker.scheduled({ cron: "47 */3 * * *", scheduledTime: clock }, env, { waitUntil: p => w.push(p) }); await Promise.all(w);
assert.deepEqual(await (await get("/api/usage")).json(), { week: 2, today: 2, since: day, days: 1 });
assert.match(await (await get("/usage.svg")).text(), /2 copies/); assert.match(await (await get("/configure")).text(), /id="usage"/); assert.match(await (await get("/history")).text(), /id="usage"/);
sql.prepare("UPDATE users SET seen=? WHERE uid=?").run(day - 1, g.uid); assert.equal((await (await get("/api/usage")).json()).today, 2, "a fresh count is kept for ten minutes");
sql.prepare("UPDATE site_stats SET v=json_set(v, '$.at', 0) WHERE k='usage'").run(); const again = await (await get("/api/usage")).json(); assert.equal(again.today, 1); assert.equal(again.week, 2); assert.equal(again.at, undefined);
console.log("ok usage: two copies counted, only the day kept");

// settings are stored small, and come back whole
const len = u => sql.prepare("SELECT LENGTH(settings) n FROM users WHERE uid=?").get(u.uid).n;
const h = await S.createUser(env); assert(len(h) < 2000);
const back = await S.userByToken(env, h.token); assert.deepEqual(back.settings, S.mergeSettings(h.settings)); assert(back.settings.providers.length > 100);
sql.prepare("UPDATE users SET settings=? WHERE uid=?").run(JSON.stringify(h.settings), h.uid); assert(len(h) > 70000);   // as stored before 0.14.4
const older = await S.userByToken(env, h.token); assert.deepEqual(older.settings, back.settings);
const post = s => worker.fetch(new Request(`${site}/${h.token}/api/settings`, { method: "POST", body: JSON.stringify(s) }), env, { waitUntil() {} });
await post(older.settings); console.log("   saved from the settings page:", len(h), "bytes");
older.settings.providers = older.settings.providers.slice(3); await S.saveSettings(env, older);
assert.equal((await S.userByToken(env, h.token)).settings.providers.length, back.settings.providers.length - 3);
console.log("ok settings stored small and read back the same; a changed service list is kept as it is");

// deleting a copy leaves nothing of it behind
sql.prepare("INSERT INTO jobs VALUES ('j1',?,'s','library','ready','{}',1)").run(h.uid);
sql.prepare("INSERT INTO job_rows (job, idx, kind, input) VALUES ('j1',0,'title','x')").run();
await S.deleteUser(env, h);
for (const t of ["users", "items", "lists", "ratings", "history", "jobs"]) assert.equal(sql.prepare(`SELECT COUNT(*) n FROM ${t} WHERE uid=?`).get(h.uid).n, 0, t);
assert.equal(sql.prepare("SELECT COUNT(*) n FROM job_rows").get().n, 0);
console.log("ok delete removes everything");

// the schedule: twice a day for a week after a release, then one day a week
{ const day1 = clock, quiet = await person("keyQ", { autoBuild: "old" }, t => [old(t)]), version = () => mainOf("keyQ").manifest.version;
  clock = day1 + 9 * 864e5; await tick(); assert.equal(version(), "0.12.0", "day 9: not looking");
  clock = day1 + 14 * 864e5 + 6e5; await tick(); assert.notEqual(version(), "0.12.0", "day 14: the weekly look"); clock = day1; }
console.log("ok checks daily for a week after a release, then weekly");

// users' favourites: totals only, at least five copies, and only copies that take part
{ const add = async (u, id) => sql.prepare("INSERT OR IGNORE INTO items VALUES (?,?,?,?,?)").run(u.uid, "loved", id, "movie", 1);
  for (const id of ["tt1", "tt2", "tt3"]) sql.prepare("INSERT INTO titles (id, type, name) VALUES (?,?,?)").run(id, "movie", "Film " + id);
  const us = []; for (let i = 0; i < 6; i++) us.push(await S.createUser(env));
  for (const u of us) await add(u, "tt1"); for (const u of us.slice(0, 4)) await add(u, "tt2"); for (const u of us.slice(1)) await add(u, "tt3");
  us[5].settings.countFavs = false; await S.saveSettings(env, us[5]);
  sql.prepare("DELETE FROM site_stats WHERE k='favourites'").run();
  const w = []; await worker.scheduled({ cron: "47 */3 * * *", scheduledTime: clock }, env, { waitUntil: p => w.push(p) }); await Promise.all(w);
  const r = await (await get(`/${us[0].token}/catalog/movie/favs.json`)).json();
  assert.deepEqual(r.metas.map(m => m.id), ["tt1"]); assert(!/uid|count/i.test(sql.prepare("SELECT v FROM site_stats WHERE k='favourites'").get().v)); }
console.log("ok favourites: five copies or more, opted-out copies left out, no one named");

// an old installed version: its dropdown names still open something, and it is offered the update
{ const { mgByName } = await import("../src/microgenres.js"), { OLD_NAMES } = await import("../src/oldnames.js");
  for (const k of Object.keys(OLD_NAMES)) { const [type, ...n] = k.split("|"); assert(mgByName(n.join("|"), type, "horror"), k); }
  const u = await S.createUser(env), names = async () => (await (await get(`/${u.token}/catalog/movie/tools.json`)).json()).metas.map(m => m.name);
  assert.equal((await names())[0], "Update Mycelium"); await get(`/${u.token}/manifest.json`); assert.notEqual((await names())[0], "Update Mycelium"); }
console.log("ok older installs: every dropdown name works, and the update tile shows until they update");
