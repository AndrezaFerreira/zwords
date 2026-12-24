"""Writes data/listen/vocab.json: every word of the reviewed word list (ear/NNN.json),
so the Listen page can tell whether a tapped word is in the ZWords vocabulary.
Usage: build_vocab.py [REPO]"""
import json, glob, sys, os
repo = sys.argv[1] if len(sys.argv) > 1 else "."
words = set()
for f in glob.glob(os.path.join(repo, "ear", "[0-9]*.json")):
    for row in json.load(open(f))["words"]:
        words.add(str(row[0]).lower())
out = os.path.join(repo, "data", "listen", "vocab.json")
json.dump(sorted(words), open(out, "w"), ensure_ascii=False, separators=(",", ":"))
print("vocab", len(words))
