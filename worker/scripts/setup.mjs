// One-time (and repeatable) deploy of Mycelium to your Cloudflare account.
// Run via deploy.bat on Windows, or `node scripts/setup.mjs` anywhere.
import { execSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";

import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));   // handles spaces in the folder path
process.chdir(root);
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const run = (args, opts = {}) => spawnSync(npx, ["wrangler", ...args], { stdio: "inherit", shell: process.platform === "win32", ...opts });
const capture = (args, input = "") => {
  const r = spawnSync(npx, ["wrangler", ...args], { input, encoding: "utf8", shell: process.platform === "win32" });
  return (r.stdout || "") + (r.stderr || "");
};
const ask = async q => { const rl = createInterface({ input: process.stdin, output: process.stdout }); const a = await rl.question(q); rl.close(); return a.trim(); };

console.log("\n== Mycelium deploy ==\n");
if (!existsSync("node_modules/wrangler")) { console.log("Installing wrangler…"); execSync("npm install --silent", { stdio: "inherit" }); }

// 1. sign in to Cloudflare (opens the browser the first time)
const who = capture(["whoami"]);
if (/not authenticated|You are not logged in/i.test(who)) run(["login"]);

// 2. D1 database (once) + schema migrations (every run; already-applied ones are skipped)
let toml = readFileSync("wrangler.toml", "utf8");
if (toml.includes("REPLACE_WITH_D1_ID")) {
  console.log("Creating the database…");
  const out = capture(["d1", "create", "mycelium"], "n\n");
  const id = (out.match(/database_id\s*=\s*"([0-9a-f-]{36})"/) || out.match(/"database_id":\s*"([0-9a-f-]{36})"/) || [])[1];
  if (!id) { console.error(out); throw new Error("Couldn't read the database id from wrangler's output (above)."); }
  toml = toml.replace("REPLACE_WITH_D1_ID", id);
  writeFileSync("wrangler.toml", toml);
  console.log("Database id saved to wrangler.toml:", id);
}
console.log("Applying database schema…");
console.log(capture(["d1", "migrations", "apply", "mycelium", "--remote"], "y\n"));

// 2b. whole studio and channel catalogues (catalogues.sql): loaded again only when the file changed
// and the genre mixer's lists (mixrows.sql, not in the repository: without it the mixer works from TMDB's tags alone)
for (const [file, mark, what] of [["catalogues.sql", ".catalogues-loaded", "studio and channel catalogues"], ["mixrows.sql", ".mixrows-loaded", "genre mixer's lists"],
  ["sorted.sql", ".sorted-loaded", "titles TMDB never tagged"], ["youtube.sql", ".youtube-loaded", "films on YouTube"], ["hosts.sql", ".hosts-loaded", "films on other video sites"]]) {
  if (!existsSync(file)) continue;
  const { createHash } = await import("crypto");
  const sum = createHash("sha1").update(readFileSync(file)).digest("hex");
  if (!existsSync(mark) || readFileSync(mark, "utf8").trim() !== sum) {
    console.log(`Loading the ${what} (a minute or two)…`);
    const r = run(["d1", "execute", "mycelium", "--remote", `--file=${file}`, "--yes"]);
    if (r.status === 0) writeFileSync(mark, sum); else console.log(`The ${what} didn't load; everything else still works. Run step 1 again later.`);
  }
}

// 3. bundle the in-app plugin, then deploy the code
execSync("node scripts/build-ui.mjs", { stdio: "inherit" });
execSync("node scripts/stamp.mjs", { stdio: "inherit" });    // after the plugin is bundled into src/
// 3b. deploy the code
console.log("\nDeploying…");
execSync("node scripts/pack.mjs", { stdio: "inherit" });
const dep = run(["deploy", ".packed/src/index.js"]);
if (dep.status !== 0) process.exit(dep.status || 1);

// 4. secrets (only asked for if missing)
const secrets = capture(["secret", "list"]);
if (!secrets.includes("TMDB_KEY")) {
  let key = "";
  try { key = (readFileSync("../.env", "utf8").match(/^TMDB_API_KEY=(.+)$/m) || [])[1]?.trim() || ""; } catch {}
  if (!key) key = await ask("TMDB API key (free at https://www.themoviedb.org/settings/api): ");
  console.log(capture(["secret", "put", "TMDB_KEY"], key + "\n"));
}
if (!secrets.includes("AUTH_SECRET")) {
  console.log(capture(["secret", "put", "AUTH_SECRET"], randomBytes(32).toString("base64url") + "\n"));
  console.log("AUTH_SECRET created. Keep it: changing it signs everyone out.");
}
// 4b. optional subtitle-site keys (fallbacks for viewers who haven't pasted their own), from api-keys.json in the
// Claude folder if it is there. Names it may use: SUBDL_API_KEY, SUBSOURCE_API_KEY, WYZIE_API_KEY.
try {
  const keys = JSON.parse(readFileSync(new URL("../../../../api-keys.json", import.meta.url), "utf8"));
  for (const [file, secret] of [["SUBDL_API_KEY", "SUBDL_KEY"], ["SUBSOURCE_API_KEY", "SUBSOURCE_KEY"], ["WYZIE_API_KEY", "WYZIE_KEY"]]) {
    const v = String(keys[file] || "").trim();
    if (v && !secrets.includes(secret)) { capture(["secret", "put", secret], v + "\n"); console.log(`${secret} saved as a Worker secret.`); }
  }
} catch { /* no api-keys.json: subtitles still work from OpenSubtitles */ }
// publishing to Stremio's community list is step 6 in the Mycelium window, once you've tried it
console.log("\nDone. The new version is live. You can close this window.\n");
