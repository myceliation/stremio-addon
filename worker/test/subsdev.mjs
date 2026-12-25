// Subtitles through a real user link on `npx wrangler dev` (port 8788). Run from worker/: node test/subsdev.mjs
const O = process.env.ORIGIN || "http://127.0.0.1:8788";
const j = async (p, b) => { const r = await fetch(O + p, b === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const { body: { token: T } } = await j("/api/new", {});
const man = (await j(`/${T}/subs/manifest.json`)).body;
console.log("manifest", man.version, "subtitles resource:", JSON.stringify(man.resources.find(r => r.name === "subtitles")));
console.log("off by default:", JSON.stringify((await j(`/${T}/subs/subtitles/movie/tt0121164.json`)).body));
const cur = (await j(`/${T}/api/settings`)).body.settings;
await j(`/${T}/api/settings`, { ...cur, subs: { on: true, langs: ["fra", "eng"], per: 3, keys: { subdl: "fakekey123456" } } });
const shown = (await j(`/${T}/api/settings`)).body.settings.subs;
console.log("settings page sees:", JSON.stringify(shown), shown.keys.subdl.includes("fakekey") ? "KEY LEAKED" : "(key masked)");
await j(`/${T}/api/settings`, { ...cur, subs: shown });   // saving the page again keeps the key
const extra = "videoHash=0123456789abcdef&videoSize=734003200&filename=" + encodeURIComponent("Corpse.Bride.2005.1080p.BluRay.x264-SiNNERS.mkv");
for (const pass of [1, 2]) {
  const t = Date.now(), r = await j(`/${T}/subs/subtitles/movie/tt0121164/${extra}.json`);
  console.log(`\npass ${pass}: ${r.status}, ${r.body.subtitles.length} entries, ${Date.now() - t} ms`);
  if (pass === 1) for (const s of r.body.subtitles) console.log("  " + s.lang, s.label);
  if (pass === 2) {
    const f = await fetch(r.body.subtitles[0].url), text = await f.text();
    console.log("retimed file:", f.status, f.headers.get("content-type"), text.split("\n").slice(0, 3).join(" | "));
  }
}
const bb = (await j(`/${T}/subs/subtitles/series/tt0903747:1:1.json`)).body.subtitles;
console.log("\nBreaking Bad S01E01:", bb.length, "entries;", bb[0] && bb[0].label);
console.log("bad id:", (await j(`/${T}/subs/subtitles/movie/nonsense.json`)).status, "bad timing:", (await fetch(O + "/s/subs5-1/9~0~0.srt")).status, "bad file:", (await fetch(O + "/s/x-1/1~0~0.srt")).status);
