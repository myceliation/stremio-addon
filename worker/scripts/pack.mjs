// Made for Guy. Copies src/ to .packed/src/ for the deploy, with the big lists as JSON text: a Worker reads those faster than JavaScript
// lists, and Cloudflare refuses a Worker that takes too long to start. Every packed list is compared with the original; any difference stops the deploy.
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
const root = fileURLToPath(new URL("..", import.meta.url)), from = root + "src/", to = root + ".packed/src/";
rmSync(root + ".packed", { recursive: true, force: true }); cpSync(from, to, { recursive: true });
const text = v => "'" + JSON.stringify(v).replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029") + "'";
const load = f => import(pathToFileURL(f).href);
let n = 0;
for (const f of readdirSync(from).filter(f => f.endsWith(".js"))) {
  const s = readFileSync(from + f, "utf8"); if (s.length < 30000 || /^\s*import\b/m.test(s)) continue;
  const was = await load(from + f), lists = Object.entries(was);
  if (!lists.every(([k, v]) => k !== "default" && v && typeof v === "object" && isDeepStrictEqual(JSON.parse(JSON.stringify(v)), v))) continue;      // code, or more than plain data: left as it is
  writeFileSync(to + f, lists.map(([k, v]) => `export const ${k} = JSON.parse(${text(v)});`).join("\n") + "\n");
  const now = await load(to + f); if (!isDeepStrictEqual({ ...now }, { ...was })) throw new Error(f + " changed when packed"); n++;
}
console.log(n, "lists packed for a faster start");
