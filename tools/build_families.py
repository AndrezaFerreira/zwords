"""Builds data/families.json for families.html.

Source: tools/families_reviewed.json (families checked by the two reviewers, in frequency order);
until the first round is reviewed, tools/families.json (the 23 test families).
Audio for each word:
  [part, row]      -> cut from the word-list audio (ear/NNN.m4a), like the game does;
  "het:word_N"     -> data/game/het/word_N.m4a (words with two pronunciations: the one of this meaning);
  "word"           -> media/families/word.mp3 (words not in the word list, -s and -ing forms);
  "word_v"         -> media/families/word_v.mp3: -s form of a two-pronunciation verb, recorded from
                      its phonemes (media/families/phonemes.tsv) so it has the verb's sound.
Also writes media/families/needed.txt: the clips still to record (gen_families.py).
Usage: build_families.py [REPO]"""
import json, glob, os, sys, re
repo = sys.argv[1] if len(sys.argv) > 1 else "."
GROUPS = ["conj", "subst", "adj", "adv", "pref"]

rows = {}
idx = json.load(open(os.path.join(repo, "ear", "index.json")))
for f in sorted(glob.glob(os.path.join(repo, "ear", "[0-9]*.json"))):
    part = int(os.path.basename(f)[:3])
    for i, r in enumerate(json.load(open(f))["words"]):
        key = r[0] + ("|past" if str(r[1]).startswith("passado de") else "")
        rows.setdefault(key, [part, i])

het = {}
for line in open(os.path.join(repo, "tools", "heteronyms.tsv")):
    if line.startswith("#") or not line.strip():
        continue
    c = line.rstrip("\n").split("\t")
    if len(c) >= 7:
        het[c[0]] = (c[3], c[6], c[1], c[4])

def het_variant(base, pt):
    """1 or 2: which pronunciation of a two-pronunciation word this Portuguese meaning is."""
    words = set(re.findall(r"\w+", pt.lower()))
    return 2 if words & set(re.findall(r"\w+", het[base][1].lower())) and not words & set(re.findall(r"\w+", het[base][0].lower())) else 1

def verb_variant(base, pt):
    """Which pronunciation is the verb's: the one whose meaning is a Portuguese verb (estimar, not estimativa)."""
    isv = [any(re.search(r"^\S*?(ar|er|ir|p[oô]r)(-se)?$", x.strip().split(" ")[0]) for x in het[base][i].split(",")) for i in (0, 1)]
    if isv[0] != isv[1]:
        return 1 if isv[0] else 2
    return het_variant(base, pt)

def s_phonemes(ph):
    """Kokoro phonemes of the -s form: +ᵻz after a hissing sound, +s after a voiceless one, else +z."""
    if re.search(r"(s|z|ʃ|ʒ|tʃ|dʒ)$", ph):
        return ph + "ᵻz"
    if re.search(r"(p|t|k|f|θ)$", ph):
        return ph + "s"
    return ph + "z"

phonemes = {}   # clip name -> Kokoro phonemes (verb forms of two-pronunciation verbs: records, lives...)

def audio(key, pt, needed):
    base = key.split("|")[0]
    if "|" not in key and base in het:
        n = het_variant(base, pt)
        if os.path.exists(os.path.join(repo, "data", "game", "het", f"{base}_{n}.m4a")):
            return f"het:{base}_{n}"
    if "|" not in key and key not in rows:  # e.g. "shaven" moved to adjectives: same sound as "shaven|past"
        for tag in ("past", "s", "ing"):
            if f"{key}|{tag}" in rows: return rows[f"{key}|{tag}"]
    if key.endswith("|ing") or key not in rows:
        needed.add(base)
        return base
    return rows[key]

src = os.path.join(repo, "tools", "families_reviewed.json")
if os.path.exists(src):
    fams = [f for f in json.load(open(src)) if not f.get("drop")]
else:
    fams = []
    for f in json.load(open(os.path.join(repo, "tools", "families.json")))["families"]:
        fams.append({"head": f["head"], "pt": f["pt"], "pos": f["pos"], "groups": f["groups"]})

needed, out = set(), []
for f in fams:
    groups = []
    verb = f["head"] if f["pos"] == "v" else next((w for w, _ in f["groups"].get("conj", []) if "|" not in w), f["head"])
    verb_pt = f["pt"] if verb == f["head"] else dict(f["groups"]["conj"]).get(verb, f["pt"])
    for g in GROUPS:
        ws = []
        for w, pt in f["groups"].get(g, []):
            if w.endswith("|s") and verb in het:
                # -s form of a two-pronunciation verb: the verb's own sound (records = reCORDS, lives = /lɪvz/)
                name = w.split("|")[0] + "_v"
                phonemes[name] = s_phonemes(het[verb][2 if verb_variant(verb, verb_pt) == 1 else 3])
                needed.add(name)
                ws.append([w.split("|")[0], pt, name])
            else:
                ws.append([w.split("|")[0], pt, audio(w, pt, needed)])
        if ws:
            groups.append([g, ws])
    fam = {"h": f["head"], "pt": f["pt"], "pos": f["pos"] if f["pos"] in "vsad" else "s",
           "a": audio(f["head"], f["pt"], needed), "g": groups}
    if f.get("sub"):
        fam["s"] = f["sub"]           # another meaning of the title, in grey under it (Portuguese side)
    out.append(fam)

# Context of each meaning follows the word list (reviewed words only): "ser" -> "ser (permanente)".
import re as _re
_ipa = _re.compile("[ˈːəɪʊʌæɒɜθðŋʃʒɔɑ]")
_bare = lambda t: _re.sub(r"\s*\([^)]*\)", "", t).strip()
try:
    _upto = int(open(os.path.join(repo, "tools", "reviewed_upto.txt")).read().strip())
except Exception:
    _upto = 0
_lab = {}
_n = 0
for _f in sorted(glob.glob(os.path.join(repo, "ear", "[0-9]*.json"))):
    for _r in json.load(open(_f))["words"]:
        _n += 1
        if _n > _upto:
            break
        _lab.setdefault(_r[0], _r[1])
def _senses(t):
    t = _re.sub(r"^(passado|plural) de [^·]*· ?", "", t)
    d = {}
    for v in t.split(" · "):
        m = _re.search(r"\(([^)]*)\)", v)
        d.setdefault(_bare(v), "" if (not m or _ipa.search(m.group(1))) else m.group(0))
    return d
def _align(word, pt):
    if word not in _lab or not pt:
        return pt
    S = _senses(_lab[word])
    parts = []
    for v in pt.split(" · "):
        b = _bare(v)
        parts.append(f"{b} {S[b]}" if b in S and S[b] else (b if b in S else v))
    return " · ".join(parts)
# Verb forms in the Verbo group take the context of the head verb's meaning they come from
# ("faz" <- "fazer (criar, preparar)", "está" <- "estar (temporário)").
_IRR = {
    "ser": "sou é são somos era eram foi foram sido sendo fui seja".split(),
    "estar": "estou está estão estamos estava estavam esteve estiveram estado estando".split(),
    "ir": "vou vai vão vamos ia iam foi foram ido indo".split(),
    "ter": "tenho tem têm temos tinha tinham teve tiveram tido tendo".split(),
    "fazer": "faço faz fazem fez fizeram feito fazendo".split(),
    "dizer": "digo diz dizem disse disseram dito dizendo".split(),
    "ver": "vejo vê veem viu viram visto vendo".split(),
    "vir": "venho vem vêm veio vieram vindo".split(),
    "poder": "posso pode podem pôde puderam podido podendo".split(),
    "saber": "sei sabe sabem soube souberam sabido sabendo".split(),
    "pôr": "ponho põe põem pôs puseram posto pondo".split(),
    "dar": "dou dá dão deu deram dado dando".split(),
    "trazer": "trago traz trazem trouxe trouxeram trazido trazendo".split(),
    "querer": "quero quer querem quis quiseram querido querendo".split(),
}
def _verb_ctx(part, head_senses):
    first = part.split(" ")[0].replace("-se", "")
    best, blen = None, 0
    for inf, ctx in head_senses.items():
        if not ctx:
            continue
        v = inf.split(" ")[0].replace("-se", "")
        if first in _IRR.get(v, []):
            return ctx
        m = _re.match(r"^(.*?)(ar|er|ir|or)$", v)
        if m and len(m.group(1)) >= 2 and first.startswith(m.group(1)) and len(m.group(1)) > blen and v not in _IRR:
            best, blen = ctx, len(m.group(1))
    return best
def _align_conj(word, pt, head):
    pt = _align(word, pt)
    hs = _senses(_lab[head]) if head in _lab else {}
    out_parts = []
    for v in pt.split(" · "):
        if "(" in v or not hs:
            out_parts.append(v); continue
        c = _verb_ctx(_bare(v), hs)
        out_parts.append(f"{_bare(v)} {c}" if c else v)
    return " · ".join(out_parts)
# A member word whose own class in the list differs from its group (trying = difícil is an adjective,
# but sits only in Verbo as tentando) also shows in the group of its class, with its main meaning,
# so the card's colour always has a matching group below it. Reviewed words only (the list wins).
try:
    _pos = json.load(open(os.path.join(repo, "data", "game", "pos.json")))
except Exception:
    _pos = {}
_PG = {"s": "subst", "a": "adj", "d": "adv"}
# The class table is wrong for a few words: right group here, or None to leave the word where it is.
_FIXG = {"rolling": "adj", "hanging": "adj", "exhausting": "adj", "excited": "adj", "stray": "adj", "numb": "adj",
         "blessed": None, "smack": None, "mainline": None, "shilling": None, "pants": None}
_added = 0
for fam in out:
    have = {(g, str(w[0]).lower()) for g, ws in fam["g"] for w in ws}
    words = {str(w[0]) for g, ws in fam["g"] if g == "conj" for w in ws}   # verb forms only (trying, pleased, left)
    for w in sorted(words):
        lw = w.lower()
        g = _FIXG.get(lw, _PG.get(_pos.get(lw)))
        lab = _lab.get(w) or _lab.get(lw)
        if not g or not lab or lab.startswith("passado de ") or (g, lw) in have:
            continue
        if lw == fam["h"].lower() and {"s": "subst", "a": "adj", "d": "adv"}.get(fam["pos"]) == g:
            continue   # the title word in its own class: the card adds it
        main = lab.split(" · ")[0].strip()
        grp = next((x for x in fam["g"] if x[0] == g), None)
        if grp is None:
            grp = [g, []]
            at = next((i for i, x in enumerate(fam["g"]) if GROUPS.index(x[0]) > GROUPS.index(g)), len(fam["g"]))
            fam["g"].insert(at, grp)
        grp[1].append([w, main, audio(w, main, needed)])
        have.add((g, lw)); _added += 1
print("members added to the group of their own class", _added)
_aligned = 0
for fam in out:
    new = _align(fam["h"], fam["pt"]); _aligned += new != fam["pt"]; fam["pt"] = new
    for g in fam["g"]:
        for w in g[1]:
            new = _align_conj(w[0], w[1], fam["h"]) if g[0] == "conj" else _align(w[0], w[1])
            _aligned += new != w[1]; w[1] = new
print("context aligned with the list", _aligned)
json.dump(out, open(os.path.join(repo, "data", "families.json"), "w"), ensure_ascii=False, separators=(",", ":"))
# word -> its family head, for the family button on the Ouvir word card
# A word that is in a family only as a past form (found = past of find) is keyed "word|past",
# so the card of a same-spelled base word (found = fundar) does not open the wrong family.
_past_in = set()
for _f in json.load(open(os.path.join(repo, "tools", "families_reviewed.json"))):
    for _items in _f.get("groups", {}).values():
        for _it in _items:
            if str(_it[0]).endswith("|past"): _past_in.add((_f["head"], str(_it[0])[:-5].lower()))
fidx = {}
for f in out:
    fidx.setdefault(f["h"].lower(), f["h"])
for f in out:
    for _, ws in f["g"]:
        for w in ws:
            k = str(w[0]).lower()
            fidx.setdefault(k + "|past" if (f["h"], k) in _past_in else k, f["h"])
json.dump(fidx, open(os.path.join(repo, "data", "family_index.json"), "w"), ensure_ascii=False, separators=(",", ":"))
os.makedirs(os.path.join(repo, "media", "families"), exist_ok=True)
open(os.path.join(repo, "media", "families", "needed.txt"), "w").write("\n".join(sorted(needed)) + "\n")
open(os.path.join(repo, "media", "families", "phonemes.tsv"), "w").write("".join(f"{k}\t{v}\n" for k, v in sorted(phonemes.items())))
missing = [w for w in needed if not os.path.exists(os.path.join(repo, "media", "families", w + ".mp3"))]
print("families", len(out), "words", len(out) + sum(len(g[1]) for f in out for g in f["g"]), "clips needed", len(needed), "missing", len(missing))
# Same spelling is not the same word: warn about base words left without their own family.
import subprocess
subprocess.run([sys.executable, os.path.join(repo, "tools", "family_affixes.py"), repo])
subprocess.run([sys.executable, os.path.join(repo, "tools", "check_families.py")])
