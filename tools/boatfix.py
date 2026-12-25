r"""Puts the right music under one scene of a dubbed track, keeping the dub's voices.

Some dubs have the wrong music in a scene (Willy Wonka's French dub plays the soft "Pure Imagination" theme in the
boat tunnel). Both audio tracks are first split into voice and music with Demucs (free, open source). Then:

  compare  per second, how alike the two music parts are: where they stop matching is the mistake
  mix      the dub's voice + the original's music for the chosen stretch, faded in and out, spliced into the
           whole dub track, and added to a copy of the film as an extra audio track

    .venv-sep\Scripts\python tools/boatfix.py compare data/boatfix
    .venv-sep\Scripts\python tools/boatfix.py mix data/boatfix FILM.mkv --from 81 --to 205 [--scene-start 3720]

Times for --from/--to are seconds into the scene clip; --scene-start is where the clip starts in the film.
"""
import argparse, glob, json, os, subprocess, sys, wave

import numpy as np

SR = 44100


def read(path):
    with wave.open(path, "rb") as w:
        x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
        return x.reshape(-1, w.getnchannels()).mean(axis=1), w.getframerate()


def write(path, x, sr):
    y = (np.clip(x, -1, 1) * 32767).astype(np.int16)
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(y.tobytes())


def stems(folder, name):
    d = glob.glob(os.path.join(folder, "sep", "*", name))
    if not d:
        sys.exit(f"No Demucs output for {name} in {folder}/sep.")
    voice, sr = read(os.path.join(d[0], "vocals.wav"))
    music, _ = read(os.path.join(d[0], "no_vocals.wav"))
    return voice, music, sr


def bands(x, sr, hop=0.1):
    """Energy in 24 bands (log-spaced 60 Hz–8 kHz) every 0.1 s: a coarse picture of what the music is doing."""
    n, h = 4096, int(sr * hop)
    win = np.hanning(n)
    edges = np.geomspace(60, 8000, 25)
    freqs = np.fft.rfftfreq(n, 1 / sr)
    idx = [np.where((freqs >= edges[i]) & (freqs < edges[i + 1]))[0] for i in range(24)]
    frames = []
    for s in range(0, len(x) - n, h):
        spec = np.abs(np.fft.rfft(x[s:s + n] * win)) ** 2
        frames.append([spec[i].sum() for i in idx])
    return np.log10(np.array(frames) + 1e-9)


def offset(a, b, sr, most=2.0):
    """How far b is behind a, from the music's loudness curves (the two tracks may not be cut identically)."""
    step = int(sr * 0.01)
    ea = np.sqrt(np.convolve(a ** 2, np.ones(step) / step, "same")[::step])
    eb = np.sqrt(np.convolve(b ** 2, np.ones(step) / step, "same")[::step])
    ea, eb = ea - ea.mean(), eb - eb.mean()
    lim = int(most / 0.01)
    scores = [np.dot(ea[max(0, k):len(ea) + min(0, k)], eb[max(0, -k):len(eb) - max(0, k)]) for k in range(-lim, lim + 1)]
    return (int(np.argmax(scores)) - lim) * 0.01


def compare(folder):
    _, fm, sr = stems(folder, "fr_scene")
    _, em, _ = stems(folder, "en_scene")
    n = min(len(fm), len(em))
    fm, em = fm[:n], em[:n]
    shift = offset(fm, em, sr)
    print(f"The English track is {shift:+.2f} s from the French one (from the music).")
    k = int(round(shift * sr))
    em2 = np.roll(em, -k)
    F, E = bands(fm, sr), bands(em2, sr)
    per = []
    for sec in range(int(n / sr)):
        f, e = F[sec * 10:sec * 10 + 10].ravel(), E[sec * 10:sec * 10 + 10].ravel()
        loud = 20 * np.log10(np.sqrt(np.mean(fm[sec * sr:(sec + 1) * sr] ** 2)) + 1e-9)
        per.append({"s": sec, "alike": float(np.corrcoef(f, e)[0, 1]) if f.std() and e.std() else 0.0, "fr_db": float(loud)})
    # smooth over 5 s, then call a stretch "different" where likeness stays low
    al = np.convolve([p["alike"] for p in per], np.ones(5) / 5, "same")
    diff = al < 0.5
    runs, start = [], None
    for i, d in enumerate(list(diff) + [False]):
        if d and start is None:
            start = i
        if not d and start is not None:
            if i - start >= 8:
                runs.append((start, i))
            start = None
    print("\nSeconds into the clip, music likeness (1 = the same music, 0 = unrelated):")
    for i in range(0, len(per), 5):
        print(f"  {i:4d} s  {'█' * max(0, int(al[i] * 20)):<20} {al[i]:+.2f}")
    print("\nStretches where the French music is not the English music:", ", ".join(f"{a}–{b} s" for a, b in runs) or "none")
    json.dump({"shift": shift, "runs": runs, "per": per}, open(os.path.join(folder, "compare.json"), "w"))


def ffmpeg(*args):
    r = subprocess.run(["ffmpeg", "-y", "-v", "error", *args], capture_output=True, text=True)
    if r.returncode:
        sys.exit("ffmpeg: " + r.stderr[:400])


def mix(folder, film, a, b, scene_start, track, fade=1.5):
    fv, fm, sr = stems(folder, "fr_scene")
    _, em, _ = stems(folder, "en_scene")
    info = json.load(open(os.path.join(folder, "compare.json")))
    em = np.roll(em, -int(round(info["shift"] * sr)))
    s0, s1 = int(a * sr), int(b * sr)
    # the English music at the French music's loudness, so the level doesn't jump at the joins
    edge = np.r_[fm[max(0, s0 - 10 * sr):s0], fm[s1:s1 + 10 * sr]]
    gain = np.sqrt(np.mean(edge ** 2) / (np.mean(em[s0:s1] ** 2) + 1e-12)) if len(edge) else 1.0
    gain = float(np.clip(gain, 0.25, 4))
    w = np.zeros(len(fm))
    w[s0:s1] = 1
    f = int(fade * sr)
    w[s0:s0 + f] = np.linspace(0, 1, f)
    w[s1 - f:s1] = np.linspace(1, 0, f)
    orig, _ = read(os.path.join(folder, "fr_scene.wav"))
    n = min(len(orig), len(fv), len(em))
    # outside the stretch: the original dub untouched. Inside: its voice + the English music.
    scene = orig[:n] * (1 - w[:n]) + (fv[:n] + em[:n] * gain) * w[:n]
    write(os.path.join(folder, "scene_fixed.wav"), scene, sr)
    print(f"Scene mixed: English music ×{gain:.2f} from {a} to {b} s, {fade} s fades.")

    # splice into the whole French track (48 kHz mono, as the film has it)
    full = os.path.join(folder, "fr_full.wav")
    if not os.path.exists(full):
        ffmpeg("-i", film, "-map", f"0:{track}", "-ar", "48000", "-ac", "1", full)
    ffmpeg("-i", os.path.join(folder, "scene_fixed.wav"), "-ar", "48000", os.path.join(folder, "scene_fixed48.wav"))
    whole, sr48 = read(full)
    piece, _ = read(os.path.join(folder, "scene_fixed48.wav"))
    at = int(scene_start * sr48)
    whole = whole.copy()
    whole[at:at + len(piece)] = piece[:len(whole) - at]
    fixed = os.path.join(folder, "fr_fixed.wav")
    write(fixed, whole, sr48)
    out = os.path.splitext(film)[0] + ".boatfix.mkv"
    ffmpeg("-i", film, "-i", fixed, "-map", "0:v", "-map", "0:a:0", "-map", "1:a", "-map", "0:a:1", "-map", "0:s?", "-map", "0:t?",
           "-c", "copy", "-c:a:1", "ac3", "-b:a:1", "192k",
           "-metadata:s:a:1", "language=fre", "-metadata:s:a:1", "title=French (boat scene music fixed)",
           "-disposition:a:0", "0", "-disposition:a:1", "default", out)
    print(f"Wrote {out}\n  audio 1: French (original)   audio 2: French, boat scene music fixed (default)   audio 3: English")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("step", choices=["compare", "mix"])
    ap.add_argument("folder")
    ap.add_argument("film", nargs="?")
    ap.add_argument("--from", dest="a", type=float)
    ap.add_argument("--to", dest="b", type=float)
    ap.add_argument("--scene-start", type=float, default=3720)
    ap.add_argument("--track", type=int, default=1, help="stream index of the dub's audio in the film")
    x = ap.parse_args()
    if x.step == "compare":
        compare(x.folder)
    else:
        if not (x.film and x.a is not None and x.b is not None):
            sys.exit("mix needs the film and --from/--to.")
        mix(x.folder, x.film, x.a, x.b, x.scene_start, x.track)


if __name__ == "__main__":
    main()
