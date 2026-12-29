"""Portuguese clips for spoken texts that have none yet (mostly past forms), in the app's
Portuguese voice (Microsoft pt-BR-AntonioNeural, rate -30%), the same AAC format as
data/game/ptw/. Adds each to data/game/pt/index.json as [None, 0, 0, hash] (a clip only,
no block). Then run build_word_clips.py to link them to the words.
Usage: gen_pt_missing.py REPO TEXTS.json   (TEXTS.json: a list of Portuguese texts)"""
import asyncio, hashlib, json, os, re, ssl, subprocess, sys, tempfile
import numpy as np
import edge_tts, edge_tts.communicate as C
C.SSL_CTX = ssl.create_default_context(cafile=os.environ.get("SSL_CERT_FILE", "/root/.ccr/ca-bundle.crt"))
repo, texts_path = sys.argv[1], sys.argv[2]
SR, PRE, POST = 24000, 0.03, 0.12
ip = os.path.join(repo, "data", "game", "pt", "index.json")
idx = json.load(open(ip))
def pkey(t): return re.sub(r"\s+", " ", re.sub(r"\s*\([^)]*\)", "", t)).strip()
todo = sorted({pkey(t) for t in json.load(open(texts_path)) if pkey(t) and not (idx.get(pkey(t)) and len(idx[pkey(t)]) > 3 and idx[pkey(t)][3])})
print("to make", len(todo), flush=True)
def encode(x):
    return subprocess.run(["ffmpeg", "-v", "error", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", "-", "-c:a", "aac", "-b:a", "24k",
                           "-map_metadata", "-1", "-f", "adts", "-"], input=x.tobytes(), capture_output=True, check=True).stdout
async def one(text, sem):
    async with sem:
        with tempfile.NamedTemporaryFile(suffix=".mp3") as f:
            for attempt in range(4):
                try:
                    await edge_tts.Communicate(text, "pt-BR-AntonioNeural", rate="-30%", proxy=os.environ.get("HTTPS_PROXY")).save(f.name)
                    break
                except Exception as e:
                    if attempt == 3: print("fail", text, e, flush=True); return
                    await asyncio.sleep(2 * (attempt + 1))
            raw = subprocess.run(["ffmpeg", "-v", "error", "-i", f.name, "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"], capture_output=True).stdout
        x = np.frombuffer(raw, dtype=np.int16)
        loud = np.nonzero(np.abs(x.astype(int)) > 300)[0]
        if not len(loud): print("silent", text, flush=True); return
        a, b = max(0, loud[0] - int(PRE * SR)), min(len(x), loud[-1] + int(POST * SR))
        seg = x[a:b].astype(float); fade = int(0.008 * SR)
        seg[:fade] *= np.linspace(0, 1, fade); seg[-fade:] *= np.linspace(1, 0, fade)
        data = encode(seg.astype(np.int16)); h = hashlib.md5(data).hexdigest()[:12]
        d = os.path.join(repo, "data", "game", "ptw", h[:2]); os.makedirs(d, exist_ok=True)
        open(os.path.join(d, h + ".aac"), "wb").write(data)
        idx[text] = [None, 0, 0, h]
async def main():
    sem = asyncio.Semaphore(4)
    for i in range(0, len(todo), 200):
        await asyncio.gather(*(one(t, sem) for t in todo[i:i + 200]))
        json.dump(idx, open(ip, "w"), ensure_ascii=False, separators=(",", ":"))
        print("done", min(i + 200, len(todo)), flush=True)
asyncio.run(main())
