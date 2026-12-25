"""Builds data/families.json for families.html from tools/families.json.
Flags each word in or out of the vocabulary (ear/NNN.json) and lists the audio files
(media/families/<slug>.mp3) it needs. Usage: build_families.py [REPO]"""
import json, glob, os, sys
repo = sys.argv[1] if len(sys.argv) > 1 else "."
vocab = set()
for f in glob.glob(os.path.join(repo, "ear", "[0-9]*.json")):
    for row in json.load(open(f))["words"]:
        vocab.add(str(row[0]).lower())
src = json.load(open(os.path.join(repo, "tools", "families.json")))["families"]
ORDER = ["conj", "subst", "adj", "adv", "pref"]
out, outside = [], []
slug = lambda w: w.replace("|", "_")
for fam in src:
    groups = []
    for g in ORDER:
        words = []
        for en, pt in fam["groups"].get(g, []):
            word = en.split("|")[0]
            inside = word in vocab
            words.append({"en": word, "pt": pt, "audio": slug(en), "in": inside})
            if not inside and not (g == "conj" and word.endswith("ing")):
                outside.append(word)
        if words:
            groups.append({"g": g, "words": words})
    out.append({"head": fam["head"], "pt": fam["pt"], "pos": fam["pos"], "audio": fam["head"],
                "in": fam["head"] in vocab, "groups": groups})
json.dump(out, open(os.path.join(repo, "data", "families.json"), "w"), ensure_ascii=False, separators=(",", ":"))
print("families", len(out), "words", sum(len(w["words"]) for f in out for w in f["groups"]) + len(out), "outside", outside)
