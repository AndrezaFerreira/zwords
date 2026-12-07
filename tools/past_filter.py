"""Which generated past forms are real English (used by build_speak_past.py and the Palavras list).

lemminflect adds "-ed" to anything ("left" → "lefted", "missing" → "missinged"), so a form is kept
only when people actually write it (wordfreq) and, for a base WordNet does not know as a verb,
only when it is common enough to be a real past ("texted", "curated") and not just an adjective.
Needs: pip install wordfreq nltk; NLTK_ALLOW_PROXIED_URLOPEN=1 python -c "import nltk; nltk.download('wordnet')"
"""
from wordfreq import zipf_frequency
from nltk.corpus import wordnet

# Adjectives that only look like the past of a noun ("wicked" is not "wick" + ed).
ADJECTIVES = {"wicked", "renowned", "famed", "disinterested", "tiered", "throated", "tufted", "lipped",
              "fisted", "arsed", "gloved", "limbed", "fanged", "frilled", "pebbled", "kilted", "tyred",
              "tasseled", "spired", "furred", "knackered", "gobsmacked", "surnamed", "whiled", "sposed",
              "flanged", "liquored", "trousered"}


# Irregular verbs whose "-ed" (or old) variant is a misspelling or archaic: "payed" (paid), "flied" (flew).
WRONG_IRREGULAR = {"payed", "grinded", "forbad", "flied", "waked", "spitted", "bended", "forewent", "forwent",
                   "teared", "winded", "overlayed", "blest"}


def is_verb(base):
    return bool(wordnet.lemmas(base.replace(" ", "_"), "v"))


def real_past(base, form):
    if form in ADJECTIVES:
        return False
    if form.endswith(("eded", "inged")):
        return False
    z = zipf_frequency(form, "en")
    if z == 0:
        return False
    return is_verb(base) or z >= 1.5
