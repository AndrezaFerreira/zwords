"""Part of speech for each pair in the game (first meaning of every word, plus the
other meanings in data/game/senses.json). Writes data/game/pos.json:
{en: code} for the first meaning and {"en|pt": code} for other meanings.
Codes: v verbo, s substantivo, a adjetivo, d advérbio, o outras (pronome, artigo...)."""
import glob, json, re, sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else "."
MAP = {"verb": "v", "modal verb": "v", "phrasal verb": "v", "noun": "s", "proper noun": "s", "n.": "s",
       "adjective": "a", "adverb": "d"}
NOT_VERB = set("""ar bar par lar mar mulher prazer poder dever olhar andar jantar almoçar colher lugar
açúcar altar azar celular colar escolar familiar militar particular popular regular similar singular
solar titular vulgar exemplar polar lunar circular nuclear muscular espetacular hospitalar
salutar milhar pilar radar sonhar talher amor calor cor dor flor favor humor interior exterior
maior melhor menor pior senhor valor motor doutor ator autor setor fator professor diretor leitor
sabor terror horror tumor vapor clamor rancor rumor tutor cantor pastor reitor
""".split())

def strip(t):
    return re.sub(r"\s*\([^)]*\)", "", t).strip().lower()

FUNC = set("""o a os as um uma uns umas de do da em no na para por pelo pela com sem sobre entre sob até desde
que se e ou mas porém nem pois porque como quando enquanto embora caso
eu você vocês ele ela nós eles elas me mim te ti lhe nos isso isto esse essa este esta aquele aquela aquilo
meu minha meus seu sua seus dele dela deles delas nosso nossa teu tua cujo qual quais quem o que
algum alguma alguns nenhum nenhuma todo toda todos todas cada outro outra outros ambos tal tanto
muitos muitas poucos vários qualquer ninguém alguém algo nada tudo
zero dois duas três quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis
dezessete dezoito dezenove vinte trinta quarenta cinquenta sessenta setenta oitenta noventa cem mil milhão bilhão
oi olá tchau obrigado sim não""".split())
ADV = set("""ainda já sempre nunca aqui lá ali aí agora então também muito bem mal depois antes hoje amanhã ontem
só apenas mesmo demais longe perto assim fora dentro quase logo tarde cedo talvez sim realmente juntos
devagar depressa rápido acima abaixo atrás frente adiante embaixo enfim aliás inclusive bastante
tão mais menos meio cerca sozinho""".split())
AUX = set("vai iria ia deveria poderia há é foi era deve costumava usou pode".split())
AMBIG_VERB = set("poder dever olhar andar jantar almoçar colher sonhar".split())

def pt_is_verb(pt):
    w = strip(pt).split()
    if not w:
        return False
    first = w[0]
    if first.endswith("-se"):
        return True
    if first in AUX:
        return True
    if first in NOT_VERB:
        return False
    return bool(re.search(r"(ar|er|ir|or|ôr|pôr)$", first)) and len(first) >= 2

def guess(en, pt, entries, tagged, extra=False):
    p = strip(pt)
    if p in OVERRIDE.get(en, {}):
        return OVERRIDE[en][p]
    pos = [MAP.get(e[0], "o") for e in entries]
    words = p.split()
    head = words[0] if words else ""
    if head in AMBIG_VERB and pos and pos[0] == "v":
        return "v"
    if p in FUNC or (len(words) > 1 and words[0] in FUNC and words[-1] in FUNC):
        return "o"
    if p in ADV or p.endswith("mente") or (len(words) > 1 and words[0] in ("de", "em", "para", "por", "a", "à", "ao", "com") and p not in FUNC and "s" not in pos[:1] and "a" not in pos[:1]):
        return "d" if p in ADV or p.endswith("mente") else ("d" if "d" in pos else "o")
    # 1. the dictionary tagged this Portuguese word
    for t, tag in tagged:
        if strip(t) == strip(pt) and tag in MAP:
            if MAP[tag] == "v" and not pt_is_verb(pt):
                break
            return MAP[tag]
    if pt_is_verb(pt) and ("v" in pos or not pos or extra or head in AUX):
        return "v"
    if extra:
        if "a" in pos and re.search(r"(oso|osa|ivo|iva|ável|ível|ante|ente|ado|ada|ido|ida|ês|eiro|ico|ica|al)$", p):
            return "a"
        if "s" in pos:
            return "s"
    if p.endswith("mente") or (en.endswith("ly") and "d" in pos):
        return "d"
    rest = [x for x in pos if x != "v"]
    if rest:
        return rest[0]
    if pos:
        return "s" if pos[0] == "v" else pos[0]
    if re.search(r"(ous|ful|able|ible|ive|less|ic|al|ish|y)$", en):
        return "a"
    return "s"

OVERRIDE = {}
try:
    for line in open(f"{ROOT}/tools/game_pos_overrides.tsv"):
        if line.strip() and not line.startswith("#"):
            w, t, c = line.rstrip("\n").split("\t")
            OVERRIDE.setdefault(w, {})[strip(t)] = c
except FileNotFoundError:
    pass

dic = {}
for f in glob.glob(f"{ROOT}/data/listen/??.json"):
    try:
        d = json.load(open(f))
    except Exception:
        continue
    if isinstance(d, dict):
        for k, v in d.items():
            if isinstance(v, list) and len(v) >= 3:
                dic[k] = v

rows = []
for f in sorted(glob.glob(f"{ROOT}/ear/[0-9]*.json")):
    rows += json.load(open(f))["words"]
senses = json.load(open(f"{ROOT}/data/game/senses.json"))

out = {}
for r in rows:
    en, disp = r[0], r[1]
    if re.match(r"(passado|particípio|plural) de ", disp) or en in out:
        continue
    v = dic.get(en, [en, [], [], 0])
    entries = [e for e in v[1] if isinstance(e, list) and e]
    tagged = [(e[0], e[1] if len(e) > 1 else "") for e in v[2] if isinstance(e, list) and e]
    first = disp.split(" · ")[0]
    out[en] = guess(en, first, entries, tagged)
    for pt in senses.get(en, [0, []])[1]:
        out[f"{en}|{pt}"] = guess(en, pt, entries, tagged, True)

json.dump(out, open(f"{ROOT}/data/game/pos.json", "w"), ensure_ascii=False, separators=(",", ":"))
from collections import Counter
print(len(out), Counter(out.values()))
