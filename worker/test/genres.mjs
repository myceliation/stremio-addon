// Made for Guy. Checks the genre rows against a running copy: node test/genres.mjs [address] [how many new rows to open]
import { MICROGENRES, MG_BY_ID, FAMILIES, FAMILY_GROUPS, familiesOf, mgByName, matchMicrogenres } from "../src/microgenres.js";
import { CURATED10 } from "../src/curated10.js";
import { mgPartCount, mgPartPath } from "../src/manifest.js";
const O = process.argv[2] || "http://127.0.0.1:8788", N = +(process.argv[3] || 90); let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log("FAIL", m); } };
const grouped = FAMILY_GROUPS.flatMap(x => x[1]);
for (const [f] of FAMILIES) ok(f === "channels" || grouped.includes(f), `family ${f} is in no add-on`);
for (const r of CURATED10) { const m = MG_BY_ID[r.id]; ok(m, "missing " + r.id); if (m) ok(mgByName(m.name, m.type, r.family) === m, `${r.id}: its name "${m.name}" opens another row`); ok(r.allof || r.name.length <= 34, "long name " + r.name); }
ok(!matchMicrogenres("movie", { imdb: "x", kw: new Set(), genres: new Set([18]), lang: "bn", year: 2000, countries: new Set(["IN"]) }).some(m => m.browse), "plain rows must not tag titles");
const T = (await (await fetch(O + "/api/new", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json()).token;
const kb = {};
for (const t of ["movie", "series"]) for (let i = 1; i <= mgPartCount(t); i++) { const s = await (await fetch(`${O}/${T}/microgenres${i > 1 ? i : ""}/${t}/manifest.json`)).text(); kb[t + i] = s.length; ok(s.length < 17500, `add-on ${t} ${i} is ${s.length} bytes`); }
console.log("add-on sizes", JSON.stringify(kb));
// every hand-picked and region row's first page, plus a spread of the others
const step = Math.max(1, Math.floor(CURATED10.length / N)), pick = CURATED10.filter((r, i) => i % step === 0); let empty = 0;
for (let i = 0; i < pick.length; i += 6) await Promise.all(pick.slice(i, i + 6).map(async r => { const m = MG_BY_ID[r.id];
  const res = await fetch(`${O}/${T}${"/" + mgPartPath(m.type, r.family)}/${m.type}/catalog/${m.type}/mgf.${r.family}/microgenre=${encodeURIComponent(m.name)}.json`); const j = await res.json().catch(() => ({}));
  const n = (j.metas || []).length; if (n < 4) { empty++; console.log("THIN", r.family, m.type, m.name, n, res.status); } }));
ok(empty <= pick.length * 0.03, `${empty} of ${pick.length} rows opened thin`);
await fetch(`${O}/${T}/api/delete`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => {});
console.log(bad ? bad + " failed" : `all passed (${pick.length} rows opened)`); process.exit(bad ? 1 : 0);
