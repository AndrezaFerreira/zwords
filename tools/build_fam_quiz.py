"""Builds data/game/fam_quiz.json for the "Qual forma completa?" game: one question per word of
every family: {word: [sentence_en, sentence_pt, [distractor, ...], hint_pt, family_head]}.
Questions come from tools/fam_quiz_gen.json, written by an agent (reusing the list example when it
fits) and checked by tools/fam_quiz_check.py: only the target fits the gap among the options. Usage: build_fam_quiz.py [REPO] [--todo OUT.json]"""
import json, os, re, sys
SKIP = re.compile(r"^(pimp|prostitut)")  # not suitable for learners, os, re, sys
R = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else "."
F = json.load(open(f"{R}/data/families.json")); ex = json.load(open(f"{R}/data/listen/examples.json"))
gp = f"{R}/tools/fam_quiz_gen.json"
gen = json.load(open(gp)) if os.path.exists(gp) else {}
cp = f"{R}/tools/fam_quiz_cls.json"  # class of the word in its main sentence, for multi-class words
SENT_CLS = json.load(open(cp)) if os.path.exists(cp) else {}
def hint_class(h):
    """The class the hint names for the gap ("vem um verbo"), when it names exactly one."""
    h = h.lower()
    found = {c for c, n in (("v", r"\bverbo"), ("s", r"\bsubstantivo"), ("a", r"\badjetivo"), ("d", r"\badvérbio")) if re.search(n, h)}
    return found.pop() if len(found) == 1 else ""
CLS = {"v": "um verbo", "s": "um substantivo", "a": "um adjetivo", "d": "um advérbio"}
def bare(w): return w.split("|")[0]
def hint(w, g, f):
    if g == "conj" or (g is None and f.get("pos") == "v"):
        if w == bare(f["h"]): return "Aqui cabe o verbo na forma base."
        if w.endswith("ing"): return "Aqui cabe o verbo com -ing."
        if w.endswith("s") and not w.endswith("ss"): return "Aqui cabe o verbo com -s (he, she, it)."
        return "Aqui cabe o verbo no passado ou particípio."
    return "Aqui cabe " + {"subst": "um substantivo", "adj": "um adjetivo", "adv": "um advérbio"}.get(g, CLS.get(f.get("pos"), "esta palavra")) + "."
def sentence(w):
    for k in (w, w + "|past"):
        for e in ex.get(k, []):
            if re.search(r"\b" + re.escape(w) + r"\b", e[1], re.I): return e[1], e[2]
    return None
out, todo = {}, []
for f in F:
    head = bare(f["h"])
    mem = [(head, None, f["pt"])] + [(bare(e[0]), g[0], e[1]) for g in f["g"] for e in g[1]]
    seen = set(); uniq = []
    for w, g, pt in mem:
        if w in seen: continue
        seen.add(w); uniq.append((w, g, pt))
    if len(uniq) < 3: continue
    for w, g, pt in uniq:
        if SKIP.match(w): continue
        if w in out: continue
        if w in gen:
            c0 = SENT_CLS.get(w) or hint_class(gen[w][3])
            out[w] = gen[w][:4] + [head] + ([c0] if c0 else [])
            for c in "vsad":  # extra questions for the word's other classes
                if f"{w}|{c}" in gen: out[f"{w}|{c}"] = gen[f"{w}|{c}"][:4] + [head, c]
            continue
        s = sentence(w)
        todo.append({"word": w, "class": g or f.get("pos"), "pt": pt, "head": head,
                     "example": list(s) if s else None,
                     "family": [[x[0], x[1] or f.get("pos"), x[2]] for x in uniq]})
json.dump(out, open(f"{R}/data/game/fam_quiz.json", "w"), ensure_ascii=False, separators=(",", ":"))
print("questions", len(out), "to write", len(todo))
if "--todo" in sys.argv: json.dump(todo, open(sys.argv[sys.argv.index("--todo") + 1], "w"), ensure_ascii=False)
