// Made for Guy. Checks the genre rows against a running copy: node test/genres.mjs [address] [how many new rows to open]
import { MICROGENRES, MG_BY_ID, FAMILIES, FAMILY_GROUPS, familiesOf, mgByName, matchMicrogenres } from "../src/microgenres.js";
import { CURATED10 } from "../src/curated10.js";
import { mgPartCount, mgPartPath, wander } from "../src/manifest.js";
import { NEW_ROWS30 } from "../src/newrows30.js";
import { TROPE_ROWS } from "../src/tropes32.js";
import { NEW_ROWS33, BACK33 } from "../src/rows33.js";
import { MOVED } from "../src/moved.js";
import { THIN_CHANNELS } from "../src/otherchannels.js";
import { mergeSettings, FULL_SETUP } from "../src/store.js";
import { findService, PROVIDERS, slug } from "../src/providers.js";
const O = process.argv[2] || "http://127.0.0.1:8788", N = +(process.argv[3] || 90); let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log("FAIL", m); } };
const grouped = FAMILY_GROUPS.flatMap(x => x[1]);
for (const [f] of FAMILIES) ok(f === "channels" || grouped.includes(f), `family ${f} is in no add-on`);
const SHOWN = CURATED10.filter(r => !r.hidden);
for (const r of SHOWN) { const m = MG_BY_ID[r.id]; ok(m, "missing " + r.id); if (m) ok(mgByName(m.name, m.type, r.family) === m, `${r.id}: its name "${m.name}" opens another row`); ok(r.allof || r.name.length <= 34, "long name " + r.name); }
ok(!matchMicrogenres("movie", { imdb: "x", kw: new Set(), genres: new Set([18]), lang: "bn", year: 2000, countries: new Set(["IN"]) }).some(m => m.browse), "plain rows must not tag titles");
// installs from before 0.18.0: a list that has moved, and the three Home rows nobody asked for
for (const [k, id] of Object.entries(MOVED)) { const [t, f, ...n] = k.split("|"); ok(mgByName(n.join("|"), t, f) === MG_BY_ID[id] && MG_BY_ID[id], "moved: " + k); }
ok(FAMILIES.every(([f]) => !["bengal", "indialang", "hktw", "docsworld", "futures", "firsts", "versions", "news"].includes(f)), "a merged list is still shown");
ok(!mergeSettings({ microgenres: ["folk-horror", "cerebral-70s-scifi", "korean-thrillers"] }).microgenres.length, "the old default rows still show");
ok(mergeSettings({ microgenres: ["folk-horror"] }).microgenres.length === 1, "a row someone picked must stay");
// titles TMDB has no tags for: filed by their words, never only by country; a story that isn't factual is left alone
const say = (name, overview, networks, genres = [99]) => matchMicrogenres("series", { imdb: "tt0", kw: new Set(), genres: new Set(genres), lang: "en", year: 2002, countries: new Set(["US"]), name, overview, networks }).map(m => m.id);
ok(say("The Most Extreme", "Counts down ten animals.", ["Animal Planet"]).includes("animals-docs-series"), "an untagged animal show is unsorted");
ok(!say("The Serial Beast", "The hunt for a serial killer.", ["Netflix"]).includes("animals-docs-series"), "a crime show is filed under animals");
ok(!say("Animal Kingdom", "A crime family of wolves.", ["TNT"], [18]).includes("animals-docs-series"), "a drama is filed under animal docs");
ok(!MICROGENRES.some(m => /^(Starring|Directed by) (?!women)/.test(m.name)), "one person's films are in a dropdown again");
// services by the names older menus used
for (const n of [...PROVIDERS.map(p => p.name), "Criterion"]) ok(findService(FULL_SETUP.providers, n), `older menus' ${n} opens nothing on the full list`);
for (const p of PROVIDERS) ok(findService(FULL_SETUP.providers, null, slug(p.name)), `an older Home row for ${p.name} opens nothing`);
// Amnesia sits somewhere else each day, never first or last, and nothing else moves or goes missing
{
  const l = MICROGENRES.filter(m => m.type === "movie" && familiesOf(m).includes("scifi")), at = Array.from({ length: 30 }, (_, i) => wander(l, "2027-03-" + i)), spots = at.map(x => x.findIndex(m => m.wanders));
  ok(new Set(spots).size > 10 && spots.every(i => i > 0 && i < l.length - 1), "Amnesia stays put: " + spots.join(" "));
  ok(at.every(x => x.length === l.length && x.filter(m => !m.wanders).every((m, i) => m === l.filter(y => !y.wanders)[i])), "another genre moved with Amnesia");
  for (const t of ["movie", "series"]) for (const n of ["Amnesia", "Memory loss"]) ok((mgByName(n, t, "scifi") || {}).wanders, `${t} ${n} opens nothing`);
}
// 0.32.0: genres that were the same thing twice are one row now, under each list's own wording, and the old ids and names open it
for (const [drop, keep] of [["normal-anime", "anime-films"], ["normal-spy-films", "spies-all"], ["ps-lasvegas", "las-vegas"], ["normal-film-noir", "classic-noir"], ["pl-motels", "ht-motel"], ["dw-in", "in-docs"], ["hol-halloween", "halloween-night"], ["pt-india", "in-doordarshan"], ["st-shaw-brothers", "hk-shaw"]]) {
  ok(MG_BY_ID[drop] && MG_BY_ID[drop] === MG_BY_ID[keep], `${drop} doesn't open ${keep}`); ok(MICROGENRES.filter(x => x.id === drop).length === 0, drop + " is still a row of its own"); }
for (const [t, f, n, id] of [["movie", "docs", "From India", "in-docs"], ["movie", "india", "Indian documentaries", "in-docs"], ["movie", "places", "Motels", "ht-motel"], ["movie", "normal", "Anime", "anime-films"], ["movie", "normal", "Spy films", "spies-all"], ["movie", "holidays", "Halloween: all of it", "halloween-night"]])
  ok(mgByName(n, t, f) === MG_BY_ID[id], `${t} ${f} ${n} doesn't open ${id}`);
// shorter names since 0.31.1, and the long ones still open from an older install
for (const [f, old, now] of [["mood", "Feel: warm and cold at once", "Feel: warm and cold"], ["mood", "Feel: hollow and full at once", "Feel: hollow and full"], ["craft", "Plot: incertae sedis, fits nowhere", "Plot: incertae sedis"]])
  for (const t of ["movie", "series"]) { const m = mgByName(now, t, f); ok(m && m.name === now && m === mgByName(old, t, f), `${t} ${now}: the new or the old name doesn't open`); ok(!MICROGENRES.some(x => x.name === old), old + " is still listed"); }
// small channels share one row, and an older install's own name for one still opens it
const other = MG_BY_ID["other-channels-series"];
ok(other.name === "Other channels" && mgByName("Other channels", "series", "channels") === other && mgByName("Everything else", "series", "channels") === other, "Other channels doesn't open");
ok(BACK33.every(id => MICROGENRES.includes(MG_BY_ID[id]) && mgByName(MG_BY_ID[id].name, MG_BY_ID[id].type, "channels") === MG_BY_ID[id]), "a channel that filled up is not back in the list");
ok(THIN_CHANNELS.filter(id => !BACK33.includes(id)).every(id => MG_BY_ID[id] && !MICROGENRES.includes(MG_BY_ID[id]) && mgByName(MG_BY_ID[id].name, MG_BY_ID[id].type, "channels") === MG_BY_ID[id]), "a small channel is still listed, or its old name is lost");
const T = (await (await fetch(O + "/api/new", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json()).token;
const kb = {};
for (const t of ["movie", "series"]) for (let i = 1; i <= mgPartCount(t); i++) { const s = await (await fetch(`${O}/${T}/microgenres${i > 1 ? i : ""}/${t}/manifest.json`)).text(); kb[t + i] = s.length; ok(s.length < 17500, `add-on ${t} ${i} is ${s.length} bytes`); ok((JSON.parse(s).catalogs || []).length > 0, `add-on ${t} ${i} did not open: ${s.slice(0, 60)}`); }
// the streaming services are split over add-ons of their own when there are too many for one
const links = await (await fetch(`${O}/${T}/api/addons`)).json(); let services = 0;
for (const u of links.filter(u => /\/allservices/.test(u))) { const r = await fetch(u.replace(/^https?:\/\/[^/]+/, O)), s = await r.text(), c = (JSON.parse(s).catalogs || []).find(c => c.id === "svc"); ok(r.ok && s.length < 17500, `${u.split("/").slice(4).join("/")} is ${s.length} bytes`); if (c) services += c.extra[0].options.length; }
ok(services > 1200, `only ${services} services in the menus`); kb.services = services;
console.log("add-on sizes", JSON.stringify(kb));
for (const [f, t, n] of [["bengal", "movie", "Feluda"], ["indialang", "movie", "Tamil: 1970s and 80s"], ["hktw", "series", "TVB classics"], ["docsworld", "movie", "Docs from France"], ["versions", "movie", "Alternate cuts"], ["bengal", "movie", "All"]]) {
  const j = await (await fetch(`${O}/${T}/microgenres6/${t}/catalog/${t}/mgf.${f}/genre=${encodeURIComponent(n)}.json`)).json().catch(() => ({})); ok((j.metas || []).length > 3, `an older install's ${f} > ${n} opened empty`); }
for (const r of [...NEW_ROWS30, MG_BY_ID["memory-loss"], MG_BY_ID["memory-loss-series"]]) { const f = familiesOf(MG_BY_ID[r.id])[0];
  const j = await (await fetch(`${O}/${T}/${mgPartPath(r.type, f)}/${r.type}/catalog/${r.type}/mgf.${f}/microgenre=${encodeURIComponent(MG_BY_ID[r.id].name)}.json`)).json().catch(() => ({})); ok((j.metas || []).length >= Math.min(20, r.items.length), `${r.type} ${r.name}: ${(j.metas || []).length} of ${r.items.length}`); }
// genres by trope: each has its own name, sits in its dropdown, opens full from the database, and never lands on a title page by itself
{
  ok(TROPE_ROWS.length > 850, "trope genres are missing"); const seen = new Set();
  for (const r of TROPE_ROWS) { const m = MG_BY_ID[r.id], n = m && m.name; ok(m && m.stored && MICROGENRES.includes(m), "missing " + r.id); if (!m) continue;
    ok(mgByName(n, r.type, r.family) === m, `${r.id}: its name "${n}" opens another row`); ok(n.length <= 34, "long name " + n); ok(!seen.has(r.type + n), "twice: " + n); seen.add(r.type + n); }
  ok(!matchMicrogenres("movie", { imdb: "tt0111161", kw: new Set(), genres: new Set([18]), lang: "en", year: 1994, countries: new Set(["US"]) }).some(m => m.trope), "a trope row tags titles by itself");
  let few = 0; for (let i = 0; i < TROPE_ROWS.length; i += 24) await Promise.all(TROPE_ROWS.slice(i, i + 24).filter((r, k) => (i + k) % 3 === 0 || r.allof).map(async r => {
    const j = await (await fetch(`${O}/${T}/${mgPartPath(r.type, r.family)}/${r.type}/catalog/${r.type}/mgf.${r.family}/microgenre=${encodeURIComponent(MG_BY_ID[r.id].name)}.json`)).json().catch(() => ({}));
    if ((j.metas || []).length < 14) { few++; console.log("THIN", r.id, (j.metas || []).length); } }));
  ok(!few, few + " trope rows opened thin");
  const y = await (await fetch(`${O}/${T}/${mgPartPath("movie", "tropes")}/movie/catalog/movie/mgf.tropes/microgenre=All&year=1980s.json`)).json().catch(() => ({})); ok((y.metas || []).length > 20 && y.metas.every(m => /^198/.test(String(m.releaseInfo || "198"))), "a trope row ignores the year");
}
// channels with what they bought in too, anime, and animation by country (0.33.0)
{
  const open = async (id, fam, skip = 0) => { const m = MG_BY_ID[id], n = (m.as && m.as[fam]) || m.name; return ((await (await fetch(`${O}/${T}/${mgPartPath(m.type, fam)}/${m.type}/catalog/${m.type}/mgf.${fam}/microgenre=${encodeURIComponent(n)}${skip ? "&skip=" + skip : ""}.json`)).json().catch(() => ({}))).metas || []); };
  let few = 0; const L = NEW_ROWS33.filter((r, i) => i % 3 === 0);
  for (let i = 0; i < L.length; i += 8) await Promise.all(L.slice(i, i + 8).map(async r => { const k = (await open(r.id, r.family)).length; if (k < (/^a3-saga/.test(r.id) ? 6 : 12)) { few++; console.log("THIN", r.id, k); } }));
  ok(!few, few + " of the 0.33.0 genres opened thin");
  const all = []; for (let p = 0, l; p < 12 && (l = await open("ch-adult-swim", "channels", all.length)).length; p++) all.push(...l.map(x => x.id));
  for (const [i, n] of [["tt0182576", "Family Guy"], ["tt0213338", "Cowboy Bebop"], ["tt0149460", "Futurama"], ["tt2861424", "Rick and Morty"]]) ok(all.includes(i), "Adult Swim is missing " + n);
  const as = (await open("cf-adult-swim", "channels")).map(x => x.id), cn = (await open("cf-cartoon-network", "channels")).map(x => x.id); ok(as.length > 50 && cn.length > 50 && as.filter(x => cn.includes(x)).length < 15, "Adult Swim's and Cartoon Network's films are mixed");
  const tvb = (await open("ch-tvb", "channels")).map(x => x.name); ok(tvb.length > 50 && !tvb.slice(0, 50).some(n => /GoBots|Captain Power|My Little Pony/.test(n)), "TVB opens on bought-in cartoons, not its own series");
  const fl = FAMILIES.map(x => x[0]); ok(fl.indexOf("tropes") === fl.indexOf("craft") + 1, "Tropes is not right below Filmmaking craft");
  ok((mgByName("TV movies: Nickelodeon, Cartoon N.", "movie", "channels") || {}).id === "tvm-nick", "an old channel name no longer opens");
}
// every hand-picked and region row's first page, plus a spread of the others
const step = Math.max(1, Math.floor(SHOWN.length / N)), pick = SHOWN.filter((r, i) => i % step === 0); let empty = 0;
for (let i = 0; i < pick.length; i += 6) await Promise.all(pick.slice(i, i + 6).map(async r => { const m = MG_BY_ID[r.id];
  const res = await fetch(`${O}/${T}${"/" + mgPartPath(m.type, r.family)}/${m.type}/catalog/${m.type}/mgf.${r.family}/microgenre=${encodeURIComponent(m.name)}.json`); const j = await res.json().catch(() => ({}));
  const n = (j.metas || []).length; if (n < 4) { empty++; console.log("THIN", r.family, m.type, m.name, n, res.status); } }));
ok(empty <= pick.length * 0.03, `${empty} of ${pick.length} rows opened thin`);
await fetch(`${O}/${T}/api/delete`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => {});
console.log(bad ? bad + " failed" : `all passed (${pick.length} rows opened)`); process.exit(bad ? 1 : 0);
