"""Harmony check for word families: every derived word should share a Portuguese root with its family.

usage: python3 tools/check_harmony.py [OUT.tsv]
For each family and each word in the Substantivos, Adjetivos, Advérbios and Prefixos groups, the word's
Portuguese is compared with the title's Portuguese (all its senses, including the grey line) and with the
other words of the family. A word whose Portuguese shares no root with any of them is listed
(sure = certo, unsure = "em dúvida" -> listed; incerto would pass). Every hit is for a reviewer to decide:
often the different word is right (mind = mente, remind = lembrar). Decided words go in
tools/harmony_ok.txt as "head<TAB>word".
"""
import json, os, re, sys, unicodedata

repo = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
F = json.load(open(os.path.join(repo, "data", "families.json")))
_ok = os.path.join(repo, "tools", "harmony_ok.txt")
ok = set()
if os.path.exists(_ok):
    for l in open(_ok):
        l = l.split("#")[0].strip()
        if "\t" in l: ok.add(tuple(l.lower().split("\t")[:2]))

STOP = {"de", "da", "do", "das", "dos", "a", "o", "as", "os", "em", "com", "sem", "para", "por", "que", "um", "uma",
        "se", "ser", "estar", "ter", "fazer", "dar", "ficar", "muito", "pouco", "mais", "menos", "nao", "e", "ou", "no", "na"}
NEG = ("des", "in", "im", "ir", "i")

def fold(s):
    return "".join(c for c in unicodedata.normalize("NFD", s.lower()) if unicodedata.category(c) != "Mn")

def words(pt):
    out = set()
    for sense in str(pt).split(" · "):
        sense = re.sub(r"\([^)]*\)", " ", sense)
        for w in re.findall(r"[a-z]+", fold(sense)):
            if w in STOP or len(w) < 3: continue
            out.add(w)
            for p in NEG:   # incerto -> certo, desonesto -> onesto
                if w.startswith(p) and len(w) - len(p) >= 4: out.add(w[len(p):])
    return out

def share(a, b):
    """Same root: common start of 3+ letters (raro/raramente, linha/linear) or one contains a 5+ letter stem of the other."""
    for x in a:
        for y in b:
            n = 0
            while n < min(len(x), len(y)) and x[n] == y[n]: n += 1
            if n >= 3 or (min(len(x), len(y)) >= 5 and (x[:5] in y or y[:5] in x)): return True
    return False

roots = words

hits = []
for f in F:
    fam_roots = roots(f["pt"]) | roots(f.get("s", ""))
    members = [(k, it) for k, items in f["g"] for it in items]
    for k, it in members:
        if k == "conj": fam_roots |= roots(it[1])
    for k, it in members:
        if k == "conj": continue
        w, pt = it[0], it[1]
        if (f["h"].lower(), w.lower()) in ok: continue
        mine = roots(pt)
        others = set(fam_roots)
        for k2, it2 in members:
            if it2 is not it and k2 != "conj": others |= roots(it2[1])
        if not share(mine, others):
            hits.append((f["h"], f["pt"], k, w, pt))
if len(sys.argv) > 1:
    open(sys.argv[1], "w").write("head\thead_pt\tgroup\tword\tword_pt\n" + "".join("\t".join(h) + "\n" for h in hits))
print("families %d, derived words with no shared root: %d (in %d families)" % (len(F), len(hits), len({h[0] for h in hits})))
