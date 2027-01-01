// Made for Guy.
// "How to use Mycelium": step-by-step help at /guide, and at /{token}/guide with links to your own pages.
// The button names here must match pages.js and diarypages.js; test/guide.mjs checks that they do.

const CSS = `<style>
.g ol{margin:10px 0 0 22px}.g li{margin:7px 0;padding-left:4px}.g section{scroll-margin-top:16px}
.g .toc{columns:2 240px;list-style:none;margin:8px 0 0}.g .toc li{margin:4px 0;padding:0}
.g .tip{border-left:3px solid var(--accent);padding:4px 0 4px 12px;margin-top:12px;color:var(--muted)}
</style>`;

/** [id, title, html]. "link" makes a link to one of your own pages, or plain text on the public page. */
const sections = link => [
  ["install", "Put Mycelium in Stremio", `<ol>
    <li>Open ${link("configure", "the Mycelium settings page")} on a phone or computer and press <b>Create my Mycelium</b>.</li>
    <li>Keep the address of the page that opens. It is private: anyone who has it can change your lists.</li>
    <li>Press <b>Install everything in Stremio</b>. Approve the code on Stremio's own page, with the account your TV uses.</li>
    <li>Open Stremio again. Everything you install is in your Stremio account, so your TV gets it too.</li></ol>
    <p class="tip">If the button doesn't work for you, use the links under "Or by link" in settings. Each add-on has two buttons: <b>Install in Stremio</b> opens the app, and <b>Copy link</b> gives you a short link to paste into the search box of Stremio's Add-ons page.</p>
    <p class="tip">For someone else's TV, or a second account, press <b>Install in a different Stremio account</b>.</p>
    <p class="tip">On a TV or Fire TV you don't install anything. If the new rows don't show, close Stremio completely and open it again.</p>`],
  ["update", "Get the newest version", `<ol>
    <li>In Stremio, open <b>Add-ons</b>, find Mycelium and choose <b>Configure</b>.</li>
    <li>Press <b>Install everything in Stremio</b>. You don't need to remove anything first, and your lists stay.</li></ol>
    <p class="tip">To skip this in future, leave "Keep them up to date by themselves" ticked when you press the button.</p>`],
  ["genres", "Find films by microgenre", `<ol>
    <li>In Stremio, open <b>Discover</b>.</li>
    <li>Choose Movie or Series, then a Mycelium list, such as horror.</li>
    <li>Open the last dropdown and choose a microgenre.</li></ol>
    <p>Can't decide? In Discover, choose <b>🎲 Surprise me</b>. It picks two microgenres at random and shows the titles that are in both, such as nuns and folk horror. Open it again for another two. On a TV, search for "surprise me".</p>
    <p class="tip">You can also mix genres yourself in Stremio's search. Use the names of the microgenres, plain genres, countries, languages and years: "folk horror comedy", "bengali detectives", "vampires 1980s". If nothing fits every word, the row stays empty.</p>`],
  ["rate", "Rate and review a film", `<ol>
    <li>In Stremio, open the film. In the list of streams, choose <b>🍄 Mycelium</b>. A web page opens.</li>
    <li>Tap the stars. The left half of a star gives half a star. The rating saves at once.</li>
    <li>To keep more, write a review, choose the day you watched it and press <b>Save</b>.</li></ol>
    <p class="tip">Easier from a phone or computer than a TV. You can also search for any film in ${link("diary", "your film diary")}.</p>`],
  ["see", "See your rating on the film's page", `<p>Your stars, the last day you watched the film and your review show at the top of its description. Stremio takes the description from the add-on that is highest in your list, so Mycelium has to be above Cinemeta.</p><ol>
    <li>Open ${link("configure", "settings")} and go to "Update Mycelium in Stremio, and put it first".</li>
    <li>Press <b>Update and move to the very top</b>, and approve the code if it asks for one.</li>
    <li>Close Stremio and open it again.</li></ol>`],
  ["yt", "Find a film that is free online", `<ol>
    <li>In Stremio, open the film and look at the list of streams.</li>
    <li>If you see <b>▶ YouTube</b>, <b>▶ Internet Archive</b> or another site's name, the full film is there. Choose it to watch.</li>
    <li>For everything else, choose <b>🔎 Elsewhere</b>. It opens one page with a button for each video site, archive and free service. Each button searches that site for you.</li></ol>
    <p class="tip">Short films, silent films and older films are the most likely to be there. You can turn these off in ${link("configure", "settings")}.</p>`],
  ["mg", "Make your own microgenre", `<ol>
    <li>Open ${link("diary", "your film diary")} and choose <b>My microgenres</b>.</li>
    <li>Type a name, such as Swampcore, and press <b>Make it</b>.</li>
    <li>Open a film's Mycelium page and tap the name of your microgenre under "Lists and microgenres".</li>
    <li>For a new microgenre, press <b>Install everything in Stremio</b> in settings once. It is then in Discover, under "Your own genres".</li></ol>`],
  ["lbin", "Bring your Letterboxd diary into Mycelium", `<ol>
    <li>Sign in on the Letterboxd website. Open <b>Settings</b>, then the <b>Data</b> tab, and choose <b>Export your data</b>. A ZIP file downloads. You don't need to unzip it.</li>
    <li>Open ${link("diary", "your film diary")} and choose <b>Import and export</b>.</li>
    <li>Choose the ZIP file and press <b>Bring it in</b>. Keep the page open until it says Done.</li></ol>
    <p class="tip">This brings in your diary dates, ratings, reviews, tags and watched films. Ratings and reviews you already have in Mycelium stay as they are, unless you tick the box to use Letterboxd's. You can do it again later with a newer ZIP: nothing is added twice.</p>`],
  ["lbout", "Send your Mycelium diary to Letterboxd", `<ol>
    <li>Open ${link("diary", "your film diary")} and choose <b>Import and export</b>.</li>
    <li>The first time, press <b>Everything</b>. After that, press <b>What's new since last time</b>. A CSV file downloads.</li>
    <li>Open <a href="https://letterboxd.com/import/" target="_blank" rel="noopener">letterboxd.com/import</a>, choose the file, check the films it found, and confirm.</li></ol>
    <p class="tip">Films only; series are left out. Letterboxd explains its side in <a href="https://letterboxd.com/about/importing-data/" target="_blank" rel="noopener">Importing your data</a>.</p>`],
  ["trakt", "Use Trakt with Mycelium (optional)", `<p>Trakt is a website that keeps a record of the films and series you watch. Mycelium does the same job on its own, so you only need this if you already use Trakt.</p>
    <h3 style="margin-top:10px">Bring your Trakt history in</h3><ol>
    <li>Sign in on the Trakt website. Open <b>Settings</b>, then <b>Data</b>, and choose <b>Export now</b>. A ZIP file downloads. You don't need to unzip it.</li>
    <li>Open ${link("diary", "your film diary")} and choose <b>Import and export</b>.</li>
    <li>Under "Trakt", choose the ZIP file and press <b>Bring it in</b>. Keep the page open until it says Done.</li></ol>
    <h3 style="margin-top:10px">Send your Mycelium diary to Trakt</h3><ol>
    <li>In the same place, press <b>Make a file for Trakt</b>.</li>
    <li>On Trakt, open <b>Settings</b>, then <b>Data</b>, and import the file. Check a few titles afterwards.</li></ol>
    <h3 style="margin-top:10px">Let Stremio tell Trakt what you watch</h3><ol>
    <li>Open <a href="https://web.stremio.com/" target="_blank" rel="noopener">web.stremio.com</a> and sign in to Stremio.</li>
    <li>Open <b>Settings</b>, find <b>Trakt Scrobbling</b>, choose <b>Authenticate</b>, and say yes on Trakt's page.</li></ol>
    <p class="tip">This last part is between Stremio and Trakt. Mycelium never sees your Trakt account.</p>`],
  ["lists", "Bring in a list or watchlist", `<ol>
    <li>Open ${link("import", "Import a list")}.</li>
    <li>Paste a link to a public Letterboxd, TMDB or Wikipedia list. For IMDb, use the CSV file from its Export button, or copy the whole page and paste the text.</li>
    <li>Under "Add to", choose where the titles go, or choose <b>New list…</b>. Press <b>Find titles</b>.</li>
    <li>Look through the matches and press <b>Add selected</b>.</li></ol>
    <p class="tip">For your Letterboxd watchlist, open the export ZIP and upload watchlist.csv here. The film diary doesn't bring in the watchlist.</p>`],
  ["help", "If something doesn't work", `<ul style="margin:10px 0 0 22px">
    <li><b>A new row or microgenre isn't in Stremio.</b> Stremio keeps the version it installed. Press <b>Install everything in Stremio</b> in settings, then close Stremio and open it again.</li>
    <li><b>There is no "My ratings" row.</b> It appears after your first rating and the next update.</li>
    <li><b>Letterboxd stopped part of the way through a list.</b> Letterboxd limits how fast its pages can be read. Import the same link again later; titles you have are skipped.</li>
    <li><b>Some films weren't found.</b> The diary import shows their names at the end. Search for them in the film diary and add them there.</li></ul>`],
];

export function guideBody({ token = "" }) {
  const link = (to, text) => token ? `<a href="/${token}/${to}">${text}</a>` : to === "configure" ? `<a href="/configure">${text}</a>` : `<b>${text}</b>`;
  const all = sections(link);
  return `${CSS}<div class="wrap g">
<h1><img src="/logo.svg" alt="">How to use Mycelium</h1>
<p class="lead">Short steps for each thing you can do.${token ? "" : " To get to your own diary and import page, open Mycelium's settings from Stremio: Add-ons, Mycelium, Configure."}</p>
<nav class="card" aria-label="On this page"><ul class="toc">${all.map(([id, t]) => `<li><a href="#${id}">${t}</a></li>`).join("")}</ul></nav>
${all.map(([id, t, h]) => `<section class="card" id="${id}"><h2>${t}</h2>${h}</section>`).join("\n")}
<p class="note"><a href="/${token ? token + "/" : ""}configure">← Back to settings</a></p></div>`;
}
