// Fits a reference subtitle file to another file's timing, with Mycelium's sync engine. Used by dubtitles.py.
//   node tools/dubalign.mjs reference.srt target.srt out.srt
import { readFileSync, writeFileSync } from "node:fs";
import { align, retime, starts } from "../worker/src/subsync.js";

const [ref, target, out] = process.argv.slice(2);
if (!out) { console.error("usage: node tools/dubalign.mjs reference.srt target.srt out.srt"); process.exit(2); }
const text = readFileSync(ref, "utf8"), m = align(starts(text), starts(readFileSync(target, "utf8")));
if (!m) { console.error("The reference does not match this copy (different film or too few lines)."); process.exit(1); }
writeFileSync(out, retime(text, m));
console.log(`Reference fitted: speed ${m.speed.toFixed(4)}, ${m.parts.length} part(s), first shift ${m.parts[0][1].toFixed(1)} s, score ${m.score.toFixed(2)}.`);
