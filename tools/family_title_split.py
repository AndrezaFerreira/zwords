"""One meaning in each family title: the main one (the first). The other meanings of the head word
go into their own group inside the card (work: title "trabalhar"; "work = trabalho" in Substantivos).
The class of each meaning comes from the word list (data/game/pos.json, same senses as the game).
Usage: family_title_split.py [REPO] [--dry]"""
import json, glob, os, re, sys

repo = next((a for a in sys.argv[1:] if not a.startswith("--")), ".")
DRY = "--dry" in sys.argv
SRC = os.path.join(repo, "tools", "families_reviewed.json")
GROUP = {"v": "conj", "s": "subst", "a": "adj", "d": "adv"}
VERB = re.compile(r"^\S*?(ar|er|ir|p[oô]r)(-se)?$")
NOT_VERB = {"poder", "dever", "prazer", "lazer", "lugar", "mar", "ar", "bar", "par", "lar", "altar",
            "mulher", "talher", "açúcar", "colar", "olhar", "jantar", "almoçar", "luar", "pomar", "radar", "paladar"}

# checked by hand: "skip" = the meanings are the same class (title stays); else (title class, {meaning: class})
OVERRIDE = {
    "drum": "skip", "palate": "skip", "circulate": "skip", "compose": "skip",
    "secret": ("s", {"secreto": "a"}), "fence": ("s", {}), "mute": ("a", {}),
    "sedate": ("v", {"calmo": "a"}), "prime": ("a", {"nobre (horário)": "a"}),
}
pos = json.load(open(os.path.join(repo, "data", "game", "pos.json")))
display = {}
for f in sorted(glob.glob(os.path.join(repo, "ear", "[0-9]*.json"))):
    for r in json.load(open(f))["words"]:
        if not str(r[1]).startswith("passado de"):
            display.setdefault(r[0], r[1])

def strip(t):
    return re.sub(r"\s*\(.*?\)", "", t).strip().lower()

def klass(word, alt):
    senses = [s.strip() for s in display.get(word, "").split(" · ") if s.strip()]
    for i, s in enumerate(senses):
        if strip(s) == strip(alt):
            c = pos.get(word if i == 0 else f"{word}|{s}")
            if c in GROUP:
                return c, "list"
    first = strip(alt).split(" ")[0]
    if VERB.search(first) and first not in NOT_VERB:
        return "v", "guess"
    return None, "guess"

fams = json.load(open(SRC))
report, changed = [], 0
for f in fams:
    if f.get("drop"):
        continue
    alts = [a.strip() for a in f["pt"].split(" · ") if a.strip()]
    if len(alts) < 2:
        continue
    ov = OVERRIDE.get(f["head"])
    if ov == "skip" or "(" in f["pt"] and f["pt"].count("(") != f["pt"].count(")"):
        continue
    cls = [klass(f["head"], a) for a in alts]
    main_c = cls[0][0] or ("v" if f["pos"] == "v" else f["pos"] if f["pos"] in GROUP else "s")
    if ov:
        main_c = ov[0]
    others = []
    for a, (c, how) in zip(alts[1:], cls[1:]):
        if c is None:
            c = "s" if main_c == "v" else main_c       # a non-verb meaning next to a verb: a noun
        if ov and a in ov[1]:
            c, how = ov[1][a], "list"
        others.append((a, c, how))
    if all(c == main_c for _, c, _ in others):
        continue                                       # synonyms of the same class: title stays
    changed += 1
    keep = [alts[0]] + [a for a, c, _ in others if c == main_c]
    moved = [(a, c, how) for a, c, _h in others if c != main_c for how in [_h]]
    report.append((f["head"], f["pt"], " · ".join(keep), main_c, moved))
    if DRY:
        continue
    f["pt"] = " · ".join(keep)
    f["pos"] = main_c
    for a, c, _ in moved:
        g = f["groups"].setdefault(GROUP[c], [])
        if any(w.split("|")[0] == f["head"] for w, _ in g):
            continue
        g.insert(0, [f["head"], a])
print("families changed", changed)
for r in report:
    print(r[0], "|", r[1], "->", r[2], f"({r[3]})", "|", "; ".join(f"{a} -> {GROUP[c]}{'' if how == 'list' else ' ?'}" for a, c, how in r[4]))
if not DRY:
    json.dump(fams, open(SRC, "w"), ensure_ascii=False, indent=1)
