"""Builds data/listen/en_words.txt: English words, most used first (one per line).

Used by Livros to split words a PDF glued together ("ofthe" → "of the"): a token
missing from this list that splits into listed words is split.
Sources: wordfreq (order), the Ouvir dictionary (data/listen/xx.json) and the
CMU Pronouncing Dictionary (`pip install wordfreq cmudict`). Web junk such as
"ofthe" / "aswell" is left out so it gets split.
"""
import json, glob, os, re
import cmudict
from wordfreq import top_n_list, zipf_frequency

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
keys = set()
for p in glob.glob(os.path.join(ROOT, "data/listen/*.json")):
    if len(os.path.basename(p)) == 7:
        keys |= set(json.load(open(p)).keys())
ok = lambda w: re.fullmatch(r"[a-z]+", w) and (len(w) > 1 or w in ("a", "i"))
real = {w for w in keys | set(cmudict.dict().keys()) if ok(w)}

BRIT = (("our", "or"), ("ise", "ize"), ("isi", "izi"), ("ence", "ense"), ("lled", "led"), ("lling", "ling"),
        ("tre", "ter"), ("ogue", "og"), ("yse", "yze"), ("ysi", "yzi"))
SUFFIX = ("s", "es", "ed", "d", "ing", "ly", "ally", "ion", "ions")


def is_real(w):
    if w in real:
        return True
    if any(a in w and w.replace(a, b) in real for a, b in BRIT):
        return True
    for suf in SUFFIX:
        stem = w[: -len(suf)]
        if w.endswith(suf) and len(stem) > 2 and (stem in real or stem + "e" in real or stem[:-1] in real):
            return True
    return False


wf = [w for w in top_n_list("en", 150000) if ok(w)]
real_rank = {w: i for i, w in enumerate(w for w in wf if w in real)}
STARTS = set("of the in to and on at for is it that with as each some all from by".split())
junk = set("ofthe inthe tothe andthe onthe aswell eachother ofcourse atleast infact alot inorder ofa ina ofhis ofher".split())
# little words glued together ("itis", "oneof", "willbe"), seen in PDF text
junk |= set("""sucha itis oneof tobe asme allin asis forme weare howto ifyou toit whois befor bethe soas dois ison doit tomy isas heis isan anto willin doto toogood allgood inan asso beno inas ifit ifthe beso isso muchas onan atas ifor soit beare theif aton donot isin heon noway ofit isto asas ifas notas sodo doone ifhe soyou notis thisis anit athe isit itin meon orto toan youcan atto doyou forno medo willbe ithe sobe itto orat toor ifan myat asat toone atis ator canin nois whynot allday soin theor youare orso meto thatis mego thebe itas wego dowe nogo theus towe hasbeen hedo justis ofan orbe orit youknow cando oron ifwe toback usat andis allor anthis anway asby ashis beabout butan butare byas byus canfor canup forand forin hadnot hasher heit hemy herin hewe howat mayme mewas muchmore orand ourso shebeen theall theone toso wehe willmore inthis inthat onthis tothis forthis bythe atthe fromthe withthe isthe asthe""".split())
for w in wf:
    if is_real(w) or zipf_frequency(w, "en") >= 2.6:
        continue
    for i in range(2, len(w) - 2):
        a, b = w[:i], w[i:]
        if a in STARTS and real_rank.get(b, 10 ** 9) < 5000:
            junk.add(w)
            break

words = [w for w in wf if w not in junk]
words += sorted(real - set(words))
out = os.path.join(ROOT, "data/listen/en_words.txt")
open(out, "w").write("\n".join(words))
print(len(words), "words;", len(junk), "junk left out:", sorted(junk)[:60])
