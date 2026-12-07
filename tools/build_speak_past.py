"""Builds data/listen/speak_past.json for the "Verbos no passado" part of the Pronúncia page.

irregular: [base, base translation, form, ipa, audio path or "", kind]  (kind: past | pp | both),
           verbs most used first, each verb's forms together.
regular:   [base, base translation, form, ipa, ending]  (ending: t | d | ɪd), most used first.

Sources: data/04_cards_irregular_verbs.json (forms, frequency), data/irregular_forms_audio_map.json
(recordings), data/listen/speak.json (base IPA and short translations), the CMU Pronouncing
Dictionary (IPA of irregular forms; `pip install cmudict`) and lemminflect (regular -ed spelling).
IPA is written like the rest of the data (British, "(r)" where Americans say r).
"""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glob
import subprocess
import cmudict
from lemminflect import getInflection
from wordfreq import zipf_frequency

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
speak = {row[0]: row for row in json.load(open(os.path.join(ROOT, "data/listen/speak.json")))["words"]}
irregular_cards = json.load(open(os.path.join(ROOT, "data/04_cards_irregular_verbs.json")))
form_audio = json.load(open(os.path.join(ROOT, "data/irregular_forms_audio_map.json")))
words_cards = json.load(open(os.path.join(ROOT, "data/02_cards_words.json")))
cmu = cmudict.dict()

SKIP = {"shit", "piss", "fuck", "beshit"}
# The data's IPA for these is the noun's (house /s/, record /ˈrekɔːd/): not the verb's.
NOUN_IPA = {"house", "close", "excuse", "abuse", "record", "present", "object", "project", "increase",
            "decrease", "produce", "permit", "conduct", "contest", "contract", "convert", "desert", "export",
            "import", "insult", "progress", "protest", "rebel", "refuse", "subject", "suspect", "advocate",
            "estimate", "graduate", "separate", "moderate", "associate", "duplicate", "attribute"}

# ---------- CMU (American ARPAbet) → the data's British-style IPA ----------
CONS = {"B": "b", "CH": "tʃ", "D": "d", "DH": "ð", "F": "f", "G": "g", "HH": "h", "JH": "dʒ", "K": "k", "L": "l",
        "M": "m", "N": "n", "NG": "ŋ", "P": "p", "S": "s", "SH": "ʃ", "T": "t", "TH": "θ", "V": "v", "W": "w",
        "Y": "j", "Z": "z", "ZH": "ʒ"}
R_VOWEL = {"AA": "ɑː", "AO": "ɔː", "EH": "eə", "IH": "ɪə", "IY": "ɪə", "UH": "ʊə", "UW": "ʊə", "AY": "aɪə", "AW": "aʊə", "EY": "eə", "OW": "ɔː", "ER": "ɜː"}


def vowel(code, stress, word):
    if code == "AA" and re.search(r"(^|[^e])wa|qua", word):
        return "ɒ"                                   # was, want, watch: British short o
    if code == "AO" and re.search(r"o", word) and not re.search(r"(ou|oa|aw|au|al|oo)", word):
        return "ɒ"                                   # gone, lost, got (Americans merge them)
    if code == "AA":
        return "ɒ" if re.search(r"o", word) and not re.search(r"(augh|ough|al|aw)", word) else ("ɔː" if re.search(r"(augh|ough)", word) else "ɑː")
    if code == "AH":
        return "ə" if stress == "0" else "ʌ"
    if code == "ER":
        return "ə" if stress == "0" else "ɜː"
    if code == "IY" and stress == "0":
        return "i"
    return {"AE": "æ", "AO": "ɔː", "AW": "aʊ", "AY": "aɪ", "EH": "e", "EY": "eɪ", "IH": "ɪ", "IY": "iː",
            "OW": "əʊ", "OY": "ɔɪ", "UH": "ʊ", "UW": "uː"}[code]


def to_ipa(phones, word):
    out = []          # [symbol, is_vowel, stress]
    i = 0
    while i < len(phones):
        p = phones[i]
        code, stress = re.match(r"([A-Z]+)(\d?)", p).groups()
        nxt = phones[i + 1] if i + 1 < len(phones) else None
        if stress:  # vowel
            r_follows = nxt == "R" and (i + 2 >= len(phones) or not re.search(r"\d", phones[i + 2]))
            if code == "ER":
                out.append([vowel(code, stress, word) + "(r)", True, stress])
            elif r_follows and code in R_VOWEL:
                out.append([R_VOWEL[code] + "(r)", True, stress])
                i += 1
            else:
                out.append([vowel(code, stress, word), True, stress])
        elif code == "R":
            out.append(["r", False, ""])
        else:
            out.append([CONS[code], False, ""])
        i += 1
    if sum(1 for s in out if s[1]) > 1:
        # stress mark before the onset of the stressed syllable
        for k, (sym, is_v, st) in enumerate(out):
            if is_v and st in ("1", "2"):
                at = k
                while at > 0 and not out[at - 1][1] and (at - 1 == 0 or not out[at - 2][1] or k - at < 1):
                    at -= 1
                    if k - at >= 2:
                        break
                out[at][0] = ("ˈ" if st == "1" else "ˌ") + out[at][0]
    return "".join(s[0] for s in out)


def espeak(word):
    """British IPA from espeak-ng (`apt-get install espeak-ng`) for forms the CMU dictionary lacks."""
    try:
        out = subprocess.run(["espeak-ng", "-q", "--ipa", "-v", "en-gb", word], capture_output=True, text=True, timeout=10).stdout
    except (OSError, subprocess.SubprocessError):
        return ""
    ipa = out.strip().split("\n")[0].replace(" ", "")
    ipa = ipa.replace("ɐ", "ə").replace("ᵻ", "ɪ").replace("ɾ", "t").replace("ɹ", "r").replace("ɚ", "ə(r)")
    # espeak puts the stress mark on the vowel: move it before the syllable's first consonant.
    ipa = re.sub(r"(fl|pl|bl|kl|gl|sl|pr|br|tr|dr|kr|gr|fr|θr|ʃr|st|sp|sk|sm|sn|sw|tw|kw|[bdfghjklmnprstvwzðθʃʒŋ])([ˈˌ])", r"\2\1", ipa)
    if ipa.count("ˈ") + ipa.count("ˌ") and sum(ipa.count(v) for v in "aeiouəɪʊʌæɒɔɜ") <= 2:
        ipa = ipa.replace("ˈ", "").replace("ˌ", "")       # one syllable: no stress mark, like the rest of the data
    return ipa


def ipa_of(form):
    prons = cmu.get(form.lower())
    return to_ipa(prons[0], form.lower()) if prons else espeak(form)


# Portuguese verbs among each word's translations (data/listen/xx.json), for "gostar de" rather than "como".
verb_pt = {}
for path in glob.glob(os.path.join(ROOT, "data/listen/*.json")):
    if len(os.path.basename(path)) != 7:
        continue
    for key, entry in json.load(open(path)).items():
        try:
            options = [t[0] for t in entry[2] if t and t[0]]
        except (IndexError, TypeError):
            continue
        verb = next((t for t in options if re.match(r"^[a-zà-ú]*(ar|er|ir|or|ôr)(\s|$)", t)), "")
        if verb:
            verb_pt[key] = verb


# Hand-checked verb meanings of each base (tools/past_verbs.tsv: "size → dimensionar · medir").
past_verbs = dict(line.rstrip("\n").split("\t", 1) for line in open(os.path.join(ROOT, "tools/past_verbs.tsv")) if "\t" in line)


def gloss(word):
    if word in past_verbs:
        return past_verbs[word]
    if word in verb_pt:
        return verb_pt[word]
    row = speak.get(word)
    return row[3].split(" · ")[0] if row else ""


# ---------- irregular ----------
verbs = {}
for card in sorted(irregular_cards, key=lambda c: c.get("frequency_rank") or 10 ** 9):
    base = card["base_form"]
    if base in SKIP or base in verbs:
        continue
    verbs[base] = card

irregular = []
for base, card in verbs.items():
    past = [f for f in card.get("past_simple") or [] if f]
    pp = [f for f in card.get("past_participle") or [] if f]
    forms = []
    for f in past + pp:
        if f not in forms:
            forms.append(f)
    for f in forms:
        if not re.fullmatch(r"[a-z]+", f):       # "over-came", "off set": spellings of forms already here
            continue
        same = f == base                          # put → put, read → read (said /red/)
        if same and base in speak:
            ipa = speak[base][1].split(",")[0].strip()
        else:
            ipa = ipa_of(f)
        if same and f.endswith("read"):
            ipa = ipa.replace("iː", "e")
        if not ipa:
            print("no IPA:", f)
            continue
        kind = "both" if f in past and f in pp else ("past" if f in past else "pp")
        audio = form_audio.get(f, "")
        if not audio and base in speak and speak[base][2] and same and not f.endswith("read"):
            audio = f"{speak[base][2]}.mp3"
        irregular.append([base, gloss(base), f, ipa, audio, kind] + ([1] if same else []))

# ---------- regular (-ed) ----------
VOICELESS = ("p", "k", "f", "θ", "s", "ʃ", "tʃ")
seen = set()
regular = []
for card in sorted(words_cards, key=lambda c: c.get("frequency_rank") or 10 ** 9):
    base = card.get("word", "")
    if card.get("part_of_speech") != "verb" or base in seen or base in verbs or base in SKIP:
        continue
    seen.add(base)
    if not re.fullmatch(r"[a-z]{2,}", base):
        continue
    forms = getInflection(base, "VBD")
    if not forms or not forms[0].endswith("ed") or len(forms[0]) <= len(base):     # "lead" → "led" is not regular
        continue
    form = forms[0]
    if base in NOUN_IPA or base not in speak:
        # The data has the noun's IPA (or none): take the past form's own.
        ipa = ipa_of(form)
        if not ipa:
            print("no IPA:", form)
            continue
        plain = re.sub(r"[ˈˌ()]", "", ipa)
        ending = "ɪd" if re.search(r"[ɪəi]d$", plain) and re.search(r"[td]ed$", form) else ("t" if plain.endswith("t") else "d")
        regular.append([base, gloss(base), form, ipa, ending])
        continue
    base_ipa = speak[base][1].split(",")[0].strip()
    plain = re.sub(r"[ˈˌ()r:]", "", base_ipa) if base_ipa.endswith("(r)") else re.sub(r"[ˈˌ]", "", base_ipa)
    last = plain[-2:] if plain.endswith(("tʃ", "dʒ")) else plain[-1:]
    if last in ("t", "d"):
        ending = "ɪd"
    elif last in VOICELESS:
        ending = "t"
    else:
        ending = "d"
    # "study" → "studied": the IPA keeps the base's final sound and adds the ending.
    regular.append([base, gloss(base), form, base_ipa + ending, ending])

# One row per past form ("routed" is the past of "route" and of "rout").
unique = {}
for row in regular:
    unique.setdefault(row[2], row)
regular = list(unique.values())

# Only past forms that exist ("lefted", "missinged", "ridded" are not English).
from past_filter import real_past
regular = [row for row in regular if real_past(row[0], row[2])]
from past_filter import WRONG_IRREGULAR, WRONG_IRREGULAR_PAIRS
irregular = [row for row in irregular if zipf_frequency(row[2], "en") > 0 and row[2] not in WRONG_IRREGULAR
             and (row[0], row[2]) not in WRONG_IRREGULAR_PAIRS]

# The past forms people use most come first ("used", "looked", "asked"), not "timed" or "manned".
regular.sort(key=lambda row: -zipf_frequency(row[2], "en"))

out = os.path.join(ROOT, "data/listen/speak_past.json")
json.dump({"irregular": irregular, "regular": regular}, open(out, "w"), ensure_ascii=False, separators=(",", ":"))
print(len(irregular), "irregular forms,", sum(1 for r in irregular if r[4]), "with audio;", len(regular), "regular;",
      os.path.getsize(out) // 1024, "KB")
for r in irregular[:24]:
    print(r)
print(regular[:20])
