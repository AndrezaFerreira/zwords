"""Checks agent-written extra questions for family words with more than one class and merges
the good ones: "word|class" entries into tools/fam_quiz_gen.json, and the class of the word in its
main sentence into tools/fam_quiz_cls.json. Usage: fam_quiz_multi.py WORKFLOW_OUTPUT CHUNK_DIR"""
import glob, json, os, re, sys
def stems(pt):
    out = []
    for part in pt.split(" · "):
        w = re.sub(r"\s*\([^)]*\)", "", part).strip().lower()
        if re.match(r"(passado|plural) de ", w) or not w: continue
        w = w.split(" ")[0]; out.append(w[:max(3, len(w) - 3)])
    return out
out, cdir = sys.argv[1], sys.argv[2]
raw = json.load(open(out)); res = raw.get("result", raw) if isinstance(raw, dict) else raw
info = {}
for f in glob.glob(f"{cdir}/[mx]*.json") + glob.glob(f"{cdir}/redo*.json"):
    for fam in json.load(open(f)):
        members = {x[0].lower() for x in fam["family"]}
        for w in fam["words"]:
            if "classes" not in w:  # "more" chunks: any class may be added, the agent gives the Portuguese word
                w = dict(w, classes={c: None for c in "vsad"})
            info[w["word"]] = (w, members)
gp, cp = "tools/fam_quiz_gen.json", "tools/fam_quiz_cls.json"
gen = json.load(open(gp)); cls = json.load(open(cp)) if os.path.exists(cp) else {}
ok = bad = 0; why = {}
for chunk in res:
    for it in chunk.get("items", []):
        w = it.get("word")
        if w not in info: continue
        word, members = info[w]
        if it.get("existing_class") in "vsad" and it.get("existing_class") and w not in cls: cls[w] = it["existing_class"]
        for q in it.get("extra", []):
            if q.get("impossible"): why["impossible"] = why.get("impossible", 0) + 1; continue
            c, en, pt, opts, hint = q.get("class"), q.get("en", ""), q.get("pt", ""), q.get("options", []), q.get("hint", "")
            en = re.sub(r"_{2,}", w, en, count=1)
            r = None
            if c not in word["classes"] or c == cls.get(w): r = "class"
            elif not re.search(r"(?<![\w'-])" + re.escape(w) + r"(?![\w'-])", en, re.I): r = "word not in sentence"
            elif not 2 <= len(set(opts)) <= 3 or any(o.lower() not in members or o.lower() == w.lower() for o in opts): r = "options"
            elif "reais" in pt.lower() or "real " in pt.lower(): r = "reais"
            elif len(hint) > 90: r = "hint"
            elif any(c != k and re.search(n, hint.lower()) for k, n in (("v", r"\bverbo"), ("s", r"\bsubstantivo"), ("a", r"\badjetivo"), ("d", r"\badvérbio"))): r = "hint names another class"
            elif q.get("pt_word") and q["pt_word"].lower() not in pt.lower(): r = "pt word missing"
            elif c in "sad" and stems(word["classes"][c] or "") and not any(s in pt.lower() for s in stems(word["classes"][c])): r = "pt word missing"
            if r: bad += 1; why[r] = why.get(r, 0) + 1; continue
            gen[f"{w}|{c}"] = [en, pt, list(dict.fromkeys(opts)), hint]; ok += 1
json.dump(gen, open(gp, "w"), ensure_ascii=False, indent=0)
json.dump(cls, open(cp, "w"), ensure_ascii=False, indent=0)
print("added", ok, "failed", bad, why, "classes", len(cls))
