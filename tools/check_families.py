"""Warn about base words left without a family because their spelling is another verb's past.

A base row (found = fundar) whose spelling is in a family only as a past form ("found|past", past of find)
must have its own family when the list has related words (founded, founder, foundation ...).
Run by build_families.py after every build; exits 0 and prints a WARN line per word.
"""
import json, glob, os, re

repo = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
idx = json.load(open(os.path.join(repo, "data", "family_index.json")))
rows = []
for f in sorted(glob.glob(os.path.join(repo, "ear", "[0-9]*.json"))):
    rows += json.load(open(f))["words"]
# Words checked and accepted without a family of their own (one per line, # for comments).
_ign = os.path.join(repo, "tools", "family_check_ignore.txt")
ignore = {l.split("#")[0].strip().lower() for l in open(_ign)} - {""} if os.path.exists(_ign) else set()
keys = set()
for r in rows:
    keys.add(r[0].lower() + ("|past" if str(r[1]).startswith("passado de") else ""))
SUF = ["s", "es", "ing", "er", "ers", "ation", "ment", "ness", "y", "ly", "dom", "ful", "less", "ish", "ance", "ence"]

def related(w):
    stems = {w, w[:-1] if w.endswith("e") else w}
    out = set()
    for st in stems:
        for s in SUF:
            if st + s in keys and st + s != w:
                out.add(st + s)
    for r in rows:   # its own past rows: "passado de w"
        if re.match(r"passado de %s( |$)" % re.escape(w), str(r[1])):
            out.add(r[0].lower() + "|past")
    return sorted(out)

warn = 0
seen = set()
for r in rows:
    w, d = r[0].lower(), str(r[1])
    if w in seen or d.startswith("passado de") or "(passado de " in d or not re.fullmatch(r"[a-z]+", w):
        continue
    seen.add(w)
    if w in idx or (w + "|past") not in idx or w in ignore:
        continue
    rel = related(w)
    if rel:
        warn += 1
        print(f"WARN family missing: {w} ({d[:30]}) is in the {idx[w + '|past']} family only as a past; related: {', '.join(rel)}")
print("family check: %d warning(s)" % warn)
