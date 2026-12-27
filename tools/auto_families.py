"""First draft of every word family, built automatically from the word list (ear/NNN.json).

Each word gets at most one parent (its base word), so every word sits in one family only:
  - past forms ("passado de X") hang under their verb;
  - other words hang under the longest base found by stripping a suffix or a prefix,
    when the base is in the list and the link is confirmed (WordNet or a regular pattern).
The head of a family is the root of its tree. Families with fewer than 2 words are dropped.
Irregular plurals ("plural de man") hang under their noun.
Output: tools/families_auto.json (reviewed later by the two reviewers, 100 families a round).
Usage: auto_families.py [REPO]"""
import json, glob, os, sys, re
from collections import defaultdict
from wordfreq import zipf_frequency
from nltk.corpus import wordnet as wn
from lemminflect import getInflection

repo = sys.argv[1] if len(sys.argv) > 1 else "."
rows = []
for f in sorted(glob.glob(os.path.join(repo, "ear", "[0-9]*.json"))):
    rows += json.load(open(f))["words"]
pos = json.load(open(os.path.join(repo, "data", "game", "pos.json")))

display, order = {}, {}
past_of = {}
plural_of = {}
for i, r in enumerate(rows):
    w, d = r[0], r[1]
    if not re.fullmatch(r"[a-z]+", w):
        continue
    mp = re.match(r"plural de ([a-z]+)", d)
    if mp:
        plural_of.setdefault(w, mp.group(1))
    m = re.match(r"passado de ([a-z]+)", d)
    if m:
        past_of.setdefault(w, m.group(1))
        display.setdefault(w + "|past", d)
        order.setdefault(w + "|past", i)
        continue
    display.setdefault(w, d)
    order.setdefault(w, i)

words = set(k for k in display if "|" not in k)
zipf = {w: zipf_frequency(w, "en") for w in words | set(past_of)}

# ---------- WordNet derivational links ----------
def wn_related(word):
    out = set()
    for s in wn.synsets(word):
        for l in s.lemmas():
            if l.name().lower() != word:
                continue
            for d in l.derivationally_related_forms():
                out.add(d.name().lower())
            for p in l.pertainyms():
                out.add(p.name().lower())
    for s in wn.synsets(word, pos="r"):
        for l in s.lemmas():
            for p in l.pertainyms():
                out.add(p.name().lower())
    return out

wn_cache = {}
def related(a, b):
    if a not in wn_cache: wn_cache[a] = wn_related(a)
    if b not in wn_cache: wn_cache[b] = wn_related(b)
    return b in wn_cache[a] or a in wn_cache[b]

def gloss_has(word, base):
    for s in wn.synsets(word)[:3]:
        if re.search(r"\b" + re.escape(base) + r"\b", s.definition()):
            return True
    return False

# ---------- suffixes: (suffix, regular?) ----------
SUFFIXES = ["ationally", "ically", "ization", "isation", "fulness", "lessness", "iveness", "ousness",
            "ability", "ibility", "ation", "ition", "ement", "ments", "ness", "less", "ment", "ship", "hood",
            "able", "ible", "ance", "ence", "ancy", "ency", "ical", "ally", "ful", "ity", "ive", "ous", "ise",
            "ize", "ify", "ism", "ist", "ian", "ing", "ion", "ery", "ary", "ory", "ant", "ent", "dom", "age",
            "ure", "al", "ic", "er", "or", "ee", "en", "ly", "ty", "y", "ish", "ward", "wards", "ess", "let"]
REGULAR = {"ness", "less", "ful", "ly", "ment", "able", "er", "ship", "hood", "lessness", "fulness", "ation"}

def bases_by_suffix(w):
    out = []
    for suf in SUFFIXES:
        if not w.endswith(suf) or len(w) - len(suf) < 3:
            continue
        stem = w[: -len(suf)]
        cands = {stem, stem + "e"}
        if len(stem) > 3 and stem[-1] == stem[-2]:
            cands.add(stem[:-1])
        if stem.endswith("i"):
            cands.add(stem[:-1] + "y")
        if suf in ("ation", "ition", "ion"):
            cands |= {stem + "ate", stem + "e", stem[:-1] if stem.endswith("t") else stem}
        if suf in ("ically", "ically"):
            cands.add(stem + "ic")
        if suf == "ally":
            cands.add(stem + "al")
        if suf in ("ability", "ibility"):
            cands |= {stem + "able", stem + "ible"}
        if suf == "ly" and stem.endswith("i"):
            cands.add(stem[:-1] + "y")
        if suf == "ly" and w.endswith("bly"):
            cands.add(w[:-1] + "e")
        if suf in ("ance", "ence", "ancy", "ency"):
            cands |= {stem + "ant", stem + "ent"}
        for b in cands:
            if b in words and b != w:
                out.append((b, suf))
    return out

PREFIXES = ["counter", "under", "inter", "super", "trans", "multi", "over", "fore", "semi", "anti", "non",
            "out", "dis", "mis", "pre", "un", "re", "in", "im", "il", "ir", "de", "co", "up", "be", "en", "em"]
LOOSE_PREFIX = {"un", "re", "non", "mis", "over", "under", "out", "self"}

def bases_by_prefix(w):
    out = []
    for pre in PREFIXES:
        if w.startswith(pre) and len(w) - len(pre) >= 3:
            b = w[len(pre):]
            if b.startswith("-"):
                b = b[1:]
            if b in words:
                out.append((b, pre))
    return out

MODALS = {"can", "could", "will", "would", "shall", "should", "may", "might", "must"}

def accept(w, b, kind, affix):
    pw, pb = pos.get(w, "o"), pos.get(b, "o")
    if pb == "o" or b in MODALS or len(b) < 3:
        return False
    if related(w, b):
        return True
    if kind == "pre":
        if affix in ("in", "im", "il", "ir"):
            return pw == "a" and pb == "a" and zipf.get(b, 0) >= 3.0
        if affix in LOOSE_PREFIX:
            return len(b) >= 4 and zipf.get(b, 0) >= 3.0 and (gloss_has(w, b) or affix in ("un", "non", "mis", "over", "under", "out"))
        return len(b) >= 4 and gloss_has(w, b)
    # suffix
    if affix in REGULAR:
        if affix == "ly":
            return pb == "a" and pw in ("d", "a")
        if affix == "er":
            return pb == "v" and pw == "s"
        if affix in ("ness", "ship", "hood"):
            return pb in ("a", "s") and pw == "s"
        if affix in ("less", "ful", "able"):
            return pw == "a"
        if affix == "ment":
            return pb == "v" and pw == "s"
        return True
    return len(b) >= 4 and gloss_has(w, b)

parent, link = {}, {}
for w in words:
    # A base row is its own word even when the same spelling is also another verb's past
    # (found = fundar vs found = past of find): it gets its own parent search. Past rows are "w|past".
    cands = []
    for b, suf in bases_by_suffix(w):
        if accept(w, b, "suf", suf):
            cands.append((len(b), zipf.get(b, 0), b, "suf"))
    for b, pre in bases_by_prefix(w):
        if accept(w, b, "pre", pre):
            cands.append((len(b), zipf.get(b, 0), b, "pre"))
    if cands:
        cands.sort(reverse=True)
        _, _, b, kind = cands[0]
        parent[w], link[w] = b, kind

# past forms ("sold", "taken") hang under their verb
for w, v in past_of.items():
    if v in words and w + "|past" in display:
        parent[w + "|past"], link[w + "|past"] = v, "conj"

# irregular plurals ("men") hang under their noun
for w, n in plural_of.items():
    if n in words and w in display and w != n:
        parent[w], link[w] = n, "plural"

def root(w):
    seen = set()
    while w in parent and w not in seen:
        seen.add(w)
        w = parent[w]
    return w

fam = defaultdict(list)
for w in list(display):
    r = root(w)
    if r != w:
        fam[r].append(w)

def first_sense(d):
    d = re.sub(r"^passado de [a-z]+ · ", "", d)
    return d.split(" · ")[0]

def past_sense(d):
    d = re.sub(r"^passado de [a-z]+ · ", "", d)
    parts = d.split(" · ")
    return " · ".join(parts[:2]) if len(parts) > 1 and len(parts[0]) + len(parts[1]) < 24 else parts[0]

def group_of(w):
    base = w.split("|")[0]
    if link.get(w) == "conj":
        return "conj"
    if link.get(w) == "plural":
        return "subst"
    p = pos.get(base, "o")
    if link.get(w) == "pre" and p not in ("a", "d"):
        return "pref"
    return {"v": "conj", "s": "subst", "a": "adj", "d": "adv"}.get(p, "subst")

out = []
for head, members in fam.items():
    p = pos.get(head, "o")
    if p == "o":
        continue
    groups = defaultdict(list)
    for m in sorted(members, key=lambda x: order.get(x, 1e9)):
        # verb forms of a derived verb (mistook under take) stay off the card: the card conjugates the head
        if link.get(m) == "conj" and parent.get(m) != head:
            continue
        g = group_of(m)
        pt = past_sense(display[m]) if g == "conj" and m.endswith("|past") else first_sense(display[m])
        groups[g].append([m, pt])
    if p == "v" and head not in MODALS:
        g = getInflection(head, "VBG")
        if g:
            ingw = g[0]
            if ingw not in words and zipf_frequency(ingw, "en") >= 3.0:
                groups["conj"].append([ingw + "|ing", ""])
    total = 1 + sum(len(v) for v in groups.values())
    if total < 2:
        continue
    out.append({"head": head, "pt": first_sense(display[head]), "pos": p if p in "vsad" else "s",
                "zipf": round(zipf_frequency(head, "en"), 2), "groups": dict(groups)})

out.sort(key=lambda f: (-f["zipf"], f["head"]))
dest = sys.argv[2] if len(sys.argv) > 2 else os.path.join(repo, "tools", "families_auto.json")
json.dump(out, open(dest, "w"), ensure_ascii=False, indent=0)
n = sum(1 + sum(len(v) for v in f["groups"].values()) for f in out)
print("families", len(out), "words", n, "biggest", sorted(((sum(len(v) for v in f["groups"].values()), f["head"]) for f in out), reverse=True)[:8])
