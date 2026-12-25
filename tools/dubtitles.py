r"""Subtitles that match a film's dubbed audio, word for word ("dubtitles").

Most French (or other) subtitle files are translations of the original script, made separately from the dub, so
they say the same thing in other words. This tool listens to the dubbed audio track itself with Whisper
(faster-whisper, free and open source, runs on this PC) and writes an .srt from what is actually said, timed from
the audio. Parts in another language (English songs) are filled from a reference subtitle file, retimed to this
copy with Mycelium's sync engine. DeepSeek can then tidy names and spelling; a word check refuses any line it
changed too much.

    .venv\Scripts\python tools/dubtitles.py "D:/film.mkv" --lang fr [--ref other.srt] [--names "Wonka,Charlie,Oompa Loompa"] [--no-deepseek]

Writes data/dubtitles/<film>.<lang>.dub.srt and a short report next to it. Drag the .srt onto Stremio's player.
"""
import argparse, difflib, json, os, re, subprocess, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "data", "dubtitles")
ROUTER = os.path.join(os.path.dirname(ROOT), "model-router", "router.py")
ISO3 = {"fr": ("fre", "fra"), "en": ("eng",), "es": ("spa",), "de": ("ger", "deu"), "it": ("ita",), "pt": ("por",),
        "nl": ("dut", "nld"), "pl": ("pol",), "ru": ("rus",), "ja": ("jpn",)}
# lines Whisper invents over music or silence (subtitle credits and video sign-offs from its training data)
INVENTED = re.compile(r"sous-titr|amara\.org|merci d'avoir regard|abonnez-vous|untertitel|subt[ií]tulos? (realizados|por)|"
                      r"subtitles by|thanks for watching|please subscribe|www\.|\.com\b", re.I)
TEXT_SUBS = {"subrip", "ass", "ssa", "mov_text", "webvtt", "text"}


def say(*a):
    print(*a, flush=True)


def run(cmd, **kw):
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", **kw)


# ── reading the file ─────────────────────────────────────────────────────────
def streams(video):
    r = run(["ffprobe", "-v", "error", "-show_streams", "-of", "json", video])
    if r.returncode:
        sys.exit("ffprobe could not read the file: " + r.stderr[:300])
    return json.loads(r.stdout).get("streams", [])


def lang_of(s):
    return ((s.get("tags") or {}).get("language") or "und").lower()


def pick(all_streams, kind, lang):
    want = ISO3.get(lang, (lang,))
    own = [s for s in all_streams if s.get("codec_type") == kind]
    return own, [s for s in own if lang_of(s) in want]


def extract_audio(video, stream, wav):
    say(f"Taking audio track {stream['index']} ({lang_of(stream)}) out of the file…")
    r = run(["ffmpeg", "-y", "-v", "error", "-i", video, "-map", f"0:{stream['index']}", "-ac", "1", "-ar", "16000", "-f", "wav", wav])
    if r.returncode:
        sys.exit("ffmpeg could not take the audio out: " + r.stderr[:300])


def extract_sub(video, stream, srt):
    r = run(["ffmpeg", "-y", "-v", "error", "-i", video, "-map", f"0:{stream['index']}", "-c:s", "srt", srt])
    return r.returncode == 0 and os.path.getsize(srt) > 200


# ── subtitles as data ────────────────────────────────────────────────────────
def stamp(t):
    ms = max(0, round(t * 1000))
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"


def parse_srt(text):
    cues = []
    for block in re.split(r"\n\s*\n", text.replace("\r", "").replace("\ufeff", "")):
        m = re.search(r"(\d+):(\d\d):(\d\d)[,.](\d+)\s*-->\s*(\d+):(\d\d):(\d\d)[,.](\d+)", block)
        if not m:
            continue
        g = [int(x) for x in m.groups()]
        a = g[0] * 3600 + g[1] * 60 + g[2] + g[3] / 10 ** len(m.group(4))
        b = g[4] * 3600 + g[5] * 60 + g[6] + g[7] / 10 ** len(m.group(8))
        words = block[m.end():].strip()
        if words:
            cues.append({"a": a, "b": b, "text": words})
    return cues


def write_srt(cues, path):
    with open(path, "w", encoding="utf-8") as f:
        for i, c in enumerate(cues, 1):
            f.write(f"{i}\n{stamp(c['a'])} --> {stamp(c['b'])}\n{c['text']}\n\n")


def two_lines(text, width=42):
    """Splits a cue into at most two lines of about `width` characters, as evenly as the words allow."""
    text = " ".join(text.split())
    if len(text) <= width:
        return text
    best, cut = None, None
    for m in re.finditer(" ", text):
        i = m.start()
        score = abs(len(text[:i]) - len(text[i + 1:])) - (8 if text[i - 1] in ",.;:?!" else 0)
        if best is None or score < best:
            best, cut = score, i
    return text[:cut] + "\n" + text[cut + 1:] if cut else text


# ── listening ────────────────────────────────────────────────────────────────
def cuda_dlls():
    """pip's nvidia-cublas / nvidia-cudnn put their DLLs in site-packages/nvidia/*/bin, which Windows doesn't search."""
    import glob, site
    for sp in site.getsitepackages():
        for d in glob.glob(os.path.join(sp, "nvidia", "*", "bin")):
            os.environ["PATH"] = d + os.pathsep + os.environ.get("PATH", "")
            try:
                os.add_dll_directory(d)
            except (AttributeError, OSError):
                pass


def load_model(name, cpu_only=False):
    cuda_dlls()
    from faster_whisper import WhisperModel
    for device, ctype in (("cuda", "int8_float16"), ("cpu", "int8"))[1 if cpu_only else 0:]:
        try:
            m = WhisperModel(name, device=device, compute_type=ctype, cpu_threads=max(4, (os.cpu_count() or 8) - 2))
            say(f"Whisper {name} loaded on the {'graphics card' if device == 'cuda' else 'processor'}.")
            return m, device
        except Exception as e:  # no CUDA libraries, or not enough graphics memory
            say(f"  ({device} not usable: {str(e)[:120]})")
    sys.exit("Whisper could not start.")


def read_wav(wav):
    """The 16 kHz mono WAV made by extract_audio, as floats (avoids PyAV, whose versions break faster-whisper's reader)."""
    import wave, numpy as np
    with wave.open(wav, "rb") as w:
        return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0


def transcribe(model, audio, lang, names):
    prompt = ("Noms : " + ", ".join(names) + ".") if names else None
    segs, info = model.transcribe(audio, language=lang, word_timestamps=True, vad_filter=True, beam_size=5,
                                  condition_on_previous_text=False, initial_prompt=prompt)
    out, t0 = [], time.time()
    for s in segs:
        out.append({"a": s.start, "b": s.end, "text": s.text.strip(), "logp": s.avg_logprob, "nospeech": s.no_speech_prob,
                    "words": [{"a": w.start, "b": w.end, "w": w.word, "p": w.probability} for w in (s.words or [])]})
        if len(out) % 50 == 0:
            say(f"  {stamp(s.end)[:8]} of {stamp(info.duration)[:8]} heard ({time.time() - t0:.0f} s so far)")
    return out, info.duration


def other_language(model, audio, seg, lang):
    """Is a doubtful stretch in another language (an English song, say)? Asks Whisper on that stretch alone."""
    try:
        clip = audio[int(seg["a"] * 16000):int(seg["b"] * 16000)]
        if len(clip) < 16000:
            return False
        found, prob, _ = model.detect_language(clip)
        return found != lang and prob > 0.6
    except Exception:
        return False


def cues_from_words(segs, lang, model=None, audio=None):
    """Groups words into cues: a new cue at a pause, at the end of a sentence, or when it would be too long."""
    cues, doubtful, foreign = [], 0, []
    for s in segs:
        if INVENTED.search(s["text"]):
            continue
        unsure = s["logp"] < -1.0 or s["nospeech"] > 0.6
        if unsure and model is not None and audio is not None and other_language(model, audio, s, lang):
            foreign.append((s["a"], s["b"]))
            continue
        doubtful += unsure
        cur = None
        for w in s["words"] or [{"a": s["a"], "b": s["b"], "w": " " + s["text"], "p": 1}]:
            word = w["w"]
            if cur and (w["a"] - cur["b"] > 0.7 or len(cur["text"] + word) > 84 or w["b"] - cur["a"] > 6
                        or (re.search(r"[.?!…]$", cur["text"]) and len(cur["text"]) > 20)):
                cues.append(cur)
                cur = None
            if cur is None:
                cur = {"a": w["a"], "b": w["b"], "text": word.strip(), "unsure": unsure}
            else:
                cur["b"], cur["text"] = w["b"], cur["text"] + word
        if cur:
            cues.append(cur)
    for i, c in enumerate(cues):  # stay up long enough to read, without running into the next line
        nxt = cues[i + 1]["a"] - 0.05 if i + 1 < len(cues) else c["b"] + 2
        c["b"] = min(max(c["b"] + 0.3, c["a"] + 1.0), max(nxt, c["b"]))
        c["text"] = two_lines(c["text"])
    return cues, doubtful, foreign


# ── reference file for the other-language parts ──────────────────────────────
def retime_ref(ref, target_srt, out):
    """Fits the reference file to this copy's timing with Mycelium's sync engine (worker/src/subsync.js)."""
    js = os.path.join(ROOT, "tools", "dubalign.mjs")
    r = run(["node", js, ref, target_srt, out])
    say("  " + (r.stdout.strip() or r.stderr.strip()[:200]))
    return r.returncode == 0


def fill_gaps(cues, foreign, ref_cues):
    """Reference lines where nothing was heard in this language (songs left in English, stretches in another
    language): the subtitle's translation goes in, in italics, so those parts are not left blank."""
    heard = sorted((c["a"], c["b"]) for c in cues)
    def spoken(a, b):
        return any(x < b - 0.2 and y > a + 0.2 for x, y in heard)
    added = 0
    for rc in ref_cues:
        mid = (rc["a"] + rc["b"]) / 2
        if any(a - 0.5 <= mid <= b + 0.5 for a, b in foreign) or not spoken(rc["a"], rc["b"]):
            text = re.sub(r"</?i>", "", rc["text"])
            cues.append({"a": rc["a"], "b": rc["b"], "text": "<i>" + text + "</i>", "unsure": False, "ref": True})
            added += 1
    cues.sort(key=lambda c: c["a"])
    for i in range(len(cues) - 1):   # no overlaps after the merge
        if cues[i]["b"] > cues[i + 1]["a"] - 0.05:
            cues[i]["b"] = max(cues[i]["a"] + 0.3, cues[i + 1]["a"] - 0.05)
    return added


# ── DeepSeek tidy-up, checked ────────────────────────────────────────────────
def deepseek_tidy(cues, lang, names, work):
    """Asks DeepSeek to fix misheard names and spelling only. Any line it changed by more than a little is kept as heard."""
    if not os.path.exists(ROUTER):
        return 0
    fixed = 0
    for start in range(0, len(cues), 150):
        batch = [{"i": start + k, "t": c["text"]} for k, c in enumerate(cues[start:start + 150]) if not c.get("ref")]
        if not batch:
            continue
        src, out = os.path.join(work, f"tidy_{start}.json"), os.path.join(work, f"tidy_{start}.out.json")
        json.dump(batch, open(src, "w", encoding="utf-8"), ensure_ascii=False)
        task = (f"These are subtitle lines in language '{lang}', written down by speech recognition from a film's dubbed "
                f"audio. Fix only clear recognition mistakes: misheard names (the film's names include: {', '.join(names) or 'none given'}), "
                "spelling, accents, capital letters and punctuation. Do not reword, translate, shorten or add anything; keep every "
                "line break. Return a JSON array of objects {\"i\": same number, \"t\": corrected line}, one for every input line, same order.")
        r = run([getattr(sys, "_base_executable", sys.executable), ROUTER, "ask", task, "--out", out, "--kind", "json", "--tier", "bulk", "--context", src], timeout=900)
        say("  DeepSeek: " + (r.stdout.strip().splitlines() or ["no answer"])[-1][:150])
        try:
            back = {x["i"]: x["t"] for x in json.load(open(out, encoding="utf-8"))}
        except Exception:
            continue
        for x in batch:
            new = str(back.get(x["i"], x["t"])).strip()
            old = x["t"]
            # the word check: same words, give or take spelling; otherwise keep what was heard
            if new and new != old and difflib.SequenceMatcher(None, old.lower().split(), new.lower().split()).ratio() >= 0.75:
                cues[x["i"]]["text"] = new
                fixed += 1
    return fixed


# ── main ─────────────────────────────────────────────────────────────────────
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video")
    ap.add_argument("--lang", default="fr", help="language of the dub to write down: fr, es, de, it…")
    ap.add_argument("--track", type=int, help="audio stream index to use (default: the first one in --lang)")
    ap.add_argument("--ref", help="a subtitle file in the same language, used only for parts in another language (songs)")
    ap.add_argument("--names", default="", help="names in the film, comma-separated, to help spelling")
    ap.add_argument("--model", default="large-v3")
    ap.add_argument("--no-deepseek", action="store_true")
    a = ap.parse_args()

    names = [n.strip() for n in a.names.split(",") if n.strip()]
    base = re.sub(r"[^\w.-]+", "_", os.path.splitext(os.path.basename(a.video))[0])[:80]
    work = os.path.join(OUT_DIR, base + ".work")
    os.makedirs(work, exist_ok=True)
    allst = streams(a.video)
    audios, mine = pick(allst, "audio", a.lang)
    say("Audio tracks: " + ", ".join(f"{s['index']}:{lang_of(s)}" for s in audios))
    track = next((s for s in audios if s["index"] == a.track), None) if a.track is not None else (mine[0] if mine else None)
    if not track:
        sys.exit(f"No audio track marked '{a.lang}'. Pick one with --track (numbers above).")
    subs, mine_s = pick(allst, "subtitle", a.lang)
    say("Subtitle tracks: " + (", ".join(f"{s['index']}:{lang_of(s)}:{s.get('codec_name')}" for s in subs) or "none"))

    ref = a.ref
    if not ref:  # the film's own text subtitle in this language, if it has one (Blu-ray ones are often pictures)
        # the fullest one: "Forced" tracks only carry signs and foreign lines
        mine_s.sort(key=lambda s: ("forced" in ((s.get("tags") or {}).get("title") or "").lower() or (s.get("disposition") or {}).get("forced", 0)))
        for s in mine_s:
            if s.get("codec_name") in TEXT_SUBS and extract_sub(a.video, s, os.path.join(work, "embedded.srt")):
                ref = os.path.join(work, "embedded.srt")
                say(f"Using the file's own {lang_of(s)} subtitle (track {s['index']}) as the reference.")
                break
        else:
            if mine_s:
                say("The file's subtitles in this language are pictures (" + ", ".join(s.get("codec_name", "?") for s in mine_s) + "), not text; no reference.")

    wav = os.path.join(work, "audio.wav")
    if not os.path.exists(wav):
        extract_audio(a.video, track, wav)
    model, device = load_model(a.model)
    t0 = time.time()
    audio = read_wav(wav)
    raw_path = os.path.join(work, "heard.json")
    if os.path.exists(raw_path):
        segs, dur = json.load(open(raw_path, encoding="utf-8")), None
        say("Using the transcript already made (delete heard.json to listen again).")
    else:
        try:
            segs, dur = transcribe(model, audio, a.lang, names)
        except RuntimeError as e:   # the graphics card loaded but a library is missing: do it on the processor instead
            if device != "cuda":
                raise
            say(f"  (graphics card failed: {str(e)[:120]}; using the processor)")
            model, device = load_model(a.model, cpu_only=True)
            segs, dur = transcribe(model, audio, a.lang, names)
        json.dump(segs, open(raw_path, "w", encoding="utf-8"), ensure_ascii=False)
        say(f"Heard {len(segs)} stretches of speech in {time.time() - t0:.0f} s.")
    cues, doubtful, foreign = cues_from_words(segs, a.lang, model, audio)

    added = 0
    if ref:
        tmp = os.path.join(work, "heard.srt")
        write_srt(cues, tmp)
        fitted = os.path.join(work, "ref.fitted.srt")
        if retime_ref(ref, tmp, fitted):
            added = fill_gaps(cues, foreign, parse_srt(open(fitted, encoding="utf-8", errors="replace").read()))

    fixed = 0 if a.no_deepseek else deepseek_tidy(cues, a.lang, names, work)
    out = os.path.join(OUT_DIR, f"{base}.{a.lang}.dub.srt")
    write_srt(cues, out)
    report = (f"{out}\n{len(cues)} lines from the {lang_of(track)} audio (track {track['index']}), Whisper {a.model} on the "
              f"{device}.\n{doubtful} lines Whisper was unsure of. {len(foreign)} stretches in another language; "
              f"{f'{added} lines where nothing was said in this language (songs) filled from the reference, in italics' if ref else 'no reference file to fill unspoken parts from'}.\n"
              f"DeepSeek corrected {fixed} lines (spelling and names only; larger changes were refused).\n")
    open(out + ".report.txt", "w", encoding="utf-8").write(report)
    say("\n" + report)


if __name__ == "__main__":
    main()
