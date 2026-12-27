"""Keep only the generated families that do not exist yet.

usage: python3 tools/new_families.py GENERATED.json OUT.json

Words are compared by key, not by spelling: a past form is "found|past", a base word is "found".
So a base word spelled like another verb's past (found = fundar) is still new when only
"found|past" (past of find) is in an existing family.
"""
import json, os, sys

repo = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
gen = json.load(open(sys.argv[1]))
have, dropped = set(), set()
for f in json.load(open(os.path.join(repo, "tools", "families_reviewed.json"))):
    if f.get("drop"):
        dropped.add(f["head"].lower()); continue
    have.add(f["head"].lower())
    for items in f.get("groups", {}).values():
        for it in items:
            k = str(it[0]).lower()
            have.add(k if k.endswith("|past") else k.split("|")[0])

def key(k):
    k = str(k).lower()
    return k if k.endswith("|past") else k.split("|")[0]

out = []
for f in gen:
    h = f["head"].lower()
    # An old drop does not block a base word spelled like another verb's past (found = fundar): the drop
    # was decided when both were mixed up. Other drops stay.
    if h in have or (h in dropped and h + "|past" not in have):
        continue
    groups = {g: [it for it in items if key(it[0]) not in have] for g, items in f["groups"].items()}
    if sum(len(v) for v in groups.values()) < 1:   # a family needs the head + at least 1 word
        continue
    f = dict(f, groups=groups)
    out.append(f)
json.dump(out, open(sys.argv[2], "w"), ensure_ascii=False, indent=0)
print("generated", len(gen), "new", len(out))
