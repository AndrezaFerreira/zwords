"""Adds "x" to every family in data/families.json: the prefixes and suffixes seen in
that family's words, with their meaning and one word of the family as the example.
  "x": [["un-", "não, reverter", "unused"], ["-ful", "cheio de", "useful"], ...]
The affix table is tools/affixes.txt ("form, form: meaning", one meaning per line).
Run after build_families.py (it calls this): python3 tools/family_affixes.py [REPO]"""
import json, os, re, sys
repo = sys.argv[1] if len(sys.argv) > 1 else "."

PRE, SUF = {}, {}            # form -> [meaning, ...] in table order
for line in open(os.path.join(repo, "tools", "affixes.txt"), encoding="utf-8"):
    if ":" not in line: continue
    forms, meaning = line.split(":", 1)
    for f in forms.split(","):
        f = f.strip()
        if f.endswith("-"): PRE.setdefault(f[:-1], []).append(meaning.strip())
        elif f.startswith("-"): SUF.setdefault(f[1:], []).append(meaning.strip())
SKIP_Y = "diminutivo, afeto"
SKIP = {"nacionalidade", "corpo", "origem, linguagem", "pertencente a, praticante"}
for d in (PRE, SUF):
    for k in d: d[k] = [m for m in d[k] if m not in SKIP]
SUF["y"] = [m for m in SUF.get("y", []) if m != SKIP_Y]
PRE = {k: v for k, v in PRE.items() if v}; SUF = {k: v for k, v in SUF.items() if v}
PRES = sorted(PRE, key=len, reverse=True); SUFS = sorted(SUF, key=len, reverse=True)

def variants(base, suf):
    out = [base]
    if suf == "ity" and base.endswith("ic"): out.append(base[:-2] + "e")
    if base.endswith("i"): out.append(base[:-1] + "y")
    out += [base + "e", base + "le"]
    if len(base) > 2 and base[-1] == base[-2] and base[-1] not in "aeious" and suf[0] in "aeiouy" and suf != "ate": out.append(base[:-1])
    if suf in ("ability", "ibility"): out += [base + "able", base + "ible"]
    if suf in ("sion", "sive"): out += [base + "d", base + "de", base + "t"]
    if suf in ("ation", "ion") and base.endswith("ic"): out.append(base[:-2] + "y")
    if suf == "ly" and base.endswith("al"): out.append(base[:-2])
    return [v for v in out if v]

INNER_OK = {"y": "s es ed ing er est ly ness", "ie": "", "ty": "", "s": "", "es": "", "ling": "", "ile": ""}
NOUN_ONLY = {"ling"}

def split(word, head, depth=0, group=None):
    """[(affix, kind), ...] turning head into word with the fewest affixes and spelling changes, or None."""
    best = _search(word, head, depth, group)
    return best[1] if best else None

def _search(word, head, depth, group=None):
    if word == head: return (0, 0), []
    if depth > 3 or len(word) <= len(head) - 3: return None
    found = []
    for p in PRES:
        if len(p) == 1 and p not in ("a", "e"): continue
        for f in (p + "-", p):
            if word.startswith(f) and len(word) - len(f) >= 3:
                r = _search(word[len(f):], head, depth + 1)
                if r: found.append(((r[0][0] + 1, r[0][1]), [(p + ("-" if f.endswith("-") else ""), "p")] + r[1]))
    for s in SUFS:
        if word.endswith(s) and len(word) - len(s) >= 2:
            if s in NOUN_ONLY and not (depth == 0 and group == "subst"): continue
            base = word[:-len(s)]
            for k, b in enumerate(dict.fromkeys(variants(base, s))):
                r = _search(b, head, depth + 1)
                if not r: continue
                inner = r[1][-1][0] if r[1] and r[1][-1][1] == "s" else None
                if inner in INNER_OK and s not in INNER_OK[inner].split(): continue
                found.append(((r[0][0] + 1, r[0][1] + (b != base)), r[1] + [(s, "s")]))
    return min(found, key=lambda t: t[0]) if found else None

def meaning(aff, kind, group, head_pos, word, last, has_verb=False):
    if kind == "p":
        p = aff.rstrip("-")
        if aff == "ex-": return "anterior"
        ms = PRE[p]
        if p in ("il", "im", "in", "ir"): return ms[0] if group in ("adj", "adv", "subst") else ms[-1]
        if p == "a": return ms[-1] if group == "adj" and head_pos != "a" else ms[0]
        if p in ("ex", "e") and len(ms) > 1: return ms[-1]
        return ms[0]
    ms = SUF[aff]
    if len(ms) == 1 or not last: return ms[0]
    pick = {
        "s": "3ª pessoa do presente" if group == "conj" else "plural",
        "es": "3ª pessoa do presente" if group == "conj" else "plural",
        "ed": "que tem" if group == "adj" and head_pos == "s" and not has_verb else "passado, particípio",
        "en": "particípio" if head_pos == "v" else ("feito de" if group == "adj" and head_pos == "s" else "tornar"),
        "er": "comparativo" if group == "adj" and head_pos == "a" else "agente",
        "al": "ato de" if group == "subst" else "relativo a",
        "ful": "quantidade que enche" if group == "subst" else "cheio de",
        "ly": "de modo" if group == "adv" else "com qualidade de, frequência",
        "ate": "tornar" if group in ("conj", "pref") else "que tem, cargo",
        "y": "cheio de, com" if group == "adj" else "estado, atividade",
        "ose": "cheio de" if group == "adj" else "açúcar",
        "th": "número ordinal" if head_pos == "n" else "estado, qualidade",
        "ish": "um pouco, semelhante",
    }.get(aff)
    return pick if pick in ms else ms[0]

def bare(w): return str(w).split("|")[0].lower()

p = os.path.join(repo, "data", "families.json")
fams = json.load(open(p, encoding="utf-8"))
with_x = 0
for f in fams:
    head = bare(f["h"]); seen = {}; order = []
    for group, items in f["g"]:
        for it in items:
            w = bare(it[0])
            if w == head: continue
            parts = split(w, head, group=group)
            if not parts: continue
            for n, (aff, kind) in enumerate(parts):
                m = meaning(aff, kind, group, f.get("pos"), w, n == len(parts) - 1, any(g[0] == "conj" for g in f["g"]))
                label = (aff if aff.endswith("-") else aff + "-") if kind == "p" else "-" + aff
                key = (label, m)
                if key not in seen:
                    seen[key] = w; order.append(key)
                elif len(w) < len(seen[key]): seen[key] = w     # the shortest word shows it best
    kinds = {k: ("p" if k[0].endswith("-") else "s") for k in order}
    pre = [[l, m, seen[(l, m)]] for (l, m) in order if kinds[(l, m)] == "p"]
    suf = [[l, m, seen[(l, m)]] for (l, m) in order if kinds[(l, m)] == "s"]
    if pre or suf: f["x"] = pre + suf; with_x += 1
    else: f.pop("x", None)
json.dump(fams, open(p, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("families with prefixes or suffixes", with_x, "of", len(fams))
