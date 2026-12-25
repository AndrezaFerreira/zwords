"""Puts every verb inflection that exists in the Verbo group of each family, always in the same order:
    -s (3rd person)  ·  -ing  ·  past  ·  past participle
Past and participle forms already reviewed are kept as they are (British and American together);
only forms that really exist are added: -s and -ing for every verb, and the past/participle of the
few verbs whose form is the same as the base (cut, hurt, run, come...).
Portuguese of the new forms: 3rd person and gerund of the verb's own Portuguese.
Usage: verb_inflections.py [REPO] [--dry]"""
import json, os, re, sys
from lemminflect import getInflection

repo = next((a for a in sys.argv[1:] if not a.startswith("--") and not a.endswith(".py")), ".")
DRY = "--dry" in sys.argv
SRC = os.path.join(repo, "tools", "families_reviewed.json")

MODALS = {"can", "could", "may", "might", "must", "shall", "should", "will", "would", "ought"}
# Verbs whose past / participle is the base form itself (lemminflect knows them; listed so they are added).
SAME_FORM = {
    "cut": [("cut|past", "cortou · cortado")], "hurt": [("hurt|past", "machucou · machucado")],
    "spread": [("spread|past", "espalhou · espalhado")], "shut": [("shut|past", "fechou · fechado")],
    "quit": [("quit|past", "largou · largado")], "burst": [("burst|past", "estourou · estourado")],
    "run": [("run|pp", "corrido")], "come": [("come|pp", "vindo")],
    # regular verbs whose past was missing from the review (it exists, so it goes in)
    "tire": [("tired|past", "cansou · cansado")], "excite": [("excited|past", "empolgou · empolgado")],
    "cohere": [("cohered|past", "foi coerente")], "introspect": [("introspected|past", "introspectou")],
    "fluoresce": [("fluoresced|past", "fluoresceu")], "mottle": [("mottled|past", "manchou · manchado")],
    "bewilder": [("bewildered|past", "deixou perplexo")], "deprave": [("depraved|past", "depravou · depravado")],
    "drowse": [("drowsed|past", "cochilou")], "bereave": [("bereaved|past", "enlutou · enlutado")],
    "housebreak": [("housebroke|past", "arrombou casa"), ("housebroken|past", "arrombado · adestrado")],
}
SPECIAL = {  # whole Verbo group, in order
    "be": [("am", "sou · estou"), ("is", "é · está"), ("are", "são · estão"), ("being|ing", None),
           ("was|past", None), ("were|past", None), ("been|past", None)],
}

# ---------- Portuguese conjugation (3rd person singular, present; gerund) ----------
IRR3 = {
    "ser": "é", "estar": "está", "ter": "tem", "ir": "vai", "vir": "vem", "ver": "vê", "dar": "dá",
    "fazer": "faz", "dizer": "diz", "trazer": "traz", "pôr": "põe", "poder": "pode", "querer": "quer",
    "saber": "sabe", "haver": "há", "ler": "lê", "crer": "crê", "rir": "ri", "sorrir": "sorri",
    "ouvir": "ouve", "pedir": "pede", "medir": "mede", "impedir": "impede", "despedir": "despede",
    "subir": "sobe", "sumir": "some", "fugir": "foge", "cuspir": "cospe", "acudir": "acode",
    "sacudir": "sacode", "consumir": "consome", "cobrir": "cobre", "descobrir": "descobre",
    "encobrir": "encobre", "recobrir": "recobre", "dormir": "dorme", "tossir": "tosse", "engolir": "engole",
    "construir": "constrói", "destruir": "destrói", "reconstruir": "reconstrói", "doer": "dói",
    "roer": "rói", "moer": "mói", "corroer": "corrói", "prever": "prevê", "rever": "revê", "prover": "provê",
    "requerer": "requer", "polir": "pule", "agredir": "agride", "progredir": "progride",
    "transgredir": "transgride", "odiar": "odeia", "ansiar": "anseia", "mediar": "medeia",
    "remediar": "remedeia", "incendiar": "incendeia", "intermediar": "intermedeia", "valer": "vale",
    "caber": "cabe", "perder": "perde", "entreter": "entretém", "manter": "mantém", "obter": "obtém",
    "conter": "contém", "deter": "detém", "reter": "retém", "abster": "abstém", "suster": "sustém",
    "ater": "atém", "intervir": "intervém", "convir": "convém", "provir": "provém", "advir": "advém",
    "desfazer": "desfaz", "refazer": "refaz", "satisfazer": "satisfaz", "contradizer": "contradiz",
    "predizer": "prediz", "bendizer": "bendiz", "maldizer": "maldiz", "rever-se": "revê-se",
}
IRRG = {"pôr": "pondo", "ir": "indo", "vir": "vindo", "ter": "tendo", "ver": "vendo", "ser": "sendo"}

def third(inf):
    if inf in IRR3:
        return IRR3[inf]
    if re.search(r"p[oô]r$", inf):
        return inf[:-3] + "põe"
    if re.search(r"(duzir|zir)$", inf):
        return inf[:-2]                      # produzir -> produz
    if inf.endswith("air"):
        return inf[:-1]                      # cair -> cai
    if inf.endswith("uir") and not re.search(r"[gq]uir$", inf):
        return inf[:-1]                      # incluir -> inclui (seguir -> segue)
    if inf.endswith("ear"):
        return inf[:-2] + "ia"               # passear -> passeia
    if inf.endswith("ar"):
        return inf[:-1]
    if inf.endswith("er") or inf.endswith("ir"):
        return inf[:-2] + "e"
    return None

def gerund(inf):
    if inf in IRRG:
        return IRRG[inf]
    if re.search(r"p[oô]r$", inf):
        return inf[:-3] + "pondo"
    for a, b in (("ar", "ando"), ("er", "endo"), ("ir", "indo")):
        if inf.endswith(a):
            return inf[:-2] + b
    return None

PAST_IRR = {"fez": "fazer", "foi": "ir", "teve": "ter", "deu": "dar", "disse": "dizer", "trouxe": "trazer",
            "pôs": "pôr", "veio": "vir", "viu": "ver", "quis": "querer", "soube": "saber", "pôde": "poder",
            "houve": "haver", "coube": "caber", "leu": "ler", "creu": "crer", "esteve": "estar"}

PRET_IRR = {"fazer": "fez", "ter": "teve", "pôr": "pôs", "ver": "viu", "vir": "veio", "dar": "deu", "dizer": "disse",
            "trazer": "trouxe", "querer": "quis", "saber": "soube", "poder": "pôde", "ser": "foi", "ir": "foi",
            "estar": "esteve", "haver": "houve", "caber": "coube", "manter": "manteve", "obter": "obteve",
            "conter": "conteve", "deter": "deteve", "reter": "reteve", "desfazer": "desfez", "refazer": "refez",
            "satisfazer": "satisfez", "intervir": "interveio"}
PART_IRR = {"fazer": "feito", "dizer": "dito", "pôr": "posto", "ver": "visto", "vir": "vindo", "abrir": "aberto",
            "cobrir": "coberto", "escrever": "escrito", "ganhar": "ganho", "gastar": "gasto", "pagar": "pago",
            "desfazer": "desfeito", "refazer": "refeito", "satisfazer": "satisfeito", "descobrir": "descoberto"}

def preterite(inf):
    if inf in PRET_IRR:
        return PRET_IRR[inf]
    if re.search(r"p[oô]r$", inf):
        return inf[:-3] + "pôs"
    for a, b in (("ar", "ou"), ("er", "eu"), ("ir", "iu")):
        if inf.endswith(a):
            return inf[:-2] + b
    return None

def participle(inf):
    if inf in PART_IRR:
        return PART_IRR[inf]
    if re.search(r"p[oô]r$", inf):
        return inf[:-3] + "posto"
    for a, b in (("ar", "ado"), ("er", "ido"), ("ir", "ido")):
        if inf.endswith(a):
            return inf[:-2] + b
    return None

def inf_from_past(w):
    if w in PAST_IRR:
        return PAST_IRR[w]
    if w.endswith("ôs"):
        return w[:-2] + "or"
    for a, b in (("ou", "ar"), ("eu", "er"), ("iu", "ir"), ("ez", "azer"), ("ecido", "ecer"), ("ado", "ar")):
        if w.endswith(a):
            return w[:-len(a)] + b
    return None

GER_IRR = {"indo": "ir", "vindo": "vir", "sendo": "ser", "tendo": "ter", "pondo": "pôr", "vendo": "ver"}

def inf_from_gerund(w):
    if w in GER_IRR:
        return GER_IRR[w]
    if w.endswith("pondo"):
        return w[:-5] + "por"
    for a, b in (("ando", "ar"), ("endo", "er"), ("indo", "ir")):
        if w.endswith(a):
            return w[:-4] + b
    return None

VERB_END = re.compile(r"(ar|er|ir|or|ôr)$")

def conj_phrase(alt, to_inf, make):
    """alt like 'gostar de', 'lembrar-se (de algo)', 'deixou cair' -> conjugated with make(); None if not a verb."""
    body, ctx = re.sub(r"\s*\(.*?\)", "", alt).strip(), ""   # contexts stay on the head and the past
    words = body.split(" ")
    if not words or not words[0]:
        return None
    first = words[0]
    clitic = ""
    if "-" in first:
        first, clitic = first.split("-", 1)
        clitic = "-" + clitic
    inf = to_inf(first)
    if not inf or not VERB_END.search(inf):
        return None
    out = make(inf)
    if not out:
        return None
    rest = words[1:]
    # "ir e voltar" -> "vai e volta"
    if len(rest) >= 2 and rest[0] == "e":
        inf2 = to_inf(rest[1])
        if inf2 and VERB_END.search(inf2) and make(inf2):
            rest = ["e", make(inf2)] + rest[2:]
    return " ".join([out + clitic] + rest) + ctx

def ident(w):
    return w if VERB_END.search(w) else None

def forms_pt(alts, to_inf, make):
    res = []
    for a in alts:
        c = conj_phrase(a, to_inf, make)
        if c and c not in res:
            res.append(c)
    return " · ".join(res[:2]) if res else None

# ---------- per family ----------
def alts(pt):
    return [a.strip() for a in pt.split(" · ") if a.strip()]

def build(f, log):
    g = f["groups"]
    conj = g.get("conj", [])
    head = f["head"]
    others = {w.split("|")[0] for k in g if k != "conj" for w, _ in g[k]}
    if head in SPECIAL:
        old = {w: pt for w, pt in conj}
        return [[w, pt if pt else old[w]] for w, pt in SPECIAL[head]]
    # the verb: the head, or the derived verb listed in the group (heighten, internalise...)
    base_entry = next(([w, pt] for w, pt in conj if "|" not in w), None)
    lemma = head if (f["pos"] == "v" or not base_entry) else base_entry[0]
    if lemma in MODALS:
        return conj
    if not conj and f["pos"] != "v":
        return conj
    ing = next((pt for w, pt in conj if w.endswith("|ing")), None)
    past = [pt for w, pt in conj if w.endswith("|past")]
    # Portuguese infinitives of the verb
    sources = []
    if f["pos"] == "v" and lemma == head:
        sources.append((alts(f["pt"]), ident))
    if base_entry:
        sources.append((alts(base_entry[1]), ident))
    sources.append(([a for p in past for a in alts(p)], inf_from_past))
    if ing:
        sources.append((alts(ing), inf_from_gerund))
    s_pt = g_pt = None
    src_alts, src_inf = sources[0]
    for src, to_inf in sources:
        if not forms_pt(src_alts, src_inf, third) and forms_pt(src, to_inf, third):
            src_alts, src_inf = src, to_inf
        s_pt = s_pt or forms_pt(src, to_inf, third)
        g_pt = g_pt or forms_pt(src, to_inf, gerund)
    g_pt = ing or g_pt
    if not s_pt or not g_pt:
        log.append((head, lemma, f["pt"], ing, past))
        return conj
    if not base_entry and f["pos"] != "v":
        # title in another class (time = tempo): the verb itself opens the group (time = cronometrar)
        inf = forms_pt(src_alts, src_inf, lambda i: i)
        if inf:
            base_entry = [head, inf]
    vbz = getInflection(lemma, "VBZ")[0]
    vbg_opts = getInflection(lemma, "VBG")
    vbg = next((o for o in vbg_opts if "ll" in o), vbg_opts[0])   # British: travelling
    have = {w.split("|")[0]: [w, pt] for w, pt in conj}
    out = []
    if base_entry:
        out.append(base_entry)            # the verb itself first when the title is another class (book = reservar)
    if vbz != lemma:
        out.append(have.get(vbz) or [vbz + "|s", s_pt])
    ing_entry = next(([w, pt] for w, pt in conj if w.endswith("|ing")), None)
    if ing_entry:
        out.append(ing_entry)
    else:
        out.append([vbg + "|ing", g_pt])
    vbd = set(getInflection(lemma, "VBD"))
    pasts = [[w, pt] for w, pt in conj if w.endswith("|past") or w.endswith("|pp")]
    pasts.sort(key=lambda e: 0 if e[0].split("|")[0] in vbd else 1)
    if not pasts and lemma in SAME_FORM:
        pasts = [list(e) for e in SAME_FORM[lemma]]
    elif not pasts:
        # regular verb with no past listed (its meaning came from the title): the -ed form, past and participle
        vbd_l, vbn_l = getInflection(lemma, "VBD"), getInflection(lemma, "VBN")
        if len(vbd_l) == 1 and vbd_l == vbn_l and vbd_l[0].endswith("ed"):
            p1 = forms_pt(src_alts, src_inf, preterite)
            p2 = forms_pt(src_alts[:1], src_inf, participle)
            if p1 and p2:
                pasts = [[vbd_l[0] + "|past", p1 + " · " + p2]]
    elif lemma in ("run", "come"):
        have = {e[0] for e in pasts}
        pasts += [list(e) for e in SAME_FORM[lemma] if e[0] not in have]
    out += pasts
    # anything else that was there (should be nothing) keeps its place at the end
    seen = {e[0] for e in out}
    out += [[w, pt] for w, pt in conj if w not in seen]
    return out

if __name__ == "__main__":
    fams = json.load(open(SRC))
    log, changed, samples = [], 0, []
    for f in fams:
        if f.get("drop"):
            continue
        new = build(f, log)
        if new != f["groups"].get("conj", []):
            changed += 1
            if len(samples) < 400:
                samples.append((f["head"], f["groups"].get("conj", []), new))
            f["groups"]["conj"] = new
    print("families changed", changed, "unresolved", len(log), [l[0] for l in log])
    if DRY:
        json.dump({"samples": samples, "unresolved": log}, open(os.environ.get("OUT", "/dev/stdout"), "w"), ensure_ascii=False, indent=0)
    else:
        json.dump(fams, open(SRC, "w"), ensure_ascii=False, indent=1)
