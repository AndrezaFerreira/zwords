"""Bring the families in line with the reviewed word list (the list wins; the family keeps its format).
Usage: sync_families.py REPO A B [--dry]   (only words whose list row is in positions A..B)

- Title: the list's main meaning. Other meanings (the game cards, which are the distinct meanings):
  same class as the family -> grey line under the title ("sub"); another class -> the head word in
  that class group (work = trabalho in Substantivos). Synonyms are not cards, so they never come in.
- Members in Substantivos / Adjetivos / Advérbios / Prefixos: the list meaning of the matching class
  (the main one if it matches, else the first card of that class).
- Verbo group: past rows take the verb item of the list ("tired" -> cansou); -s / -ing forms are left
  to verb_inflections.py.
Words already queued to leave or enter the list wait for the batch reorganisation."""
import json, glob, re, sys, os
R, A, B = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); DRY = "--dry" in sys.argv
SRC = os.path.join(R, "tools", "families_reviewed.json")
bare = lambda s: re.sub(r"\s*\([^)]*\)", "", s).strip()
rows = []
for f in sorted(glob.glob(f"{R}/ear/[0-9]*.json")): rows += json.load(open(f))["words"]
pos = json.load(open(f"{R}/data/game/pos.json"))
cards = json.load(open(f"{R}/data/game/senses.json"))
row = {}
for i, r in enumerate(rows[:B]):
    if i + 1 >= A and r[0] not in row: row[r[0]] = r[1]
GROUP = {"subst": "s", "adj": "a", "adv": "d"}
CODE = {"v": "conj", "s": "subst", "a": "adj", "d": "adv"}

IPA = re.compile(r"[ˈˌːəɪʊʌæɒɜθðŋʃʒɔɑ]")
def clean(l):
    """Drop pronunciation from a label: 'próximo (íntimo, kləʊs)' -> 'próximo (íntimo)'."""
    def fix(m):
        parts = [p.strip() for p in m.group(1).split(",") if not IPA.search(p)]
        return f" ({', '.join(parts)})" if parts else ""
    return re.sub(r"\s*\(([^)]*)\)", fix, l).strip()

def senses(w):
    """[(label, class)] of a list word: main meaning first, then its game cards."""
    d = row[w]
    if d.startswith("passado de ") or d.startswith("plural de "): return []
    main = d.split(" · ")[0].strip()
    out = [(clean(main), pos.get(w, "s"))]
    for c in cards.get(w, [0, []])[1]:
        out.append((clean(c), pos.get(f"{w}|{c}", "s")))
    return out

def verb_item(w):
    d = row[w]
    if d.startswith("passado de "):
        items = d.split(" · ")[1:]
        return bare(items[0]) if items else None
    for s in d.split(" · "):
        if "(passado de" in s: return bare(s)
    return None

fams = json.load(open(SRC)); log = []
def clean_family(f):
    """No pronunciation in any family label (titles, grey line, groups)."""
    for k in ("pt", "sub"):
        if f.get(k): f[k] = clean(f[k])
    for g in f["groups"].values():
        for e in g: e[1] = clean(e[1])
for f in fams: clean_family(f)
# decisions from the family audit that the list must not undo (harmony, grey line, removed or moved entries)
OVP = os.path.join(R, "tools", "family_overrides.json")
OV = json.load(open(OVP)) if os.path.exists(OVP) else {}
def apply_ov(f, o):
    if "pt" in o: f["pt"] = o["pt"]
    if "sub" in o:
        if o["sub"]: f["sub"] = o["sub"]
        else: f.pop("sub", None)
    gone = {tuple(x) for x in o.get("removed", [])}
    for g in f["groups"]:
        f["groups"][g] = [e for e in f["groups"][g] if (g, e[0]) not in gone]
    for key, lab in o.get("members", {}).items():
        g, w = key.split(":", 1)
        for e in f["groups"].get(g, []):
            if e[0] == w: e[1] = lab
for f in fams:
    if f.get("drop"): continue
    h = f["head"]
    o = OV.get(h, {})
    locked = {k.split(":", 1)[1] for k in o.get("members", {})}
    if h in row and senses(h):
        S = senses(h)
        main = S[0][0]
        if bare(main) != bare(f["pt"]):
            log.append((h, "title", f["pt"], bare(main))); f["pt"] = bare(main)
        if S[0][1] in CODE and S[0][1] != f["pos"]:
            log.append((h, "class", f["pos"], S[0][1])); f["pos"] = S[0][1]
        grey = [l for l, c in S[1:] if c == f["pos"] and "(passado de" not in l]
        if grey and " · ".join(grey) != f.get("sub", ""):
            log.append((h, "sub", f.get("sub", ""), " · ".join(grey))); f["sub"] = " · ".join(grey)
        elif not grey and f.get("sub"):
            log.append((h, "sub", f["sub"], "")); f.pop("sub")
        # the head word again inside a group with the title's own meaning: redundant
        for g in ("conj", "subst", "adj", "adv"):
            f["groups"][g] = [e for e in f["groups"][g] if not (e[0] == h and bare(e[1]) == bare(f["pt"]))]
        done = set()
        for l, c in S[1:]:
            g = CODE.get(c)
            if not g or c == f["pos"] or "(passado de" in l or g in done: continue
            done.add(g)   # groups keep only the main meaning: the first one of that class
            have = {bare(pt) for w, pt in f["groups"][g] if w.split("|")[0] == h}
            if bare(l) not in have:
                # one entry for the head word in each group: the list's meaning replaces an older one
                f["groups"][g] = [e for e in f["groups"][g] if e[0] != h]
                f["groups"][g].insert(0, [h, l]); log.append((h, "add " + g, "", l))
    for g, entries in f["groups"].items():
        for e in entries:
            w = e[0].split("|")[0]
            if w not in row or (w == h and g != "pref") or e[0] in locked: continue
            if g == "conj":
                if "|" in e[0] and e[0].split("|")[1] in ("s", "ing"): continue
                v = verb_item(w)
                if h == "be": continue
                adj_row = not row[w].startswith("passado de ")   # tired = cansado · cansou: the adjective has its own place
                if v and (v not in {bare(x) for x in e[1].split(" · ")} or (adj_row and e[1] != v)):
                    log.append((h, "conj " + e[0], e[1], v)); e[1] = v
                continue
            S = senses(w)
            if not S: continue
            want = GROUP.get(g)
            pick = S[0][0] if want is None else next((l for l, c in S if c == want), None)
            if pick and bare(pick) != bare(e[1]):
                log.append((h, g + " " + w, e[1], pick)); e[1] = pick
    if o: apply_ov(f, o)
if not DRY: json.dump(fams, open(SRC, "w"), ensure_ascii=False, indent=1)
for x in log: print(" | ".join(x))
print("families sync changes", len(log))
