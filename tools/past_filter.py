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


# Read one by one: (base, form) pairs that are wrong in the irregular list ("bide" → "boded" is "bode"'s;
# "joyride" → "joyriding" is not a past; "plead"/"forbid" are not past forms of themselves).
WRONG_IRREGULAR_PAIRS = {("grave", "graved"), ("grave", "graven"), ("rap", "rapt"), ("reeve", "rove"),
                         ("bide", "boded"), ("joyride", "joyriding"), ("alight", "alit"), ("chide", "chid"),
                         ("plead", "plead"), ("forbid", "forbid")}
# Read one by one: adjectives that are not the past of the noun ("bearded"), archaic or rare spellings.
WRONG_REGULAR = {"jagged", "bearded", "uniformed", "concerted", "versed", "crooked", "bodied", "ragged", "jaded",
                 "breasted", "chuffed", "fluted", "calloused", "corned", "rayed", "faired", "shewed", "lotted",
                 "joyed", "witched", "murked", "mudded", "nickeled", "bibbed", "wacked"}


def is_verb(base):
    return bool(wordnet.lemmas(base.replace(" ", "_"), "v"))


def real_past(base, form):
    if form in ADJECTIVES or form in WRONG_REGULAR:
        return False
    if form.endswith(("eded", "inged")):
        return False
    z = zipf_frequency(form, "en")
    if z == 0:
        return False
    return is_verb(base) or z >= 1.5
