// Made for Guy. The guide only names buttons that exist, and its links go somewhere. Run: node test/guide.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { guideBody } from "../src/guide.js";

const pages = ["pages", "diarypages", "manifest", "index", "elsewhere"].map(f => readFileSync(`src/${f}.js`, "utf8")).join("\n");
const outside = ["Add-ons", "Configure", "Discover", "Settings", "Data", "Export your data", "Export now", "Trakt Scrobbling", "Authenticate", "🍄 Mycelium", "▶ Internet Archive"];   // Stremio's, Letterboxd's and Trakt's own names, and a button named after the site it opens
const html = guideBody({ token: "TOKEN" });
const buttons = [...html.matchAll(/<b>([^<]+)<\/b>/g)].map(m => m[1]).filter(b => !outside.includes(b) && !b.endsWith("."));
for (const b of new Set(buttons)) assert(pages.includes(b), "no such button: " + b);
for (const q of ["Keep them up to date by themselves", "Update Mycelium in Stremio, and put it first", "Lists and microgenres", "Your own genres", "Add to"]) assert(pages.includes(q), "no such text: " + q);
const ids = [...html.matchAll(/<section class="card" id="(\w+)"/g)].map(m => m[1]);
for (const m of html.matchAll(/href="#(\w+)"/g)) assert(ids.includes(m[1]));
for (const m of html.matchAll(/href="\/TOKEN\/(\w+)"/g)) assert(["configure", "diary", "import"].includes(m[1]));
for (const m of pages.matchAll(/guide#(\w+)/g)) assert(ids.includes(m[1]), "a page links to a missing part: " + m[1]);
assert(!guideBody({}).includes("undefined"));
console.log(`ok ${new Set(buttons).size} button names, ${ids.length} parts`);
