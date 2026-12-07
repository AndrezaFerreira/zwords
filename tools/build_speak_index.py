"""Builds data/listen/speak.json for the Pronúncia page (speak.html).

Translations: data/listen/speak_pt.json (reviewed by hand, most used words) first, else the dictionary.

One row per single word, most used first: [word, ipa, audio number or 0, short Portuguese translation].
Sources: data/02_cards_words.json (word, IPA, frequency), data/audio_map.json (recordings),
data/listen/*.json (short translations, see data/listen/SOURCES.md).
"""
import json, sys, re, glob, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cards = json.load(open(os.path.join(ROOT, "data/02_cards_words.json")))
audio = json.load(open(os.path.join(ROOT, "data/audio_map.json")))

PT_RANK = {w: i for i, w in enumerate(json.load(open(os.path.join(ROOT, "data/listen/pt_freq.json"))))}
NOT_DAILY = {"tu", "vós", "vos", "ti", "teu", "tua", "teus", "tuas", "vosso", "vossa", "vossos", "vossas", "convosco", "contigo"}
SMALL = {"de", "do", "da", "dos", "das", "o", "a", "os", "as", "um", "uma", "em", "no", "na", "com", "para", "por", "se", "e"}


def daily(text):
    words = [w for w in re.findall(r"[a-zà-ú]+", text.lower()) if w not in SMALL]
    if not words or any(w in NOT_DAILY for w in words):
        return False
    if len(words) == 1:
        return PT_RANK.get(words[0], 10 ** 9) < 20000
    return all(PT_RANK.get(w, 10 ** 9) < 30000 for w in words)


gloss = {}
for path in glob.glob(os.path.join(ROOT, "data/listen/*.json")):
    name = os.path.basename(path)
    if len(name) != 7:  # only the two-letter shards (aa.json…)
        continue
    for key, entry in json.load(open(path)).items():
        try:
            translations = entry[2]
            senses = entry[1]
        except (IndexError, TypeError):
            continue
        # All the translations (up to 6), the most common first, without old or European
        # spellings of one already there ("seqüência", "exactamente").
        kept, seen = [], set()
        for t in translations:
            text = (t[0] if t else "").strip()
            norm = text.lower().replace("ü", "u").replace("ct", "t").replace("pç", "ç").replace("pt", "t")
            if text and norm not in seen:
                seen.add(norm)
                kept.append(text)
        # The most common sense of the English word comes first in ZWords' data ("book": noun):
        # bring the first translation of that kind forward ("livro" before "pedir").
        is_verb = lambda text: bool(re.match(r"^[a-zà-ú]*(ar|er|ir|or|ôr)(\s|$)", text))
        try:
            first_pos = senses[0][0]
        except (IndexError, TypeError):
            first_pos = ""
        if kept and first_pos:
            want_verb = "verb" in first_pos and "adverb" not in first_pos
            if is_verb(kept[0]) != want_verb:
                match = next((t for t in kept if is_verb(t) == want_verb), None)
                if match:
                    kept.remove(match)
                    kept.insert(0, match)
        # Only what Brazilians say every day: words among the most used in Brazilian Portuguese
        # (pt_freq.json, from subtitles), no "tu"/"vós". Always at least one; at most three.
        everyday = [t for t in kept if daily(t)]
        gloss[key] = " · ".join((everyday or kept[:1])[:3])

best = {}
for card in cards:
    word = card.get("word", "")
    ipa = card.get("pronunciation", "")
    rank = card.get("frequency_rank")
    if not word or not ipa or not rank or not re.fullmatch(r"[A-Za-z][a-z'\-]*", word):
        continue
    if word in best and best[word][2] <= rank:
        continue
    best[word] = (word, ipa, rank)



def short(text):
    """A Portuguese definition cut to a few words ("Muito pequeno ou de…" → "muito pequeno")."""
    t = (text or "").strip().split(". ")[0].rstrip(".")
    t = re.sub(r"\s*\([^)]*\)", "", t)
    t = re.sub(r"^(Para|Um|Uma|O|A|Os|As) ", "", t, flags=re.I)
    t = re.sub(r"^\w+ é (um|uma) ", "", t)
    for sep, least in [(";", 6), (",", 6), (" — ", 6), (" ou ", 6), (" em que", 12), (" que ", 12), (" quando ", 12),
                       (" usad", 12), (" para ", 14), (" de forma", 12)]:
        i = t.find(sep)
        if i >= least:
            t = t[:i]
    t = t.strip()
    if len(t) > 40:
        t = t[:40].rsplit(" ", 1)[0] + "…"
    return t[:1].lower() + t[1:] if t and not t[:2].isupper() else t


# Words that sound like another one (to / two / too) get a meaning even without a short
# translation: the Pronúncia card shows it next to the other word. British key and the
# r-pronouncing (American) key both count.
lookup = json.load(open(os.path.join(ROOT, "data/word_lookup_index.json")))
groups = {}
for word, ipa, rank in best.values():
    if not re.fullmatch(r"[a-z][a-z']*", word):
        continue
    plain = re.sub(r"[ˈˌ.]", "", ipa.strip("/").split(",")[0]).replace("ɡ", "g").strip()
    for key in {plain.replace("(r)", ""), plain.replace("(r)", "r")}:
        groups.setdefault(key, set()).add(word)
for members in groups.values():
    if len(members) < 2:
        continue
    for word in members:
        if gloss.get(word.lower()):
            continue
        senses = (lookup.get(word.lower()) or {}).get("senses") or []
        meaning = short(senses[0].get("definition_pt", "")) if senses else ""
        if meaning:
            gloss[word.lower()] = meaning

# Translations reviewed by hand for the most used words (data/listen/speak_pt.json):
# the dictionary's order is often not the everyday one ("sum" → "importância").
reviewed_path = os.path.join(ROOT, "data/listen/speak_pt.json")
if os.path.exists(reviewed_path):
    for key, value in json.load(open(reviewed_path)).items():
        if value:
            gloss[key.lower()] = value

rows = []
for word, ipa, rank in sorted(best.values(), key=lambda r: r[2]):
    path = audio.get(word) or audio.get(word.lower()) or ""
    m = re.fullmatch(r"audio_all/(\d+)\.mp3", path)
    rows.append([word, ipa.strip("/"), int(m.group(1)) if m else 0, gloss.get(word.lower(), "")])

# People's names only ("john", "harris") are not practice words.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from person_names import PERSON_NAMES
rows = [row for row in rows if row[0].lower() not in PERSON_NAMES]

out = os.path.join(ROOT, "data/listen/speak.json")
json.dump({"words": rows}, open(out, "w"), ensure_ascii=False, separators=(",", ":"))
print(len(rows), "words,", sum(1 for r in rows if r[2]), "with audio,", sum(1 for r in rows if r[3]), "with translation,", os.path.getsize(out) // 1024, "KB")
print(rows[:12])
