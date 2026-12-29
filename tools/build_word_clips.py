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
    if v[0] is None: continue   # a clip made on its own (gen_pt_missing.py), with no block
    jobs.setdefault(os.path.join(repo, "data", "game", "pt", f"{v[0]:03d}.m4a"), []).append((v[1], v[2]))
res = {bp: iter(hs) for bp, hs in do_blocks(jobs, os.path.join("data", "game", "ptw")).items()}
for k, v in idx.items():
    if v[0] is None: continue
    h = next(res[os.path.join(repo, "data", "game", "pt", f"{v[0]:03d}.m4a")])
    # the Portuguese blocks are removed once cut (the clips replace them): keep the clip already made
    idx[k] = v[:3] + [h or (v[3] if len(v) > 3 else None)]
json.dump(idx, open(ip, "w"), ensure_ascii=False, separators=(",", ":"))

# Portuguese of each word for the Palavras list ("inglês + português"): a "ptc" list parallel to
# "words" in ear/NNN.json, each item the clips said after the English (data/game/ptw/):
# - words of the old bilingual blocks (ear_pt/, same order as the list): their Portuguese
#   segment, cut whole (it is the reviewed spoken text, pt_say);
# - later reviewed words: the pairs game's clips of their spoken meanings (first meaning and
#   tools-made extra meanings in data/game/senses.json; for past forms, the past meanings).
# Words after REVIEWED_UNTIL get none until their review (the translation may still change).
REVIEWED_UNTIL = 17011
import re
senses = json.load(open(os.path.join(repo, "data", "game", "senses.json")))
def pkey(t): return re.sub(r"\s+", " ", re.sub(r"\s*\([^)]*\)", "", t)).strip()
def plain(t): return re.sub(r"\s+", " ", re.sub(r"\s*\([^)]*[ˈːəɪʊʌæɒɜθðŋʃʒɔɑ][^)]*\)", "", t)).strip()
bi = sorted(glob.glob(os.path.join(repo, "ear_pt", "[0-9][0-9][0-9].json")))
jobs, bi_rows = {}, []
for jp in bi:
    rows = json.load(open(jp))["words"]
    jobs[jp[:-5] + ".m4a"] = [(r[4], r[5]) for r in rows]
    bi_rows += [(r[0], jp[:-5] + ".m4a", k) for k, r in enumerate(rows)]
res = do_blocks(jobs, os.path.join("data", "game", "ptw"))
bi_clip = [(w, res[bp][k]) for w, bp, k in bi_rows]
n = 0
for jp in parts:
    d = json.load(open(jp)); ptc = []
    for r in d["words"]:
        n += 1
        if n <= len(bi_clip) and bi_clip[n - 1][0] == r[0] and bi_clip[n - 1][1]:
            ptc.append([bi_clip[n - 1][1]]); continue
        if n > REVIEWED_UNTIL: ptc.append(None); continue
        items = [x for x in str(r[1]).split(" · ") if not re.match(r"^(passado|particípio|plural) de ", x)]
        past = len(items) < len(str(r[1]).split(" · "))
        texts = [plain(x) for x in items] if past else ([plain(items[0])] if items else []) + senses.get(r[0], [0, []])[1]
        hs = []
        for t in texts:
            v = idx.get(pkey(t))
            if v and len(v) > 3 and v[3] and v[3] not in hs: hs.append(v[3])
        ptc.append(hs or None)
    d["ptc"] = ptc
    json.dump(d, open(jp, "w"), ensure_ascii=False, separators=(",", ":"))

# Silences between the words of the Palavras list, as clips (no timers: iPhone keeps playing
# a chain of clips with the screen locked, but not timers).
for name, secs in (("gap3", 3.0), ("gap05", 0.5)):
    p = os.path.join(repo, "ear_w", name + ".aac")
    if not os.path.exists(p): open(p, "wb").write(encode(np.zeros(int(secs * SR), dtype=np.int16)))

json.dump(used, open(cache_path, "w"), separators=(",", ":"))
print("clips", len(used))
