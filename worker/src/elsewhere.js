// Made for Guy. "Watch elsewhere": one button on a title that opens a page with every other place to look, instead of a button for each site.
// Full films known to be hosted somewhere come from Wikidata (CC0), checked by versions/_res/hostcheck25.py and loaded from hosts.sql.
const BUCKETS = 499, e = encodeURIComponent, esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** [[site, address], …] for one title; the table holds many titles to a row, so loading it costs few writes. */
export async function hostsOf(env, id) {
  try { const r = await env.DB.prepare("SELECT data FROM hosts WHERE b=?").bind(parseInt(id.slice(2), 10) % BUCKETS).first(); return (r && JSON.parse(r.data)[id]) || []; } catch { return []; }
}

// [site, address, which name to look for: "t" the title, "ty" title and year, "o" the title in its own language]
const PLACES = [
  ["Video sites", [["YouTube", "https://www.youtube.com/results?search_query=", "ty"], ["Vimeo", "https://vimeo.com/search?q=", "ty"], ["Dailymotion", q => `https://www.dailymotion.com/search/${q}/videos`, "ty"],
    ["Odysee", "https://odysee.com/$/search?q=", "ty"], ["PeerTube", "https://sepiasearch.org/search?search=", "t"]]],
  ["Archives and public collections", [["Internet Archive", "https://archive.org/search?query=", "t"], ["Wikimedia Commons", "https://commons.wikimedia.org/w/index.php?title=Special:MediaSearch&type=video&search=", "t"],
    ["Library of Congress", "https://www.loc.gov/film-and-videos/?q=", "t"], ["National Film Board of Canada", "https://www.nfb.ca/search/?q=", "t"], ["BFI Player", "https://player.bfi.org.uk/search?q=", "t"], ["Arte", "https://www.arte.tv/en/search/?q=", "t"]]],
  ["China, Japan and Korea", [["Bilibili", "https://search.bilibili.com/all?keyword=", "o"], ["Niconico", "https://www.nicovideo.jp/search/", "o"], ["Youku", "https://so.youku.com/search_video/q_", "o"],
    ["iQIYI", "https://www.iq.com/search?query=", "t"], ["Tencent Video", "https://v.qq.com/x/search/?q=", "o"], ["Naver TV", "https://tv.naver.com/search/clip?query=", "o"]]],
  ["Russia and nearby", [["Rutube", "https://rutube.ru/search/?query=", "o"], ["VK Video", "https://vkvideo.ru/?q=", "o"], ["Dzen", "https://dzen.ru/search?query=", "o"], ["OK.ru", "https://ok.ru/video/search?st.query=", "o"]]],
  ["Free with adverts, or to rent", [["Tubi", "https://tubitv.com/search/", "t"], ["Plex", "https://watch.plex.tv/search?q=", "t"], ["JustWatch: every service", "https://www.justwatch.com/us/search?q=", "t"]]]];

export function elsewherePage({ name, own, year, direct = [], fan }) {
  const word = { t: name, ty: [name, year].filter(Boolean).join(" "), o: own || name };
  const a = (label, url, cls = "") => `<a class="btn ${cls}" href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`;
  return `<main class="wrap"><h1>${esc(name)}${year ? ` <span style="font-weight:400;opacity:.7">${esc(year)}</span>` : ""}</h1>
  ${direct.length ? `<section class="card"><h2>The full film is here</h2><div class="row">${direct.map(([s, u]) => a("▶ " + s, u, "primary")).join(" ")}</div></section>` : `<p class="lead">No full copy is on file for this title, but any of these may have it. Each button opens that site's own search.</p>`}
  ${fan ? `<section class="card"><h2>Fan edits</h2><p class="note">${esc(fan)}</p><div class="row">${a("Look for them on the web", "https://duckduckgo.com/?q=" + e(`${name} fan edit ${String(fan).split(/[,:]/)[0]}`))}</div></section>` : ""}
  ${PLACES.map(([t, l]) => `<section class="card"><h2>${esc(t)}</h2><div class="row" style="flex-wrap:wrap">${l.map(([s, u, k]) => a(s, typeof u === "function" ? u(e(word[k])) : u + e(word[k]))).join(" ")}</div></section>`).join("\n  ")}
  </main>`;
}
