"""Builds data/families.json for families.html.

Source: tools/families_reviewed.json (families checked by the two reviewers, in frequency order);
until the first round is reviewed, tools/families.json (the 23 test families).
Audio for each word:
  [part, row]      -> cut from the word-list audio (ear/NNN.m4a), like the game does;
  "het:word_N"     -> data/game/het/word_N.m4a (words with two pronunciations: the one of this meaning);
  "word"           -> media/families/word.mp3 (words not in the word list, -ing forms).
Also writes media/families/needed.txt: the clips still to record (gen_families.py).
Usage: build_families.py [REPO]"""
import json, glob, os, sys, re
repo = sys.argv[1] if len(sys.argv) > 1 else "."
GROUPS = ["conj", "subst", "adj", "adv", "pref"]

rows = {}
idx = json.load(open(os.path.join(repo, "ear", "index.json")))
for f in sorted(glob.glob(os.path.join(repo, "ear", "[0-9]*.json"))):
    part = int(os.path.basename(f)[:3])
    for i, r in enumerate(json.load(open(f))["words"]):
        key = r[0] + ("|past" if str(r[1]).startswith("passado de") else "")
        rows.setdefault(key, [part, i])

het = {}
for line in open(os.path.join(repo, "tools", "heteronyms.tsv")):
    if line.startswith("#") or not line.strip():
        continue
    c = line.rstrip("\n").split("\t")
    if len(c) >= 7:
        het[c[0]] = (c[3], c[6])

def audio(key, pt, needed):
    base = key.split("|")[0]
    if "|" not in key and base in het:
        words = set(re.findall(r"\w+", pt.lower()))
        n = 2 if words & set(re.findall(r"\w+", het[base][1].lower())) and not words & set(re.findall(r"\w+", het[base][0].lower())) else 1
        if os.path.exists(os.path.join(repo, "data", "game", "het", f"{base}_{n}.m4a")):
            return f"het:{base}_{n}"
    if key.endswith("|ing") or key not in rows:
        needed.add(base)
        return base
    return rows[key]

src = os.path.join(repo, "tools", "families_reviewed.json")
if os.path.exists(src):
    fams = [f for f in json.load(open(src)) if not f.get("drop")]
else:
    fams = []
    for f in json.load(open(os.path.join(repo, "tools", "families.json")))["families"]:
        fams.append({"head": f["head"], "pt": f["pt"], "pos": f["pos"], "groups": f["groups"]})

needed, out = set(), []
for f in fams:
    groups = []
    for g in GROUPS:
        ws = [[w.split("|")[0], pt, audio(w, pt, needed)] for w, pt in f["groups"].get(g, [])]
        if ws:
            groups.append([g, ws])
    out.append({"h": f["head"], "pt": f["pt"], "pos": f["pos"] if f["pos"] in "vsad" else "s",
                "a": audio(f["head"], f["pt"], needed), "g": groups})

json.dump(out, open(os.path.join(repo, "data", "families.json"), "w"), ensure_ascii=False, separators=(",", ":"))
os.makedirs(os.path.join(repo, "media", "families"), exist_ok=True)
open(os.path.join(repo, "media", "families", "needed.txt"), "w").write("\n".join(sorted(needed)) + "\n")
missing = [w for w in needed if not os.path.exists(os.path.join(repo, "media", "families", w + ".mp3"))]
print("families", len(out), "words", len(out) + sum(len(g[1]) for f in out for g in f["g"]), "clips needed", len(needed), "missing", len(missing))
