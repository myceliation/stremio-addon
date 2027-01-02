import { CH_HOME } from "./chhome.js";
import { json, html, CORS, parseExtra, cacheGet, cachePut, ALS, countingDB, used, spend, room } from "./util.js";
import { buildManifest, historyManifest, publicManifest, subsManifest, subsOn, SUBS_ID, SURPRISE_ANY, ADDON_ID, HISTORY_ID, servicePacks, packManifest, VERSION, allServicesManifest, svcPartCount, microgenresManifest, sidesManifest, mgPartPath, mgPartCount, libraryManifest, libPartCount, LIB_ALL, fromPhones, sideShown } from "./manifest.js";
import { sidesSpec, warMore, SIDE_ALL } from "./sides.js";
import { BUILD } from "./build.js";
import { CAT_ROWS } from "./catrows.js";
import { BUILDERS, genreId, COUNTRIES_BY_NAME, WIDE_COUNTRIES } from "./catalogs.js";
import { ITEM_META } from "./itemmeta.js";
import { SUCC_NOTES, ANTE_ROWS } from "./successors.js";
import { FANEDITS } from "./fanedits.js";
import { hostsOf, elsewherePage } from "./elsewhere.js";
import { syncAwards, awardItems } from "./awardsync.js";
import { syncFacts } from "./factsync.js";
import { favourites, dailyFavourites } from "./favourites.js";
import * as D from "./diary.js";
import { AWARD_LISTS } from "./awards.js";
const AWARD_IDS = new Set(AWARD_LISTS.map(a => a.id));
import { PAGE, pagedCatalog, newBudget, toMeta, imdbMap, tmdb, titleInfo } from "./tmdb.js";
import * as S from "./store.js";
import * as I from "./importer.js";
import { getUser, linkCreate, linkRead, datastoreMeta, datastorePut, libraryItem, reorderAddons, addonCollectionGet } from "./stremio.js";
import { configurePage, importPage, actPage, sharePage, diaryHtml, guideHtml, elsewhereHtml, historySetupPage, markPage, untaggedPage, LOGO_SVG, HISTORY_SVG, tileSvg, usageSvg } from "./pages.js";
import { PROVIDERS, REGIONS, normalizeProviders, MOVIE_GENRES, TV_GENRES } from "./providers.js";
import { MICROGENRES, MG_BY_ID, matchMicrogenres, mgString, mgCurrent, familyOf, FAMILIES, INSIDE, FEEDS, mgByName } from "./microgenres.js";
import { namedGenres, surprise } from "./mixer.js";
import UI_PLUGIN from "./uiplugin.js";
import { subtitlesRoute, retimeRoute, cleanSubs, maskSubs } from "./subtitles.js";

export default {
  // three timers (wrangler.toml [triggers]): award pages every other hour, totals every three hours, and updates twice a
  // day: new versions of Mycelium's add-ons into the accounts that asked for it (Stremio keeps the copy it installed)
  async scheduled(event, env, ctx) {
    ctx.waitUntil(ALS.run({ used: 0 }, async () => {
      const e2 = { ...env, DB: countingDB(env.DB) };
      const at = event.scheduledTime || Date.now();
      const job = async (name, f) => { try { console.log(name, JSON.stringify(await f())); } catch (e) { console.error(name, e && e.stack || e); } };
      if (event.cron === "17 */2 * * *") { if (new Date(at).getUTCHours() % 8 === 4) await job("facts", () => syncFacts(e2, at)); else await job("awards", () => syncAwards(e2)); }
      else if (event.cron === "47 */3 * * *") { await job("usage", () => countUsage(e2)); await job("favourites", () => dailyFavourites(e2)); }
      else if (await updateDay(e2, at)) await job("updates", () => autoUpdate(e2));
    }));
  },
  async fetch(req, env, ctx) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const url = new URL(req.url);
    // extras ("genre=Rated 4+&skip=100") are decoded by parseExtra itself, so a "+" or "&" inside survives
    const parts = url.pathname.split("/").filter(Boolean).map(x => (x.includes("=") ? x : decodeURIComponent(x)));
    return ALS.run({ used: 0 }, async () => {
      const e2 = { ...env, DB: countingDB(env.DB), ORIGIN: url.origin };
      try {
        const res = await route(req, e2, ctx, url, url.origin, parts);
        if (env.DEV_COUNT) res.headers.set("x-subrequests", String(used()));
        return res;
      } catch (e) {
        console.error(e && e.stack || e);
        // a catalog that fails should look empty to Stremio, not break the board
        if (parts[1] === "catalog" || parts[2] === "catalog") return json({ metas: [] }, 200, { "cache-control": "no-store" });
        return json({ error: String(e.message || e) }, 500);
      }
    });
  },
};

const body = async req => { try { return await req.json(); } catch { return {}; } };
const pageOpts = (origin, token = "") => ({ origin, token, providers: PROVIDERS, regions: REGIONS, microgenres: MICROGENRES });

async function route(req, env, ctx, url, origin, p) {
  // ── public ────────────────────────────────────────────────────────────────
  if (p.length === 0) return Response.redirect(origin + "/configure", 302);
  if (p[0] === "logo.svg") return new Response(LOGO_SVG, { headers: { "content-type": "image/svg+xml", "cache-control": "max-age=86400", ...CORS } });
  if (p[0] === "guide") return html(guideHtml({}));
  if (p[0] === "configure") return html(configurePage(pageOpts(origin)));
  if (p[0] === "ui") return ui(req, url);
  if (p[0] === "history.svg") return new Response(HISTORY_SVG, { headers: { "content-type": "image/svg+xml", "cache-control": "max-age=86400", ...CORS } });
  if (p[0] === "tile" && p[1]) return new Response(tileSvg(p[1].replace(/\.svg$/, "")), { headers: { "content-type": "image/svg+xml", "cache-control": "max-age=86400", ...CORS } });
  if (p[0] === "manifest.json") return json(publicManifest(origin));
  if (p[0] === "api" && p[1] === "usage") return json(await usage(env), 200, { "cache-control": "max-age=300" });
  if (p[0] === "usage.svg") return new Response(usageSvg(await usage(env)), { headers: { "content-type": "image/svg+xml", "cache-control": "max-age=600", ...CORS } });
  if (p[0] === "version.json") return json({ version: VERSION, build: BUILD }, 200, { "cache-control": "no-store" });
  if ((p[0] === "history" || p[0] === "watched") && p[1] === "manifest.json") return json(publicManifest(origin, "history"));
  if (p[0] === "history" || p[0] === "watched") return html(historySetupPage({ origin }));

  if (p[0] === "api" && p[1] === "new" && req.method === "POST") {
    const ip = req.headers.get("cf-connecting-ip");          // absent only in local dev
    const k = "rl:new:" + ip;
    const n = ((await cacheGet(k)) || 0) + 1;
    if (ip && !env.DEV_NO_RATELIMIT && n > 5) return json({ error: "Too many new accounts from this network. Try again in an hour." }, 429);
    await cachePut(k, n, 3600);
    return json({ token: (await S.createUser(env)).token });
  }

  if (p[0] === "u" && p[1]) return share(env, origin, p);
  // a retimed subtitle file: the link holds the source file and the new timing, no user data
  if (p[0] === "s") return retimeRoute(req, url, ctx);

  // Live from TMDB (JustWatch data): every region, and which services exist where
  if (p[0] === "api" && p[1] === "regions") {
    const d = await tmdb(env, "/watch/providers/regions", {}, null, 86400);
    return json((d.results || []).map(r => ({ code: r.iso_3166_1, name: r.english_name })).sort((a, b) => a.name.localeCompare(b.name)),
      200, { "cache-control": "max-age=86400" });
  }
  if (p[0] === "api" && p[1] === "providers") {
    const regions = (url.searchParams.get("regions") || "US").split(",").filter(r => /^[A-Z]{2}$/.test(r)).slice(0, 6);
    const byId = {};
    for (const r of regions) for (const kind of ["movie", "tv"]) {
      const d = await tmdb(env, `/watch/providers/${kind}`, { watch_region: r }, null, 86400);
      for (const x of d.results || []) {
        const e = (byId[x.provider_id] ||= { id: String(x.provider_id), name: x.provider_name,
          logo: x.logo_path ? "https://image.tmdb.org/t/p/w92" + x.logo_path : null, regions: [], rank: 999 });
        if (!e.regions.includes(r)) e.regions.push(r);
        e.rank = Math.min(e.rank, (x.display_priorities || {})[r] ?? x.display_priority ?? 999);
      }
    }
    return json(Object.values(byId).sort((a, b) => a.rank - b.rank), 200, { "cache-control": "max-age=86400" });
  }

  // ── per user: /{token}/… ──────────────────────────────────────────────────
  const user = await S.userByToken(env, p[0]);
  if (!user) {
    if (p[1] === "manifest.json") return json(publicManifest(origin));
    if ((p[1] === "history" || p[1] === "watched") && p[2] === "manifest.json") return json(publicManifest(origin, "history"));
    return json({ error: "Unknown install link. Set Mycelium up again at " + origin + "/configure" }, 404);
  }
  const T = user.token;
  // Stremio is using this copy: note the day, once a day (for the total on the setup page)
  if (user.seen !== today() && p.slice(1, 4).some(x => x === "catalog" || x === "meta" || x === "stream" || x === "subtitles"))
    ctx.waitUntil(env.DB.prepare("UPDATE users SET seen=? WHERE uid=?").bind(today(), user.uid).run().catch(() => {}));

  if (p[1] === "manifest.json") {
    await ensureHomeServices(env, user).catch(() => {});
    if (user.settings.origin !== origin || user.settings.servedBuild !== BUILD) {
      user.settings.origin = origin; user.settings.servedBuild = BUILD; await S.saveSettings(env, user).catch(() => {});
    }
    return json(tvSafe(user, buildManifest(user, origin, await S.getLists(env, user.uid))), 200, { "cache-control": "max-age=60" });
  }
  // Mycelium Subtitles, the optional add-on: /{token}/subs/manifest.json, /{token}/subs/subtitles/…
  if (p[1] === "subs") {
    if (p[2] === "manifest.json") return json(subsManifest(origin), 200, { "cache-control": "max-age=60" });
    if (p[2] === "configure") return Response.redirect(`${origin}/${T}/configure#subtitles`, 302);
    if (p[2] !== "subtitles") return json({ error: "not found" }, 404);
    p.splice(1, 1);
  }
  // synced subtitles (src/subtitles.js): …/subtitles/{type}/{id}[/{videoHash=…&filename=…}].json
  // (also answered without /subs for accounts still holding a 0.13 or 0.14.0 copy of the main add-on)
  if (p[1] === "subtitles") {
    const id = (p[3] || "").replace(/\.json$/, ""), extra = (p[4] || "").replace(/\.json$/, "");
    return subtitlesRoute(env, ctx, origin, user.settings, p[2], id, p[3] && p[3].endsWith(".json") ? "" : extra);
  }

  // the extra service add-ons: /{token}/services/{n}/… and /{token}/allservices/{movie|series}/…
  // 📚 Library by microgenre: /{token}/library/{movie|series}/…  (served by the same catalog code as the main add-on)
  if (/^library\d?$/.test(p[1] || "") && p[2]) {
    if (p[3] === "manifest.json") return json(tvSafe(user, libraryManifest(user, origin, p[2], +p[1].slice(7) || 1)), 200, { "cache-control": "max-age=60" });
    if (p[3] === "catalog") {
      const type = p[4], id = (p[5] || "").replace(/\.json$/, ""), extra = fromPhones(id, parseExtra((p[6] || "").replace(/\.json$/, "")));
      if (extra.microgenre === LIB_ALL) delete extra.microgenre;
      if (!/^lib\.|^list\.library$/.test(id)) return json({ metas: [] });
      try { return json({ metas: await catalog(env, user, type, "list.library", extra) }, 200, { "cache-control": "max-age=60" }); }
      catch { return json({ metas: [] }); }
    }
  }
  if ((p[1] === "services" || /^allservices\d?$/.test(p[1] || "") || /^microgenres\d{0,2}$/.test(p[1] || "") || p[1] === "sides") && p[2]) {
    if (p[3] === "manifest.json") {
      const m = p[1] === "services" ? packManifest(user, origin, await S.getLists(env, user.uid), +p[2])
        : /^microgenres\d{0,2}$/.test(p[1]) ? microgenresManifest(user, origin, p[2], +p[1].slice(11) || 1)
        : p[1] === "sides" ? sidesManifest(user, origin, p[2]) : allServicesManifest(user, origin, p[2], await S.getLists(env, user.uid), +p[1].slice(11) || 1);
      return m ? json(tvSafe(user, m), 200, { "cache-control": "max-age=60" }) : json({ error: "no such pack" }, 404);
    }
    if (p[3] === "catalog") {
      const type = p[4], id = (p[5] || "").replace(/\.json$/, ""), extra = fromPhones(id, parseExtra((p[6] || "").replace(/\.json$/, "")));
      if (!(id.startsWith("prov.") || id === "svc" || id.startsWith("mgf.") || id.startsWith("war.") || id === "prej")) return json({ metas: [] });
      try { return json({ metas: await catalog(env, user, type, id, extra) }, 200, { "cache-control": "max-age=60" }); }
      catch { return json({ metas: [] }); }
    }
  }
  if (p[1] === "configure") return html(configurePage(pageOpts(origin, T)));
  if (p[1] === "untagged") return html(untaggedPage({ token: T, list: await S.untaggedTitles(env, user.uid), waiting: (await S.titlesMissingMg(env, user.uid, 5000)).length }));
  if (p[1] === "import") return html(importPage(pageOpts(origin, T)));

  // Watch History add-on, served under /{token}/history/ (old /watched/ links still work)
  if (p[1] === "history" || p[1] === "watched") {
    if (p[2] === "manifest.json") return json(tvSafe(user, historyManifest(user, origin)), 200, { "cache-control": "max-age=60" });
    if (p[2] === "catalog") {
      const type = p[3], id = (p[4] || "").replace(/\.json$/, ""), extra = parseExtra((p[5] || "").replace(/\.json$/, ""));
      const skip = +extra.skip || 0;
      if (user.auth_enc) { try { await S.refreshHistory(env, user); } catch { /* serve what we have */ } }
      let metas = [];
      if (id === "list.watched") metas = await S.listPage(env, user, "watched", type, { skip, f: listF(extra) });
      else if (id === "hist.progress") metas = await S.historyPage(env, user, type, "In progress", skip);
      else if (id === "hist.rewatched") metas = await S.historyPage(env, user, type, "Rewatched", skip);
      return json({ metas }, 200, { "cache-control": "max-age=60" });
    }
    // "Mark as watched" entry on every title, from any add-on
    if (p[2] === "stream") {
      const type = p[3], id = (p[4] || "").replace(/\.json$/, "").split(":")[0];
      if (!/^tt\d+$/.test(id)) return json({ streams: [] });
      const on = (await S.membership(env, user.uid, [id]))[id].lists.includes("watched");
      return json({ streams: [{
        name: "🕓 Watch History",
        title: on ? "✔ In your Watch History\nTap to remove it" : "Mark as watched\nAdds it to your Watch History",
        externalUrl: `${origin}/${T}/history/mark/${type}/${id}?do=${on ? "remove" : "add"}`,
      }] }, 200, { "cache-control": "no-store" });
    }
    if (p[2] === "mark") {
      const type = p[3] === "series" ? "series" : "movie", id = p[4];
      if (!/^tt\d+$/.test(id || "")) return json({ error: "bad id" }, 400);
      const add = url.searchParams.get("do") !== "remove";
      const meta = await S.ensureTitle(env, type, id);
      await S.setMember(env, user.uid, "watched", id, type, add);
      await S.mirrorToStremio(env, user, "watched", id, type, add);
      return html(markPage({ token: T, type, id, meta, added: add }));
    }
    return html(historySetupPage({ origin, token: T }));
  }

  if (p[1] === "catalog") {
    const type = p[2], id = (p[3] || "").replace(/\.json$/, "");
    const extra = parseExtra((p[4] || "").replace(/\.json$/, ""));
    // a surprise is a new one every time it is opened
    return json({ metas: await catalog(env, user, type, id, extra) }, 200, { "cache-control": id === "surprise" || (id === "mix" && SURPRISE_ME.test(extra.search || "")) ? "no-store" : "max-age=60" });
  }

  if (p[1] === "meta" && /^tt\d+/.test(p[3] || "")) {
    const type = p[2] === "series" ? "series" : "movie", id = p[3].replace(/\.json$/, "").split(":")[0];
    const meta = await cinemetaMeta(type, id);
    if (!meta) return json({ meta: null }, 404);                       // Stremio then uses the next add-on's page
    try {
      const ms = await microgenresOf(env, type, id, meta);
      const manifestUrl = encodeURIComponent(`${origin}/${T}/manifest.json`);
      // phones and TVs don't show link groups other than Stremio's own, so the microgenres also go in the description,
      // first (TV pages only show its opening lines)
      if (ms.length) meta.description = `🍄 ${mgLabels(ms).slice(0, 8).join(" · ")}\n\n${meta.description || ""}`.trim();
      meta.links = [...(meta.links || []), ...ms.slice(0, 14).map((m, i) => ({ name: mgLabels(ms)[i], category: "Microgenres",
        url: sideShown(m) ? `stremio:///discover/${encodeURIComponent(`${origin}/${T}/sides/${m.type}/manifest.json`)}/${m.type}/war.${m.side}?genre=${encodeURIComponent(SIDE_ALL)}`
          : `stremio:///discover/${encodeURIComponent(`${origin}/${T}/${mgPartPath(m.type, familyOf(m))}/${m.type}/manifest.json`)}/${m.type}/mgf.${familyOf(m)}?genre=${encodeURIComponent(m.name)}` }))];
    } catch { /* the page without microgenres */ }
    // what it follows in spirit, or what followed it: under the genres and the description
    if (SUCC_NOTES[id]) {
      meta.description = `${meta.description || ""}\n\n${SUCC_NOTES[id]}`.trim();
      meta.links = [...(meta.links || []), ...succLinks(SUCC_NOTES[id])];
    }
    // your own rating, review and microgenres come first
    const mine = await D.mineLines(env, user.uid, id).catch(() => "");
    if (mine) meta.description = `${mine}\n\n${meta.description || ""}`.trim();
    return json({ meta }, 200, { "cache-control": mine ? "max-age=60" : "max-age=600" });
  }

  if (p[1] === "meta" && (p[3] || "").startsWith("myc:tv:")) {
    const meta = await feedMeta(origin, p[3].replace(/\.json$/, ""));
    return meta ? json({ meta }, 200, { "cache-control": "max-age=1800" }) : json({ meta: null }, 404);
  }
  if (p[1] === "stream" && (p[3] || "").startsWith("myc:tv:")) {
    const [, , key, vid] = p[3].replace(/\.json$/, "").split(":"), f = FEEDS[key];
    if (!f || !/^[\w-]{11}$/.test(vid || "")) return json({ streams: [] });
    return json({ streams: [{ name: "▶ YouTube", title: "Play it here", ytId: vid }, { name: "▶ YouTube", title: "Open it on YouTube", externalUrl: "https://www.youtube.com/watch?v=" + vid },
      { name: "▶ YouTube", title: `All of ${f.name} on YouTube`, externalUrl: "https://www.youtube.com/channel/" + f.channel }] }, 200, { "cache-control": "max-age=3600" });
  }

  if (p[1] === "meta") {
    const id = (p[3] || "").replace(/\.json$/, "");
    const t = tile(origin, T, user, id);
    if (!t) return json({ meta: null }, 404);
    return json({ meta: { id, type: "movie", name: t.name, poster: t.poster, posterShape: "poster", background: origin + "/tile/bg.svg",
      description: t.description, behaviorHints: { defaultVideoId: id } } });
  }

  if (p[1] === "stream" && (p[3] || "").startsWith("myc:")) {
    const t = tile(origin, T, user, (p[3] || "").replace(/\.json$/, ""));
    return json({ streams: t ? [{ name: "🍄 Mycelium", title: t.action, externalUrl: t.url }, ...(t.more || []).map(([title, u]) => ({ name: "🍄 Mycelium", title, externalUrl: u })),
      ...(t.seriesUrl ? [{ name: "🍄 Mycelium", title: "Open it in Discover (series)", externalUrl: t.seriesUrl }] : [])] : [] }, 200, { "cache-control": "no-store" });
  }

  if (p[1] === "stream") {
    const type = p[2], id = (p[3] || "").replace(/\.json$/, "").split(":")[0];
    if (!/^tt\d+$/.test(id)) return json({ streams: [] });
    const tube = await watchLinks(env, origin, T, type, id, user);
    if (!user.settings.shelveButton) return json({ streams: tube }, 200, { "cache-control": "no-store" });
    const st = (await S.membership(env, user.uid, [id]))[id];
    const lists = await S.getLists(env, user.uid);
    const names = st.lists.map(l => l === "library" ? "📚 Library" : l.startsWith("l:") ? "📋 " + ((lists.find(x => "l:" + x.lid === l) || {}).name || "list")
      : (S.SHELVES.find(s => s.key === l) || {}).icon + " " + (S.SHELVES.find(s => s.key === l) || {}).label);
    return json({ streams: [{
      name: "🍄 Mycelium",
      title: [st.rating ? "You: " + (D.starText(st.rating.s) || "reviewed") : "", names.join("  ") || "Not in your lists", "Tap to rate, review, add or shelve"].filter(Boolean).join("\n"),
      externalUrl: `${origin}/${T}/act/${type}/${id}`,
    }, ...tube] }, 200, { "cache-control": "no-store" });
  }

  // "Look for it on YouTube": YouTube's own search page, with the title and year filled in
  if (p[1] === "yt" && /^tt\d+$/.test(p[3] || "")) {
    const meta = await cinemetaMeta(p[2] === "series" ? "series" : "movie", p[3]), year = String((meta || {}).releaseInfo || "").slice(0, 4);
    return Response.redirect("https://www.youtube.com/" + (meta && meta.name ? "results?search_query=" + encodeURIComponent([meta.name, year, p[2] === "series" ? "" : "full film"].filter(Boolean).join(" ")) : ""), 302);
  }
  if (p[1] === "find" && SITES[p[2]] && /^tt\d+$/.test(p[4] || "")) return Response.redirect(`${origin}/${T}/where/${p[3] === "series" ? "series" : "movie"}/${p[4]}`, 302);
  // every other place a title may be: the full film when it is known to be online, then each site's own search
  if (p[1] === "where" && /^tt\d+$/.test(p[3] || "")) {
    const id = p[3], type = p[2] === "series" ? "series" : "movie", meta = (await cinemetaMeta(type, id)) || {};
    const f = await tmdb(env, `/find/${id}`, { external_source: "imdb_id" }).catch(() => ({})), x = (type === "series" ? (f.tv_results || [])[0] : (f.movie_results || [])[0]) || {};
    const y = await S.youtubeOf(env, id), direct = [...(y ? [["YouTube", "https://www.youtube.com/watch?v=" + y.vid]] : []), ...await hostsOf(env, id)], name = meta.name || x.title || x.name || id;
    return html(elsewhereHtml(name, elsewherePage({ name, own: x.original_title || x.original_name, year: String(meta.releaseInfo || x.release_date || x.first_air_date || "").slice(0, 4), direct, fan: FANEDITS[id] })));
  }
  if (p[1] === "guide") return html(guideHtml({ token: T }));
  if (p[1] === "diary") return html(diaryHtml({ token: T }));
  if (p[1] === "act") {
    const type = p[2] === "series" ? "series" : "movie", id = p[3];
    if (!/^tt\d+$/.test(id || "")) return json({ error: "bad id" }, 400);
    const meta = await S.ensureTitle(env, type, id);
    const st = (await S.membership(env, user.uid, [id]))[id];
    return html(actPage({ origin, token: T, type, id, meta, state: st, entries: await D.entriesOf(env, user.uid, id), shareOn: !!user.settings.shareReviews, shelves: S.SHELVES, lists: await S.getLists(env, user.uid) }));
  }

  if (p[1] === "api") return api(req, env, ctx, url, origin, user, p.slice(2));
  return json({ error: "not found" }, 404);
}

// ── JSON API (configure page, import page, act page, plugin, migration) ─────
async function api(req, env, ctx, url, origin, user, p) {
  const T = user.token;
  const b = req.method === "POST" ? await body(req) : {};

  // your library's import batches (worked out from the offline tool's import times), as a Library dropdown
  if (p[0] === "batches" && req.method === "POST") {
    user.settings.batches = (Array.isArray(b.batches) ? b.batches : []).slice(0, 80).map(x => ({
      name: String(x.name || "").slice(0, 90), from: +x.from || 0, to: +x.to || 0, n: +x.n || 0,
      ...(Array.isArray(x.ranges) ? { ranges: x.ranges.slice(0, 200).map(r => [+r[0] || 0, +r[1] || 0]) } : {}),
    })).filter(x => x.name);
    // the times were written by the PC that ran the migration, in its own time zone: if the first batch finds nothing,
    // line the batches up with the library's actual first import (to the nearest quarter hour)
    const bs = user.settings.batches;
    if (bs.length && bs[0].to) {
      const q = "SELECT COUNT(*) n, MIN(added) a FROM items WHERE uid=? AND list='library'";
      const hit = await env.DB.prepare(q + " AND added BETWEEN ? AND ?").bind(user.uid, bs[0].from, bs[0].to).first();
      if (!hit.n) {
        const first = await env.DB.prepare(q).bind(user.uid).first();
        const off = first.a ? Math.round((first.a - bs[0].from - 60000) / 9e5) * 9e5 : 0;
        if (off) for (const x of bs) { x.from += off; x.to += off; if (x.ranges) x.ranges = x.ranges.map(([a, z]) => [a + off, z + off]); }
      }
    }
    await S.saveSettings(env, user);
    return json({ ok: true, batches: user.settings.batches.length });
  }
  if (p[0] === "settings") {
    if (req.method === "POST") {
      const keep = ["mgTop", "mgAll", "histV", "batches", "origin", "servedBuild", "autoBuild", "homeServices", "homeServicesFor", "hasRatings", "lbOut"];
      const hadSubs = subsOn(user);
      user.settings = { ...sanitizeSettings(b, user.settings), ...Object.fromEntries(keep.map(k => [k, user.settings[k]])) };
      // the subtitles add-on was turned on or off: accounts kept up to date get it (or lose it) at the next update check
      if (hadSubs !== subsOn(user) && user.settings.autoBuild) user.settings.autoBuild = "changed";
      await S.saveSettings(env, user);
      await ensureHomeServices(env, user).catch(() => {});
    }
    return json({
      settings: { ...user.settings, subs: maskSubs(user.settings.subs) }, share: `${origin}/u/${user.share}`,
      install: `${origin}/${await S.shortCode(env, user)}/manifest.json`, installWatched: `${origin}/${T}/watched/manifest.json`, installSubs: `${origin}/${T}/subs/manifest.json`,
      updateReady: user.settings.servedBuild !== BUILD, historyConnected: !!user.auth_enc, counts: await S.listCounts(env, user.uid), lists: await S.getLists(env, user.uid),
    });
  }

  if (p[0] === "lists") {
    if (!p[1] && req.method === "POST") {
      const l = await S.createList(env, user.uid, b.name || "Untitled list", !!b.mg);
      if (b.mg && user.settings.autoBuild) { user.settings.autoBuild = "changed"; await S.saveSettings(env, user); }   // Stremio hears of it at the next update
      return json(l);
    }
    if (p[1] && p[2] === "delete" && req.method === "POST") { await S.deleteList(env, user.uid, p[1]); return json({ ok: true }); }
    if (p[1] && req.method === "POST") { await S.updateList(env, user.uid, p[1], b); return json({ ok: true }); }
    const n = await S.listCounts(env, user.uid);
    return json((await S.getLists(env, user.uid)).map(l => { const c = n["l:" + l.lid] || {}; return { ...l, n: (c.movie || 0) + (c.series || 0) }; }));
  }

  if (p[0] === "state") {
    const ids = (url.searchParams.get("ids") || url.searchParams.get("id") || "").split(",").filter(x => /^tt\d+$/.test(x)).slice(0, 50);
    return json(await S.membership(env, user.uid, ids));
  }

  if ((p[0] === "member" || p[0] === "shelf") && req.method === "POST") {
    const list = b.list || b.shelf, id = b.id, type = b.type === "series" ? "series" : "movie";
    if (!/^tt\d+$/.test(id || "") || !S.isListKey(list)) return json({ error: "bad id or list" }, 400);
    if (b.on) await S.ensureTitle(env, type, id);
    await S.setMember(env, user.uid, list, id, type, !!b.on);
    if (b.on && list === "loved") { await S.setMember(env, user.uid, "dropped", id, type, false); await S.setMember(env, user.uid, "liked", id, type, false); }
    if (b.on && list === "liked") await S.setMember(env, user.uid, "loved", id, type, false);
    if (b.on && list === "dropped") { await S.setMember(env, user.uid, "loved", id, type, false); await S.setMember(env, user.uid, "liked", id, type, false); }
    await S.mirrorToStremio(env, user, list === "dropped" && b.on ? "loved" : list, id, type, list === "dropped" ? false : !!b.on);
    return json((await S.membership(env, user.uid, [id]))[id]);
  }

  if (p[0] === "rate" && req.method === "POST") {
    if (!/^tt\d+$/.test(b.id || "")) return json({ error: "bad id" }, 400);
    const type = b.type === "series" ? "series" : "movie";
    if (b.stars || b.review) await S.ensureTitle(env, type, b.id);
    await D.setRating(env, user.uid, b.id, type, b);
    await firstRating(env, user);
    return json(await titleState(env, user, b.id));
  }

  // ── the film diary (src/diary.js) ──────────────────────────────────────────
  if (p[0] === "diary") {
    if (req.method !== "POST") {
      if (p[1] !== "stats") return json(await D.diaryPage(env, user.uid, Math.max(0, +url.searchParams.get("offset") | 0)));
      await firstRating(env, user);
      return json(await D.stats(env, user.uid));
    }
    if (p[1] === "import") { const r = await D.importRows(env, user.uid, b); await firstRating(env, user); return json(r); }
    if (p[1] === "trakt") return json({ rows: await D.traktFile(env, user.uid) });
    if (p[1] === "letterboxd") {
      const at = Date.now(), files = await D.letterboxdFiles(env, user.uid, b.all ? 0 : +user.settings.lbOut || 0);
      if (files.length) { user.settings.lbOut = at; await S.saveSettings(env, user); }
      return json({ files });
    }
    const type = b.type === "series" ? "series" : "movie";
    if (!/^tt\d+$/.test(b.id || "")) return json({ error: "bad id" }, 400);
    if (p[1] === "remove") { await D.removeEntry(env, user.uid, b.id, String(b.day || "")); return json(await titleState(env, user, b.id)); }
    await S.ensureTitle(env, type, b.id);
    const r = await D.saveEntry(env, user.uid, b.id, type, b);
    if (r.error) return json(r, 400);
    await S.mirrorToStremio(env, user, "watched", b.id, type, true);
    await firstRating(env, user);
    return json(await titleState(env, user, b.id));
  }
  if (p[0] === "ratings") {
    const q = url.searchParams;
    return json(await D.ratingsPage(env, user.uid, { offset: Math.max(0, +q.get("offset") | 0), sort: q.get("sort"), reviews: !!q.get("reviews"), stars: +q.get("stars") || 0 }));
  }

  // ── list scraping ──────────────────────────────────────────────────────────
  if (p[0] === "import") {
    if (p[1] === "start" && req.method === "POST") {
      if (!S.isListKey(b.target) && b.target !== "rated") return json({ error: "Pick where the titles should go." }, 400);
      if (!b.url && !(b.rows || []).length) return json({ error: "Nothing to import: paste a list, a link or a CSV." }, 400);
      if (b.url && !/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(String(b.url))) return json({ error: "That isn't a web link (it should start with https://)." }, 400);
      const id = await I.startJob(env, user.uid, { source: b.source || (b.url ? "url" : "paste"), target: b.target, rows: (b.rows || []).slice(0, 6000), url: b.url,
        wlang: /^[a-z]{2,3}$/.test(b.wlang || "") ? b.wlang : null, maxRows: +b.maxRows || 0 });
      return json({ job: id });
    }
    const job = p[1] && await I.getJob(env, user.uid, p[1]);
    if (!job) return json({ error: "That import has expired. Start it again." }, 404);
    if (p[2] === "step" && req.method === "POST") return json(await I.step(env, job, +b.shard || 0, +b.of || 1));
    if (p[2] === "results") return json({ target: job.target, rows: await I.results(env, job) });
    if (p[2] === "commit" && req.method === "POST") {
      const target = b.target || job.target;
      if (!S.isListKey(target) && target !== "rated") return json({ error: "bad target" }, 400);
      const done = await I.commit(env, job, user.uid, b.idxs || [], target);
      if (done.rated) await firstRating(env, user);
      return json(done);
    }
    return json(await I.progress(env, job));
  }

  // microgenres of saved titles: work out the missing ones a few at a time, then rank them for the dropdown
  if (p[0] === "mg-fill" && req.method === "POST") {
    const todo = await S.titlesMissingMg(env, user.uid, 5);
    for (const t of todo) { try { await microgenresOf(env, t.type, t.id); } catch { break; } }
    const left = (await S.titlesMissingMg(env, user.uid, 1)).length;
    return json({ filled: todo.length, done: !left });
  }
  if (p[0] === "addons") {
    if (url.searchParams.get("names")) {                             // the settings page: every add-on with its name and short link
      const C = await S.shortCode(env, user);
      return json(Object.entries(await freshAddons(env, user, origin)).map(([u, m]) => ({ url: u.replace(`/${T}/`, `/${C}/`), name: m.name })));
    }
    const own = await S.getLists(env, user.uid), packs = servicePacks(user, origin, own);
    return json([`${origin}/${T}/manifest.json`, ...(user.settings.rows.historyAddon ? [`${origin}/${T}/history/manifest.json`] : []),
      ...(user.settings.rows.library ? ["movie", "series"].flatMap(t => Array.from({ length: libPartCount(user, t) }, (_, i) => `${origin}/${T}/library${i ? i + 1 : ""}/${t}/manifest.json`)) : []),
      ...["movie", "series"].flatMap(t => Array.from({ length: svcPartCount(user, t, own) }, (_, i) => `${origin}/${T}/allservices${i ? i + 1 : ""}/${t}/manifest.json`)),   // ✎ your genres, 📺 services and channels
      ...["movie", "series"].flatMap(t => Array.from({ length: mgPartCount(t) }, (_, i) => `${origin}/${T}/microgenres${i ? i + 1 : ""}/${t}/manifest.json`)),
      `${origin}/${T}/sides/movie/manifest.json`, `${origin}/${T}/sides/series/manifest.json`,
      ...packs.map((_, i) => `${origin}/${T}/services/${i + 1}/manifest.json`),
      ...(subsOn(user) ? [`${origin}/${T}/subs/manifest.json`] : [])]);
  }
  if (p[0] === "mg-stats" && req.method === "POST") return json({ ok: true, microgenres: await S.microgenreStats(env, user) });

  // Bulk add with metadata in hand (migration from the offline tool, extension)
  if (p[0] === "bulk" && req.method === "POST") {
    const items = (b.items || []).slice(0, 150).filter(x => /^tt\d+$/.test(x.id || ""));
    for (const x of items) if (Array.isArray(x.kw)) x.mg = mgString(matchMicrogenres(x.type === "series" ? "series" : "movie", {
      imdb: x.id, kw: new Set(x.kw.map(Number)), genres: new Set(genreIds(x.genres)), lang: x.lang || null,
      year: +String(x.year || "").slice(0, 4) || 0, countries: new Set(x.countries || []), name: x.name || "" }));
    if (items.length) await S.upsertTitles(env, items);
    let added = 0, rated = 0;
    if (b.list && items.length) { if (!S.isListKey(b.list)) return json({ error: "bad list" }, 400); added = await S.addMany(env, user.uid, b.list, items); }
    if ((b.ratings || []).length) rated = await S.rateMany(env, user.uid, b.ratings.slice(0, 150));
    return json({ ok: true, added, rated });
  }

  // ── move Mycelium + Watch History up in Stremio's add-on order ─────────────
  // uses the stored key when history is connected, otherwise a one-time code login whose key is not kept
  // start from someone else's setup: their settings (not their lists, library, account or history), by their share link
  if (p[0] === "copy-setup" && req.method === "POST" && b.full) {      // back to the full setup: every region, service and Home row
    user.settings = { ...user.settings, ...structuredClone(S.FULL_SETUP) };
    await S.saveSettings(env, user);
    await ensureHomeServices(env, user).catch(() => {});
    return json({ ok: true });
  }
  if (p[0] === "copy-setup" && req.method === "POST") {
    const code = String(b.share || "").trim().replace(/^.*\/u\//, "").replace(/[/?#].*$/, "");
    const from = /^[A-Za-z0-9_-]{6,40}$/.test(code) ? await S.userByShare(env, code) : null;
    if (!from || from.uid === user.uid) return json({ ok: false, error: "No Mycelium user has that share link." });
    // only choices are copied (rows, regions, services, genres, switches). Everything that belongs to a person stays with
    // that person: their name, what their library holds, their imports, and the subtitles add-on with its languages and keys
    const SETUP = ["region", "regions", "rows", "providers", "microgenres", "custom", "hideIgnored", "hideWatched", "shelveButton", "youtube", "moreSites", "mgLinks", "plainNames", "serviceRows", "serviceHome"];
    user.settings = { ...user.settings, ...Object.fromEntries(SETUP.filter(k => k in from.settings).map(k => [k, structuredClone(from.settings[k])])) };
    delete user.settings.homeServices; delete user.settings.homeServicesFor;      // worked out again for the new regions
    await S.saveSettings(env, user);
    await ensureHomeServices(env, user).catch(() => {});
    return json({ ok: true });
  }
  if (p[0] === "addon-order" && req.method === "POST") {
    let key = null, stored = false;
    const other = !!b.other && !!user.auth_enc;                         // into another Stremio account than the connected one
    if (/^[A-Za-z0-9+/=_-]{20,200}$/.test(b.authKey || "")) key = b.authKey;        // from the page's own code login (kept only with "keep up to date")
    else if (b.code) { key = await linkRead(String(b.code)); if (!key) return json({ pending: true }); }
    else if (user.auth_enc && !b.other) {
      stored = true; key = await S.authKeyOf(env, user);
      try { await getUser(key); } catch { return json({ needCode: true }); }        // that sign-in has ended: ask for a new code
    }
    else return json({ needCode: true });
    await ensureHomeServices(env, user).catch(() => {});
    const fresh = await freshAddons(env, user, origin);
    const where = ["after-cinemeta", "keep"].includes(b.where) ? b.where : "top";
    try {
      const r = await reorderAddons(key, where, [ADDON_ID, HISTORY_ID], fresh);
      if (r.ok) {
        // look again: is it really there, and in whose account?
        const there = await addonCollectionGet(key).catch(() => null), main = `${origin}/${T}/manifest.json`;
        r.checked = !!there && (there.addons || []).some(a => a.transportUrl === main);
        r.account = hideMail((await getUser(key).catch(() => ({}))).email);
        user.settings.servedBuild = user.settings.autoBuild = BUILD;
        user.settings.origin = origin; delete user.settings.autoTries;
        // "keep up to date": the account stays connected, so each new version goes into it by itself (and Watched syncs)
        if (b.keep && !stored && !other) { try { await S.connectHistory(env, user, key); user.settings.autoUpdate = true; r.kept = true; } catch { /* key refused: installed, not kept */ } }
        await S.saveSettings(env, user).catch(() => {});
      }
      return json(r);
    }
    catch (e) { return json({ ok: false, error: String(e.message || e) }); }
  }

  // ── Stremio account (optional) ─────────────────────────────────────────────
  if (p[0] === "history") {
    if (p[1] === "start") { try { return json(await linkCreate()); } catch (e) { return json({ error: String(e.message || e) }); } }
    // the Mycelium window on your PC does the code login itself and hands over the resulting key
    if (p[1] === "connect" && req.method === "POST") {
      if (!/^[A-Za-z0-9+/=_-]{20,200}$/.test(b.authKey || "")) return json({ error: "bad key" }, 400);
      try { await S.connectHistory(env, user, b.authKey); return json({ connected: true }); }
      catch (e) { return json({ connected: false, error: String(e.message || e) }); }
    }
    if (p[1] === "poll") {
      const key = await linkRead(url.searchParams.get("code") || "");
      if (!key) return json({ pending: true });
      await S.connectHistory(env, user, key);
      return json({ connected: true });
    }
    if (p[1] === "disconnect" && req.method === "POST") { await S.disconnectHistory(env, user); return json({ connected: false }); }
    if (!user.auth_enc) return json({ connected: false });
    let account = null;
    try { const u = await getUser(await S.unseal(env, user.auth_enc)); account = (u && (u.email || (u.user || {}).email)) || null; } catch { /* key no longer valid */ }
    return json({ connected: true, account });
  }
  if (p[0] === "warm") {
    if (!user.auth_enc) return json({ connected: false, complete: true, titles: 0 });
    return json(await S.refreshHistory(env, user, { force: true, maxFetch: 300 }));
  }
  // Copy one of your lists into Stremio's own Library (only titles not already there)
  if (p[0] === "to-stremio" && req.method === "POST") {
    if (!user.auth_enc) return json({ error: "Connect your Stremio account first (Watch history section)." }, 400);
    if (!S.isListKey(b.list)) return json({ error: "bad list" }, 400);
    const authKey = await S.unseal(env, user.auth_enc);
    const existing = new Set((await datastoreMeta(authKey)).map(([id]) => id));
    const offset = +b.offset || 0;
    const r = await env.DB.prepare(`SELECT i.id, i.type, t.name, t.poster FROM items i LEFT JOIN titles t ON t.id=i.id
        WHERE i.uid=? AND i.list=? ORDER BY i.added DESC LIMIT 200 OFFSET ?`).bind(user.uid, b.list, offset).all();
    const fresh = r.results.filter(x => !existing.has(x.id));
    if (fresh.length) await datastorePut(authKey, fresh.map(x => libraryItem(x, b.list === "watched")));
    return json({ pushed: fresh.length, scanned: r.results.length, next: r.results.length === 200 ? offset + 200 : null });
  }

  if (p[0] === "export" && url.searchParams.get("format") === "diary") return new Response(JSON.stringify(await D.backup(env, user.uid), null, 1),
    { headers: { "content-type": "application/json; charset=utf-8", "content-disposition": 'attachment; filename="mycelium-diary.json"', ...CORS } });
  if (p[0] === "export") {
    const list = url.searchParams.get("list") || "library";
    // JSON with genres, language and your stars: used by check_mycelium.py to compare against the offline tool
    if (url.searchParams.get("format") === "json") {
      const r = list === "rated"
        ? await env.DB.prepare(`SELECT r.id, r.type, t.name, t.year, t.genres, t.lang, r.stars, r.review FROM ratings r LEFT JOIN titles t ON t.id=r.id WHERE r.uid=?`).bind(user.uid).all()
        : await env.DB.prepare(`SELECT i.id, i.type, t.name, t.year, t.genres, t.lang, r.stars FROM items i LEFT JOIN titles t ON t.id=i.id
            LEFT JOIN ratings r ON r.uid=i.uid AND r.id=i.id WHERE i.uid=? AND i.list=?`).bind(user.uid, list).all();
      return json(r.results.map(x => ({ ...x, genres: String(x.genres || "").split("|").filter(Boolean) })));
    }
    const r = await env.DB.prepare(`SELECT i.id, i.type, t.name, t.year, i.added FROM items i LEFT JOIN titles t ON t.id=i.id
        WHERE i.uid=? AND i.list=? ORDER BY i.added DESC`).bind(user.uid, list).all();
    const csv = "Const,Title,Year,Type,Added\n" + r.results.map(x =>
      [x.id, `"${String(x.name || "").replace(/"/g, '""')}"`, x.year || "", x.type, new Date(x.added).toISOString().slice(0, 10)].join(",")).join("\n");
    return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="mycelium-${list.replace(/\W/g, "-")}.csv"`, ...CORS } });
  }

  if (p[0] === "delete" && req.method === "POST") { await S.deleteUser(env, user); return json({ ok: true }); }
  return json({ error: "not found" }, 404);
}

// "someone@gmail.com" -> "so•••@gmail.com": enough to know which account it is
const hideMail = m => { const [a, d] = String(m || "").split("@"); return d ? a.slice(0, 2) + "•••@" + d : ""; };
// what a title's Mycelium page shows
async function titleState(env, user, id) {
  const st = (await S.membership(env, user.uid, [id]))[id], r = st.rating || {};
  return { ...st, mine: { s: r.s || 0, r: r.r || "", sp: r.sp || 0 }, entries: await D.entriesOf(env, user.uid, id) };
}
// the first rating gives the account its "My ratings" row; accounts kept up to date get it at the next update
async function firstRating(env, user) {
  if (user.settings.hasRatings) return;
  if (!await env.DB.prepare("SELECT 1 FROM ratings WHERE uid=? LIMIT 1").bind(user.uid).first()) return;
  user.settings.hasRatings = true;
  if (user.settings.autoBuild) user.settings.autoBuild = "changed";
  await S.saveSettings(env, user);
}

function sanitizeSettings(s, old = {}) {
  const out = S.mergeSettings(Object.fromEntries(Object.keys(S.DEFAULT_SETTINGS).filter(k => s[k] !== undefined).map(k => [k, s[k]])));      // nothing else that was sent is kept
  out.regions = [...new Set((s.regions || [s.region || "US"]).filter(r => /^[A-Z]{2}$/.test(r)))].slice(0, 200);
  if (!out.regions.length) out.regions = ["US"];
  out.region = out.regions[0];
  out.displayName = String(s.displayName || "").slice(0, 40);
  out.providers = normalizeProviders(s.providers).map(({ name, ids }) => ({ name, ids })).slice(0, 1500);
  out.microgenres = (s.microgenres || []).filter(x => MICROGENRES.some(m => m.id === x)).slice(0, 20);
  out.custom = (s.custom || []).slice(0, 15).map((c, i) => ({
    id: /^[\w-]{1,24}$/.test(c.id || "") ? c.id : "c" + Date.now().toString(36) + i, name: String(c.name || c.query || "").slice(0, 60),
    query: String(c.query || "").slice(0, 120), type: c.type === "series" ? "series" : "movie",
  })).filter(c => c.query);
  out.rows = Object.fromEntries(Object.keys(S.DEFAULT_SETTINGS.rows).map(k => [k, !!(s.rows || {})[k]]));
  for (const k of ["hideIgnored", "hideWatched", "shelveButton", "serviceRows", "serviceHome"]) out[k] = !!s[k];
  out.youtube = s.youtube !== false;
  out.moreSites = s.moreSites !== false;
  out.mgLinks = s.mgLinks !== false;
  out.autoUpdate = s.autoUpdate !== false;
  out.plainNames = !!s.plainNames;
  out.countFavs = s.countFavs !== false;
  out.shareReviews = !!s.shareReviews;
  out.subs = cleanSubs(s.subs, old.subs);
  return out;
}

// ── catalogs ─────────────────────────────────────────────────────────────────
// the separate list dropdowns; an old-style single "genre" value is passed as legacy
function listF(extra) {
  const known = ["Shuffle", "Oldest added", "Release year", "TMDB rating", "A–Z"];
  const legacy = extra.genre && (known.includes(extra.genre) || /^(Decade|Language): |^Rated \d\+$/.test(extra.genre)) ? extra.genre : "";
  return { legacy, genre: legacy ? null : extra.genre, and: extra.and, year: extra.year, language: extra.language,
    show: extra.show, sort: extra.sort_by, search: extra.search, microgenre: extra.microgenre, batch: extra.import };
}

// 🎲 two microgenres that some titles share, picked at random: a tile that names them, then the titles that are in both
const SURPRISE_ME = /^\s*(surprise( me)?|random (mix|genres?))\s*$/i;
async function surpriseRow(env, user, type, pick) {
  const g = pick && pick !== SURPRISE_ANY ? genreId(type, pick) : null, x = await surprise(env, type, g || null);
  if (!x) return [];
  const excl = await S.excludedIds(env, { ...user, settings: { ...user.settings, hideWatched: false } });
  return [tileMeta(env.ORIGIN, user, `myc:mix:${x.a}:${x.b}`), ...x.items.filter(i => !excl.has(i.id)).slice(0, 99).map(i => ({ id: i.id, type, name: i.name, posterShape: "poster",
    poster: `https://images.metahub.space/poster/small/${i.id}/img`, releaseInfo: i.year || undefined }))].filter(Boolean);
}
async function catalog(env, user, type, id, extra) {
  const skip = +extra.skip || 0;
  if (id === "surprise") return skip ? [] : surpriseRow(env, user, type, extra.genre);
  if (id === "mix" && SURPRISE_ME.test(extra.search || "")) return skip ? [] : surpriseRow(env, user, type, null);
  if (id.startsWith("list.")) {
    const list = id.slice(5);
    if (!S.isListKey(list)) return [];
    // with Stremio connected, anything finished in Stremio joins Watched before the row is built
    // (at most every 10 minutes), so Library's "Not watched yet" and Watched stay current on their own
    if (user.auth_enc && (list === "library" || list === "watched")) { try { await S.refreshHistory(env, user); } catch { /* use what we have */ } }
    const hide = list === "library" ? [...(user.settings.hideWatched ? ["watched"] : []), ...(user.settings.hideIgnored ? ["ignore", "blacklist"] : [])] : [];
    return S.listPage(env, user, list, type, { skip, hide, f: listF(extra) });
  }
  if (id === "hist") {
    try { await S.refreshHistory(env, user); } catch { /* show the cached copy */ }
    return S.historyPage(env, user, type, extra.genre, skip);
  }
  if (id === "rated") return D.ratedRow(env, user.uid, type, extra, skip);
  if (id === "titles") return titleSearch(env, type, extra.search, skip);
  if (id === "director" || id === "actor") return (await isTitle(env, extra.search, "movie")) ? [] : people(env, id, extra.search, skip);
  // the 🍄 Mycelium row: import, settings, your lists, then one tile per microgenre family (opens it in Discover)
  if (id === "tools") return skip ? [] : [...(user.settings.servedBuild !== BUILD ? ["myc:tool:update"] : []),
    ...["diary", "import", "settings", "lists", "guide"].map(k => "myc:tool:" + k), ...FAMILIES.map(([f]) => "myc:fam:" + f)]
    .map(k => tileMeta(env.ORIGIN, user, k)).filter(Boolean);
  if (id === "import") {
    const m = (extra.search || "").match(/https?:\/\/\S+/);
    if (!m || skip) return [];
    return [tileMeta(env.ORIGIN, user, "myc:import:" + b64u(m[0]))];
  }

  // one of your own microgenres that you fill by hand
  if (id === "mgf.mine" && extra.microgenre) {
    const own = (await S.getLists(env, user.uid)).find(l => l.mg && l.name === extra.microgenre);
    if (own) return S.listPage(env, user, "l:" + own.lid, type, { skip });
  }

  const budget = newBudget();
  const c = { env, settings: user.settings, budget, uid: user.uid };
  const dot = id.indexOf(".");
  const [kind, arg] = dot > 0 ? [id.slice(0, dot), id.slice(dot + 1)] : [id, null];
  let spec = null;
  // whole catalogues and canons (a studio, a channel, a festival's winners, someone's favourites, a decade's hits) show
  // everything, watched or not; discovery rows still leave out what you've seen
  // Discover's lists (microgenres, studios, channels, streaming services, wars) are complete: they show everything,
  // watched or not. "Keep watched titles out" only applies to the Library row and Home's discovery rows.
  let canon = ["svc", "prov", "war", "prej", "mgf", "mg"].includes(kind);
  if (kind === "popular") spec = BUILDERS.popular(type, extra, c);
  else if (kind === "cinema") spec = await BUILDERS.cinema(type, extra, c);
  else if (kind === "digital") spec = BUILDERS.digital(type, extra, c);
  else if (kind === "favs") spec = { static: await favourites(env, type) };
  else if (kind === "gems") spec = BUILDERS.gems(type, extra, c);
  else if (kind === "browse") spec = BUILDERS.browse(type, extra, c);
  else if (kind === "prov") spec = await BUILDERS.provider(type, extra, c, arg);
  else if (kind === "svc") spec = await BUILDERS.allServices(type, extra, c);
  else if (kind === "rec") {
    // what you finished in Stremio since the last look joins Watched first, so For you drops it
    if (user.auth_enc) { try { await S.refreshHistory(env, user, { maxFetch: 150 }); } catch { /* use what we have */ } }
    spec = await BUILDERS.forYou(type, extra, c);
  }
  else if (kind === "mgf") {                     // a family hub: the microgenre comes from its dropdown
    const m = arg === "mine" ? null : mgByName(extra.microgenre, type, arg);
    if (m && m.feed) return skip ? [] : [feedTile(m.feed, await feedVideos(m.feed).catch(() => []))];
    if (m) { spec = BUILDERS.microgenre(type, extra, c, m.id); canon = true; }
    // a studio's or channel's whole catalogue, from Wikipedia's lists and Wikidata, before TMDB's own credits
    const catKeys = m ? [m.id, ...(m.aliases || [])].map(x => x + "|" + type).filter(k => CAT_ROWS.has(k)) : [];
    if (m && spec && catKeys.length) {
      const cat = homeFirst(m.id, (await Promise.all(catKeys.map(k => S.catalogueItems(env, k)))).flat());
      if (cat.length) { const have = new Set((spec.static || []).map(x => x.id)); spec = { ...spec, static: [...(spec.static || []), ...cat.filter(x => !have.has(x.id))] }; }
    }
    // festival and award rows: this year's winners and nominees (added by the awards timer) before the starting list
    if (m && spec && AWARD_IDS.has(m.id)) {
      const live = await awardItems(env, m.id).catch(() => []);
      const have = new Set(live.map(x => x.id));
      spec = { ...spec, static: [...live, ...(spec.static || []).filter(x => !have.has(x.id))] };
    }
    else if (arg === "mine" || /^✎ /.test(extra.microgenre || "")) {      // one of your own genres (✎ Your own genres)
      const cu = (user.settings.custom || []).find(x => (x.name || x.query) === extra.microgenre || "✎ " + (x.name || x.query) + " (yours)" === extra.microgenre);
      if (cu) spec = await BUILDERS.mixer(type, { ...extra, microgenre: undefined, search: cu.query }, c);
    }
  }
  else if (kind === "mg") { spec = BUILDERS.microgenre(type, extra, c, arg); canon = true; }
  else if (kind === "war" || kind === "prej") {
    spec = sidesSpec(type, id, extra);
    // "All sides": the War family's hand-picked films for that war first
    const mg = kind === "war" && (!extra.side || extra.side === SIDE_ALL) && !extra.kind && !extra.year && MICROGENRES.find(m => m.side === arg && m.type === type && m.items);
    if (spec && mg) { const have = new Set(mg.items.map(x => x.id)); spec = { ...spec, static: [...mg.items, ...(spec.static || []).filter(x => !have.has(x.id))] }; }
    if (spec && kind === "war" && arg !== "other") {
      const have = new Set((spec.static || []).map(x => x.id)), more = warMore(arg, extra, await S.sortedItems(env, id + (type === "series" ? "-series" : ""))).filter(x => !have.has(x.id));
      if (!spec.path) spec = { static: [...(spec.static || []), ...more] }; else if (more.length) spec = { ...spec, more };
    }
  }
  // quiet when what you typed is a title, unless it is also exactly a genre of ours ("vampires")
  else if (kind === "mix") spec = (await isTitle(env, extra.search, type)) && !(n => n.ids.length && !n.left.trim())(await namedGenres(env, extra.search, type)) ? null : await BUILDERS.mixer(type, { ...extra, fromSearch: true }, c);
  else if (kind === "custom") {
    const cu = (user.settings.custom || []).find(x => x.id === arg);
    if (cu) spec = await BUILDERS.mixer(type, { ...extra, search: cu.query }, c);
  }
  // titles TMDB never tagged, sorted into this microgenre: after the picks of a hand-picked row, woven into TMDB's pages of the others
  const own = kind === "mgf" && arg !== "mine" ? mgByName(extra.microgenre, type, arg) : kind === "mg" ? MG_BY_ID[arg] : null;
  if (!spec || (!spec.path && spec.static && !spec.static.length && !(own && own.stored))) return [];
  if (own && !own.future && (spec.path || spec.static)) {
    const have = new Set((spec.static || []).map(x => x.id)), more = homeFirst(own.id, [...(own.more || []), ...await S.sortedItems(env, own.id)]).filter(x => !have.has(x.id) && have.add(x.id));
    if (more.length) spec = spec.path ? { ...spec, more } : { ...spec, static: [...spec.static, ...more] };
  }
  // with a dropdown filter picked, hand-picked titles can't be filtered by genre or country: use TMDB's results,
  // or (for rows that are only hand-picked) filter them by year
  // dropdown filters apply to the hand-picked titles too (their countries and genres are on file), then TMDB's
  if ((spec.static || spec.more) && (extra.genre || extra.year || extra.country || extra.sort_by)) {
    const y = String(extra.year || ""), dec = /^\d{3}0s$/.test(y);
    const gid = extra.genre ? String(genreId(type, extra.genre) || "") : "";
    const cc = extra.country ? String(COUNTRIES_BY_NAME[extra.country] || WIDE_COUNTRIES[extra.country] || "").split("|") : [];
    const fits = x => {
      const [c = "", g = ""] = x.meta || ITEM_META[x.id] || [];
      if (y && !(dec ? String(x.year || "").startsWith(y.slice(0, 3)) : String(x.year) === y)) return false;
      if (gid && !g.split("|").includes(gid)) return false;
      if (cc.length && cc[0] && !c.split("|").some(v => cc.includes(v))) return false;
      return true;
    };
    for (const k of ["static", "more"]) if (spec[k]) {
      spec[k] = spec[k].filter(fits);
      if (extra.sort_by === "Newest") spec[k].sort((a, b) => (+b.year || 0) - (+a.year || 0));
      if (extra.sort_by === "Oldest") spec[k].sort((a, b) => (+a.year || 0) - (+b.year || 0));
      if (!spec[k].length && (spec.path || k === "more")) delete spec[k];
    }
  }
  if (spec.static) {
    // hand-picked titles stay even when watched (only hidden/ignored ones go); TMDB's extras follow the usual rule
    const excl = await S.excludedIds(env, { ...user, settings: { ...user.settings, hideWatched: false } });
    const st = spec.static.filter(x => !excl.has(x.id));
    const picked = st.slice(skip, skip + 100).map(x => itemMeta(type, x));
    if (!spec.path || picked.length >= 20) return picked;
    // after the hand-picked titles, the rest of TMDB's matches (on the same page when only a few were picked)
    const sopts = { budget, exclude: canon ? excl : await S.excludedIds(env, user), alsoSkip: [...spec.static.map(x => x.id), ...(spec.more || []).map(x => x.id), ...(spec.alsoSkip || [])] };
    let sp = spec.params;
    for (const alt of spec.fallbacks || []) { if ((await pagedCatalog(env, type, spec.path, sp, 0, sopts)).length) break; sp = alt; }
    return [...picked, ...await woven(type, at => pagedCatalog(env, type, spec.path, sp, at, sopts), Math.max(0, skip - st.length), (spec.more || []).filter(x => !excl.has(x.id)))];
  }
  const opts = { budget, alsoSkip: spec.more ? [...spec.more.map(x => x.id), ...(spec.alsoSkip || [])] : spec.alsoSkip, keep: spec.keep, exclude: kind === "rec" ? await S.savedIds(env, user.uid)
    : await S.excludedIds(env, canon ? { ...user, settings: { ...user.settings, hideWatched: false } } : user) };
  let params = spec.params;
  for (const alt of spec.fallbacks || []) {
    if ((await pagedCatalog(env, type, spec.path, params, 0, opts)).length) break;
    params = alt;
  }
  return woven(type, at => pagedCatalog(env, type, spec.path, params, at, opts), skip, (spec.more || []).filter(x => !opts.exclude.has(x.id)));
}
/** The films a title follows in spirit, and those that follow it, as links next to its genres. */
let anteNames;
function succLinks(note) {
  anteNames ||= [...new Set(ANTE_ROWS.flatMap(r => r.items.map(x => x.name)))].sort((a, b) => b.length - a.length);
  const out = [], link = (category, name) => out.push({ name, category, url: "stremio:///search?search=" + encodeURIComponent(name) });
  for (const line of note.split("\n")) {
    const to = /^↪ Spiritual successor to (.+?)\. Made by /.exec(line), by = /^↪ Spiritual successors?: (.+)\.$/.exec(line);
    if (to) { let t = to[1]; for (const n of anteNames) if (` ${t} `.includes(` ${n}`) && !/^\w/.test(t.slice(t.indexOf(n) + n.length))) { link("Spiritual antecedessor", n); t = t.replace(n, "|"); } }
    if (by) for (const m of by[1].matchAll(/(.+?) \(\d{4}\)(?:, |$)/g)) link("Spiritual successor", m[1]);
  }
  return out;
}
/** A channel's own country's series, then those whose country isn't on file, then what it bought in from abroad. */
function homeFirst(id, list) {
  const home = CH_HOME[id]; if (!home) return list;
  const at = home.split("|"), rank = x => { const c = (x.meta || ITEM_META[x.id] || [])[0]; return !c ? 1 : c.split("|").some(v => at.includes(v)) ? 0 : 2; };
  return [0, 1, 2].flatMap(r => list.filter(x => rank(x) === r));
}
const itemMeta = (type, x) => ({ id: x.id, type, name: x.name, posterShape: "poster",
  poster: x.poster || `https://images.metahub.space/poster/small/${x.id}/img`, releaseInfo: x.year || undefined });
/** TMDB's pages with ten sorted titles after every twenty of its own; what is left of them comes when TMDB runs out. */
async function woven(type, page, skip, more) {
  if (!more.length) return (await page(skip)).map(toMeta);
  const all = Math.ceil(more.length / 10) * PAGE + more.length;           // how many titles until the sorted ones are used up
  if (skip >= all) return (await page(skip - more.length)).map(toMeta);
  const n = Math.ceil(skip / (PAGE + 10)), got = await page(n * PAGE);
  if (n && !got.length) return [];
  return [...got.map(toMeta), ...more.slice(n * 10, got.length < PAGE ? undefined : n * 10 + 10).map(x => itemMeta(type, x))];
}

// 🔎 Titles: TMDB's title search (films or series), exact title matches first, then the best known
const normT = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
async function titleHits(env, q, type, budget) {
  if (!q || q.length < 2) return [];
  const kind = type === "series" ? "tv" : "movie";
  const r = (await tmdb(env, `/search/${kind}`, { query: q }, budget, 86400)).results || [];
  const exact = x => [x.title, x.name, x.original_title, x.original_name].some(n => n && normT(n) === normT(q));
  return r.sort((a, b) => (exact(b) - exact(a)) || ((b.vote_count || 0) - (a.vote_count || 0)));
}
async function isTitle(env, q, type) {
  try { const h = await titleHits(env, q, type, newBudget()); const x = h[0]; return !!x && [x.title, x.name].some(n => n && normT(n) === normT(q)) && (x.vote_count || 0) >= 20; }
  catch { return false; }
}
async function titleSearch(env, type, q, skip) {
  if (skip) return [];
  const budget = newBudget();
  const hits = (await titleHits(env, q, type, budget)).slice(0, 20);
  const map = await imdbMap(env, type === "series" ? "tv" : "movie", hits.map(x => x.id));
  return hits.filter(x => map.get(x.id)).map(x => ({ id: map.get(x.id), type, name: x.title || x.name,
    poster: x.poster_path ? "https://image.tmdb.org/t/p/w342" + x.poster_path : undefined, releaseInfo: (x.release_date || x.first_air_date || "").slice(0, 4) }));
}

// "Films by director" / "Films with actor" (search-only rows, from the offline tool)
async function people(env, role, q, skip) {
  if (!q) return [];
  const budget = newBudget();
  // only when the search is that person's name (so a film title doesn't pull up some actor's filmography)
  const norm = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
  const who = ((await tmdb(env, "/search/person", { query: q }, budget)).results || [])
    .find(p => norm(p.name) === norm(q) && (role === "director" ? p.known_for_department === "Directing" : p.known_for_department === "Acting"));
  if (!who) return [];
  const cr = await tmdb(env, `/person/${who.id}/movie_credits`, {}, budget, 86400);
  let list = role === "director" ? (cr.crew || []).filter(c => c.job === "Director") : (cr.cast || []);
  list = [...new Map(list.map(x => [x.id, x])).values()].sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0)).slice(skip, skip + 25);
  const out = [];
  const map = await imdbMap(env, "movie", list.map(x => x.id));
  for (const it of list) {
    const tt = map.get(it.id);
    if (tt) out.push({ id: tt, type: "movie", name: it.title, poster: it.poster_path ? "https://image.tmdb.org/t/p/w342" + it.poster_path : undefined,
                       posterShape: "poster", releaseInfo: (it.release_date || "").slice(0, 4) || undefined });
  }
  return out;
}

// ── shared ratings (public, read-only) ──────────────────────────────────────
async function share(env, origin, p) {
  const owner = await S.userByShare(env, p[1]);
  if (!owner) return json({ error: "unknown share link" }, 404);
  const who = owner.settings.displayName || "A friend";
  if (p[2] === "manifest.json") {
    return json({
      id: "community.myceliation.mycelium.share." + p[1], version: "0.3.0", name: `${who}'s picks`,
      description: `Films and series ${who} loved, liked and watched, via Mycelium.`, logo: origin + "/logo.svg",
      types: ["movie", "series"], resources: ["catalog"], idPrefixes: ["tt"],
      catalogs: [
        { type: "movie", id: "loved", name: `❤ ${who} loved & liked`, extra: [{ name: "skip" }] },
        { type: "series", id: "loved", name: `❤ ${who} loved & liked`, extra: [{ name: "skip" }] },
        { type: "movie", id: "watched", name: `✔ ${who} watched`, extra: [{ name: "skip" }] },
        { type: "series", id: "watched", name: `✔ ${who} watched`, extra: [{ name: "skip" }] },
      ],
    });
  }
  if (p[2] === "catalog") {
    const type = p[3], id = (p[4] || "").replace(/\.json$/, ""), extra = parseExtra((p[5] || "").replace(/\.json$/, ""));
    const skip = +extra.skip || 0;
    const metas = id === "loved" || id === "watched" ? await S.listPage(env, owner, id, type, { skip }) : [];
    return json({ metas }, 200, { "cache-control": "max-age=300" });
  }
  const loved = [...await S.listPage(env, owner, "loved", "movie", { limit: 200 }), ...await S.listPage(env, owner, "loved", "series", { limit: 200 })];
  const watched = [...await S.listPage(env, owner, "watched", "movie", { limit: 200 }), ...await S.listPage(env, owner, "watched", "series", { limit: 100 })];
  const reviews = owner.settings.shareReviews ? await D.ratingsPage(env, owner.uid, { reviews: true }) : [];
  return html(sharePage({ origin, share: p[1], who, watched, loved, reviews }));
}

// ── Mycelium tiles: things you can open from inside Stremio ─────────────────
const b64u = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = s => decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/"))));

function tile(origin, T, user, id) {
  const base = `${origin}/${T}`;
  if (id === "myc:tool:diary") return { name: "My film diary", poster: `${origin}/tile/diary.svg`, action: "Open my diary",
    url: `${base}/diary`, description: "What you watched and when, your ratings and reviews, and your own microgenres. Bring in a Letterboxd export, or take yours out." };
  if (id === "myc:tool:guide") return { name: "How to use Mycelium", poster: `${origin}/tile/guide.svg`, action: "Open the guide",
    url: `${base}/guide`, description: "Short steps: updating, rating and reviewing, your own microgenres, bringing in Letterboxd and sending your diary there." };
  if (id === "myc:tool:import") return { name: "Import a list", poster: `${origin}/tile/import.svg`, action: "Open the list importer",
    url: `${base}/import`, description: "Paste a Letterboxd, IMDb, TMDB or Wikipedia list (or any page that mentions films) and add it to your Library, Watched, a shelf or one of your lists.\n\nTip: paste a list link straight into Stremio's search and an import tile appears." };
  if (id === "myc:tool:update") return { name: "Update Mycelium", poster: `${origin}/tile/settings.svg`, action: "Open the update button",
    url: `${base}/configure#install`, description: "Mycelium has new lists, rows or dropdowns since Stremio installed it. Stremio keeps the copy it installed, so open settings and press Install everything (one Stremio code).\n\nConnect your Stremio account there and future updates arrive by themselves." };
  if (id === "myc:tool:settings") return { name: "Settings", poster: `${origin}/tile/settings.svg`, action: "Open Mycelium settings",
    url: `${base}/configure`, description: "Rows, streaming services and regions, Stremio account, sharing what you loved and watched." };
  if (id === "myc:tool:lists") return { name: "Your lists", poster: `${origin}/tile/lists.svg`, action: "Open your named lists",
    url: `${base}/configure#lists`, description: "Make, rename and fill your own lists, and choose which ones show as rows." };
  if (id.startsWith("myc:fam:")) {
    const old = id.slice(8), fam = INSIDE[old] || old, f = FAMILIES.find(([k]) => k === fam);
    if (!f) return null;
    const hub = t => `stremio:///discover/${encodeURIComponent(`${base}/${mgPartPath(t, fam)}/${t}/manifest.json`)}/${t}/mgf.${fam}`;
    const n = MICROGENRES.filter(m => !m.allof && m.family === fam).length;
    return { name: f[1], poster: `${origin}/tile/fam-${fam}.svg`, action: "Open it in Discover (films)", url: hub("movie"), seriesUrl: hub("series"),
      description: `${n} microgenres. Opens the family in Discover: pick a microgenre, then genre, year and sort.` };
  }
  if (id.startsWith("myc:mix:")) {
    const [a, b] = id.slice(8).split(":").map(x => MG_BY_ID[x]);
    if (!a || !b) return null;
    const open = m => { const fam = familyOf(m); return `stremio:///discover/${encodeURIComponent(`${base}/${mgPartPath(m.type, fam)}/${m.type}/manifest.json`)}/${m.type}/mgf.${fam}?genre=${encodeURIComponent(m.name)}`; };
    return { name: `${a.name} × ${b.name}`, poster: `${origin}/tile/mix-${a.id}.${b.id}.svg`, action: `Open ${a.name} in Discover`, url: open(a), more: [[`Open ${b.name} in Discover`, open(b)]],
      description: `Every title in this row is in both of these microgenres:\n🍄 ${a.name}\n🍄 ${b.name}\n\nOpen the row again for another two.` };
  }
  if (id === "myc:tool:history") return { name: "Watch History add-on", poster: `${origin}/tile/history.svg`, action: "Set up Watch History",
    url: `${base}/history`, description: "A separate add-on with just your watched rows, merged with your Stremio history." };
  if (id === "myc:tool:share") return { name: "Share what I loved and watched", poster: `${origin}/tile/share.svg`, action: "Open my public page",
    url: `${origin}/u/${user.share}`, description: "A public page of what you loved, liked and watched, which friends can also install as rows." };
  if (id.startsWith("myc:import:")) {
    let link = "";
    try { link = unb64u(id.slice(11)); } catch { return null; }
    if (!/^https?:\/\//.test(link)) return null;
    return { name: "Import this list", poster: `${origin}/tile/import.svg`, action: "Choose where it goes, then review the matches",
      url: `${base}/import?url=${encodeURIComponent(link)}`, description: "Add every title from\n" + link + "\nto your Library, Watched, a shelf or a list. Opens the importer with the link filled in." };
  }
  return null;
}
function tileMeta(origin, user, id) {
  const t = tile(origin, user.token, user, id);
  return t && { id, type: "movie", name: t.name, poster: t.poster, posterShape: "poster", description: t.description };
}

// ── /ui/: Stremio's own web app with the Mycelium plugin built in ────────────
// The official desktop app can load it with --webui-url (see "Stremio with Mycelium.bat").
// Everything except the plugin comes straight from web.stremio.com, so it's always
// the current official interface.
const UPSTREAM = "https://web.stremio.com/";
async function ui(req, url) {
  if (url.pathname === "/ui") return Response.redirect(url.origin + "/ui/" + url.search + url.hash, 301);
  const rest = url.pathname.slice(4);
  if (rest === "mycelium.js") {
    return new Response(UI_PLUGIN, { headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "max-age=300" } });
  }
  spend();
  const up = await fetch(UPSTREAM + rest + url.search, {
    headers: { "user-agent": req.headers.get("user-agent") || "Mozilla/5.0", accept: req.headers.get("accept") || "*/*" },
    cf: { cacheEverything: true, cacheTtl: rest === "" || rest === "index.html" ? 600 : 86400 },
  });
  const headers = new Headers(up.headers);
  headers.delete("content-security-policy");
  headers.delete("content-length");
  if (rest === "" || rest === "index.html") {
    const page = (await up.text()).replace("</head>", '<script src="mycelium.js" defer></script></head>');
    headers.set("content-type", "text/html; charset=utf-8");
    headers.set("cache-control", "no-cache");
    return new Response(page, { status: up.status, headers });
  }
  return new Response(up.body, { status: up.status, headers });
}

// ── microgenres on title pages ──────────────────────────────────────────────
const GENRE_ID = { ...TV_GENRES, ...MOVIE_GENRES, "Science Fiction": 878, "TV Movie": 10770 };
const genreIds = names => (names || []).map(n => (typeof n === "number" ? n : GENRE_ID[n])).filter(Boolean);

/** Direct links only, for a title whose full film is known to be online: YouTube first, then at most two other sites. Every other place is behind one "Watch elsewhere" button. */
async function watchLinks(env, origin, T, type, id, user) {
  const out = [], [y, hosts] = await Promise.all([user.settings.youtube !== false ? S.youtubeOf(env, id) : null, user.settings.moreSites !== false ? hostsOf(env, id) : []]);
  if (y) out.push(y.store ? { name: "▶ YouTube", title: "On YouTube Movies\nTo rent, buy or watch with ads, depending on your country", externalUrl: "https://www.youtube.com/watch?v=" + y.vid }
    : { name: "▶ YouTube", title: "The full film is on YouTube\nPlay it here", ytId: y.vid });
  for (const [site, url] of hosts.slice(0, 2)) out.push({ name: "▶ " + site, title: `${type === "series" ? "Watch it on" : "The full film is on"} ${site}\nOpen it there`, externalUrl: url });
  if (user.settings.youtube !== false || user.settings.moreSites !== false)
    out.push({ name: "🔎 Elsewhere", title: `Watch elsewhere\nYouTube, Vimeo, Bilibili, archives and more${FANEDITS[id] ? ", and its fan edits" : ""}, on one page`, externalUrl: `${origin}/${T}/where/${type}/${id}` });
  return out;
}
/** Older versions put a button for each site on a title; Stremio may still hold those links. */
const SITES = { vimeo: 1, bilibili: 1, dailymotion: 1, archive: 1, fanedit: 1 };

/** A YouTube channel shown as a TV channel: the newest videos in its own public feed (YouTube lists 15), kept for three hours. */
async function feedVideos(key) {
  const f = FEEDS[key], ck = "feed:1:" + key;
  const hit = await cacheGet(ck);
  if (hit) return hit;
  spend();
  const r = await fetch("https://www.youtube.com/feeds/videos.xml?channel_id=" + f.channel, { headers: { "user-agent": "made-for-guy/1.0" } });
  if (!r.ok) return [];
  const un = s => s.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const out = (await r.text()).split("<entry>").slice(1).map(e => ({ vid: (e.match(/<yt:videoId>([\w-]{11})</) || [])[1], title: un((e.match(/<title>([^<]*)</) || [])[1] || ""), at: (e.match(/<published>([^<]+)</) || [])[1] })).filter(x => x.vid);
  if (out.length) await cachePut(ck, out, 3 * 3600);
  return out;
}
const feedTile = (key, vids) => ({ id: "myc:tv:" + key, type: "series", name: FEEDS[key].name, posterShape: "poster", poster: vids[0] ? `https://i.ytimg.com/vi/${vids[0].vid}/hqdefault.jpg` : undefined, description: FEEDS[key].about });
async function feedMeta(origin, id) {
  const key = id.split(":")[2];
  if (!FEEDS[key]) return null;
  const vids = await feedVideos(key).catch(() => []);
  return { ...feedTile(key, vids), background: origin + "/tile/bg.svg", videos: vids.map((v, i) => ({ id: `myc:tv:${key}:${v.vid}`, title: v.title, released: v.at, season: 1, episode: vids.length - i, thumbnail: `https://i.ytimg.com/vi/${v.vid}/mqdefault.jpg` })) };
}

async function cinemetaMeta(type, id) {
  const key = `cmeta:${type}:${id}`;
  const hit = await cacheGet(key);
  if (hit) return hit;
  spend();
  const r = await fetch(`https://v3-cinemeta.strem.io/meta/${type}/${id}.json`).catch(() => null);
  const meta = r && r.ok ? ((await r.json().catch(() => ({}))).meta || null) : null;
  if (meta) await cachePut(key, meta, 6 * 3600);
  return meta;
}

// what a title page calls each row: the part before the colon ("Christmas"), or the whole name when that is taken or says too little
function mgLabels(ms) {
  const seen = new Set();
  return ms.map(m => {
    let l = m.tag.replace(/:.*$/, "");
    if (l === "Authors" || seen.has(l)) l = m.tag;
    seen.add(l);
    return l;
  });
}

/** A title's microgenres, worked out once (TMDB keywords + genres) and kept with the title. */
async function microgenresOf(env, type, id, meta = null) {
  let mg = await S.titleMg(env, id);
  if (!mgCurrent(mg)) {
    const info = await titleInfo(env, type, id).catch(() => null);
    const found = info ? matchMicrogenres(type, info) : [];
    // the studio and channel catalogues it's in (Wikipedia lists + Wikidata), after the specific ones
    try {
      const r = await env.DB.prepare("SELECT DISTINCT row FROM cat_items WHERE row LIKE ? AND data LIKE ?").bind(`%|${type}`, `%"${id}"%`).all();
      for (const x of r.results || []) { const m = MG_BY_ID[x.row.split("|")[0]]; if (m && !found.includes(m)) found.push(m); }
    } catch { /* catalogues not loaded yet */ }
    // microgenres it is in by its description or by Wikidata; the "everything else" rows then no longer apply
    const read = (await S.sortedRowsOf(env, id)).map(x => MG_BY_ID[x]).filter(m => m && m.type === type && !found.includes(m));
    if (read.length) { for (let i = found.length - 1; i >= 0; i--) if (found[i].catchall) found.splice(i, 1); found.unshift(...read); }
    mg = mgString(found);
    if (meta && meta.name) await S.upsertTitles(env, [{ id, type, name: meta.name, year: String(meta.releaseInfo || meta.year || "").slice(0, 4),
      poster: meta.poster, genres: meta.genres || [], lang: info && info.lang, mg }]);
    else await S.setTitleMg(env, id, type, mg);
  }
  return mg.split("|").slice(1).filter(Boolean).map(x => MG_BY_ID[x]).filter(m => m && !m.hidden);
}

// ── every add-on of one copy, freshly built (step 3, Install everything, and the automatic updates all install this) ──
async function freshAddons(env, user, origin) {
  const T = user.token, lists = await S.getLists(env, user.uid);
  const fresh = { [`${origin}/${T}/manifest.json`]: buildManifest(user, origin, lists),
                  ...(user.settings.rows.historyAddon ? { [`${origin}/${T}/history/manifest.json`]: historyManifest(user, origin) } : {}) };
  if (user.settings.rows.library) for (const t of ["movie", "series"]) for (let i = 1; i <= libPartCount(user, t); i++) fresh[`${origin}/${T}/library${i > 1 ? i : ""}/${t}/manifest.json`] = libraryManifest(user, origin, t, i);
  // Discover's order: Library, ✎ your own genres + streaming & TV, the microgenre families, wars last
  for (const t of ["movie", "series"]) for (let i = 1; i <= svcPartCount(user, t, lists); i++) fresh[`${origin}/${T}/allservices${i > 1 ? i : ""}/${t}/manifest.json`] = allServicesManifest(user, origin, t, lists, i);
  for (const t of ["movie", "series"]) for (let i = 1; i <= mgPartCount(t); i++) fresh[`${origin}/${T}/microgenres${i > 1 ? i : ""}/${t}/manifest.json`] = microgenresManifest(user, origin, t, i);
  for (const t of ["movie", "series"]) fresh[`${origin}/${T}/sides/${t}/manifest.json`] = sidesManifest(user, origin, t);
  servicePacks(user, origin, lists).forEach((_, i) => { fresh[`${origin}/${T}/services/${i + 1}/manifest.json`] = packManifest(user, origin, lists, i + 1); });
  if (subsOn(user)) fresh[`${origin}/${T}/subs/manifest.json`] = subsManifest(origin);
  for (const k of Object.keys(fresh)) fresh[k] = tvSafe(user, fresh[k]);
  return fresh;
}
// Samsung and LG TV apps draw some emoji as empty boxes: with "plain names" on, row names lose their leading symbols
// (🍄 📺 📚 ✎ ⚔ …) and keep only the words.
const LEAD = /^[\p{Extended_Pictographic}\u2190-\u2BFF\uFE0F\u200D\s]+/u;
function tvSafe(user, m) {
  if (!m || !user || !user.settings || !user.settings.plainNames) return m;
  return { ...m, catalogs: (m.catalogs || []).map(c => ({ ...c, name: String(c.name || "").replace(LEAD, "") || c.name })) };
}

// ── automatic updates: a new version of the add-ons goes into the Stremio account of everyone who connected theirs,
// a few accounts per run (each takes about six of the run's 50 requests). Only where Mycelium is still installed.
// When to look: twice a day for the first week after a new version, then one day a week until the next one.
async function updateDay(env, at) {
  const row = await env.DB.prepare("SELECT v FROM site_stats WHERE k='release'").first(), rel = row ? JSON.parse(row.v) : {};
  if (rel.build !== BUILD) {
    await env.DB.prepare("INSERT OR REPLACE INTO site_stats (k, v) VALUES ('release', ?)").bind(JSON.stringify({ build: BUILD, at })).run();
    return true;
  }
  const days = Math.floor((at - rel.at) / 864e5);
  return days < 7 || days % 7 === 0;
}
// Only accounts that used an install or update button themselves (autoBuild is set then), and only where this very copy
// of Mycelium is still in the Stremio account: its own link there also says which address the site is on.
async function autoUpdate(env, max = 3) {
  const due = (await env.DB.prepare("SELECT uid FROM users INDEXED BY users_connected WHERE auth_enc IS NOT NULL "
    + "AND json_extract(settings,'$.autoBuild') IS NOT NULL AND json_extract(settings,'$.autoBuild') <> ? "
    + "AND COALESCE(json_extract(settings,'$.autoUpdate'),1) <> 0 ORDER BY RANDOM() LIMIT ?").bind(BUILD, max).all()).results || [];
  let updated = 0, skipped = 0, failed = 0;
  for (const { uid } of due) {
    if (!room(9)) break;
    const user = S.rowToUser(await env.DB.prepare("SELECT * FROM users WHERE uid=?").bind(uid).first());
    if (!user) continue;
    // counted before the work: a run that Cloudflare cuts short counts as a try too, so no account can block the others
    const tries = user.settings.autoTries = (user.settings.autoTries || 0) + 1;
    let done = true;
    await S.saveSettings(env, user).catch(() => {});
    if (tries <= 3) try {
      const key = await S.authKeyOf(env, user);
      const current = (await addonCollectionGet(key)).addons || [];
      const mine = current.find(a => [user.token, user.code].some(k => k && (a.transportUrl || "").includes(`/${k}/`)) && (a.manifest || {}).id !== SUBS_ID);
      if (!mine) skipped++;                     // they removed it, or use another copy: leave the account alone
      else {
        const origin = new URL(mine.transportUrl).origin;
        const r = await reorderAddons(key, "keep", [ADDON_ID, HISTORY_ID], await freshAddons(env, user, origin), { current });
        if (r.ok) { updated++; user.settings.servedBuild = BUILD; user.settings.origin = origin; } else skipped++;
      }
    } catch (e) {                               // Stremio was busy, or the sign-in ended: three tries, then wait for the next version
      failed++;
      done = tries >= 3;
      console.error("update", String(e && e.message || e).slice(0, 120));
    }
    if (done) { user.settings.autoBuild = BUILD; delete user.settings.autoTries; }
    await S.saveSettings(env, user).catch(() => {});
  }
  return { build: BUILD, due: due.length, updated, skipped, failed };
}

// ── how many copies Stremio used in the last seven days (days start at midnight UTC) ──
const today = () => Math.floor(Date.now() / 864e5);
async function countUsage(env) {
  const r = await env.DB.prepare("SELECT COUNT(*) week, COALESCE(SUM(seen >= ?), 0) today, MIN(seen) first FROM users WHERE seen IS NOT NULL AND seen > ?").bind(today(), today() - 7).first();
  const had = await env.DB.prepare("SELECT v FROM site_stats WHERE k='usage'").first();
  // "since": the first day anything was counted, so the page can say so until a full week has passed
  const since = (had && JSON.parse(had.v).since) || r.first || today();
  const u = { week: r.week, today: r.today, since, days: today() - since + 1, at: Date.now() };
  await env.DB.prepare("INSERT OR REPLACE INTO site_stats (k, v) VALUES ('usage', ?)").bind(JSON.stringify(u)).run();
  return u;
}
/** How many copies of Mycelium were used: totals only, counted again when the last count is over ten minutes old. */
async function usage(env) {
  const row = await env.DB.prepare("SELECT v FROM site_stats WHERE k='usage'").first().catch(() => null);
  let u = row ? JSON.parse(row.v) : null;
  if (!u || !(Date.now() - u.at < 6e5)) u = await countUsage(env).catch(() => u || { week: 0 });
  return { week: u.week, today: u.today, since: u.since, days: u.days };
}

// ── which services get Home rows: the six most popular (per TMDB) in your home region ──
async function ensureHomeServices(env, user) {
  const s = user.settings;
  const sig = `${s.region}:${(s.providers || []).length}`;
  if (s.homeServices && s.homeServicesFor === sig) return;
  const services = normalizeProviders(s.providers);
  let rank = {};
  try {
    const d = await tmdb(env, "/watch/providers/movie", { watch_region: s.region || "US" }, null, 86400);
    for (const x of d.results || []) rank[String(x.provider_id)] = (x.display_priorities || {})[s.region] ?? x.display_priority ?? 999;
  } catch { /* fall back to list order */ }
  const score = p => Math.min(999, ...String(p.ids[s.region] || "").split("|").filter(Boolean).map(id => rank[id] ?? 999));
  s.homeServices = services.map((p, i) => [p.key, score(p), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).slice(0, 6).map(x => x[0]);
  s.homeServicesFor = sig;
  await S.saveSettings(env, user);
}
