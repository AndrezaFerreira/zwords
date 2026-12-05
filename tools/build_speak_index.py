"""Builds data/listen/speak.json for the Pronúncia page (speak.html).

One row per single word, most used first: [word, ipa, audio number or 0, short Portuguese translation].
Sources: data/02_cards_words.json (word, IPA, frequency), data/audio_map.json (recordings),
data/listen/*.json (short translations, see data/listen/SOURCES.md).
"""
import json, re, glob, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cards = json.load(open(os.path.join(ROOT, "data/02_cards_words.json")))
audio = json.load(open(os.path.join(ROOT, "data/audio_map.json")))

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
        short = next((t[0] for t in translations if t and t[0]), "")
        gloss[key] = short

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

rows = []
for word, ipa, rank in sorted(best.values(), key=lambda r: r[2]):
    path = audio.get(word) or audio.get(word.lower()) or ""
    m = re.fullmatch(r"audio_all/(\d+)\.mp3", path)
    rows.append([word, ipa.strip("/"), int(m.group(1)) if m else 0, gloss.get(word.lower(), "")])

out = os.path.join(ROOT, "data/listen/speak.json")
json.dump({"words": rows}, open(out, "w"), ensure_ascii=False, separators=(",", ":"))
print(len(rows), "words,", sum(1 for r in rows if r[2]), "with audio,", sum(1 for r in rows if r[3]), "with translation,", os.path.getsize(out) // 1024, "KB")
print(rows[:12])
