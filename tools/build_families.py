"""Builds data/families.json for families.html.

Source: tools/families_reviewed.json (families checked by the two reviewers, in frequency order);
until the first round is reviewed, tools/families.json (the 23 test families).
Audio for each word:
  [part, row]      -> cut from the word-list audio (ear/NNN.m4a), like the game does;
  "het:word_N"     -> data/game/het/word_N.m4a (words with two pronunciations: the one of this meaning);
  "word"           -> media/families/word.mp3 (words not in the word list, -s and -ing forms);
  "word_v"         -> media/families/word_v.mp3: -s form of a two-pronunciation verb, recorded from
                      its phonemes (media/families/phonemes.tsv) so it has the verb's sound.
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
        het[c[0]] = (c[3], c[6], c[1], c[4])

def het_variant(base, pt):
    """1 or 2: which pronunciation of a two-pronunciation word this Portuguese meaning is."""
    words = set(re.findall(r"\w+", pt.lower()))
    return 2 if words & set(re.findall(r"\w+", het[base][1].lower())) and not words & set(re.findall(r"\w+", het[base][0].lower())) else 1

def verb_variant(base, pt):
    """Which pronunciation is the verb's: the one whose meaning is a Portuguese verb (estimar, not estimativa)."""
    isv = [any(re.search(r"^\S*?(ar|er|ir|p[oô]r)(-se)?$", x.strip().split(" ")[0]) for x in het[base][i].split(",")) for i in (0, 1)]
    if isv[0] != isv[1]:
        return 1 if isv[0] else 2
    return het_variant(base, pt)

def s_phonemes(ph):
    """Kokoro phonemes of the -s form: +ᵻz after a hissing sound, +s after a voiceless one, else +z."""
    if re.search(r"(s|z|ʃ|ʒ|tʃ|dʒ)$", ph):
        return ph + "ᵻz"
    if re.search(r"(p|t|k|f|θ)$", ph):
        return ph + "s"
    return ph + "z"

phonemes = {}   # clip name -> Kokoro phonemes (verb forms of two-pronunciation verbs: records, lives...)

def audio(key, pt, needed):
    base = key.split("|")[0]
    if "|" not in key and base in het:
        n = het_variant(base, pt)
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
    verb = f["head"] if f["pos"] == "v" else next((w for w, _ in f["groups"].get("conj", []) if "|" not in w), f["head"])
    verb_pt = f["pt"] if verb == f["head"] else dict(f["groups"]["conj"]).get(verb, f["pt"])
    for g in GROUPS:
        ws = []
        for w, pt in f["groups"].get(g, []):
            if w.endswith("|s") and verb in het:
                # -s form of a two-pronunciation verb: the verb's own sound (records = reCORDS, lives = /lɪvz/)
                name = w.split("|")[0] + "_v"
                phonemes[name] = s_phonemes(het[verb][2 if verb_variant(verb, verb_pt) == 1 else 3])
                needed.add(name)
                ws.append([w.split("|")[0], pt, name])
            else:
                ws.append([w.split("|")[0], pt, audio(w, pt, needed)])
        if ws:
            groups.append([g, ws])
    fam = {"h": f["head"], "pt": f["pt"], "pos": f["pos"] if f["pos"] in "vsad" else "s",
           "a": audio(f["head"], f["pt"], needed), "g": groups}
    if f.get("sub"):
        fam["s"] = f["sub"]           # another meaning of the title, in grey under it (Portuguese side)
    out.append(fam)

json.dump(out, open(os.path.join(repo, "data", "families.json"), "w"), ensure_ascii=False, separators=(",", ":"))
# word -> its family head, for the family button on the Ouvir word card
fidx = {}
for f in out:
    fidx.setdefault(f["h"].lower(), f["h"])
for f in out:
    for _, ws in f["g"]:
        for w in ws:
            fidx.setdefault(str(w[0]).lower(), f["h"])
json.dump(fidx, open(os.path.join(repo, "data", "family_index.json"), "w"), ensure_ascii=False, separators=(",", ":"))
os.makedirs(os.path.join(repo, "media", "families"), exist_ok=True)
open(os.path.join(repo, "media", "families", "needed.txt"), "w").write("\n".join(sorted(needed)) + "\n")
open(os.path.join(repo, "media", "families", "phonemes.tsv"), "w").write("".join(f"{k}\t{v}\n" for k, v in sorted(phonemes.items())))
missing = [w for w in needed if not os.path.exists(os.path.join(repo, "media", "families", w + ".mp3"))]
print("families", len(out), "words", len(out) + sum(len(g[1]) for f in out for g in f["g"]), "clips needed", len(needed), "missing", len(missing))
