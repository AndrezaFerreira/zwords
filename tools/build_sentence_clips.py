"""Clips for every English word of the quiz sentences, so tapping a word in the sentence says it.
Writes data/game/sent_clips.json: {word: hash} (ear_w/xx/hash.aac) or {word: "f"} (the family
clip media/families/word.aac). Words with neither (plurals, contractions...) are voiced with the
app's English voice (Kokoro am_michael, speed 0.9) and kept in tools/sentence_clips_extra.json.
Usage: build_sentence_clips.py REPO KOKORO_DIR"""
import glob, hashlib, json, os, re, subprocess, sys
import numpy as np
R, K = sys.argv[1], sys.argv[2]
SR, PRE, POST = 24000, 0.03, 0.12
TOK = re.compile(r"[A-Za-zÀ-ÿ](?:[A-Za-zÀ-ÿ'’-]*[A-Za-zÀ-ÿ])?")
def norm(t): return t.replace("’", "'").lower()
W = {}
for f in sorted(glob.glob(f"{R}/ear/[0-9]*.json")):
    d = json.load(open(f))
    for r, c in zip(d["words"], d.get("clips") or []):
        if c: W.setdefault(r[0].lower(), c)
fam = {os.path.splitext(x)[0].lower() for x in os.listdir(f"{R}/media/families") if x.endswith(".aac")}
ep = f"{R}/tools/sentence_clips_extra.json"
extra = json.load(open(ep)) if os.path.exists(ep) else {}
Q = json.load(open(f"{R}/data/game/fam_quiz.json"))
words = sorted({norm(t) for v in Q.values() for t in TOK.findall(v[0])})
out, todo = {}, []
for w in words:
    if w in W: out[w] = W[w]
    elif w in fam: out[w] = "f"
    elif w in extra: out[w] = extra[w]
    else: todo.append(w)
print("words", len(words), "to voice", len(todo), flush=True)
if todo:
    from kokoro_onnx import Kokoro
    k = Kokoro(f"{K}/kokoro-v1.0.onnx", f"{K}/voices-v1.0.bin")
    for n, w in enumerate(todo):
        a, sr = k.create(w, voice="am_michael", speed=0.9, lang="en-us")
        x = (np.clip(a, -1, 1) * 32767).astype(np.int16)
        loud = np.nonzero(np.abs(x.astype(int)) > 300)[0]
        if not len(loud): print("silent", w); continue
        s, e = max(0, loud[0] - int(PRE * SR)), min(len(x), loud[-1] + int(POST * SR))
        seg = x[s:e].astype(float); fade = int(0.008 * SR)
        seg[:fade] *= np.linspace(0, 1, fade); seg[-fade:] *= np.linspace(1, 0, fade)
        data = subprocess.run(["ffmpeg", "-v", "error", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", "-", "-c:a", "aac", "-b:a", "24k",
                               "-map_metadata", "-1", "-f", "adts", "-"], input=seg.astype(np.int16).tobytes(), capture_output=True, check=True).stdout
        h = hashlib.md5(data).hexdigest()[:12]
        os.makedirs(f"{R}/ear_w/{h[:2]}", exist_ok=True)
        open(f"{R}/ear_w/{h[:2]}/{h}.aac", "wb").write(data)
        extra[w] = out[w] = h
        if n % 200 == 199: json.dump(extra, open(ep, "w"), ensure_ascii=False, indent=0); print("voiced", n + 1, flush=True)
    json.dump(extra, open(ep, "w"), ensure_ascii=False, indent=0)
json.dump(out, open(f"{R}/data/game/sent_clips.json", "w"), ensure_ascii=False, separators=(",", ":"))
print("written", len(out))
