r"""Compares a film's own subtitle file with what is actually said (the .dub.srt from dubtitles.py).

For every subtitle line: how many of its words are really spoken, and how far its timing is from when they are
spoken. Then a feedback step: where a heard word and a subtitle word are near-identical spellings of each other
("Wonkera" / "Wonka"), the subtitle's spelling is used in a corrected copy of the dub file.

    python tools/subcompare.py heard.dub.srt film_subtitle.srt [--name "French Complet"] [--fix out.srt]

Writes <heard>.compare.<name>.txt next to the heard file.
"""
import argparse, difflib, os, re, statistics, sys, unicodedata

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dubtitles import parse_srt, write_srt, stamp  # noqa: E402

TAGS = re.compile(r"<[^>]+>|\{[^}]+\}|♪|^-\s*", re.M)
WORD = re.compile(r"[\w'’-]+", re.U)


def norm(w):
    w = unicodedata.normalize("NFD", w.lower().replace("’", "'"))
    return "".join(ch for ch in w if unicodedata.category(ch) != "Mn").strip("'-")


def words_of(cues):
    """Every word with an estimated time: the cue's span shared out by word length."""
    out = []
    for i, c in enumerate(cues):
        ws = WORD.findall(TAGS.sub(" ", c["text"]))
        if not ws:
            continue
        total = sum(len(w) for w in ws) or 1
        t = c["a"]
        for w in ws:
            d = (c["b"] - c["a"]) * len(w) / total
            out.append({"w": w, "n": norm(w), "t": t + d / 2, "cue": i})
            t += d
    return out


def compare(heard, ref):
    hw, rw = words_of(heard), words_of(ref)
    hn = [x["n"] for x in hw]
    rows = []
    j0 = 0
    for i, c in enumerate(ref):
        mine = [x for x in rw if x["cue"] == i]
        if not mine:
            continue
        while j0 < len(hw) and hw[j0]["t"] < c["a"] - 8:
            j0 += 1
        j1 = j0
        while j1 < len(hw) and hw[j1]["t"] < c["b"] + 8:
            j1 += 1
        win = hw[j0:j1]
        near = [x for x in win if c["a"] - 0.3 <= x["t"] <= c["b"] + 0.3]
        sm = difflib.SequenceMatcher(None, [x["n"] for x in mine], [x["n"] for x in win], autojunk=False)
        hits = [(mine[a + k], win[b + k]) for a, b, n in sm.get_matching_blocks() for k in range(n)]
        share = len(hits) / len(mine)
        shift = statistics.median(h["t"] - r["t"] for r, h in hits) if len(hits) >= 2 else None
        rows.append({"a": c["a"], "text": " ".join(TAGS.sub(" ", c["text"]).split()), "share": share, "shift": shift, "unspoken": not near,
                     "said": " ".join(x["w"] for x in win if c["a"] - 1 <= x["t"] <= c["b"] + 1)})
    return rows, hn


def borrow_spelling(heard, ref):
    """Feedback step: near-identical words take the subtitle's spelling. Returns how many words changed."""
    hw, rw = words_of(heard), words_of(ref)
    changed, j0 = 0, 0
    for i, c in enumerate(heard):
        ws = WORD.findall(c["text"])
        if not ws:
            continue
        while j0 < len(rw) and rw[j0]["t"] < c["a"] - 6:
            j0 += 1
        win = [x for x in rw[j0:j0 + 60] if x["t"] < c["b"] + 6]
        hn = [norm(w) for w in ws]
        sm = difflib.SequenceMatcher(None, hn, [x["n"] for x in win], autojunk=False)
        fix = {}
        for op, a1, a2, b1, b2 in sm.get_opcodes():
            if op != "replace" or a2 - a1 != b2 - b1:
                continue
            for k in range(a2 - a1):
                h, r = ws[a1 + k], win[b1 + k]["w"]
                if len(h) >= 4 and norm(h) != norm(r) and difflib.SequenceMatcher(None, norm(h), norm(r)).ratio() >= 0.75:
                    fix[a1 + k] = r if not h[0].isupper() or r[0].isupper() else r[0].upper() + r[1:]
        if fix:
            k = iter(range(len(ws)))
            c["text"] = WORD.sub(lambda m: fix.get(next(k), m.group(0)), c["text"])
            changed += len(fix)
    return changed


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("heard")
    ap.add_argument("ref")
    ap.add_argument("--name", default="subtitle")
    ap.add_argument("--fix", help="write a copy of the heard file with spellings taken from the subtitle")
    a = ap.parse_args()
    heard = parse_srt(open(a.heard, encoding="utf-8").read())
    ref = parse_srt(open(a.ref, encoding="utf-8", errors="replace").read())
    spoken_only = [c for c in heard if not c["text"].lstrip().startswith("<i>")]   # leave out lines filled from a subtitle
    allrows, _ = compare(spoken_only, ref)
    rows = [r for r in allrows if not r["unspoken"]]
    sung = [r for r in allrows if r["unspoken"]]
    if not rows:
        sys.exit("No subtitle lines to compare.")

    shares = [r["share"] for r in rows]
    shifts = [r["shift"] for r in rows if r["shift"] is not None]
    low = [r for r in rows if r["share"] < 0.5]
    lines = [f"{a.name}: {len(allrows)} lines. {len(sung)} fall where nothing is said in this language (songs, credits, "
             f"other languages) and are left out; the other {len(rows)} are compared with what the dub says.",
             f"Words of the subtitle actually spoken: median {statistics.median(shares):.0%}; "
             f"{sum(s >= 0.8 for s in shares)} lines ≥80%, {len(low)} lines under 50% ({len(low) / len(rows):.0%}).",
             (f"Timing, where the words match: median {statistics.median(shifts):+.2f} s, "
              f"{sum(abs(s) > 1 for s in shifts)} of {len(shifts)} lines off by more than 1 s." if shifts else "Timing: no matching lines."),
             "", "By 10 minutes (share of subtitle words spoken, timing):"]
    for m in range(0, int(rows[-1]["a"] // 600) + 1):
        part = [r for r in rows if m * 600 <= r["a"] < (m + 1) * 600]
        if part:
            sh = [r["shift"] for r in part if r["shift"] is not None]
            bar = "█" * round(10 * statistics.mean(r["share"] for r in part))
            lines.append(f"  {m * 10:3d}–{m * 10 + 10:<3d} min  {bar:<10} {statistics.mean(r['share'] for r in part):4.0%}"
                         f"   {statistics.median(sh):+6.2f} s" if sh else f"  {m * 10:3d}–{m * 10 + 10:<3d} min  {bar:<10} (no timing)")
    lines += ["", "The 25 lines furthest from what is said:"]
    for r in sorted(low, key=lambda r: r["share"])[:25]:
        lines += [f"  {stamp(r['a'])[:8]}  {r['share']:.0%}  subtitle: {r['text'][:110]}", f"{'':14}said:     {r['said'][:110] or '(nothing heard)'}"]
    if a.fix:
        n = borrow_spelling(heard, ref)
        write_srt(heard, a.fix)
        lines += ["", f"Feedback step: {n} words took the subtitle's spelling → {a.fix}"]
    out = os.path.splitext(a.heard)[0] + f".compare.{re.sub(r'[^\w]+', '_', a.name)}.txt"
    open(out, "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print("\n".join(lines[:20]))
    print(f"\nFull report: {out}")


if __name__ == "__main__":
    main()
