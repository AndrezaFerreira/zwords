"""List words with a negative prefix whose Portuguese does not use the opposite of the base word's Portuguese.

usage: python3 tools/check_negatives.py [UPTO] [OUT.tsv]
A word like unsure (base sure = certo) should read incerto, not "em dúvida". Many hits are fine
(unless = a menos que): every hit is for a reviewer to decide, nothing is changed here.
"""
import json, glob, os, re, sys, unicodedata

repo = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
upto = int(sys.argv[1]) if len(sys.argv) > 1 else int(open(os.path.join(repo, "tools", "reviewed_upto.txt")).read())
rows = []
for f in sorted(glob.glob(os.path.join(repo, "ear", "[0-9]*.json"))):
    rows += json.load(open(f))["words"]
first = {}
for i, r in enumerate(rows):
    if not str(r[1]).startswith("passado de"):
        first.setdefault(r[0].lower(), (i + 1, str(r[1])))
_ign = os.path.join(repo, "tools", "negatives_ok.txt")
ok = {l.split("#")[0].strip().lower() for l in open(_ign)} - {""} if os.path.exists(_ign) else set()

def fold(s):
    return "".join(c for c in unicodedata.normalize("NFD", s.lower()) if unicodedata.category(c) != "Mn")

def senses(d):
    return [re.sub(r"\s*\([^)]*\)", "", x).strip() for x in d.split(" · ") if x.strip()]

PREF = ["un", "dis", "non", "in", "im", "il", "ir"]
hits = []
for w, (p, d) in first.items():
    if p > upto or w in ok or not re.fullmatch(r"[a-z]+", w):
        continue
    for pre in PREF:
        if not w.startswith(pre):
            continue
        base = w[len(pre):]
        if base not in first or len(base) < 3:
            continue
        bp, bd = first[base]
        bs = senses(bd)
        if not bs:
            continue
        stem = fold(bs[0].split(" ")[-1 if bs[0].startswith(("ser ", "estar ")) else 0])[:5]
        ws = [fold(x) for x in senses(d)]
        if stem and any(stem[:4] in x for x in ws):
            break
        hits.append((p, w, d, base, bd))
        break
out = sys.argv[2] if len(sys.argv) > 2 else None
lines = [f"{p}\t{w}\t{d}\t{b}\t{bd}" for p, w, d, b, bd in sorted(hits)]
if out:
    open(out, "w").write("pos\tword\tword_pt\tbase\tbase_pt\n" + "\n".join(lines) + "\n")
print("negative-prefix words to check: %d (up to %d)" % (len(hits), upto))
