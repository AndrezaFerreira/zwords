"""Checks agent-written questions for the families game and merges the good ones into
tools/fam_quiz_gen.json ({word: [en, pt, options, hint]}).
usage: fam_quiz_check.py WORKFLOW_OUTPUT [RETRY_OUT.json]
Each result entry: {"chunk": path, "items": [...]}. Words that fail go to RETRY_OUT as a new chunk."""
import json, os, re, sys
raw = json.load(open(sys.argv[1])); res = raw.get("result", raw) if isinstance(raw, dict) else raw
gp = "tools/fam_quiz_gen.json"; gen = json.load(open(gp)) if os.path.exists(gp) else {}
def stems(pt):
    out = []
    for part in pt.split(" · "):
        w = re.sub(r"\s*\([^)]*\)", "", part).strip().lower()
        if re.match(r"(passado|plural) de ", w) or not w: continue
        w = w.split(" ")[0]; out.append(w[:max(3, len(w) - 3)])
    return out
added = 0; retry = []; issues = []
for r in res:
    chunk = json.load(open(r["chunk"])); got = {it.get("word"): it for it in r.get("items", [])}
    for fam in chunk:
        names = {x[0].lower() for x in fam["family"]}
        bad_words = []
        for w in fam["words"]:
            it = got.get(w["word"]); why = None
            if not it: why = "missing"
            else:
                en, pt, opts = it.get("en", ""), it.get("pt", ""), it.get("options") or []
                if not re.search(r"(?<![\w'-])" + re.escape(w["word"]) + r"(?![\w'-])", en, re.I): why = "word not in sentence"
                elif not (2 <= len(opts) <= 3) or len({o.lower() for o in opts}) != len(opts): why = "options count"
                elif any(o.lower() not in names or o.lower() == w["word"].lower() for o in opts): why = "option not in family"
                elif re.search(r"\breais\b", pt, re.I): why = "reais"
                elif w["class"] in ("s", "a", "d", "subst", "adj", "adv") and stems(w["pt"]) and not any(s in pt.lower() for s in stems(w["pt"])): why = "pt word missing"
                elif not it.get("hint") or len(it["hint"]) > 90: why = "hint"
            if why: issues.append((w["word"], why)); bad_words.append(w)
            elif w["word"] not in gen:
                gen[w["word"]] = [it["en"], it["pt"], it["options"], it["hint"]]; added += 1
        if bad_words: retry.append({**fam, "words": bad_words})
json.dump(gen, open(gp, "w"), ensure_ascii=False, indent=0)
print("added", added, "total", len(gen), "failed", len(issues))
from collections import Counter; print(Counter(w for _, w in issues))
if len(sys.argv) > 2 and retry: json.dump(retry, open(sys.argv[2], "w"), ensure_ascii=False)
