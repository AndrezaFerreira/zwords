"""Put the reviewed meanings first in the Listen dictionary (balloon, saved words).

Usage: python3 tools/sync_dict.py REPO LAST   (words 1..LAST of the list are reviewed)
The screen line of each reviewed word becomes the start of its translations,
in the same order and with the same context; the other meanings stay after it.
"""
import json, re, sys, glob, os
root, last = sys.argv[1], int(sys.argv[2])
rows = []
for f in sorted(glob.glob(f"{root}/ear/[0-9]*.json")):
    rows += json.load(open(f))["words"]
    if len(rows) >= last: break
bare = lambda s: re.sub(r"\s*\([^)]*\)", "", s).strip().lower()
def shard(k):
    l = re.sub("[^a-z]", "", k)[:2]
    return l if len(l) == 2 else (l + "_" if l else "__")
cache, changed, done = {}, set(), set()
for r in rows[:last]:
    if r[1].startswith(("passado", "plural", "particípio")): continue
    k = r[0].lower()
    if k in done: continue
    done.add(k)
    name = shard(k); p = f"{root}/data/listen/{name}.json"
    if name not in cache: cache[name] = json.load(open(p)) if os.path.exists(p) else {}
    d = cache[name]
    e = d.get(k) or [k, [], [], 1]
    old = e[2]
    items = [t.strip() for t in r[1].split(" · ") if t.strip()]
    new = []
    for t in items:
        m = next((o for o in old if bare(o[0]) == bare(t)), None)
        new.append([t, m[1] if m else ""])
    rest = [o for o in old if bare(o[0]) not in {bare(t) for t in items}]
    if new + rest != old or k not in d:
        e[2] = new + rest; d[k] = e; changed.add(name)
for name in changed:
    json.dump(cache[name], open(f"{root}/data/listen/{name}.json", "w"), ensure_ascii=False, separators=(",", ":"))
print("shards changed", len(changed))
