"""Family title with one term. A different meaning of the same class goes under it, in grey
(take: "pegar", grey "levar"); a synonym is dropped (think: "pensar", not "achar").
Inside the groups only the main meaning stays: the forms of the grey verb leave the Verbo group
(pega · leva -> pega). Writes "sub" in tools/families_reviewed.json.
Usage: family_title_sub.py [REPO]"""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from verb_inflections import third, gerund, preterite, participle, VERB_END

repo = next((a for a in sys.argv[1:] if not a.startswith("--")), ".")
SRC = os.path.join(repo, "tools", "families_reviewed.json")

# second meaning is a synonym: it is dropped, nothing in grey (checked by hand)
SYN = {"think", "win", "girl", "send", "seek", "admit", "rage", "float", "squeeze", "norm", "sustain",
       "terminate", "clap", "mitigate", "flourish", "rectify", "infer", "procure", "deteriorate", "entice",
       "sever", "wobble", "immerse", "oust", "profess", "confine", "corroborate", "enquire", "interdict",
       "constrict", "astound", "ventilate", "gratify", "plod", "attune", "connote", "impute", "dissemble",
       "whop", "emend", "add", "enjoy", "climb", "gaze", "magic", "amend", "deduct", "embody", "resonate",
       "deprecate", "silt", "abort", "multiple", "definite", "dodge", "overlap", "fortune"}
SKIP = {"compose"}   # its meaning has a "·" inside the brackets: "compor (música · texto)"

def bare(t):
    return re.sub(r"\s*\(.*?\)", "", t).strip()

IMPF_IRR = {"ser": "era", "ter": "tinha", "vir": "vinha", "pôr": "punha"}

def imperfect(inf):
    if inf in IMPF_IRR:
        return IMPF_IRR[inf]
    if inf.endswith("ar"):
        return inf[:-2] + "ava"
    if inf.endswith("er") or inf.endswith("ir"):
        return inf[:-2] + "ia"
    return None

BE = [["am", "sou"], ["is", "é"], ["are", "são"], ["being|ing", "sendo"], ["was|past", "era · foi"],
      ["were|past", "eram · foram"], ["been|past", "sido"]]

def main_form(main, kind, had_participle_only):
    first = bare(main).split(" ")[0]
    clitic = ""
    if "-" in first:
        first, clitic = first.split("-", 1)
        clitic = "-" + clitic
    rest = " ".join(bare(main).split(" ")[1:])
    make = {"s": third, "ing": gerund}.get(kind) or (participle if had_participle_only else preterite)
    f = make(first) if VERB_END.search(first) else None
    return (f + clitic + (" " + rest if rest else "")).strip() if f else None

def verb_forms(alt):
    """Every Portuguese form of a verb meaning ('levar' -> leva, levando, levou, levado)."""
    words = bare(alt).split(" ")
    first = words[0]
    clitic = ""
    if "-" in first:
        first, clitic = first.split("-", 1)
        clitic = "-" + clitic
    if not VERB_END.search(first):
        return set()
    rest = " ".join(words[1:])
    out = set()
    for make in (third, gerund, preterite, participle, imperfect):
        f = make(first)
        if f:
            out.add((f + clitic + (" " + rest if rest else "")).strip())
            out.add(f)
    return out

fams = json.load(open(SRC))
n_sub = n_syn = n_trim = 0
for f in fams:
    if f.get("drop") or " · " not in f["pt"] or f["head"] in SKIP:
        continue
    alts = [a.strip() for a in f["pt"].split(" · ") if a.strip()]
    main, others = alts[0], alts[1:]
    f["pt"] = main
    in_groups = {bare(pt) for g in f["groups"].values() for w, pt in g if w.split("|")[0] == f["head"]}
    grey = [o for o in others if bare(o) not in in_groups]   # already in a group (dream = sonhar): not repeated
    if f["head"] in SYN or not grey:
        n_syn += 1
        f.pop("sub", None)
    else:
        n_sub += 1
        f["sub"] = " · ".join(grey)
    if f["head"] == "be":
        f["groups"]["conj"] = [list(e) for e in BE]
        continue
    # Verbo group: only the main meaning
    drop = set()
    for o in others:
        drop |= verb_forms(o)
    if not drop:
        continue
    mains = verb_forms(main)
    part_sub = {participle(bare(o).split(" ")[0].split("-")[0]) for o in others}
    new = []
    for w, pt in f["groups"].get("conj", []):
        if "|" not in w:
            new.append([w, pt]); continue
        old = pt.split(" · ")
        keep = [a for a in old if bare(a) not in drop]
        if len(keep) < len(old):
            n_trim += 1
            if not any(bare(a) in mains for a in keep) and mains:
                # only the grey meaning was there (getting = ficando): the main verb's own form
                mf = main_form(main, w.split("|")[1], all(bare(a) in part_sub for a in old))
                keep = [mf] if mf else (keep or old)
            pt = " · ".join(keep or old)
        new.append([w, pt])
    f["groups"]["conj"] = new
json.dump(fams, open(SRC, "w"), ensure_ascii=False, indent=1)
print("titles with grey meaning", n_sub, "synonyms dropped", n_syn, "verb forms trimmed", n_trim)
