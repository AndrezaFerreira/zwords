"""Cuts one small clip per word out of the long audio blocks, so a tapped word downloads a
few KB instead of a stretch of a 2.5 MB block (slow connections no longer leave it silent).

- English: every row of ear/NNN.json -> ear_w/xx/<hash>.aac; the hashes go in a "clips" list
  parallel to "words" in that ear/NNN.json (pages fall back to the block when it is missing).
- Portuguese voice of the pairs game: every entry of data/game/pt/index.json gets the hash as
  a 4th item -> data/game/ptw/xx/<hash>.aac.
Clips are named by the hash of their bytes, so a URL never changes meaning and can be cached
forever. Incremental: tools/word_clips_cache.json remembers (block hash, start, end) -> hash.
Usage: build_word_clips.py [REPO]"""
import hashlib, json, glob, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np

repo = sys.argv[1] if len(sys.argv) > 1 else "."
SR = 24000
PRE, POST, FADE = 0.03, 0.12, 0.008
cache_path = os.path.join(repo, "tools", "word_clips_cache.json")
cache = json.load(open(cache_path)) if os.path.exists(cache_path) else {}
used = {}

def sha(path):
    h = hashlib.md5()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""): h.update(chunk)
    return h.hexdigest()[:12]

def decode(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "s16le", "-ac", "1", "-ar", str(SR), "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.int16)

def encode(pcm):
    # AAC (ADTS, .aac) at 24 kbps: clearer than MP3 at this size; ~2.6 KB a word
    return subprocess.run(["ffmpeg", "-v", "error", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", "-",
                           "-c:a", "aac", "-b:a", "24k", "-map_metadata", "-1", "-f", "adts", "-"],
                          input=pcm.tobytes(), capture_output=True, check=True).stdout

def cut(pcm, start_ms, end_ms):
    a = max(0, int((start_ms / 1000 - PRE) * SR)); b = min(len(pcm), int((end_ms / 1000 + POST) * SR))
    x = pcm[a:b].astype(np.float32)
    n = min(int(FADE * SR), len(x) // 2)
    if n: ramp = np.linspace(0, 1, n); x[:n] *= ramp; x[-n:] *= ramp[::-1]
    return x.astype(np.int16)

def clip_for(block_path, block_hash, pcm_holder, start, end, outdir):
    key = f"{block_hash}:{start}:{end}"
    if block_hash is None: return None
    h = cache.get(key)
    if h and os.path.exists(os.path.join(repo, outdir, h[:2], h + ".aac")):
        used[key] = h; return h
    if pcm_holder[0] is None: pcm_holder[0] = decode(block_path)
    data = encode(cut(pcm_holder[0], start, end))
    h = hashlib.md5(data).hexdigest()[:12]
    d = os.path.join(repo, outdir, h[:2]); os.makedirs(d, exist_ok=True)
    p = os.path.join(d, h + ".aac")
    if not os.path.exists(p): open(p, "wb").write(data)
    used[key] = h
    return h

def do_blocks(jobs, outdir):
    """jobs: {block_path: [(start, end), ...]} -> {block_path: [hash, ...]}"""
    out = {}
    def one(bp):
        bh = sha(bp) if os.path.exists(bp) else None; holder = [None]
        out[bp] = [clip_for(bp, bh, holder, s, e, outdir) if e > s else None for s, e in jobs[bp]]
        print(os.path.basename(bp), len(jobs[bp]), flush=True)
    with ThreadPoolExecutor(4) as ex: list(ex.map(one, sorted(jobs)))
    return out

# English word list
parts = sorted(glob.glob(os.path.join(repo, "ear", "[0-9][0-9][0-9].json")))
jobs = {}
for jp in parts:
    d = json.load(open(jp))
    jobs[jp[:-5] + ".m4a"] = [(r[2], r[3]) if len(r) > 3 and isinstance(r[2], (int, float)) else (0, 0) for r in d["words"]]
res = do_blocks(jobs, "ear_w")
for jp in parts:
    d = json.load(open(jp)); d["clips"] = res[jp[:-5] + ".m4a"]
    json.dump(d, open(jp, "w"), ensure_ascii=False, separators=(",", ":"))

# Portuguese voice of the pairs game
ip = os.path.join(repo, "data", "game", "pt", "index.json")
idx = json.load(open(ip))
jobs = {}
for k, v in idx.items():
    jobs.setdefault(os.path.join(repo, "data", "game", "pt", f"{v[0]:03d}.m4a"), []).append((v[1], v[2]))
res = {bp: iter(hs) for bp, hs in do_blocks(jobs, os.path.join("data", "game", "ptw")).items()}
for k, v in idx.items():
    h = next(res[os.path.join(repo, "data", "game", "pt", f"{v[0]:03d}.m4a")])
    # the Portuguese blocks are removed once cut (the clips replace them): keep the clip already made
    idx[k] = v[:3] + [h or (v[3] if len(v) > 3 else None)]
json.dump(idx, open(ip, "w"), ensure_ascii=False, separators=(",", ":"))

json.dump(used, open(cache_path, "w"), separators=(",", ":"))
print("clips", len(used))
