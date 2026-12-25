// Works out how one subtitle file's timing maps onto another's, using only when lines start.
// Lines start when someone speaks, in every language, so a French file can be matched to an English one.

export const PAL = 25 / (24000 / 1001); // 1.0427: a 25 fps copy runs this much faster than a 23.976 fps one
export const SPEEDS = [1, PAL, 1 / PAL, 25 / 24, 24 / 25, 1.001, 1 / 1.001];
const BIN = 0.2, REACH = 80, NEAR = 0.4;

const num = (s, a, b) => { let n = 0; for (let i = a; i < b; i++) { const c = s.charCodeAt(i) - 48; if (c < 0 || c > 9) return NaN; n = n * 10 + c; } return n; };

/** Start times in seconds of every line in an .srt/.vtt text, sorted, duplicates removed. */
export function starts(text) {
  const out = [];
  for (let i = text.indexOf("-->"); i >= 0; i = text.indexOf("-->", i + 3)) {
    let b = i; while (b > 0 && text[b - 1] === " ") b--;
    const sep = Math.max(text.lastIndexOf(",", b), text.lastIndexOf(".", b));
    if (sep < b - 4 || sep < 5) continue;
    const ms = num(text, sep + 1, b) * 10 ** (3 - (b - sep - 1));
    const s = num(text, sep - 2, sep), m = num(text, sep - 5, sep - 3);
    let h = 0;
    if (text[sep - 6] === ":") { let a = sep - 6; while (a > 0 && text.charCodeAt(a - 1) >= 48 && text.charCodeAt(a - 1) <= 57) a--; h = num(text, a, sep - 6); }
    const t = h * 3600 + m * 60 + s + ms / 1000;
    if (t === t) out.push(t);
  }
  out.sort((a, b) => a - b);
  return out.filter((t, i) => !i || t - out[i - 1] > 0.05);
}

function histogram(T, R, speed, step) {
  const n = Math.ceil((2 * REACH) / BIN) + 2, h = new Uint16Array(n);
  let lo = 0, used = 0;
  for (let i = 0; i < T.length; i += step) {
    const t = T[i] * speed; used++;
    while (lo < R.length && R[lo] < t - REACH) lo++;
    for (let j = lo; j < R.length && R[j] <= t + REACH; j++) h[((R[j] - t + REACH) / BIN) | 0]++;
  }
  return { h, used };
}

function peaks({ h, used }, k) {
  const s = new Float32Array(h.length); let sum = 0;
  for (let i = 1; i < h.length - 1; i++) { s[i] = h[i - 1] + h[i] + h[i + 1]; sum += s[i]; }
  const mean = sum / h.length, found = [];
  for (let n = 0; n < k; n++) {
    let best = 0;
    for (let i = 1; i < s.length; i++) if (s[i] > s[best]) best = i;
    if (!s[best]) break;
    found.push({ offset: (best + 0.5) * BIN - REACH, score: (s[best] - mean) / used });
    for (let i = Math.max(0, best - 4); i <= Math.min(s.length - 1, best + 4); i++) s[i] = 0;
  }
  return found;
}

function nearest(R, t) {
  let a = 0, b = R.length - 1;
  while (a < b) { const m = (a + b) >> 1; if (R[m] < t) a = m + 1; else b = m; }
  return a > 0 && t - R[a - 1] < R[a] - t ? R[a - 1] : R[a];
}
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];

/**
 * Map T's timeline onto R's. Returns null when they don't clearly match, otherwise
 * { speed, parts: [[fromTimeInT, offset], ...], score } where newTime = t * speed + offset.
 * More than one part means the two copies have different scenes or ad breaks.
 */
export function align(T, R) {
  if (T.length < 40 || R.length < 40) return null;
  const step = Math.max(1, Math.floor(T.length / 130));
  let best = null;
  for (const speed of SPEEDS) {
    const hist = histogram(T, R, speed, step), p = peaks(hist, 1)[0];
    if (p && (!best || p.score > best.score + (speed === 1 ? 0 : 0.03))) best = { speed, hist, score: p.score };
    if (best && best.score > 0.5) break;
  }
  if (!best || best.score < 0.16) return null;
  const { speed } = best;

  // Walk through the film choosing, line by line, which offset fits; switching costs, so only real cuts switch.
  const cand = peaks(best.hist, 4).filter((p) => p.score > 0.05).map((p) => p.offset);
  const refine = (o, from, to) => {
    const d = [];
    for (let i = from; i < to; i++) { const t = T[i] * speed + o, e = nearest(R, t) - t; if (Math.abs(e) < 0.6) d.push(e); }
    return d.length > 5 ? o + median(d) : o;
  };
  // hits[k][i]: does line i start with a line of R under offset k? One pass over both sorted lists.
  const hits = cand.map((o) => {
    const h = new Uint8Array(T.length);
    for (let i = 0, j = 0; i < T.length; i++) {
      const t = T[i] * speed + o; while (j < R.length && R[j] <= t - NEAR) j++;
      if (j < R.length && R[j] < t + NEAR) h[i] = 1;
    }
    return h;
  });
  const SWITCH = 9, K = cand.length, cost = new Float64Array(K), back = new Uint8Array(T.length * K);
  for (let i = 0; i < T.length; i++) {
    let top = 0; for (let k = 1; k < cost.length; k++) if (cost[k] > cost[top]) top = k;
    const jump = cost[top] - SWITCH, row = i * K;
    for (let k = 0; k < K; k++) {
      let from = k; if (jump > cost[k]) { cost[k] = jump; from = top; }
      back[row + k] = from; cost[k] += hits[k][i];
    }
  }
  let k = cost.indexOf(Math.max(...cost)); const path = new Uint8Array(T.length);
  for (let i = T.length - 1; i >= 0; i--) { path[i] = k; k = back[i * K + k]; }
  const parts = [];
  for (let i = 0; i < T.length;) {
    let j = i; while (j < T.length && path[j] === path[i]) j++;
    const o = refine(cand[path[i]], i, j);
    if (!parts.length || Math.abs(parts.at(-1)[1] - o) > 0.35) parts.push([i ? T[i] : 0, o]);
    i = j;
  }
  // Share of lines that now start with a line in R, less what chance alone would give.
  let hit = 0; const at = mapper({ speed, parts });
  for (const t of T) { const x = at(t); if (Math.abs(nearest(R, x) - x) < NEAR) hit++; }
  const chance = Math.min(0.9, (R.length * 2 * NEAR) / Math.max(60, R.at(-1) - R[0]));
  const score = (hit / T.length - chance) / (1 - chance);
  return score < 0.2 ? null : { speed, parts, score };
}

export function mapper({ speed, parts }) {
  return (t) => { let o = parts[0][1]; for (const [from, off] of parts) if (t >= from - 0.001) o = off; return t * speed + o; };
}

const stamp = (t) => {
  let ms = Math.max(0, Math.round(t * 1000));
  const p = (n, w = 2) => String(n).padStart(w, "0");
  const h = Math.floor(ms / 3600000); ms %= 3600000; const m = Math.floor(ms / 60000); ms %= 60000;
  return `${p(h)}:${p(m)}:${p(Math.floor(ms / 1000))},${p(ms % 1000, 3)}`;
};
const CUE = /(?:(\d+):)?(\d\d):(\d\d)[.,](\d{1,3})[ \t]*-->[ \t]*(?:(\d+):)?(\d\d):(\d\d)[.,](\d{1,3})([^\n]*)/;
const AD = /opensubtitles|osdb\.link|advertise your product|become vip|podnapisi|addic7ed/i;
const sec = (h, m, s, f) => (+h || 0) * 3600 + +m * 60 + +s + +f.padEnd(3, "0") / 1000;

/** Rewrites an .srt/.vtt text with new times; the words are untouched, inserted site adverts are dropped. */
export function retime(text, map) {
  const at = mapper(map), out = [];
  const body = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = body.split("\n"); let cue = null;
  const flush = () => {
    if (!cue) return;
    while (cue.text.length && !cue.text.at(-1).trim()) cue.text.pop();
    const words = cue.text.join("\n");
    if (words.trim() && !AD.test(words) && cue.b > 0) out.push(`${out.length + 1}\n${stamp(cue.a)} --> ${stamp(cue.b)}\n${words}\n`);
  };
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].includes("-->") && CUE.exec(lines[i]);
    if (m) {
      if (cue && cue.text.length && /^\d+$/.test(cue.text.at(-1).trim())) cue.text.pop(); // next line's number
      flush();
      const s = sec(m[1], m[2], m[3], m[4]), e = sec(m[5], m[6], m[7], m[8]), a = at(s);
      cue = { a, b: a + Math.max(0.3, (e - s) * map.speed), text: [] };
    } else if (cue) cue.text.push(lines[i]);
  }
  flush();
  return out.join("\n");
}
