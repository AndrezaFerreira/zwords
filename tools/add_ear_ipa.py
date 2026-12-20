"""Adds the IPA as the last item of every word of ear/NNN.json (["the", "o · a · os", start, end, "ðiː"])
and of ear_pt/NNN.json (after the 6 timing items). Run after each rebuild of either: python3 tools/add_ear_ipa.py [REPO_DIR] [EAR_DIR]"""
import sys, json, glob
repo = sys.argv[1] if len(sys.argv) > 1 else "."
ear = sys.argv[2] if len(sys.argv) > 2 else f"{repo}/ear"
ipa, ipa_past = {}, {}
for w, i, *_ in json.load(open(f"{repo}/data/listen/speak.json"))["words"]:
    if i: ipa.setdefault(w, i)
for line in open(f"{repo}/tools/ipa_extra.tsv"):          # list words missing from speak.json
    if line.startswith("#") or not line.strip(): continue
    w, i = line.rstrip("\n").split("\t"); ipa.setdefault(w, i); ipa_past.setdefault(w, i)
past = json.load(open(f"{repo}/data/listen/speak_past.json"))
for r in past["irregular"] + past["regular"]:
    if r[3] and "/" not in r[3]: ipa_past.setdefault(r[2], r[3])
both = {}
for line in open(f"{repo}/tools/heteronyms.tsv"):
    if line.startswith("#") or not line.strip(): continue
    r = line.rstrip("\n").split("\t")
    both[r[0]] = f"{r[2]} · {r[5]}"
split = {}
for line in open(f"{repo}/tools/heteronyms_split.tsv"):
    if line.startswith("#") or not line.strip(): continue
    r = line.rstrip("\n").split("\t")
    split[(r[0], r[1])] = r[3]
PLURAL = {"men": "men", "people": "ˈpiːpl", "women": "ˈwɪmɪn", "children": "ˈtʃɪldrən", "feet": "fiːt", "mice": "maɪs",
          "teeth": "tiːθ", "pence": "pens", "geese": "ɡiːs", "oxen": "ˈɒksn", "lice": "laɪs", "grandchildren": "ˈɡræntʃɪldrən",
          "businesspeople": "ˈbɪznəspiːpl"}
def plural_ipa(w, pt):
    if w in PLURAL: return PLURAL[w]
    base = pt[len("plural de "):].split(" · ")[0].strip()
    b = ipa.get(base, "")
    if w.endswith("men") and base.endswith("man") and b.endswith("mən"): return b   # chairman → chairmen: same sound
    if w.endswith("men") and base.endswith("man") and b.endswith("mæn"): return b[:-3] + "men"
    return ""
missing = 0
for f in sorted(glob.glob(f"{ear}/[0-9]*.json")):
    data = json.load(open(f))
    for x in data["words"]:
        w, pt = x[0], str(x[1])
        is_past = pt.startswith("passado de ")
        kind = "past" if is_past else "word"
        v = (plural_ipa(w, pt) if pt.startswith("plural de ") else "") or split.get((w, kind)) or both.get(w) or (ipa_past.get(w) if is_past else None) or ipa.get(w) or ipa_past.get(w) or ""
        missing += not v
        n = 6 if len(x) >= 6 and isinstance(x[4], int) else 4   # ear_pt rows also carry the PT timings
        del x[n:]
        x.append(v)
    json.dump(data, open(f, "w"), ensure_ascii=False, separators=(",", ":"))
print("missing", missing)
