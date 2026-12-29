// ============================================================
// ZWORDS OUVIR -- live English captions from the microphone,
// one-tap vocabulary with real context, pt-BR translation.
//
// Plain script, no build step (same as the rest of ZWords).
//   * Speech:     Web Speech API (Safari on iPhone, Chrome on Android)
//   * Translation: Chrome's on-device Translator when available,
//                 otherwise free public endpoints (no key, no cost)
//   * Meaning:    ZWords' own Portuguese dictionary (data/listen/*),
//                 matched against the sentence translation to pick the
//                 sense that fits the context
//   * Storage:    IndexedDB on the device (no account, no server)
// ============================================================

(() => {

    "use strict";

    // Shown in "Minhas palavras" and compared with the server on every load.
    const APP_VERSION = "565";

    // Small free service (Cloudflare Worker, see tools/transcript-worker/) that
    // reads YouTube's own captions, which a website cannot read directly.
    const EMBED = new URLSearchParams(location.search).get("embed") === "ext";
    const TRANSCRIPT_API = "https://zwords-transcript.zwords-api.workers.dev/transcript";

    const $ = id => document.getElementById(id);

    const els = {
        app: $("listenApp"),
        captions: $("captions"),
        lines: $("lines"),
        empty: $("emptyState"),
        mic: $("micButton"),
        micLabel: $("micLabel"),
        fileAudio: $("fileAudio"),
        notice: $("notice"),
        jumpLive: $("jumpLive"),
        libraryCount: $("libraryCount"),
        library: $("library"),
        librarySearch: $("librarySearch"),
        wordList: $("wordList"),
        libraryEmpty: $("libraryEmpty"),
        detail: $("detail"),
        detailBody: $("detailBody"),
        review: $("review"),
        reviewBody: $("reviewBody"),
        reviewTitle: $("reviewTitle"),
        videoButton: $("openVideo"),
        videoPanel: $("videoPanel"),
        videoForm: $("videoForm"),
        videoUrl: $("videoUrl"),
        videoFrame: $("videoFrame"),
        videoStatus: $("videoStatus"),
        booksButton: $("openBooks"),
        radioButton: $("openRadio"),
        radioPanel: $("radioPanel"),
        radioStatus: $("radioStatus"),
        bookView: $("bookView"),
        earView: $("earView"),
        earButton: $("openEar")
    };


    // ============================================================
    // TEXT HELPERS
    // ============================================================

    const WORD_RE = /\p{L}+(?:['’\-]\p{L}+)*/u;

    function escapeHtml(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function normalizeWord(word) {
        return word.replace(/[’‘]/g, "'").toLowerCase();
    }

    function fold(text) {
        return String(text || "")
            .normalize("NFD")
            .replace(/[̀-ͯ]/g, "")
            .toLowerCase();
    }

    function foldedWords(text, minLength = 3) {
        return fold(text).split(/[^a-z0-9]+/).filter(w => w.length >= minLength);
    }

    const PT_STOPWORDS = new Set((
        "que uma uns umas dos das nos nas para com por pelo pela mais como seu sua seus suas ele ela eles elas "
        + "nao sim algo alguem alguma algum coisa coisas geralmente especialmente outro outra muito pouco ser "
        + "esta este isso isto aquele aquela onde quando quem qual voce eles tem ter foi sao era sobre entre "
        + "ate sem mas pois tambem ainda forma modo pessoa pessoas usado usada fazer feito"
    ).split(" "));

    function contentWords(text) {
        return foldedWords(text, 3).filter(w => !PT_STOPWORDS.has(w));
    }

    const PT_SUFFIXES = /(ando|endo|indo|ados|adas|idos|idas|ado|ada|ido|ida|ava|ia|ou|ei|ar|er|ir|os|as|es|o|a|e|s)$/;

    /** Rough Portuguese stem so "achar" matches "acho", "casas" matches "casa". */
    function stem(word) {
        if (word.length < 4) return word;
        const cut = word.replace(PT_SUFFIXES, "");
        return cut.length >= 3 ? cut : word;
    }

    /** Splits recognized text into sentences without losing any word. */
    function splitSentences(text) {
        const out = [];
        let start = 0;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if ((ch === "." || ch === "!" || ch === "?") && text[i + 1] === " " && /[A-Z"“]/.test(text[i + 2] || "")) {
                out.push(text.slice(start, i + 1).trim());
                start = i + 2;
            }
        }
        const rest = text.slice(start).trim();
        if (rest) out.push(rest);
        return out.filter(Boolean);
    }

    const BREAK_BEFORE = new Set(["and", "but", "so", "because", "then", "or", "when", "while", "which", "if", "until", "although"]);

    /**
     * Breaks a long run-on transcript (Safari often returns whole paragraphs
     * without punctuation) into subtitle-sized pieces, at natural joints.
     */
    // Never cut right after these ("…about it I | figure…") nor right before a
    // particle ("dug | around"): both pieces would lose their meaning.
    const NO_BREAK_AFTER = new Set(("i you we they he she it the a an to of my your his her our their its this that "
        + "these those can could will would should must may might don't didn't doesn't can't won't wouldn't "
        + "i'm you're we're they're he's she's it's i've i'd i'll is are was were be been not very really just "
        + "kind sort about with for at in on from by into like").split(" "));
    const NO_BREAK_BEFORE = new Set("up down out off around away back over about along in on at to of with for".split(" "));
    const bare = word => word.toLowerCase().replace(/[^a-z']/g, "");

    function isJoint(words, j) {
        return BREAK_BEFORE.has(bare(words[j])) || /[,;:.!?]["”')]?$/.test(words[j - 1]);
    }

    function canBreak(words, j) {
        return !NO_BREAK_AFTER.has(bare(words[j - 1])) && !NO_BREAK_BEFORE.has(bare(words[j]));
    }

    function chunkSentence(text) {
        const words = text.split(/\s+/).filter(Boolean);
        if (words.length <= 24) return [text];
        const out = [];
        let start = 0;
        while (words.length - start > 24) {
            let cut = -1;
            for (let j = start + 20; j >= start + 10 && cut < 0; j--) if (isJoint(words, j) && canBreak(words, j)) cut = j;
            for (let j = start + 20; j >= start + 10 && cut < 0; j--) if (canBreak(words, j)) cut = j;
            if (cut < 0) cut = start + 20;
            out.push(words.slice(start, cut).join(" "));
            start = cut;
        }
        out.push(words.slice(start).join(" "));
        return out;
    }

    /** The subtitle-sized piece of `sentence` that holds word number `index`. */
    function focusSentence(sentence, index) {
        const pieces = chunkSentence(sentence);
        if (pieces.length === 1) return { sentence, index };
        let offset = 0;
        for (const piece of pieces) {
            const count = piece.split(/\s+/).filter(Boolean).length;
            if (index < offset + count) return { sentence: piece, index: index - offset };
            offset += count;
        }
        return { sentence, index };
    }

    /** Whitespace chunks; `w` is the tappable word inside the chunk. */
    function tokenize(text) {
        return text.split(/\s+/).filter(Boolean).map(chunk => {
            const match = chunk.match(WORD_RE);
            return { t: chunk, w: match ? normalizeWord(match[0]) : null };
        });
    }

    function highlightForm(sentence, form) {
        const safe = escapeHtml(sentence);
        const pattern = form
            .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
            .replace(/'/g, "['’]");
        try {
            return safe.replace(new RegExp(`(^|[^\\p{L}])(${pattern})(?![\\p{L}])`, "iu"), "$1<mark>$2</mark>");
        } catch (error) {
            return safe;
        }
    }

    function sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    async function fetchWithTimeout(url, ms = 7000) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), ms);
        try {
            return await fetch(url, { signal: controller.signal });
        } finally {
            clearTimeout(timer);
        }
    }


    // ============================================================
    // STORAGE (IndexedDB, falls back to memory)
    // ============================================================

    const Store = (() => {
        const DB_NAME = "zwords_listen_db";
        const STORE = "vocab";
        let dbPromise = null;
        const memory = new Map();

        function open() {
            if (dbPromise) return dbPromise;
            dbPromise = new Promise(resolve => {
                try {
                    const request = indexedDB.open(DB_NAME, 1);
                    request.onupgradeneeded = () => {
                        request.result.createObjectStore(STORE, { keyPath: "key" });
                    };
                    request.onsuccess = () => resolve(request.result);
                    request.onerror = () => resolve(null);
                } catch (error) {
                    resolve(null);
                }
            });
            return dbPromise;
        }

        async function run(mode, fn) {
            const db = await open();
            if (!db) return fn(null);
            return new Promise((resolve, reject) => {
                const tx = db.transaction(STORE, mode);
                const result = fn(tx.objectStore(STORE));
                tx.oncomplete = () => resolve(result && "result" in result ? result.result : undefined);
                tx.onerror = () => reject(tx.error);
            });
        }

        return {
            all: () => run("readonly", s => s ? s.getAll() : { result: [...memory.values()] }).then(r => r || []),
            get: key => run("readonly", s => s ? s.get(key) : { result: memory.get(key) }),
            put: record => run("readwrite", s => s ? s.put(record) : memory.set(record.key, record)),
            del: key => run("readwrite", s => s ? s.delete(key) : memory.delete(key))
        };
    })();


    // ============================================================
    // DICTIONARY (ZWords pt-BR senses, sharded by 2 letters)
    // ============================================================

    // Bump when data/listen is rebuilt: a new URL bypasses every cached copy.
    const DICT_VERSION = "398";

    const Dict = (() => {
        const shards = new Map();
        let formsPromise = null;

        function shardName(key) {
            const letters = key.replace(/[^a-z]/g, "").slice(0, 2);
            if (letters.length === 2) return letters;
            if (letters.length === 1) return letters + "_";
            return "__";
        }

        function loadJson(url) {
            return fetchWithTimeout(url, 10000)
                .then(r => (r.ok ? r.json() : {}))
                .catch(() => null);
        }

        function shard(key) {
            const name = shardName(key);
            if (!shards.has(name)) {
                const promise = loadJson(`data/listen/${name}.json?v=${DICT_VERSION}`).then(data => {
                    if (data === null) shards.delete(name);   // offline: retry later
                    return data || {};
                });
                shards.set(name, promise);
            }
            return shards.get(name);
        }

        let formsLoaded = null;
        function forms() {
            if (!formsPromise) {
                formsPromise = loadJson(`data/listen/forms.json?v=${DICT_VERSION}`).then(data => {
                    if (data === null) formsPromise = null;
                    else formsLoaded = data;
                    return data || {};
                });
            }
            return formsPromise;
        }

        async function entry(key) {
            const data = await shard(key);
            return data[key] || null;
        }

        // Candidates that only make sense if the base is a verb ("willing" is not "will").
        const verbOnly = new Set();

        function candidates(w) {
            const list = [w];
            verbOnly.clear();
            const add = (c, verb = false) => {
                if (c && c.length > 1 && !list.includes(c)) {
                    list.push(c);
                    if (verb) verbOnly.add(c);
                }
            };
            const doubled = s => (s.length > 2 && s[s.length - 1] === s[s.length - 2] ? s.slice(0, -1) : null);
            if (w.endsWith("'s")) add(w.slice(0, -2));
            if (w.endsWith("s'")) add(w.slice(0, -1));
            if (w.endsWith("ies")) add(w.slice(0, -3) + "y");
            if (w.endsWith("es")) add(w.slice(0, -2));
            if (w.endsWith("s") && !w.endsWith("ss")) add(w.slice(0, -1));
            if (w.endsWith("ied")) add(w.slice(0, -3) + "y", true);
            if (w.endsWith("ed")) {
                const base = w.slice(0, -2);
                add(base, true); add(base + "e", true); add(doubled(base), true); add(w.slice(0, -1), true);
            }
            if (w.endsWith("ing")) {
                const base = w.slice(0, -3);
                add(base, true); add(base + "e", true); add(doubled(base), true);
                if (base.endsWith("y")) add(base.slice(0, -1) + "ie", true);
            }
            if (w.endsWith("ier")) add(w.slice(0, -3) + "y");
            if (w.endsWith("iest")) add(w.slice(0, -4) + "y");
            if (w.endsWith("er")) { add(w.slice(0, -2)); add(w.slice(0, -1)); add(doubled(w.slice(0, -2))); }
            if (w.endsWith("est")) { add(w.slice(0, -3)); add(w.slice(0, -2)); add(doubled(w.slice(0, -3))); }
            return list;
        }

        const PT_ADJECTIVE_END = /(?:ado|ada|ido|ida|oso|osa|ente|ante|ável|ível|eo|ea|ivo|iva|ório|ória)$/;

        function adjectiveLike(found) {
            const translations = found?.[2] || [];
            if (translations.some(([, pos]) => pos === "adjective")) return true;
            if (found?.[1]?.some(([pos]) => String(pos).toLowerCase() === "adjective")) return true;
            const first = String(translations[0]?.[0] || "").toLowerCase().split(/[\s,]/)[0];
            return PT_ADJECTIVE_END.test(first);
        }

        /** Dictionary form of a word ("ran" → "run", "studies" → "study"). */
        async function lemma(form) {
            const w = normalizeWord(form);
            if (w.includes("'") && !w.endsWith("'s")) {
                return { key: w, entry: await entry(w) };   // contractions stay as they are
            }
            const irregular = (await forms())[w];
            const list = candidates(w);
            if (irregular) list.splice(1, 0, irregular);
            // First choice: a form with ZWords senses (the real dictionary form);
            // translation-only entries like "thriving" must not split "thrive".
            let fallback = null;
            const onlyVerbs = new Set(verbOnly);
            const isVerb = found => found[1].some(([pos]) => String(pos).toLowerCase() === "verb")
                || (found[2] || []).some(([, pos]) => pos === "verb");
            for (const candidate of list) {
                const found = await entry(candidate);
                if (!found || !(candidate === w || candidate === irregular || candidate.length >= 3)) continue;
                if (onlyVerbs.has(candidate) && !isVerb(found)) continue;      // "willing" ≠ "will"
                // "boring", "tired", "thriving": an -ing/-ed adjective with its own
                // entry is a word of its own; "making" (fabricação) is just "make".
                if (candidate === w && /(?:ing|ed)$/.test(w) && adjectiveLike(found)) return { key: w, entry: found };
                if (found[1].length) return { key: candidate, entry: found };
                fallback = fallback || { key: candidate, entry: found };
            }
            return fallback || { key: w, entry: null };
        }

        /** Instant guesses of a word's base form (no file loading): for the tap's voice. */
        function quickBases(word) {
            const out = new Set([word]);
            if (formsLoaded?.[word]) out.add(formsLoaded[word]);
            if (word.endsWith("ies")) out.add(word.slice(0, -3) + "y");
            if (word.endsWith("es")) out.add(word.slice(0, -2));
            if (word.endsWith("s")) out.add(word.slice(0, -1));
            if (word.endsWith("ied")) out.add(word.slice(0, -3) + "y");
            if (word.endsWith("ed")) out.add(word.slice(0, -2)).add(word.slice(0, -1));
            if (word.endsWith("ing")) out.add(word.slice(0, -3)).add(word.slice(0, -3) + "e");
            const doubled = word.match(/^(.*?)([bdgklmnprtz])\2(?:ed|ing)$/);    // digging, stopped
            if (doubled) out.add(doubled[1] + doubled[2]);
            return [...out];
        }

        let irregularIndex = null;
        /** Irregular forms of a dictionary word ("give" → gave, given), once forms.json is loaded. */
        function irregularOf(word) {
            if (!formsLoaded) return [];
            if (!irregularIndex) {
                irregularIndex = new Map();
                Object.entries(formsLoaded).forEach(([form, base]) => {
                    if (!irregularIndex.has(base)) irregularIndex.set(base, []);
                    irregularIndex.get(base).push(form);
                });
            }
            return irregularIndex.get(word) || [];
        }

        return { lemma, entry, forms, quickBases, irregularOf };
    })();


    // ============================================================
    // PHRASAL VERBS & EXPRESSIONS (ZWords decks, data/listen/phrasal.json)
    // ============================================================

    const Phrasal = (() => {
        let promise = null;
        const POSSESSIVES = new Set(["my", "your", "his", "her", "its", "our", "their", "one's"]);
        const REFLEXIVES = new Set(["myself", "yourself", "himself", "herself", "itself", "ourselves", "yourselves", "themselves", "oneself"]);
        // Only adverb particles let an object sit before them ("turn it off", "pick the kids up").
        const SEPARABLE = new Set(["up", "down", "out", "off", "in", "on", "back", "away", "over", "around", "round",
            "about", "through", "along", "together", "apart", "aside", "forward", "across", "by", "behind", "ahead"]);

        let loaded = null;
        function load() {
            if (!promise) {
                promise = fetchWithTimeout(`data/listen/phrasal.json?v=${DICT_VERSION}`, 15000)
                    .then(r => (r.ok ? r.json() : {}))
                    .then(table => { loaded = table; return table; })
                    .catch(() => { promise = null; return {}; });
            }
            return promise;
        }

        /**
         * Instant version of find(), used inside the tap so the voice can say
         * the whole expression right away. Returns its positions, or null.
         */
        function quick(tokens, index) {
            if (!loaded || !tokens[index]?.w) return null;
            let best = null;
            for (let start = Math.max(0, index - 7); start <= index; start++) {
                const word = tokens[start].w;
                if (!word) continue;
                for (const first of Dict.quickBases(word)) {
                    for (const [, pattern] of loaded[first] || []) {
                        const positions = matchAt(tokens, start, pattern);
                        if (!positions || !positions.includes(index)) continue;
                        const literals = pattern.filter(item => !"~@#".includes(item)).length;
                        const score = literals * 10 - (positions[positions.length - 1] - positions[0]);
                        if (!best || score > best.score) best = { score, positions };
                    }
                }
            }
            if (best) return best.positions;
            // Verb + particle not in the list ("dug around"): the verb must start known expressions.
            const isVerb = w => Dict.quickBases(w).some(base => (loaded[base] || []).length);
            const tapped = tokens[index].w;
            let verbAt = -1;
            if (LOOSE_PARTICLES.has(tapped) && index > 0 && !breaksBefore(tokens, index)) verbAt = index - 1;
            else if (tokens[index + 1]?.w && LOOSE_PARTICLES.has(tokens[index + 1].w) && !breaksBefore(tokens, index + 1)) verbAt = index;
            if (verbAt < 0 || !tokens[verbAt].w || DETERMINERS.has(tokens[verbAt - 1]?.w) || !isVerb(tokens[verbAt].w)) return null;
            return [verbAt, verbAt + 1];
        }

        const matches = (item, word) => item.split("/").includes(word);

        function breaksBefore(tokens, position) {
            return position > 0 && /[.,!?;:—]["”')]?$/.test(tokens[position - 1].t);
        }

        function matchAt(tokens, start, pattern) {
            const positions = [start];
            let from = start + 1;
            let gap = 0;
            let minGap = 0;
            for (let k = 1; k < pattern.length; k++) {
                const item = pattern[k];
                if (item === "~") {
                    gap = 4;
                    minGap = 1;
                    continue;
                }
                if (k === 1 && gap === 0 && SEPARABLE.has(item.split("/")[0])) gap = 2;
                let found = -1;
                for (let p = from; p < tokens.length && p <= from + gap; p++) {
                    if (breaksBefore(tokens, p) || !tokens[p].w) break;
                    const w = tokens[p].w;
                    const ok = item === "@" ? POSSESSIVES.has(w)
                        : item === "#" ? REFLEXIVES.has(w)
                        : matches(item, w);
                    if (ok && p - from >= minGap) {
                        found = p;
                        break;
                    }
                    // "dig around in…": a particle is not an object, so it cannot be skipped.
                    if (SEPARABLE.has(w)) break;
                }
                if (found < 0) return null;
                positions.push(found);
                from = found + 1;
                gap = 0;
                minGap = 0;
            }
            return positions;
        }

        // Particles that almost always make a phrasal verb right after a verb
        // ("dug around", "freaked out"). Prepositions like in/on/at/to are left
        // out on purpose: "sat on the chair" is not a phrasal verb.
        const LOOSE_PARTICLES = new Set(["up", "down", "out", "off", "around", "round", "about", "away",
            "back", "over", "along", "aside", "apart", "together", "forward", "ahead"]);

        const DETERMINERS = new Set(["the", "a", "an", "this", "that", "these", "those", "my", "your", "his",
            "her", "its", "our", "their", "some", "any", "every", "each", "no"]);

        /** Verb + particle not in the dictionary yet ("dig around"). */
        async function looseMatch(tokens, index) {
            const tapped = tokens[index].w;
            let verbAt = -1;
            if (LOOSE_PARTICLES.has(tapped) && index > 0 && !breaksBefore(tokens, index)) verbAt = index - 1;
            else if (tokens[index + 1]?.w && LOOSE_PARTICLES.has(tokens[index + 1].w) && !breaksBefore(tokens, index + 1)) verbAt = index;
            if (verbAt < 0 || !tokens[verbAt].w) return null;
            const word = tokens[verbAt].w;
            if (DETERMINERS.has(tokens[verbAt - 1]?.w)) return null;      // "the house around…" is a noun
            const { key: verb, entry } = await Dict.lemma(word);
            if (!entry) return null;
            const senses = entry[1].map(([pos]) => String(pos).toLowerCase());
            const inflected = verb !== word;                                  // "dug", "freaked", "walking"
            if (!(senses[0] === "verb" || (inflected && senses.includes("verb")))) return null;
            const particle = tokens[verbAt + 1].w;
            const level = Math.min((entry[3] || 6) + 1, 6);            // an expression is one level above its verb
            return { score: 0, display: `${verb} ${particle}`, pattern: [verb, particle], senses: [], positions: [verbAt, verbAt + 1], level };
        }

        /** The longest known expression that includes the tapped word, or null. */
        async function find(tokens, index) {
            if (!tokens[index]?.w) return null;
            const table = await load();
            let best = null;
            for (let start = Math.max(0, index - 7); start <= index; start++) {
                const word = tokens[start].w;
                if (!word) continue;
                const { key: lemma } = await Dict.lemma(word);
                const firsts = new Set([word, lemma]);
                const candidates = [];
                firsts.forEach(first => (table[first] || []).forEach(c => candidates.push(c)));
                for (const [display, pattern, senses, level] of candidates) {
                    const positions = matchAt(tokens, start, pattern);
                    if (!positions || !positions.includes(index)) continue;
                    const literals = pattern.filter(item => !"~@#".includes(item)).length;
                    const score = literals * 10 - (positions[positions.length - 1] - positions[0]);
                    if (!best || score > best.score) best = { score, display, pattern, senses, positions, level };
                }
            }
            if (!best) best = await looseMatch(tokens, index);
            if (!best) return null;
            const first = best.positions[0];
            const last = best.positions[best.positions.length - 1];
            return {
                isPhrase: true,
                key: best.display.toLowerCase(),
                headword: best.display,
                form: tokens.slice(first, last + 1).map(t => t.w || t.t).join(" "),
                lookup: best.pattern.filter(item => !"~@#".includes(item)).map(item => item.split("/")[0]).join(" "),
                senses: best.senses,
                level: best.level || null,
                positions: best.positions
            };
        }

        // Saved expressions, indexed by their first word (dictionary form).
        let savedEntries = [];
        let savedIndex = new Map();

        function setSaved(entries) {
            savedEntries = entries;
            savedIndex = new Map();
            entries.forEach(({ key, level }) => {
                const words = key.split(/\s+/).filter(Boolean);
                if (words.length < 2) return;
                const first = words[0];
                const known = (loaded?.[first] || []).find(([display]) => display.toLowerCase() === key);
                const pattern = known ? known[1] : words;
                if (!savedIndex.has(first)) savedIndex.set(first, []);
                savedIndex.get(first).push({ pattern, level });
            });
        }

        /** Positions (→ level) of saved expressions in this sentence: "give up" also in "gave it up". */
        function findSaved(tokens) {
            const hits = new Map();
            if (!savedIndex.size) return hits;
            tokens.forEach((token, start) => {
                if (!token.w) return;
                for (const base of Dict.quickBases(token.w)) {
                    for (const { pattern, level } of savedIndex.get(base) || []) {
                        const positions = matchAt(tokens, start, pattern);
                        if (positions) positions.forEach(i => hits.set(i, level || 0));
                    }
                }
            });
            return hits;
        }

        return { find, load, quick, setSaved, findSaved, reindex: () => setSaved(savedEntries) };
    })();


    // ============================================================
    // MORE SENSES (Wiktionary, free and open: CC BY-SA)
    // ============================================================

    const Wiki = (() => {
        const SKIP_LABEL = /\b(obsolete|archaic|dated|historical|nonstandard|rare|uncommon)\b/i;
        const FORM_OF = /^(plural of|(simple )?past (tense|participle) of|present participle of|third-person singular|alternative (form|spelling|letter-case form) of|obsolete (form|spelling) of|inflection of|comparative (form )?of|superlative (form )?of|misspelling of|eye dialect|abbreviation of|initialism of|clipping of)/i;
        const MAX_PER_POS = 6;
        const MAX_TOTAL = 14;

        function text(html) {
            const body = new DOMParser().parseFromString(String(html || ""), "text/html").body;
            return (body.textContent || "").replace(/\s+/g, " ").trim();
        }

        async function fetchEntry(title) {
            const url = "https://en.wiktionary.org/api/rest_v1/page/definition/" + encodeURIComponent(title.replace(/ /g, "_"));
            const response = await fetchWithTimeout(url, 10000);
            if (response.status === 404) return [];
            if (!response.ok) throw new Error("wiktionary " + response.status);
            const data = await response.json();
            return data.en || [];
        }

        /** English senses: [[pos, definition]], [] if none, null if offline. */
        async function senses(term) {
            const titles = [term];
            if (term === term.toLowerCase()) titles.push(term[0].toUpperCase() + term.slice(1));
            let groups = [];
            try {
                for (const title of titles) {
                    groups = await fetchEntry(title);
                    if (groups.length) break;
                }
            } catch (error) {
                return null;
            }
            const out = [];
            for (const group of groups) {
                const pos = String(group.partOfSpeech || "").toLowerCase();
                let count = 0;
                for (const item of group.definitions || []) {
                    const definition = text(item.definition);
                    const label = (definition.match(/^\(([^)]*)\)/) || [])[1] || "";
                    if (!definition || definition.length < 4 || SKIP_LABEL.test(label) || FORM_OF.test(definition)) continue;
                    out.push([pos, definition]);
                    if (++count >= MAX_PER_POS || out.length >= MAX_TOTAL) break;
                }
                if (out.length >= MAX_TOTAL) break;
            }
            return out;
        }

        return { senses };
    })();

    /**
     * Portuguese translations from Wiktionary's translation tables, for
     * words the fixed dictionary does not have ("wield" → empunhar, brandir…).
     * Fetched once per word, kept on the phone, ranked most-used first with
     * the same Portuguese frequency list used to build the fixed dictionary.
     */
    const WikiTranslations = (() => {
        const STORE_KEY = "zwl_wiktionary_pt_v1";
        const PT_FUNCTION = new Set("de a o as os do da dos das com se em para um uma no na por ao à e ou que algo alguém".split(" "));
        const POS_NAMES = new Set(["noun", "verb", "adjective", "adverb", "preposition", "conjunction", "pronoun",
            "interjection", "phrase", "proper noun", "idiom", "prepositional phrase", "particle", "numeral"]);
        let memo = {};
        try { memo = JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); } catch (error) { memo = {}; }
        let freqPromise = null;
        const inFlight = new Map();

        function persist() {
            try {
                const keys = Object.keys(memo);
                if (keys.length > 3000) keys.slice(0, keys.length - 3000).forEach(k => delete memo[k]);
                localStorage.setItem(STORE_KEY, JSON.stringify(memo));
            } catch (error) { /* full: ignore */ }
        }

        function frequency() {
            if (!freqPromise) {
                freqPromise = fetchWithTimeout(`data/listen/pt_freq.json?v=${DICT_VERSION}`, 15000)
                    .then(r => (r.ok ? r.json() : []))
                    .then(list => new Map(list.map((word, i) => [word, i + 1])))
                    .catch(() => { freqPromise = null; return new Map(); });
            }
            return freqPromise;
        }

        function parse(wikitext) {
            const start = wikitext.indexOf("==English==");
            if (start < 0) return [];
            let section = wikitext.slice(start + 11);
            const next = section.search(/\n==[^=]/);
            if (next >= 0) section = section.slice(0, next);
            const out = [];
            const seen = new Set();
            let pos = "";
            // Definitions labelled obsolete/archaic: their translation tables are skipped.
            const oldSenses = [...section.matchAll(/^#\s*\{\{lb\|en\|[^}]*\b(?:obsolete|archaic|dated)\b[^}]*\}\}\s*(.*)$/gm)]
                .map(m => m[1].replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, "$1").replace(/\{\{[^}]*\}\}/g, "").toLowerCase());
            let skipTable = false;
            for (const line of section.split("\n")) {
                const table = line.match(/^\{\{trans-top(?:-see)?\|([^|}]*)/);
                if (table) {
                    const gloss = table[1].toLowerCase().split(/[;,]/)[0].trim();
                    skipTable = gloss.length > 3 && oldSenses.some(def => def.includes(gloss));
                    continue;
                }
                if (/^\{\{trans-bottom/.test(line)) { skipTable = false; continue; }
                if (skipTable) continue;
                const heading = line.match(/^===+\s*([^=]+?)\s*===+\s*$/);
                if (heading) {
                    const name = heading[1].toLowerCase();
                    if (POS_NAMES.has(name)) pos = name;
                    continue;
                }
                const row = line.match(/^\*:?\s*(?:Brazilian )?Portuguese:\s*(.*)$/);
                if (!row) continue;
                for (const item of row[1].matchAll(/\{\{tt?\+?\|pt\|([^|}]+)/g)) {
                    const text = item[1].replace(/\[\[|\]\]/g, "").trim();
                    if (text && !seen.has(text)) {
                        seen.add(text);
                        out.push([text, pos]);
                    }
                }
            }
            return out;
        }

        async function rank(list) {
            const ranks = await frequency();
            const score = text => {
                const words = text.toLowerCase().split(/[\s-]+/).filter(Boolean);
                const content = words.filter(w => !PT_FUNCTION.has(w));
                const used = content.length ? content : words;
                const rarest = Math.max(...used.map(w => ranks.get(w) || 80000));
                const generic = used.length === 1 && rarest < 1000 ? 6 : 0;    // "claro", "bem"…
                return Math.log(rarest) + 1.5 * (used.length - 1) + generic;
            };
            return list
                .map((item, i) => ({ item, i, s: score(item[0]) }))
                .sort((a, b) => a.s - b.s || a.i - b.i)
                .map(x => x.item);
        }

        async function fetchTitle(title) {
            const url = "https://en.wiktionary.org/w/api.php?action=parse&prop=wikitext&format=json&formatversion=2&redirects=1&origin=*&page="
                + encodeURIComponent(title.replace(/ /g, "_"));
            const response = await fetchWithTimeout(url, 10000);
            if (!response.ok) throw new Error("wiktionary " + response.status);
            const data = await response.json();
            return data?.parse?.wikitext || "";
        }

        function cached(term) {
            return memo[term] || null;
        }

        /** [[translation, pos], …] most used first; [] if none; null if offline. */
        function get(term) {
            if (memo[term]) return Promise.resolve(memo[term]);
            if (inFlight.has(term)) return inFlight.get(term);
            const job = (async () => {
                try {
                    let list = parse(await fetchTitle(term));
                    if (!list.length && term === term.toLowerCase()) {
                        list = parse(await fetchTitle(term[0].toUpperCase() + term.slice(1)));
                    }
                    const ranked = await rank(list);
                    memo[term] = ranked;
                    persist();
                    return ranked;
                } catch (error) {
                    return null;
                } finally {
                    inFlight.delete(term);
                }
            })();
            inFlight.set(term, job);
            return job;
        }

        return { get, cached, parse };
    })();

    /** Fixed dictionary first; Wiktionary's tables for words it does not have. */
    function translationsFor(key, own) {
        return own?.[2]?.length ? own[2] : (WikiTranslations.cached(key) || []);
    }

    /** Extra senses that are not already said by ZWords' own dictionary. */
    function newSenses(base, extras) {
        const kept = [];
        const signature = definition => new Set(contentWords(definition).map(stem));
        const known = base.map(([, definition]) => signature(definition));
        for (const extra of extras) {
            const mine = signature(extra[1]);
            if (!mine.size) continue;
            const duplicate = known.some(other => {
                if (!other.size) return false;
                let shared = 0;
                mine.forEach(s => { if (other.has(s)) shared++; });
                return shared / Math.min(mine.size, other.size) >= 0.6;
            });
            if (!duplicate) {
                kept.push(extra);
                known.push(mine);
            }
        }
        return kept;
    }


    // ============================================================
    // TRANSLATION (free; on-device when the browser offers it)
    // ============================================================

    const Translate = (() => {
        const CACHE_KEY = "zwl_translation_cache_v3";        // v3: translations from our AI translator
        const cache = new Map();
        let onDevice = null;
        let memoryBlockedUntil = Number(localStorage.getItem("zwl_mymemory_blocked") || 0);
        let active = 0;
        const waiting = [];

        try {
            const saved = JSON.parse(localStorage.getItem(CACHE_KEY) || "[]");
            saved.forEach(([k, v]) => cache.set(k, v));
        } catch (error) { /* ignore */ }

        let persistTimer = null;
        function persist() {
            clearTimeout(persistTimer);
            persistTimer = setTimeout(() => {
                try {
                    const entries = [...cache.entries()].slice(-1500);
                    localStorage.setItem(CACHE_KEY, JSON.stringify(entries));
                } catch (error) { /* quota: ignore */ }
            }, 1500);
        }

        const same = (a, b) => String(a || "").trim().toLowerCase().replace(/[.!?]+$/, "")
            === String(b || "").trim().toLowerCase().replace(/[.!?]+$/, "");

        function remember(key, value) {
            cache.delete(key);
            cache.set(key, value);
            persist();
        }

        async function limited(task) {
            if (active >= 2) await new Promise(resolve => waiting.push(resolve));
            active++;
            try {
                return await task();
            } finally {
                active--;
                const next = waiting.shift();
                if (next) next();
            }
        }

        /** Call during a user gesture (download may need one). */
        async function prepareOnDevice() {
            if (onDevice || !("Translator" in self)) return;
            try {
                const options = { sourceLanguage: "en", targetLanguage: "pt" };
                const availability = await self.Translator.availability(options);
                if (availability === "unavailable") return;
                onDevice = await self.Translator.create(options);
            } catch (error) {
                onDevice = null;
            }
        }

        // Our own translator (tools/translate-worker, Cloudflare Workers AI).
        // On Cloudflare the translator lives on the site itself (/api), behind the same login.
        const API = /(^|\.)github\.io$|^localhost$|^127\./.test(location.hostname)
            ? "https://zwords-translate.zwords-api.workers.dev"
            : location.origin + "/api";
        let workerDownUntil = 0;
        let lastUrgent = 0;

        async function post(path, body, urgent = false) {
            if (Date.now() < workerDownUntil) {
                // A tap may try once in a while; background work waits.
                if (!urgent) throw new Error("translator paused");       // a tap always tries
            }
            if (urgent) lastUrgent = Date.now();
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 20000);
            try {
                const response = await fetch(API + path, {
                    method: "POST",
                    headers: { "Content-Type": "text/plain" },         // simple request: no preflight
                    body: JSON.stringify(body),
                    signal: controller.signal
                });
                if (!response.ok) {
                    const error = new Error(`translator ${response.status}`);
                    error.status = response.status;
                    throw error;
                }
                const data = await response.json();
                workerDownUntil = 0;
                return data;
            } catch (error) {
                // A missing feature (404) or a bad request is not an outage.
                // A slow answer (timeout) is not an outage either.
                if (error.name !== "AbortError" && !(error.status >= 400 && error.status < 500 && error.status !== 429)) {
                    workerDownUntil = Date.now() + 2 * 60 * 1000;
                }
                throw error;
            } finally {
                clearTimeout(timer);
            }
        }

        async function viaWorker(texts, urgent = false) {
            const data = await post("/translate", { texts }, urgent);
            if (!Array.isArray(data.translations)) throw new Error("translator body");
            return data.translations.map(t => (t ? String(t).trim() : null));
        }

        async function myMemory(text) {
            if (Date.now() < memoryBlockedUntil) throw new Error("mymemory paused");
            const url = "https://api.mymemory.translated.net/get?langpair=en|pt-BR&q=" + encodeURIComponent(text.slice(0, 480));
            const response = await fetchWithTimeout(url);
            const data = await response.json();
            const result = data?.responseData?.translatedText;
            if (data?.quotaFinished || /MYMEMORY WARNING|USED ALL AVAILABLE FREE/i.test(result || "") || data?.responseStatus === 429) {
                // Daily free quota used up: leave it alone for a few hours.
                memoryBlockedUntil = Date.now() + 6 * 60 * 60 * 1000;
                try { localStorage.setItem("zwl_mymemory_blocked", String(memoryBlockedUntil)); } catch (e) { /* ignore */ }
                throw new Error("mymemory quota");
            }
            if (data?.responseStatus !== 200 || !result) throw new Error("mymemory");
            return result.trim();
        }

        async function sentence(text, { urgent = false } = {}) {
            const key = text.trim();
            if (!key) return null;
            if (cache.has("s:" + key)) return cache.get("s:" + key);
            const run = urgent ? (task => task()) : limited;
            return run(async () => {
                if (cache.has("s:" + key)) return cache.get("s:" + key);
                let result = null;
                if (onDevice) {
                    try { result = await onDevice.translate(key); } catch (error) { result = null; }
                }
                if (!result) {
                    try { [result] = await viaWorker([key], urgent); } catch (error) { result = null; }
                }
                if (!result) {
                    try { result = await myMemory(key); } catch (error) { result = null; }
                }
                if (result && same(result, key)) result = null;       // left in English: not a translation
                if (result) remember("s:" + key, result);
                return result;
            });
        }

        /** Several sentences with one request (20 at most each); each is cached on its own. */
        async function lines(texts) {
            if (!texts.length) return [];
            const out = new Array(texts.length).fill(null);
            const todo = texts.map((t, i) => [t.trim(), i]).filter(([t]) => t && !cache.has("s:" + t));
            texts.forEach((t, i) => { if (cache.has("s:" + t.trim())) out[i] = cache.get("s:" + t.trim()); });
            try {
                for (let i = 0; i < todo.length; i += 20) {
                    const chunk = todo.slice(i, i + 20);
                    const parts = await limited(() => viaWorker(chunk.map(([t]) => t)));
                    chunk.forEach(([t, index], k) => {
                        if (parts[k] && !same(parts[k], t)) {
                            remember("s:" + t, parts[k]);
                            out[index] = parts[k];
                        }
                    });
                }
            } catch (error) {
                return out.every(Boolean) ? out : null;           // try again later
            }
            return out.every(Boolean) ? out : null;
        }

        const inFlight = new Map();
        async function batch(texts) {
            const wanted = texts.map(t => t.trim());
            const waits = [...new Set(wanted.filter(t => inFlight.has(t)).map(t => inFlight.get(t)))];
            const todo = [...new Set(wanted.filter(t => t && !cache.has("s:" + t) && !inFlight.has(t)))];
            if (todo.length) {
                const request = lines(todo).catch(() => null);
                todo.forEach(t => inFlight.set(t, request));
                await request;
                todo.forEach(t => inFlight.delete(t));
            }
            if (waits.length) await Promise.all(waits);
            return texts.map(t => cache.get("s:" + t.trim()) || null);
        }

        function cached(text) {
            return cache.get("s:" + text.trim()) || null;
        }

        /** How a word/expression is translated IN this sentence: {pos, meanings[]}. */
        async function meaning(sentenceText, phrase, { urgent = false } = {}) {
            const key = "c3:" + sentenceText.trim() + "\u0000" + phrase.trim().toLowerCase();
            if (cache.has(key)) return cache.get(key);
            const run = urgent ? (task => task()) : limited;
            return run(async () => {
                const data = await post("/meaning", { sentence: sentenceText.trim(), phrase: phrase.trim() }, urgent);
                const result = {
                    pos: String(data.pos || ""),
                    meanings: (Array.isArray(data.meanings) ? data.meanings : []).map(String).filter(Boolean).slice(0, 3),
                    collocation: data.collocation?.phrase && data.collocation?.translation
                        ? { phrase: String(data.collocation.phrase), translation: String(data.collocation.translation) }
                        : null
                };
                if (result.meanings.length) remember(key, result);
                return result;
            });
        }

        const available = () => Date.now() >= workerDownUntil;
        const pausedMinutes = () => Math.max(0, Math.ceil((workerDownUntil - Date.now()) / 60000));

        return { prepareOnDevice, sentence, cached, meaning, lines, batch, available, pausedMinutes };
    })();


    // ============================================================
    // MEANING IN CONTEXT
    // ============================================================

    // ---------- One format for every screen ----------

    const POS_PT = {
        noun: "substantivo", verb: "verbo", adjective: "adjetivo", adverb: "advérbio",
        pronoun: "pronome", preposition: "preposição", conjunction: "conjunção",
        interjection: "interjeição", determiner: "determinante", article: "artigo",
        "phrasal verb": "phrasal verb", abbreviation: "abreviação", exclamation: "exclamação",
        "proper noun": "nome próprio", "verb phrase": "expressão verbal", idiom: "expressão idiomática",
        phrase: "expressão", "noun phrase": "expressão", "adverb phrase": "expressão",
        "adverbial phrase": "expressão", "prepositional phrase": "expressão", "adjective phrase": "expressão",
        numeral: "numeral", particle: "partícula", prefix: "prefixo", suffix: "sufixo",
        contraction: "contração", symbol: "símbolo"
    };

    /** Part of speech, always in Portuguese and lowercase. */
    function posLabel(pos) {
        const key = String(pos || "").toLowerCase().trim();
        return POS_PT[key] || key;
    }

    /** Translations/glosses: lowercase, no trailing punctuation. */
    function cleanGloss(text) {
        return String(text || "").replace(/\s+/g, " ").trim().replace(/[\s.;:!?,…]+$/, "").toLowerCase();
    }

    /** Definitions: capital first letter, final period, no dangling "Para" before a verb. */
    function cleanDefinition(text) {
        let out = String(text || "").replace(/\s+/g, " ").trim();
        out = out.replace(/^para\s+(?=[\p{L}-]+(?:ar|er|ir|or|ar-se|er-se|ir-se)\b)/iu, "");
        if (!out) return "";
        out = out[0].toUpperCase() + out.slice(1);
        return /[.!?…)]$/.test(out) ? out : out + ".";
    }

    /** "prosperar · dar lucro · crescer vigorosamente" */
    function joinTop(words) {
        return words.map(cleanGloss).filter(Boolean).slice(0, 3).join(" · ");
    }

    /** Part of speech of a tap/target, for the header. */
    function targetPos(target, pick) {
        if (target.isPhrase) return phrasePos(target.senses);
        if (target.posHint === "verb" && target.form && target.form !== target.key) return "verb";    // "welled", "went"
        return pick?.pos || target.translations?.[0]?.[1] || target.senses?.[0]?.[0] || "";
    }

    /** Multi-word verbs are always "phrasal verb"; idioms keep their own label. */
    function phrasePos(senses) {
        const pos = String(senses?.[0]?.[0] || "").toLowerCase();
        return !pos || pos === "verb" || pos === "phrasal verb" ? "phrasal verb" : pos;
    }

    // Same levels as the ZWords decks (see LEVEL_ZIPF in tools/build_listen_index.py).
    const LEVEL_NAMES = ["Básico", "Pré-intermediário", "Intermediário", "Intermediário avançado", "Avançado", "Raro"];

    function levelLabel(level) {
        return level >= 1 && level <= 6 ? LEVEL_NAMES[level - 1] : "";
    }

    function headerLabel(headword, pos, level) {
        return [headword, posLabel(pos), levelLabel(level)].filter(Boolean).join(" · ");
    }

    /** Everything a saved word shows, computed the same way everywhere. */
    async function wordProfile(record) {
        const own = await Dict.entry(record.key).catch(() => null);
        const translations = translationsFor(record.phrase ? (record.lookup || record.key) : record.key, own);
        const senses = record.phrase ? (record.senses || []) : (own?.[1] || []);
        const pos = record.phrase
            ? phrasePos(senses)
            : (translations[0]?.[1] || senses[0]?.[0] || record.contexts.find(c => c.pos)?.pos || "");
        let top = translations.slice(0, 3).map(([text]) => text);
        if (!top.length) {
            top = [...new Set([...record.contexts].reverse().map(c => cleanGloss(c.gloss)).filter(Boolean))].slice(0, 3);
        }
        const allSenses = [...senses, ...(record.extra?.senses || [])];
        const level = own?.[3] || record.level || null;
        // Same rule as the balloon: translations, else the first definition.
        const summary = joinTop(top) || cleanDefinition(allSenses[0]?.[1]) || "";
        return { headword: record.headword, pos, level, top, summary, translations, senses: allSenses };
    }

    // ---------- a past form's translation in the past too ("controlled" → controlou) ----------
    const PT_PRETERITE = {
        ser: "foi", ir: "foi", ter: "teve", estar: "esteve", fazer: "fez", dizer: "disse", poder: "pôde",
        ver: "viu", vir: "veio", dar: "deu", saber: "soube", querer: "quis", "pôr": "pôs", por: "pôs",
        trazer: "trouxe", haver: "houve", caber: "coube", ler: "leu", crer: "creu", manter: "manteve",
        obter: "obteve", conter: "conteve", deter: "deteve", reter: "reteve", entreter: "entreteve",
        desfazer: "desfez", refazer: "refez", satisfazer: "satisfez", desdizer: "desdisse",
        contradizer: "contradisse", prever: "previu", rever: "reviu", convir: "conveio", intervir: "interveio",
        provir: "proveio", sobrevir: "sobreveio", propor: "propôs", compor: "compôs", supor: "supôs",
        dispor: "dispôs", expor: "expôs", impor: "impôs", opor: "opôs", repor: "repôs", depor: "depôs",
        transpor: "transpôs", requerer: "requereu", odiar: "odiou", passear: "passeou"
    };
    const PT_PARTICIPLE = {
        fazer: "feito", dizer: "dito", ver: "visto", vir: "vindo", escrever: "escrito", "pôr": "posto",
        por: "posto", abrir: "aberto", cobrir: "coberto", ganhar: "ganho", gastar: "gasto", pagar: "pago",
        morrer: "morto", desfazer: "desfeito", refazer: "refeito", satisfazer: "satisfeito", prever: "previsto",
        rever: "revisto", descobrir: "descoberto", propor: "proposto", compor: "composto", supor: "suposto",
        dispor: "disposto", expor: "exposto", impor: "imposto", opor: "oposto", repor: "reposto",
        depor: "deposto", aceitar: "aceito", eleger: "eleito", entregar: "entregue", acender: "aceso",
        prender: "preso", suspender: "suspenso", imprimir: "impresso", envolver: "envolvido"
    };
    // English past forms whose usual translation is not a plain preterite.
    const EN_PAST_PT = {
        booed: ["vaiou", "vaiado"],
        untied: ["desamarrou", "desamarrado"],
        polished: ["poliu", "polido"], recreated: ["recriou"], finalised: ["finalizou"],
        rejoined: ["voltou para"], unplugged: ["tirou da tomada"],
        seen: ["visto", "entendido"],
        thrown: ["jogado", "lançado", "dado (festa)"],
        threw: ["jogou", "lançou", "deu (festa)"],
        caught: ["pegou", "apanhou", "entendeu"],
        grown: ["crescido", "cultivado", "ficado"],
        grew: ["cresceu", "cultivou", "ficou"],
        dropped: ["deixou cair", "largou", "deixou (alguém)"],
        held: ["segurou", "manteve", "realizou"],
        saw: ["viu", "entendeu", "serra"],
        thought: ["pensou", "pensamento"],
        might: ["poderia", "força"],
        aged: ["envelheceu", "idoso"],
        dated: ["namorou", "antiquado"],
        respected: ["respeitou", "respeitado"],
        focused: ["focou", "focado"],
        drawn: ["desenhado", "empatado"],
        adopted: ["adotou", "adotado"],
        qualified: ["qualificou", "qualificado"],
        took: ["pegou", "levou"],
        bestrode: ["montou", "cavalgou"],
        striven: ["lutado", "esforçado"],
        lit: ["acendeu", "acendido"],
        disabled: ["desativou", "desabilitou"],
        bespoke: ["indicou", "encomendou"],
        clove: ["rachou", "partiu"],
        cleft: ["rachou", "partiu"],
        abode: ["permaneceu", "suportou"],
        crew: ["cantou"],
        disciplined: ["disciplinou", "disciplinado"],
        wounded: ["feriu", "ferido"],
        pursued: ["perseguiu", "buscou"],
        jammed: ["emperrou", "congestionou"],
        collapsed: ["desabou", "ruiu"],
        rammed: ["bateu", "socou"],
        coined: ["cunhou", "inventou"],
        booted: ["chutou", "expulsou"],
        crushed: ["esmagou", "amassou"],
        chilled: ["esfriou", "gelado"],
        sprayed: ["borrifou", "pulverizou"],
        fancied: ["gostou de"],
        led: ["liderou", "conduziu", "levou a"],
        sped: ["acelerou"],
        fed: ["alimentou"],
        bred: ["criou"],
        fled: ["fugiu"],
        bled: ["sangrou"],
        misled: ["enganou"],
        lain: ["deitado"],
        played: ["jogou", "tocou"],
        left: ["saiu", "deixou"],
        returned: ["voltou", "devolveu"],
        picked: ["escolheu", "pegou"],
        charged: ["cobrou", "carregou"],
        stood: ["ficou de pé", "aguentou"],
        saved: ["salvou", "economizou"],
        swore: ["jurou", "xingou"],
        cried: ["chorou", "gritou"],
        guessed: ["adivinhou", "achou"],
        appeared: ["apareceu", "pareceu"],
        developed: ["desenvolveu", "revelou"],
        sounded: ["soou", "pareceu"],
        drew: ["desenhou", "empatou"],
        pumped: ["bombeou", "empolgado"],
        pitted: ["opôs", "sem caroço"],
        stemmed: ["resultou de", "conteve"],
        relaxed: ["relaxou", "relaxado"],
        alarmed: ["alarmou", "alarmado"],
        moped: ["amuou"],
        read: ["leu"],
        dogged: ["perseguiu"],
        trapped: ["prendeu", "preso"],
        settled: ["resolveu", "instalou-se"],
        stripped: ["tirou a roupa", "despiu"],
        repented: ["arrependeu-se"],
        remarried: ["casou-se novamente"],
        delayed: ["atrasou", "atrasado"],
        wired: ["conectou"],
        shocked: ["chocou", "chocado"],
        guaranteed: ["garantiu", "garantido"],
        chambered: ["carregou"],
        established: ["estabeleceu", "estabelecido"],
        rushed: ["apressou-se", "apressado"],
        steamed: ["cozinhou no vapor", "vaporizou"],
        prepared: ["preparou", "preparado"],
        objected: ["opôs-se", "objetou"],
        framed: ["emoldurou", "incriminou"],
        reserved: ["reservou", "reservado"],
        failed: ["falhou", "reprovou"],
        mooned: ["devaneou"],
        mixed: ["misturou", "misto"],
        raised: ["levantou", "criou"],
        hosted: ["sediou", "hospedou"],
        stoned: ["apedrejou", "chapado"],
        troubled: ["incomodou", "perturbado"],
        bridged: ["uniu"],
        applied: ["aplicou", "candidatou-se"],
        remained: ["continuou", "ficou"],
        rose: ["subiu", "levantou-se"],
        touched: ["tocou", "comovido"],
        sprung: ["saltado"],
        spent: ["gastou", "passou"],
        toured: ["fez turnê", "viajou"],
        linked: ["conectou", "vinculou"],
        enjoyed: ["curtiu", "aproveitou", "gostou"],
        lost: ["perdeu", "perdido"],
        provided: ["forneceu", "desde que"],
        stuffed: ["encheu", "recheado"],
        grounded: ["aterrou", "de castigo"],
        broke: ["quebrou", "falido"],
        moved: ["moveu", "mudou-se"],
        aired: ["transmitiu", "arejou"],
        seasoned: ["temperou", "experiente"],
        sided: ["ficou do lado de"],
        headed: ["foi para", "chefiou"],
        pleased: ["agradou", "satisfeito"],
        teamed: ["uniu-se"],
        topped: ["superou"],
        found: ["encontrou", "achou"],
        worked: ["trabalhou", "funcionou"],
        looked: ["olhou", "pareceu"],
        used: ["usou", "costumava"],
  was: ["era", "foi", "estava"], were: ["era", "foram", "estavam"], been: ["sido", "estado"],
        had: ["teve", "tinha", "tomou (refeição)"], could: ["poderia", "podia", "conseguiu"], would: ["iria", "ia", "faria"],
        should: ["deveria"], did: ["fez"], got: ["pegou", "conseguiu", "ficou"],
        went: ["foi"], gone: ["ido"], made: ["fez", "feito", "ganhou (dinheiro)"], said: ["disse", "dito"],
        taken: ["pegado", "levado"], wanted: ["queria", "quis"],
        costed: ["orçou"], interested: ["interessou-se", "interessado"], based: ["baseou", "baseado"],
        experienced: ["vivenciou", "experiente"], released: ["lançou", "liberou"], damned: ["maldito", "condenou"],
        figured: ["descobriu", "imaginou"], stepped: ["pisou", "deu um passo"], bedded: ["deitou"],
        fired: ["demitiu", "atirou"], sexed: ["determinou o sexo"],
        fitted: ["cabido", "ajustado"], radioed: ["comunicou por rádio"], imaged: ["retratou"], lettered: ["rotulou"],
        drunk: ["bebido"], worn: ["usado", "vestido"], wondered: ["perguntou-se", "imaginou"],
        claimed: ["afirmou", "reivindicou"], expected: ["esperou", "esperado"], weighted: ["pesou", "ponderado"],
        joined: ["entrou em", "juntou-se"], sat: ["sentou", "sentou-se"], shopped: ["fez compras"],
        addressed: ["endereçou", "abordou"], gunned: ["atirou em"], pained: ["magoou"],
        born: ["nascido"], silvered: ["prateou"], skied: ["esquiou"], smarted: ["ardeu"], squared: ["elevou ao quadrado"],
        profiled: ["traçou o perfil"], seated: ["sentou", "sentado"], spirited: ["animado"], handled: ["lidou com", "manuseou"],
        gardened: ["cuidou do jardim"], ironed: ["passou a ferro"], suited: ["combinou", "conveio"], busied: ["ocupou-se"],
        dressed: ["vestiu-se", "vestido"], worried: ["preocupou-se", "preocupado"], surprised: ["surpreendeu", "surpreso"],
        stressed: ["estressou", "estressado"], limited: ["limitou", "limitado"], armed: ["armou", "equipou"],
        crowded: ["lotou", "lotado"], lay: ["deitou", "deitou-se"], stuck: ["grudou", "preso"], wound: ["enrolou"],
        shot: ["atirou", "tiro"], bore: ["suportou", "carregou"], fixed: ["consertou", "fixo"], gifted: ["presenteou", "talentoso"],
        soloed: ["fez solo"], circled: ["circulou"], belled: ["pôs um sino"], tooled: ["equipou"], stricken: ["atingido"],
        mistaken: ["confundido", "enganado"], concerned: ["preocupou", "preocupado"], determined: ["determinou", "determinado"],
        supposed: ["supôs", "suposto", "deveria (supposed to)"], hanged: ["enforcou"], afforded: ["teve condições", "proporcionou"], attended: ["frequentou", "compareceu"],
        exercised: ["exercitou-se", "exerceu"], nicked: ["roubou"], streamed: ["transmitiu"], bonded: ["uniu-se"],
        faked: ["fingiu", "falsificou"], tended: ["costumava", "cuidou de"], patterned: ["estampou"], crashed: ["bateu", "travou"],
        packed: ["fez as malas", "lotado"], advanced: ["avançou", "avançado"], detailed: ["detalhou", "detalhado"],
        quitted: ["largado", "desistido"], pantsed: ["abaixou a calça"], coaled: ["abasteceu de carvão"], cabled: ["telegrafou"],
        retailed: ["vendeu no varejo"], trended: ["virou tendência"], caked: ["empastou"], greyed: ["ficou grisalho"],
        capped: ["limitou", "cobriu"], showered: ["tomou banho"],
        transitioned: ["fez a transição"], referred: ["referiu-se", "encaminhou"], burnt: ["queimou", "queimado"],
        managed: ["gerenciou", "conseguiu"], tied: ["amarrou", "empatou"], celebrated: ["comemorou", "famoso"],
        ghosted: ["sumiu", "assombrou"], bade: ["disse"], belted: ["afivelou"], buttered: ["passou manteiga"],
        layered: ["dispôs em camadas"], benched: ["deixou no banco"], medaled: ["ganhou medalha"],
        paced: ["andou de um lado para o outro"], landscaped: ["fez paisagismo"], cottoned: ["entendeu"],
        leathered: ["surrou"], boomed: ["prosperou", "ribombou"], shaken: ["sacudido", "abalado"],
        married: ["casou", "casado"], engaged: ["engajou", "noivo"], committed: ["cometeu", "comprometido"],
        deserted: ["abandonou", "deserto"], hooked: ["fisgou", "viciado"],
        soled: ["pôs sola"], slaved: ["deu duro"], defaulted: ["deu calote"], jetted: ["viajou de jato"],
        convinced: ["convenceu"], powdered: ["pulverizou"], varied: ["variou", "variado"],
        related: ["relacionou", "relacionado"], copyrighted: ["registrou direitos autorais"],
        bit: ["mordeu", "picou"], screwed: ["parafusou", "ferrou-se"],
        cropped: ["cortou", "cortado"], tweeted: ["tuitou"], fleshed: ["detalhou"], bugged: ["incomodou", "grampeou"],
        privileged: ["privilegiado"], biased: ["influenciou", "tendencioso"],
        compounded: ["agravou", "compôs"], barreled: ["disparou"], souped: ["turbinou"], strained: ["forçou", "tenso"],
        blanked: ["deu branco", "ignorou"], plugged: ["conectou", "tapou"], lectured: ["deu palestra", "deu sermão"],
        blessed: ["abençoou", "abençoado"],
        urged: ["insistiu", "instou"], allied: ["aliou-se"], bucketed: ["choveu forte"], inked: ["assinou", "entintou"],
        dolled: ["arrumou-se"], dove: ["mergulhou"], accomplished: ["realizou", "talentoso"],
        scared: ["assustou", "assustado"],
        harvested: ["colheu"], pilled: ["fez bolinha"], chinned: ["fez barra"], needled: ["provocou", "agulhou"],
        preyed: ["atacou", "caçou"], gutted: ["eviscerou", "arrasado"], tired: ["cansou", "cansado"],
        retired: ["aposentou-se", "aposentado"], satisfied: ["satisfez", "satisfeito"],
        waded: ["atravessou a água"], previewed: ["pré-visualizou"], pasted: ["colou"], pencilled: ["escreveu a lápis"],
        fared: ["saiu-se"], glanced: ["deu uma olhada"], pioneered: ["foi pioneiro"], ground: ["moeu", "chão"],
        bored: ["entediou", "entediado"], delighted: ["encantou", "encantado"], impressed: ["impressionou", "impressionado"],
        spooned: ["serviu com colher"], regulated: ["regulou"], relaid: ["recolocou"], disliked: ["não gostou"],
        terraced: ["fez terraços"], curtained: ["cobriu com cortina"], fatigued: ["cansou"],
        distinguished: ["distinguiu", "ilustre"], outraged: ["indignou", "indignado"],
        humoured: ["fez a vontade"], glued: ["colou"], cubed: ["cortou em cubos"], microwaved: ["esquentou no micro-ondas"],
        backpacked: ["viajou de mochila"], replayed: ["repetiu"], drifted: ["ficou à deriva"], underwent: ["passou por"],
        undergone: ["passado por"], prejudiced: ["prejudicou"], doomed: ["condenou", "condenado"],
        exhausted: ["esgotou", "exausto"], spoiled: ["estragou", "mimado"], spoilt: ["estragou", "mimado"],
        restricted: ["restringiu", "restrito"], neglected: ["negligenciou", "abandonado"], forged: ["forjou", "falsificado"],
        flushed: ["deu descarga", "corado"],
        relieved: ["aliviou", "aliviado"], scarred: ["marcou", "marcado"], disadvantaged: ["prejudicou"],
        armoured: ["blindou"], bound: ["amarrou", "ligou"], bummed: ["mendigou", "chateado"],
        distracted: ["distraiu", "distraído"], thrilled: ["emocionou", "empolgado"], accused: ["acusou", "acusado"],
        attached: ["anexou", "apegado"],
        apprenticed: ["foi aprendiz"], finned: ["pôs barbatanas"], graveled: ["cobriu de cascalho"],
        pranked: ["pregou uma peça"], scooped: ["pegou com concha"], deprived: ["privou", "carente"],
        stranded: ["encalhou", "ilhado"], confused: ["confundiu", "confuso"],
        disappointed: ["decepcionou", "decepcionado"], addicted: ["viciou", "viciado"], pooped: ["fez cocô", "exausto"],
        wigged: ["surtou"], faxed: ["enviou por fax"], flawed: ["danificou"], disgusted: ["enojou", "enojado"],
        handicapped: ["prejudicou", "deficiente"], isolated: ["isolou", "isolado"], refreshed: ["atualizou", "revigorado"], motivated: ["motivou", "motivado"],
        shampooed: ["lavou com xampu"], garnered: ["reuniu"], orphaned: ["ficou órfão"], overdosed: ["teve overdose"],
        autopsied: ["fez autópsia"], crusaded: ["fez campanha"], sponged: ["limpou com esponja"],
        disturbed: ["perturbou", "perturbado"], discouraged: ["desencorajou", "desanimado"],
        offended: ["ofendeu", "ofendido"], fulfilled: ["cumpriu", "realizado"],
        gotten: ["pegado", "conseguido", "ficado"], lived: ["morou", "viveu"], told: ["contou", "disse", "informou"],
        called: ["ligou", "chamou"], ordered: ["pediu", "ordenou", "encomendou"],
        faced: ["enfrentou", "encarou", "confrontou"], talked: ["conversou", "falou", "discutiu"],
        met: ["conheceu", "encontrou", "atendeu"], missed: ["sentiu falta", "perdeu", "errou"],
        pressed: ["apertou", "pressionou", "prensou"], taxed: ["taxou", "tributou", "sobrecarregou"],
        listened: ["escutou", "ouviu"], noted: ["observou", "anotou", "notou"], doubled: ["dobrou", "duplicou"],
        crossed: ["atravessou", "cruzou"], contacted: ["entrou em contato", "contatou"],
        welcomed: ["recebeu", "acolheu", "saudou"], wore: ["usou", "vestiu", "desgastou"],
        damaged: ["estragou", "danificou"], noticed: ["percebeu", "notou", "reparou"],
        featured: ["destacou", "apresentou", "incluiu"], prevented: ["evitou", "impediu", "preveniu"],
        appreciated: ["agradeceu", "apreciou", "valorizou"], guarded: ["protegeu", "guardou", "vigiou"],
        ensured: ["garantiu", "assegurou"], emailed: ["mandou e-mail", "enviou e-mail"],
        appealed: ["apelou", "recorreu", "atraiu"], pooled: ["reuniu", "juntou"], scheduled: ["agendou", "programou"],
        abused: ["maltratou", "abusou"], performed: ["realizou", "executou", "atuou"],
        secured: ["garantiu", "assegurou", "fixou"], displayed: ["mostrou", "exibiu"], assumed: ["supôs", "assumiu"],
        briefed: ["instruiu", "informou", "resumiu"], witnessed: ["presenciou", "testemunhou", "assistiu"],
        mirrored: ["refletiu", "espelhou"], encouraged: ["incentivou", "encorajou"],
        tagged: ["marcou", "etiquetou", "rotulou"], comforted: ["consolou", "confortou", "aliviou"],
        regretted: ["arrependeu-se", "lamentou"], robbed: ["assaltou", "roubou"],
        steadied: ["acalmou", "firmou", "estabilizou"], relied: ["dependeu", "confiou"],
        slipped: ["deslizou", "escorregou"], submitted: ["enviou", "submeteu", "apresentou"],
        overcame: ["superou", "venceu"], tuned: ["afinou", "sintonizou", "ajustou"], forgave: ["perdoou", "desculpou"],
        forgiven: ["perdoado", "desculpado"], sheltered: ["protegeu", "abrigou"],
        upgraded: ["melhorou", "atualizou"], climbed: ["subiu", "escalou", "trepou"],
        cruised: ["navegou", "cruzou"], snapped: ["quebrou", "estalou", "fotografou"],
        patched: ["consertou", "remendou"], preserved: ["preservou", "conservou"],
        traced: ["rastreou", "traçou", "decalcou"], rivaled: ["competiu", "rivalizou"], leased: ["alugou", "arrendou"],
        apologised: ["pediu desculpas", "desculpou-se"], yielded: ["cedeu", "rendeu"],
        tortured: ["atormentou", "torturou", "supliciou"], abstracted: ["resumiu", "abstraiu"],
        leaned: ["inclinou", "apoiou-se"], leant: ["inclinou", "apoiou-se"],
        breached: ["rompeu", "violou", "infringiu"], smashed: ["quebrou", "esmagou", "destruiu"],
        tendered: ["apresentou", "ofereceu", "entregou"], merited: ["valeu", "mereceu"],
        assured: ["garantiu", "assegurou"], cheated: ["enganou", "trapaceou", "colar"],
        cheered: ["torceu", "aplaudiu", "animou"], begged: ["pediu", "implorou", "mendigou"],
        bounced: ["saltou", "quicou", "rebateu"], sailed: ["velejou", "navegou"],
        whipped: ["bateu", "chicoteou", "açoitou"], arranged: ["organizou", "arranjou", "combinou"],
        borrowed: ["emprestou", "pediu emprestado"], dashed: ["arremessou", "correu"],
        insulted: ["ofendeu", "insultou", "ultrajou"], probed: ["investigou", "sondou"],
        proposed: ["sugeriu", "propôs"], uploaded: ["enviou", "carregou", "subiu"], adapted: ["ajustou", "adaptou"],
        bumped: ["esbarrou", "bateu", "colidiu"], cautioned: ["advertiu", "avisou", "preveniu"],
        clashed: ["entrou em conflito", "colidiu", "bateu"], resigned: ["renunciou", "demitiu-se"],
        enforced: ["fez cumprir", "impôs"], peed: ["fez xixi", "urinou"],
        bargained: ["negociou", "barganhou", "pechinchou"], leapt: ["pulou", "saltou"], emerged: ["surgiu", "emergiu"],
        rigged: ["fraudou", "manipulou", "equipou"], splashed: ["respingou", "espirrou", "chapinhou"],
        uttered: ["pronunciou", "proferiu", "emitiu"], yelled: ["berrou", "gritou", "urrou"],
        decayed: ["apodreceu", "decaiu"], implied: ["insinuou", "implicou", "sugeriu"],
        pardoned: ["desculpou", "perdoou"], persuaded: ["convenceu", "persuadiu"], accorded: ["concedeu", "concordou"],
        confronted: ["enfrentou", "confrontou"], modified: ["alterou", "modificou"],
        rendered: ["tornou", "renderizou", "prestou"], chopped: ["picou", "cortou", "talhou"],
        bypassed: ["desviou", "contornou", "evitou"], reckoned: ["achou", "calculou", "supôs"],
        notified: ["avisou", "notificou"], towed: ["puxou", "rebocou", "arrastou"],
        saluted: ["cumprimentou", "saudou"], slacked: ["relaxou", "afrouxou"], overlapped: ["coincidiu", "sobrepôs"],
        harnessed: ["atrelou", "aproveitou", "controlou"], interned: ["estagiou", "internou", "confinou"],
        tutored: ["deu aulas", "ensinou", "orientou"], disregarded: ["desconsiderou", "ignorou"],
        fetched: ["trouxe", "buscou", "pegou"], brewed: ["preparou", "fermentou", "infusou"],
        levered: ["ergueu", "alavancou"], awaited: ["esperou", "aguardou"],
        flicked: ["folheou", "estalou", "chicoteou"], pleaded: ["implorou", "suplicou", "alegou"],
        pled: ["implorou", "suplicou", "alegou"], warped: ["deformou", "empenou", "distorceu"],
        comprised: ["incluiu", "compreendeu"], presumed: ["supôs", "presumiu"], attained: ["alcançou", "atingiu"],
        chanted: ["entoou", "cantou", "recitou"], congratulated: ["felicitou", "parabenizou"],
        hummed: ["zumbiu", "cantarolou", "murmurou"], nominated: ["indicou", "nomeou"], purged: ["expurgou", "purgou"],
        commuted: ["comutou", "deslocou-se", "viajou"], vowed: ["prometeu", "jurou"],
        amended: ["alterou", "emendou", "corrigiu"], blurred: ["borrou", "embaçou", "desfocou"],
        knew: ["soube", "conheceu"], known: ["sabido", "conhecido"]
    };

    // Words ending like an infinitive that are not verbs.
    const PT_NOT_VERBS = new Set(["similar", "familiar", "popular", "particular", "regular", "singular", "peculiar",
        "militar", "lugar", "mar", "bar", "par", "polar", "solar", "lunar", "escolar", "celular", "nuclear", "exemplar",
        "auxiliar", "titular", "vulgar", "angular", "circular", "muscular", "secular", "molecular", "linear", "ímpar",
        "ar", "dólar", "açúcar", "colher", "mulher", "elixir", "lar", "altar", "luar", "milhar", "pilar", "colar",
        "estar-se", "talher", "ter-se", "major", "menor", "maior", "melhor", "pior", "cor", "dor",
        "amor", "flor", "valor", "calor", "senhor", "favor", "autor", "ator", "motor", "setor", "sabor", "humor",
        "interior", "exterior", "superior", "inferior", "anterior", "posterior", "posterior", "redor", "tumor", "vapor"]);

    /** "controlar" → "controlou" (or "controlado"); "desistir de" → "desistiu de"; null if not a verb. */
    function conjugatePast(text, participle) {
        const words = String(text || "").trim().split(/\s+/);
        const match = words[0]?.match(/^([a-zçãõáéíóúâêô]+?)(-(?:se|me|lhe|o|a))?$/i);
        if (!match) return null;
        const verb = match[1].toLowerCase();
        const clitic = match[2] || "";
        if (!/(?:ar|er|ir|or|ôr)$/.test(verb) || verb.length < 3 || PT_NOT_VERBS.has(verb)) return null;
        if (/or$/.test(verb) && !/p[oô]r$/.test(verb)) return null;           // "valor", "motor": only -por verbs
        // Compounds of irregular verbs: "abster" → absteve, "intervir" → interveio, "descrever" → descrito.
        const compound = (table, list) => {
            const base = list.find(([pre, root]) => verb === pre + root && table[root]);
            return base ? base[0] + table[base[1]] : "";
        };
        const PRE_IRREGULAR = [...["abs", "con", "de", "entre", "man", "ob", "re", "sus"].map(p => [p, "ter"]),
            ...["inter", "pro", "con", "ad", "sobre"].map(p => [p, "vir"]),
            ...["pre", "ante", "entre", "re"].map(p => [p, "ver"]),
            ...["des", "re", "satis", "lique", "putre", "estupe"].map(p => [p, "fazer"]),
            ...["pre", "contra", "ben", "mal"].map(p => [p, "dizer"]),
            ...["re"].map(p => [p, "trazer"])];
        const PRE_PARTICIPLE = [...PRE_IRREGULAR.filter(([, r]) => r !== "ter"),
            ...["en", "des", "redes", "re"].map(p => [p, "cobrir"]),
            ...["boqui", "re", "entre"].map(p => [p, "abrir"]),
            ...["re"].map(p => [p, "imprimir"])];
        let out;
        if (participle) {
            out = PT_PARTICIPLE[verb] || compound(PT_PARTICIPLE, PRE_PARTICIPLE) || verb.replace(/screver$/, "scrito").replace(/^.*[^o]$/, "") || (verb.endsWith("ar") ? verb.slice(0, -2) + "ado" : verb.endsWith("or") || verb.endsWith("ôr") ? verb.slice(0, -2) + "osto" : /(?:[aeo]|[^gq]u)ir$/.test(verb) ? verb.slice(0, -2) + "ído" : verb.slice(0, -2) + "ido");
        } else {
            out = PT_PRETERITE[verb] || compound(PT_PRETERITE, PRE_IRREGULAR) || (verb.endsWith("ar") ? verb.slice(0, -2) + "ou"
                : verb.endsWith("er") ? verb.slice(0, -2) + "eu"
                : verb.endsWith("ir") ? verb.slice(0, -2) + "iu"
                : verb.slice(0, -2) + "ôs");
        }
        // Hyphen form, as in the infinitives: "aproximou-se".
        return [participle ? out : out + clitic, ...words.slice(1)].join(" ");
    }

    /** The target's translations moved to the past; the base form's ones when none is a verb. */
    // What the list and the audio say for each past form: { "went": "foi", "had": "teve · tomou (refeição)" }.
    let pastPt = {};
    fetch("data/listen/past_pt.json?v=305").then(r => r.json()).then(d => { pastPt = d; }).catch(() => {});
    function pastTexts(target, texts) {
        if (!target.pastKind) return texts;
        if (pastPt[target.form]) return pastPt[target.form].split(" · ");
        const fixed = EN_PAST_PT[target.form];
        if (fixed) return fixed;
        const out = [...new Set(texts.map(t => conjugatePast(t, target.pastKind === "pp")).filter(Boolean))];
        return out.length ? out : texts;
    }

    let homophones = null;         // word (or "read|past") → [[same-sounding word, translation], ...]
    function loadHomophones() {
        if (!homophones) homophones = fetch("data/listen/homophones.json?v=327").then(r => r.json()).catch(() => { homophones = null; return {}; });
        return homophones;
    }
    // word -> family head, for the family button on the word card
    let familyIndex = null;
    function loadFamilyIndex() {
        if (!familyIndex) familyIndex = fetch("data/family_index.json?v=76").then(r => r.json()).catch(() => { familyIndex = null; return {}; });
        return familyIndex;
    }
    // head -> family (groups of related words), shown inside the word card
    let familiesData = null;
    function loadFamilies() {
        if (!familiesData) familiesData = fetch("data/families.json?v=70").then(r => r.json()).then(list => {
            const map = {};
            for (const f of list) map[f.h] = f;
            return map;
        }).catch(() => { familiesData = null; return {}; });
        return familiesData;
    }
    // word -> word class of its main meaning (v, s, a, d, o), shared with the game
    let posTable = null;
    function loadPosTable() {
        if (!posTable) posTable = fetch("data/game/pos.json?v=65").then(r => r.json()).catch(() => { posTable = null; return {}; });
        return posTable;
    }
    const POS_GROUP = { v: "conj", s: "subst", a: "adj", d: "adv", o: "other" };
    const FAMILY_GROUPS = { conj: "Verbo", subst: "Substantivos", adj: "Adjetivos", adv: "Advérbios", pref: "Prefixos" };
    const FAMILY_OPEN_KEY = "zwl_card_family_open";
    const AFFIX_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3h4a1 1 0 0 1 1 1v1.5a2 2 0 1 0 4 0V4h1a1 1 0 0 1 1 1v4h-1.5a2 2 0 1 0 0 4H21v6a1 1 0 0 1-1 1h-6v-1.5a2 2 0 1 0-4 0V20H4a1 1 0 0 1-1-1v-6h1.5a2 2 0 1 0 0-4H3V5a1 1 0 0 1 1-1h5a1 1 0 0 1 1-1z"/></svg>';
    const FAMILY_LAYERS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 8l10 5 10-5-10-5z"/><path d="m2 13 10 5 10-5"/><path d="m2 17.5 10 5 10-5" opacity=".55"/></svg>';
    const FAMILY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a2.5 2.5 0 0 1 1 4.79V10h4a2 2 0 0 1 2 2v2.21a2.5 2.5 0 1 1-2 0V12h-4v2.21a2.5 2.5 0 1 1-2 0V12H7v2.21a2.5 2.5 0 1 1-2 0V12a2 2 0 0 1 2-2h4V7.79A2.5 2.5 0 0 1 12 3z"/></svg>';
    /** The word and its regular forms in a sentence: make → make, makes, making, made is its own row. */
    function wordFormsRegex(word) {
        const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const w = String(word).toLowerCase();
        const forms = new Set([w, w + "s", w + "es", w + "ing", w + "ed", w + "d", w + "'s"]);
        if (/e$/.test(w)) forms.add(w.slice(0, -1) + "ing");
        if (/[^aeiou]y$/.test(w)) { forms.add(w.slice(0, -1) + "ies"); forms.add(w.slice(0, -1) + "ied"); }
        if (/[^aeiou][aeiou][bdgklmnprt]$/.test(w)) { forms.add(w + w.slice(-1) + "ing"); forms.add(w + w.slice(-1) + "ed"); }
        if (/ie$/.test(w)) forms.add(w.slice(0, -2) + "ying");
        const alt = [...forms].sort((a, b) => b.length - a.length).map(esc).join("|");
        return new RegExp(`(?<![A-Za-z'])(${alt})(?![A-Za-z])`, "i");
    }
    // Example sentences: { "lost|past": [["perdeu", "She lost her keys.", "Ela perdeu as chaves."], …] }
    let examples = null;
    function loadExamples() {
        if (!examples) examples = fetch("data/listen/examples.json?v=337").then(r => r.json()).catch(() => { examples = null; return {}; });
        return examples;
    }
    // The ZWords vocabulary (the reviewed word list): is a tapped word in it?
    let vocab = null;
    function loadVocab() {
        if (!vocab) vocab = fetch("data/listen/vocab.json?v=117").then(r => r.json()).then(list => new Set(list)).catch(() => { vocab = null; return null; });
        return vocab;
    }
    /** true / false, or null while the list cannot be read (offline on first use). */
    async function inVocab(...words) {
        const set = await loadVocab();
        if (!set) return null;
        return words.filter(Boolean).some(w => set.has(String(w).toLowerCase()));
    }

    // Words tapped that are NOT in the vocabulary, kept for creating cards later.
    const OUT_KEY = "zwords-fora-vocabulario";
    const OutOfVocab = {
        all() {
            try { return JSON.parse(localStorage.getItem(OUT_KEY) || "{}"); } catch (e) { return {}; }
        },
        add(word, sentence, translation) {
            const w = String(word || "").toLowerCase();
            if (!w) return;
            const list = this.all();
            const now = new Date().toISOString();
            const item = list[w] || { word: w, count: 0, first: now, sentences: [] };
            item.count += 1;
            item.last = now;
            if (sentence && !item.sentences.some(x => x.en === sentence) && item.sentences.length < 3) {
                item.sentences.push({ en: sentence, pt: translation || "" });
            }
            list[w] = item;
            try { localStorage.setItem(OUT_KEY, JSON.stringify(list)); } catch (e) { /* ignore */ }
        },
        /** Still outside the vocabulary (words added to it later drop out of the list). */
        async current() {
            const set = await loadVocab();
            const items = Object.values(this.all());
            return set ? items.filter(i => !set.has(i.word)) : items;
        }
    };

    /** "soa como two (dois) · too (também)" */
    function soundsLike(list) {
        return list?.length ? `soa como ${list.map(([w, pt]) => `${w} (${pt})`).join(" · ")}` : "";
    }

    let pastTable = null;          // English past form → [base, "past" | "pp" | "both"] (real forms only)
    function loadPastTable() {
        if (!pastTable) {
            pastTable = fetch("data/listen/speak_past.json?v=351").then(r => r.json())
                .then(data => Object.fromEntries([
                    ...(data.regular || []).map(row => [row[2], [row[0], "past", row[1]]]),
                    ...(data.irregular || []).map(row => [row[2], [row[0], row[5], row[1]]])
                ]))
                .catch(() => { pastTable = null; return {}; });
        }
        return pastTable;
    }
    const loadPastKinds = () => loadPastTable().then(table => Object.fromEntries(Object.entries(table).map(([form, [, kind]]) => [form, kind])));

    const SUBJECTS = new Set(["i", "you", "we", "they", "he", "she", "it", "who", "people"]);
    const VERB_BEFORE = new Set(["to", "can", "could", "will", "would", "should", "must", "might", "may", "shall",
        "do", "does", "did", "don't", "doesn't", "didn't", "can't", "couldn't", "won't", "wouldn't", "shouldn't",
        "i'll", "you'll", "we'll", "they'll", "he'll", "she'll", "i'd", "you'd", "we'd", "they'd", "let's", "just", "never", "always"]);
    const NOUN_BEFORE = new Set(["the", "a", "an", "this", "that", "these", "those", "my", "your", "his", "her",
        "its", "our", "their", "some", "any", "every", "each", "no", "of"]);

    /** Context around the tapped word: likely part of speech and the subject before a verb. */
    function contextHint(tokens, index) {
        const previous = tokens[index - 1]?.w || "";
        if (SUBJECTS.has(previous)) return { pos: "verb", lead: tokens[index - 1].w };
        if (VERB_BEFORE.has(previous)) return { pos: "verb", lead: "" };
        if (NOUN_BEFORE.has(previous)) return { pos: "noun", lead: "" };
        return { pos: "", lead: "" };
    }

    function hintFields(tokens, index) {
        const hint = contextHint(tokens, index);
        return { posHint: hint.pos, lead: hint.lead };
    }

    /** "We sat on the [bank] of the river": brackets around the expression. */
    function markSentence(tokens, first, last) {
        return tokens.map((token, i) => {
            let text = token.t;
            if (i === first || i === last) {
                const match = text.match(WORD_RE);
                if (match) {
                    const before = text.slice(0, match.index);
                    const word = match[0];
                    const after = text.slice(match.index + word.length);
                    text = before + (i === first ? "[" : "") + word + (i === last ? "]" : "") + after;
                }
            }
            return text;
        }).join(" ");
    }

    /** What Google put inside the brackets: the expression's translation in this sentence. */
    function extractMarked(translation) {
        const found = String(translation || "").match(/\[([^\[\]]{1,80})\]/);
        if (!found) return "";
        const text = found[1].replace(/^[\s"“”'.,;:!?¿¡-]+|[\s"“”'.,;:!?¿¡-]+$/g, "");
        return text && text.split(/\s+/).length <= 8 ? text : "";
    }

    /** Rejects a "translation" that is just the English words left untouched. */
    function usefulMarked(text, englishTokens) {
        if (!text) return "";
        const english = new Set(englishTokens.map(t => t.w).filter(Boolean));
        const words = foldedWords(text, 1);
        return words.length && words.every(w => english.has(w)) ? "" : text;
    }

    /** What a tap means: a phrasal verb/expression around the word, or the word itself. */
    async function resolveTarget(tokens, index) {
        const phrase = await Phrasal.find(tokens, index).catch(() => null);
        if (phrase) {
            const own = await Dict.entry(phrase.key).catch(() => null);
            return { ...phrase, tokens, translations: translationsFor(phrase.lookup || phrase.key, own) };
        }
        const form = tokens[index].w;
        let { key, entry } = await Dict.lemma(form);
        const hint = contextHint(tokens, index);
        // "welled", "went": a past form of the base is the verb, not "well" the adverb.
        let pastKind = null;
        if (hint.pos !== "noun" && key !== form && entry && (/ed$/.test(form) || (await Dict.forms())[form] === key)
            && (entry[1].some(([pos]) => String(pos).toLowerCase() === "verb") || (entry[2] || []).some(([, pos]) => pos === "verb"))) {
            if (!hint.pos) hint.pos = "verb";
            pastKind = /ed$/.test(form) ? "past" : ((await loadPastKinds())[form] || "past");
        }
        if (key !== form && hint.pos === "noun" && /(?:ing|ed)$/.test(form)) {
            const own = await Dict.entry(form).catch(() => null);      // "the meeting", "a painting"
            if (own) { key = form; entry = own; }
        }
        // "found" is a word ("fundar") and the past of "find" ("encontrou"): both readings.
        let alsoPast = null;
        if (!pastKind && key === form && hint.pos !== "noun") {
            const row = (await loadPastTable())[form];
            if (row && row[0] !== form) {
                const baseEntry = await Dict.entry(row[0]).catch(() => null);
                const list = translationsFor(row[0], baseEntry)
                    .filter(([text, pos]) => (pos === "verb" || !pos) && conjugatePast(text, false));
                if (list.length) alsoPast = { base: row[0], kind: row[1] === "pp" ? "pp" : "past", translations: list };
                // "upped" has its own entry ("aumentar"): it is a past form, so its verbs go to the past.
                else {
                    pastKind = row[1] === "pp" ? "pp" : "past";
                    if (!hint.pos) hint.pos = "verb";
                }
            }
        }
        // "thriving": its own translations ("próspero") first, then those of "thrive".
        const formEntry = form !== key ? await Dict.entry(form).catch(() => null) : null;
        const seen = new Set();
        const translations = [...(formEntry?.[2] || []), ...translationsFor(key, entry)]
            .filter(([text]) => !seen.has(text) && seen.add(text));
        return {
            isPhrase: false,
            pastKind,
            alsoPast,
            posHint: hint.pos,
            lead: hint.lead,
            key,
            headword: entry ? entry[0] : key,
            form,
            lookup: key,
            senses: entry ? entry[1] : [],
            translations,
            level: entry?.[3] || formEntry?.[3] || null,
            positions: [index],
            tokens
        };
    }

    /**
     * The fixed dictionary's translations, most used first; the one that
     * appears in the sentence translation (if known) goes first, then those
     * of the likely part of speech.
     */
    function pickTranslations(target, sentenceTranslation) {
        const list = target.translations || [];
        const translated = fold(sentenceTranslation);
        const hinted = target.posHint || "";
        const fits = ([text]) => {
            const words = foldedWords(text, 3);
            return Boolean(translated) && words.length > 0 && words.every(w => translated.includes(stem(w)));
        };
        const contextual = list.find(fits) || null;
        const rest = list.filter(item => item !== contextual);
        const ordered = [
            ...(contextual ? [contextual] : []),
            ...(hinted ? rest.filter(([, pos]) => pos === hinted) : []),
            ...(hinted ? rest.filter(([, pos]) => pos !== hinted) : rest)
        ];
        if (target.alsoPast) {
            // Both readings, past first: "found" → encontrou · fundar · achou.
            const past = pastTexts({ pastKind: target.alsoPast.kind, form: target.form },
                target.alsoPast.translations.map(([text]) => text));
            const own = ordered.map(([text]) => text);
            const top = [...new Set([past[0], own[0], past[1], own[1], past[2]].filter(Boolean))].slice(0, 3);
            return { contextual: "", top, pos: ordered[0]?.[1] || "verb" };
        }
        if (target.pastKind) {
            // "controlled": controlou · dominou · comandou (only the verb meanings, in the past).
            const verbs = ordered.filter(([, pos]) => pos === "verb" || !pos).map(([text]) => text);
            const top = pastTexts(target, verbs.length ? verbs : ordered.map(([text]) => text)).slice(0, 3);
            return {
                contextual: contextual && (contextual[1] === "verb" || !contextual[1]) ? top[0] : "",
                top,
                pos: "verb"
            };
        }
        return {
            contextual: contextual ? contextual[0] : "",
            top: ordered.slice(0, 3).map(([text]) => text),
            pos: contextual ? contextual[1] : (ordered[0]?.[1] || "")
        };
    }

    /**
     * Meaning of the tap in this sentence. The fixed dictionary always
     * answers (offline); with `network`, one extra request translates the
     * sentence with the expression in [brackets] for the exact contextual
     * word ("Ela [desistiu] de fumar").
     */
    /**
     * The AI's collocation, kept only if its words (except small ones like "a")
     * are really in this sentence and it is more than the tapped expression.
     */
    function realCollocation(found, target) {
        if (!found?.phrase) return null;
        const words = String(found.phrase).toLowerCase().split(/\s+/).filter(Boolean);
        if (words.length < 2) return null;
        // An expression (phrasal verb…) shows it only when it brings more words of the sentence.
        if (target.isPhrase && words.length <= String(target.form || target.key || "").split(/\s+/).length) return null;
        const sentence = new Set();
        (target.tokens || []).forEach(t => t.w && Dict.quickBases(t.w).forEach(b => sentence.add(b)));
        const content = words.filter(w => !["a", "an", "the", "to", "of", "one's", "someone", "something", "sb", "sth"].includes(w));
        if (!content.length || !content.every(w => sentence.has(w) || [...sentence].some(b => Dict.quickBases(w).includes(b)))) return null;
        return { phrase: found.phrase, translation: cleanGloss(found.translation) };
    }

    async function explainTarget(target, sentenceTranslation, { network = true, urgent = false } = {}) {
        // The AI is asked at once (the slow part); the dictionary is fetched meanwhile.
        let answerPromise = null;
        if (network && target.tokens && target.positions?.length) {
            const sentenceText = target.tokens.map(t => t.t).join(" ");
            const phrase = target.positions
                .map(i => String(target.tokens[i]?.t || "").replace(/^[^\p{L}\p{N}'’]+|[^\p{L}\p{N}'’]+$/gu, ""))
                .filter(Boolean).join(" ");
            answerPromise = Translate.meaning(sentenceText, phrase, { urgent }).catch(() => null);
        }
        if (network && !target.translations?.length) {
            target.translations = (await WikiTranslations.get(target.lookup || target.key).catch(() => null)) || [];
        }
        let contextual = "";
        let alternatives = [];
        let aiPos = "";
        let collocation = null;
        if (answerPromise) {
            // Our translator's AI: how this word/expression is translated IN this sentence.
            const first = target.positions[0];
            const last = target.positions[target.positions.length - 1];
            const answer = await answerPromise;
            const useful = (answer?.meanings || [])
                .map(m => usefulMarked(cleanGloss(m), target.tokens.slice(first, last + 1)))
                .filter(Boolean);
            contextual = useful[0] || "";
            alternatives = useful.slice(1);
            aiPos = answer?.pos || "";
            collocation = realCollocation(answer?.collocation, target);
        }
        const english = new Set([
            ...String(target.form || "").split(" "), ...String(target.lookup || "").split(" "), target.key
        ].filter(Boolean).map(w => fold(w)));
        const untranslated = text => {
            const words = foldedWords(text, 1);
            return !words.length || words.every(w => english.has(w));
        };

        const pick = pickTranslations(target, sentenceTranslation);
        let gloss = contextual || pick.contextual || pick.top[0] || "";
        if (untranslated(gloss)) gloss = "";
        gloss = cleanGloss(gloss);
        if (target.pastKind && gloss && !contextual) gloss = pastTexts(target, [gloss])[0] || gloss;
        if (target.pastKind && contextual && !EN_PAST_PT[target.form]) {
            // The AI may answer with the infinitive for a lone word ("controlar"): past it too.
            const words = target.tokens?.filter(t => t.w).length || 0;
            if (words <= 1) {
                gloss = conjugatePast(gloss, target.pastKind === "pp") || gloss;
                alternatives = alternatives.map(a => conjugatePast(a, target.pastKind === "pp") || a);
            }
        }

        const sense = chooseSense(target.senses || [], gloss, sentenceTranslation, pick.pos || target.posHint);
        return {
            gloss,
            alternatives: alternatives.filter(a => fold(a) !== fold(gloss)),
            collocation,
            pos: sense ? sense[0] : (pick.pos || target.posHint || aiPos || ""),
            aiPos,
            definition: sense ? sense[1] : "",
            senseId: sense ? sense[3] : "",
            viaNetwork: Boolean(contextual)
        };
    }

    /**
     * The sense whose definition shares words with the sentence translation
     * or the contextual gloss. Part of speech only breaks ties: it is never
     * enough on its own to show a definition.
     */
    function chooseSense(senses, gloss, sentenceTranslation, wantedPos) {
        if (!senses.length) return null;
        const translatedStems = new Set(contentWords(sentenceTranslation).map(stem));
        const glossStems = foldedWords(gloss, 3).map(stem);
        const wanted = String(wantedPos || "").toLowerCase();
        let sense = null;
        let best = -1;
        let bestEvidence = 0;
        senses.forEach(candidate => {
            const [pos, definition] = candidate;
            const defStems = contentWords(definition).map(stem);
            let evidence = 0;
            defStems.forEach(s => { if (translatedStems.has(s)) evidence += 1; });
            glossStems.forEach(s => { if (defStems.some(d => d.startsWith(s) || s.startsWith(d))) evidence += 3; });
            let score = evidence;
            if (wanted && pos && wanted === String(pos).toLowerCase()) score += 2;
            if (score > best) { best = score; bestEvidence = evidence; sense = candidate; }
        });
        if (bestEvidence <= 0 && senses.length > 1) return null;
        return sense;
    }

    /** Single-word meaning (used for retries of older entries). */
    async function explain(form, sentence, sentenceTranslation) {
        const { key, entry } = await Dict.lemma(form);
        const tokens = tokenize(sentence);
        const index = tokens.findIndex(t => t.w === normalizeWord(form));
        const hint = index >= 0 ? contextHint(tokens, index) : { pos: "", lead: "" };
        const meaning = await explainTarget({
            key, form: normalizeWord(form), lookup: key, senses: entry ? entry[1] : [],
            translations: entry?.[2] || [], posHint: hint.pos, lead: hint.lead
        }, sentenceTranslation, { network: false });
        return { key, headword: entry ? entry[0] : key, ...meaning };
    }


    // ============================================================
    // ZWORDS LINK (same device): word status shared with the decks
    // (shared/word-status.js, the store ZBooks also uses).
    // ============================================================

    const ZWordsLink = (() => {
        const shared = () => window.ZWordsSharedStatus || null;
        let statuses = new Map();                 // word → "learning" | "known"

        async function refresh() {
            const S = shared();
            if (!S) return;
            try {
                const records = await S.loadAllWordStatus();
                statuses = new Map(records
                    .filter(r => r.explicitStatus === "learning" || r.explicitStatus === "known")
                    .map(r => [r.word, r.explicitStatus]));
                paintCaptions();
                if (!els.library.hidden) renderLibrary();
            } catch (error) {
                console.error("Could not read ZWords status:", error);
            }
        }

        /** Status of a caption word, trying a few cheap dictionary forms. */
        function statusOf(word) {
            if (!statuses.size || !word) return null;
            const w = word.toLowerCase();
            const tries = [w];
            if (w.endsWith("'s")) tries.push(w.slice(0, -2));
            if (w.endsWith("ies")) tries.push(w.slice(0, -3) + "y");
            if (w.endsWith("es")) tries.push(w.slice(0, -2));
            if (w.endsWith("s")) tries.push(w.slice(0, -1));
            if (w.endsWith("ied")) tries.push(w.slice(0, -3) + "y");
            if (w.endsWith("ed")) tries.push(w.slice(0, -2), w.slice(0, -1));
            if (w.endsWith("ing")) tries.push(w.slice(0, -3), w.slice(0, -3) + "e");
            for (const t of tries) if (statuses.has(t)) return statuses.get(t);
            return null;
        }

        function statusOfKey(key) {
            return statuses.get(String(key || "").toLowerCase()) || null;
        }

        function paintCaptions() {
            els.captions.querySelectorAll(".w").forEach(span => {
                const status = statusOf(span.dataset.w);
                span.classList.toggle("st-learning", status === "learning");
                span.classList.toggle("st-known", status === "known");
            });
        }

        /**
         * A word saved here becomes "Learning" in ZWords (never downgrading
         * "Known"); words ZWords does not have go to its "New Words" list.
         */
        async function sync(target, sentence) {
            const S = shared();
            if (!S) return;
            const key = S.normalizeSharedWord(target.key);
            if (!key) return;
            const own = await Dict.entry(target.key).catch(() => null);
            const inZWords = target.isPhrase
                ? (target.senses || []).some(sense => sense[2] && sense[2] !== "wiktionary")
                : Boolean(own?.[1]?.length);
            try {
                if (inZWords) {
                    const records = await S.loadAllWordStatus();
                    const record = records.find(r => r.word === key) || { word: key };
                    if (record.explicitStatus === "known" || record.explicitStatus === "learning") return;
                    record.explicitStatus = "learning";
                    record.updatedAt = new Date().toISOString();
                    record.updatedFrom = "ouvir";
                    await S.putWordStatusRecord(record);
                    statuses.set(key, "learning");
                    paintCaptions();
                } else if (!target.selection && (target.translations?.length || target.isPhrase)) {
                    // Only real words/expressions (with a translation), not misheard noise.
                    await S.putPendingWord({
                        word: key,
                        displayWord: target.headword,
                        source: "Ouvir",
                        addedAt: new Date().toISOString(),
                        example: sentence
                    });
                }
            } catch (error) {
                console.error("Could not sync with ZWords:", error);
            }
        }

        // ZWords (or ZBooks) changed a status in another tab: refresh.
        window.addEventListener("storage", event => {
            if (event.key === shared()?.WORD_STATUS_UPDATED_KEY) refresh();
        });
        document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });

        /** The word was deleted here: undo the "Learning" that Ouvir set (never what ZWords set). */
        async function unsync(word) {
            const S = shared();
            if (!S) return;
            const key = S.normalizeSharedWord(word);
            try {
                const record = (await S.loadAllWordStatus()).find(r => r.word === key);
                if (record && record.explicitStatus === "learning" && record.updatedFrom === "ouvir") {
                    delete record.explicitStatus;
                    record.updatedAt = new Date().toISOString();
                    record.updatedFrom = "ouvir-removed";
                    await S.putWordStatusRecord(record);
                }
            } catch (error) {
                console.error("Could not update ZWords:", error);
            }
            await refresh();
        }

        return { refresh, sync, unsync, statusOf, statusOfKey };
    })();


    // ============================================================
    // VOCABULARY
    // ============================================================

    const savedForms = new Set();           // saved single words and all their forms (run, runs, ran, running)
    const savedLevels = new Map();          // word form → level (1–6) of the saved entry
    const phraseMarks = new Map();          // sentence → words of expressions saved in that exact sentence
    let savedRecords = [];
    let saveChain = Promise.resolve();

    /** Regular and irregular forms of a saved dictionary word. */
    function inflections(word) {
        const out = new Set([word]);
        if (!/^[a-z]+$/.test(word) || word.length < 2) return out;
        if (/(?:s|x|z|ch|sh)$/.test(word)) out.add(word + "es");
        else if (/[^aeiou]y$/.test(word)) out.add(word.slice(0, -1) + "ies");
        else out.add(word + "s");
        if (word.endsWith("e")) out.add(word + "d");
        else if (/[^aeiou]y$/.test(word)) out.add(word.slice(0, -1) + "ied");
        else out.add(word + "ed");
        if (/[^e]e$/.test(word)) out.add(word.slice(0, -1) + "ing");
        else out.add(word + "ing");
        if (/^[^aeiou]*[aeiou][bdgklmnprtz]$/.test(word)) {               // stop → stopped, stopping
            out.add(word + word.slice(-1) + "ed");
            out.add(word + word.slice(-1) + "ing");
        }
        Dict.irregularOf(word).forEach(form => out.add(form));
        return out;
    }

    function rebuildSaved() {
        savedForms.clear();
        savedLevels.clear();
        phraseMarks.clear();
        const phrases = [];
        const addWord = (word, level) => {
            savedForms.add(word);
            if (level && !savedLevels.has(word)) savedLevels.set(word, level);
        };
        savedRecords.forEach(record => {
            const level = record.level || null;
            if (record.phrase || record.key.includes(" ")) phrases.push({ key: record.key, level });
            else inflections(record.key).forEach(w => addWord(w, level));
            record.contexts.forEach(c => {
                const words = String(c.form || "").split(/\s+/).map(normalizeWord).filter(Boolean);
                if (words.length === 1) {
                    addWord(words[0], level);
                    return;
                }
                if (words.length < 2) return;
                const sentence = c.full || c.sentence;
                const tap = c.full ? c.fullTap : c.tap;
                if (!phraseMarks.has(sentence)) phraseMarks.set(sentence, []);
                phraseMarks.get(sentence).push({ tap: Number.isInteger(tap) ? tap : -1, words: new Set(words), level });
            });
        });
        Phrasal.setSaved(phrases);
    }

    /** Which words of this sentence are saved (index → level, 0 when unknown). */
    function savedMarks(text, tokens = tokenize(text)) {
        const out = new Map();
        tokens.forEach((token, i) => {
            if (token.w && savedForms.has(token.w)) out.set(i, savedLevels.get(token.w) || 0);
        });
        (phraseMarks.get(text) || []).forEach(mark => {
            const from = mark.tap >= 0 ? Math.max(0, mark.tap - 6) : 0;
            const to = mark.tap >= 0 ? Math.min(tokens.length - 1, mark.tap + 8) : tokens.length - 1;
            for (let i = from; i <= to; i++) if (mark.words.has(tokens[i].w)) out.set(i, mark.level || 0);
        });
        Phrasal.findSaved(tokens).forEach((level, i) => out.set(i, level || out.get(i) || 0));
        return out;
    }

    /** Re-marks every sentence on screen (captions, video, books) after a change. */
    function repaintSaved() {
        els.captions.querySelectorAll("[data-ft]").forEach(container => {
            const marks = savedMarks(container.dataset.ft);
            container.querySelectorAll(".w").forEach(span => {
                const i = Number(span.dataset.i);
                const on = marks.has(i);
                span.classList.toggle("saved", on);
                if (on && marks.get(i)) span.dataset.lv = String(marks.get(i));
                else delete span.dataset.lv;
            });
        });
    }

    async function loadSavedForms() {
        savedRecords = await Store.all();
        rebuildSaved();
        updateLibraryBadge(savedRecords.length);
        repaintSaved();
        const missing = savedRecords.filter(record => !record.level && !record.levelChecked);
        if (missing.length) fillMissingLevels(missing);
    }

    /** Older entries saved before levels existed: look the level up once. */
    async function fillMissingLevels(records) {
        for (const record of records) {
            const own = await Dict.entry(record.phrase ? (record.lookup || record.key) : record.key).catch(() => null);
            const latest = await Store.get(record.key);
            if (!latest) continue;
            if (own?.[3]) latest.level = own[3];
            latest.levelChecked = true;
            await Store.put(latest);
        }
        savedRecords = await Store.all();
        rebuildSaved();
        repaintSaved();
    }

    function updateLibraryBadge(count) {
        els.libraryCount.hidden = count === 0;
        els.libraryCount.textContent = count > 99 ? "99+" : String(count);
    }

    function markSaved(form, level) {
        savedForms.add(form);
        if (level) savedLevels.set(form, level);
        const selector = `.w[data-w="${CSS.escape(form)}"]`;
        els.captions.querySelectorAll(selector).forEach(el => {
            el.classList.add("saved");
            if (level) el.dataset.lv = String(level);
        });
    }

    function refreshOpenViews(key) {
        if (!els.detail.hidden && els.detail.dataset.key === key) openDetail(key);
        if (!els.library.hidden) renderLibrary();
    }

    // Bump whenever the way meanings/phrasal verbs are chosen improves: every
    // word already in the library is then re-checked automatically, so nobody
    // keeps studying a meaning the old logic got wrong.
    const MEANING_VERSION = 10;

    function newRecord(target, now) {
        return {
            key: target.key,
            headword: target.headword,
            createdAt: now,
            updatedAt: now,
            box: 0,
            due: Date.now(),
            contexts: [],
            ...(target.isPhrase ? { phrase: true, lookup: target.lookup, senses: target.senses } : {})
        };
    }

    /** One tap: saves immediately (no confirmation), meaning arrives after. */
    function saveTarget(target, sentence, translationPromise, meaningPromise) {
        saveChain = saveChain.then(async () => {
            const now = new Date().toISOString();
            const record = (await Store.get(target.key)) || newRecord(target, now);
            if (target.level && !record.level) record.level = target.level;
            record.updatedAt = now;
            if (!record.contexts.some(c => c.sentence === sentence)) {
                record.contexts.push({
                    form: target.form,
                    sentence,
                    translation: "",
                    gloss: "",
                    definition: "",
                    pos: "",
                    tap: target.tap,
                    ...(target.sel ? { sel: target.sel } : {}),
                    ...(target.full ? { full: target.full, fullTap: target.fullTap } : {}),
                    at: now
                });
            }
            await Store.put(record);
            await loadSavedForms();                    // every other occurrence on screen lights up too
            ZWordsLink.sync(target, sentence);
        }).catch(error => console.error("save failed", error));

        Promise.all([translationPromise, meaningPromise.catch(() => null)])
            .then(([translation, meaning]) => {
                saveChain = saveChain.then(async () => {
                    const record = await Store.get(target.key);
                    const context = record?.contexts.find(c => c.sentence === sentence);
                    if (!context) return;
                    if (!context.translation && translation) context.translation = translation;
                    // The meaning in this sentence is not saved: it is worked out each
                    // time the word is shown, with the current dictionary (liveMeaning).
                    await Store.put(record);
                    refreshOpenViews(target.key);
                }).catch(error => console.error("save failed", error));
                return saveChain;
            })
            .finally(() => enrich(target.key).then(refreshOutdated));
    }

    const enriching = new Set();

    async function enrich(key) {
        if (enriching.has(key)) return;
        enriching.add(key);
        try {
            const record = await Store.get(key);
            if (!record) return;
            let changed = false;
            for (const context of record.contexts) {
                if (!context.translation) {
                    const translation = await Translate.sentence(context.sentence);
                    if (translation) { context.translation = translation; changed = true; }
                }
                // Meanings are (re)computed by refreshContext, which knows the
                // exact words around the tap (see refreshOutdated).
            }
            if (changed) {
                const latest = await Store.get(key);
                if (latest) {
                    // Keep contexts added meanwhile; overwrite only enriched fields.
                    latest.contexts = latest.contexts.map(c => record.contexts.find(r => r.sentence === c.sentence) || c);
                    latest.headword = record.headword;
                    await Store.put(latest);
                }
                refreshOpenViews(key);
            }
        } catch (error) {
            console.error("enrich failed", error);
        } finally {
            enriching.delete(key);
        }
    }

    const EXTRA_VERSION = 1;
    const extrasInFlight = new Set();

    /** Completes a saved word with every sense Wiktionary has (translated). */
    async function ensureExtras(key) {
        if (extrasInFlight.has(key)) return false;
        extrasInFlight.add(key);
        try {
            const record = await Store.get(key);
            if (!record || record.extra?.v === EXTRA_VERSION) return false;
            const term = record.phrase ? (record.lookup || record.key) : record.key;
            const english = await Wiki.senses(term);
            if (english === null) return false;                       // offline: later
            let extras = [];
            if (english.length) {
                const translated = await Translate.lines(english.map(([, definition]) => definition));
                if (!translated) return false;                         // offline: later
                const base = record.phrase ? (record.senses || []) : ((await Dict.entry(record.key))?.[1] || []);
                extras = newSenses(base, english.map(([pos], i) => [pos, translated[i], "wiktionary", ""]));
            }
            const latest = await Store.get(key);
            if (!latest) return false;
            latest.extra = { v: EXTRA_VERSION, senses: extras };
            if (false) {
                const base = latest.phrase ? (latest.senses || []) : ((await Dict.entry(latest.key))?.[1] || []);
                latest.contexts.forEach(context => {
                    if (context.definition) return;
                    const sense = chooseSense([...base, ...extras], context.gloss, context.translation, context.pos);
                    if (sense) {
                        context.definition = sense[1];
                        context.pos = context.pos || sense[0];
                    }
                });
            }
            await Store.put(latest);
            refreshOpenViews(key);
            return true;
        } catch (error) {
            console.error("extra senses failed", error);
            return false;
        } finally {
            extrasInFlight.delete(key);
        }
    }

    async function ensureAllExtras() {
        if (!navigator.onLine) return;
        const all = await Store.all();
        for (const record of all) {
            if (record.extra?.v === EXTRA_VERSION) continue;
            if (!Translate.available()) return;          // retried later (scheduleRetry)
            await ensureExtras(record.key);
            await sleep(1500);
        }
    }

    let refreshing = false;

    /** Re-checks words saved with an older meaning logic (see MEANING_VERSION). */
    async function refreshOutdated() {
        return;                               // meanings are no longer saved (see liveMeaning)
        if (refreshing || !navigator.onLine) return;
        refreshing = true;
        let changed = false;
        let checked = 0;
        try {
            const all = await Store.all();
            for (const record of all) {
                for (const context of record.contexts) {
                    const network = Translate.available();
                    const outdated = (context.mv || 1) < MEANING_VERSION || !context.gloss;
                    const improvable = context.net === false && network && (context.tries || 0) < 2;
                    if (!outdated && !improvable) continue;
                    if (!network && context.gloss && !((context.mv || 1) < MEANING_VERSION)) continue;
                    if (network) {
                        if (++checked > 8) break;                 // a few per visit: never flood the translator
                        await sleep(2500);
                    }
                    const done = saveChain.then(() => refreshContext(record.key, context.sentence, network));
                    saveChain = done.catch(() => {});
                    if (await done.catch(() => false)) changed = true;
                }
            }
        } finally {
            refreshing = false;
        }
        if (changed) {
            await loadSavedForms();
            if (!els.library.hidden) renderLibrary();
            if (!els.detail.hidden) openDetail(els.detail.dataset.key);
        }
        scheduleRetry();
    }

    /** A context saved by selecting several words keeps exactly those words. */
    async function refreshSelection(record, context, network) {
        const tokens = tokenize(context.sentence);
        const target = await selectionTarget(tokens, context.tap, context.tap + context.sel - 1);
        const translation = context.translation || (network ? await Translate.sentence(context.sentence) : "");
        const meaning = await explainTarget(target, translation, { network });
        if (!meaning.gloss && !context.gloss) return false;
        Object.assign(context, {
            translation: translation || context.translation || "",
            gloss: meaning.viaNetwork || !context.net ? (meaning.gloss || context.gloss) : context.gloss,
            net: Boolean(meaning.viaNetwork || context.net),
            tries: (context.tries || 0) + (network ? 1 : 0),
            mv: MEANING_VERSION
        });
        await Store.put(record);
        return true;
    }

    /** Target for words the reader selected (any length, kept as selected). */
    async function selectionTarget(tokens, from, to) {
        const words = tokens.slice(from, to + 1).filter(t => t.w);
        const display = tokens.slice(from, to + 1).map(t => t.t).join(" ").replace(/\s+([,.;:!?])/g, "$1").trim()
            .replace(/^[^\p{L}\p{N}'’]+|[^\p{L}\p{N}'’]+$/gu, "");
        const key = words.map(t => t.w).join(" ");
        const own = await Dict.entry(key).catch(() => null);
        const positions = [];
        for (let i = from; i <= to; i++) if (tokens[i]?.w) positions.push(i);
        return {
            isPhrase: true,
            selection: true,
            key,
            headword: own?.[0] || display,
            form: display,
            lookup: key,
            senses: own?.[1] || [],
            translations: own?.[2] || [],
            level: own?.[3] || null,
            positions,
            tokens,
            tap: from,
            sel: to - from + 1
        };
    }

    let retryTimer = null;

    async function pendingCount() {
        const all = await Store.all();
        return all.reduce((sum, r) => sum + r.contexts.filter(c => !c.translation).length, 0);
    }

    /** While anything is still waiting for a translation, try again every 3 minutes. */
    async function scheduleRetry() {
        clearTimeout(retryTimer);
        const pending = await pendingCount();
        updatePendingNote(pending);
        if (pending) retryTimer = setTimeout(() => refreshOutdated(), 3 * 60 * 1000);
    }

    function updatePendingNote(pending) {
        const note = document.getElementById("pendingNote");
        if (!note) return;
        note.hidden = !pending;
        note.textContent = pending
            ? `${pending} tradução(ões) aguardando o tradutor. O site tenta de novo sozinho a cada poucos minutos.`
            : "";
    }

    /**
     * The meaning of a saved word in its sentence, worked out now with the current
     * dictionary and never stored, so every review of the word list shows up here too.
     */
    const liveMemo = new Map();
    async function liveMeaning(record, context) {
        const id = record.key + "\u0001" + context.sentence;
        if (liveMemo.has(id)) return liveMemo.get(id);
        const job = (async () => {
            const tokens = tokenize(context.sentence);
            let target;
            if (context.sel) {
                target = await selectionTarget(tokens, context.tap, context.tap + context.sel - 1);
            } else {
                const first = normalizeWord(String(context.form).split(" ")[0]);
                const index = Number.isInteger(context.tap) && tokens[context.tap]?.w
                    ? context.tap : tokens.findIndex(t => t.w === first);
                if (index < 0) return {};
                target = await resolveTarget(tokens, index);
            }
            return await explainTarget(target, context.translation || "", { network: Translate.available() });
        })().catch(() => ({}));
        liveMemo.set(id, job);
        const meaning = await job;
        if (!meaning.gloss) liveMemo.delete(id);           // offline or translator down: try again next time
        return meaning;
    }

    function liveBlock(record, context) {
        return `<div class="context-live" data-live="${escapeHtml(context.sentence)}"><p class="context-definition">Buscando a tradução neste contexto…</p></div>`;
    }

    async function fillLive(root, record) {
        for (const box of root.querySelectorAll("[data-live]")) {
            const context = record.contexts.find(c => c.sentence === box.dataset.live);
            if (!context) continue;
            const m = await liveMeaning(record, context);
            if (!box.isConnected) continue;
            box.innerHTML = `${m.gloss ? `<p class="context-gloss"><span class="context-label">neste contexto</span> ${escapeHtml(cleanGloss(m.gloss))}</p>` : ""}`
                + `${m.definition ? `<p class="context-definition">${escapeHtml(cleanDefinition(m.definition))}</p>` : ""}`
                + `${m.collocation ? `<p class="context-coll"><span class="context-label">collocation</span> <strong>${escapeHtml(m.collocation.phrase)}</strong> · ${escapeHtml(m.collocation.translation)}</p>` : ""}`;
        }
    }

    async function refreshContext(key, sentence, network = true) {
        const record = await Store.get(key);
        const context = record?.contexts.find(c => c.sentence === sentence);
        if (!context) return false;
        if (context.sel) return refreshSelection(record, context, network);
        const original = context.full || sentence;
        const fullTokens = tokenize(original);
        const first = normalizeWord(String(context.form).split(" ")[0]);
        const savedTap = context.full ? context.fullTap : context.tap;
        const fullIndex = Number.isInteger(savedTap) && fullTokens[savedTap]?.w
            ? savedTap
            : fullTokens.findIndex(t => t.w === first);
        if (fullIndex < 0) {
            context.mv = MEANING_VERSION;           // cannot locate the word: keep as is
            await Store.put(record);
            return false;
        }
        // Long run-on transcripts are reduced to the piece around the word.
        const focus = focusSentence(original, fullIndex);
        const shortened = focus.sentence !== sentence;
        const index = focus.index;
        const tokens = tokenize(focus.sentence);
        const target = await resolveTarget(tokens, index);
        if (!target.isPhrase && focus.sentence !== original) Object.assign(target, hintFields(fullTokens, fullIndex));
        const translation = shortened
            ? (network ? await Translate.sentence(focus.sentence) : "")
            : (context.translation || (network ? await Translate.sentence(sentence) : ""));
        if (shortened && !translation) return false;                 // offline: try again later
        const meaning = await explainTarget(target, translation, { network });
        // A contextual meaning found earlier online is never replaced by a
        // dictionary guess (e.g. when the translator fails during a re-check).
        if (!meaning.viaNetwork && context.gloss && context.net) {
            meaning.gloss = context.gloss;
            meaning.viaNetwork = true;
        }
        if (!meaning.gloss) {
            // Translator unavailable: try again later, but stop showing a wrong
            // "meaning" that is only the English word itself.
            const english = new Set([...String(context.form).split(" "), record.key].map(w => fold(w)));
            const words = foldedWords(context.gloss, 1);
            if (words.length && words.every(w => english.has(w))) {
                context.gloss = "";
                await Store.put(record);
                return true;
            }
            return false;
        }

        const updated = {
            ...context,
            sentence: focus.sentence,
            form: target.form,
            translation: translation || context.translation || "",
            gloss: meaning.gloss,
            definition: meaning.definition,
            pos: meaning.pos,
            senseId: meaning.senseId,
            tap: index,
            net: Boolean(meaning.viaNetwork),
            tries: (context.tries || 0) + (network ? 1 : 0),
            ...(focus.sentence !== original ? { full: original, fullTap: fullIndex } : {}),
            mv: MEANING_VERSION
        };

        if (target.key === record.key) {
            const duplicate = shortened && record.contexts.some(c => c.sentence === focus.sentence);
            record.contexts = duplicate
                ? record.contexts.filter(c => c.sentence !== sentence)
                : record.contexts.map(c => (c.sentence === sentence ? updated : c));
            if (target.isPhrase) Object.assign(record, { phrase: true, lookup: target.lookup, senses: target.senses });
            await Store.put(record);
            return true;
        }

        // It belongs to another entry now (e.g. "dug" → "dig around"): move it.
        record.contexts = record.contexts.filter(c => c.sentence !== sentence);
        if (record.contexts.length) await Store.put(record);
        else await Store.del(record.key);
        const destination = (await Store.get(target.key)) || newRecord(target, context.at || new Date().toISOString());
        if (!destination.contexts.some(c => c.sentence === focus.sentence)) destination.contexts.push(updated);
        await Store.put(destination);
        return true;
    }

    async function enrichPending() {
        const all = await Store.all();
        for (const record of all) {
            if (record.contexts.some(c => !c.translation)) {
                await enrich(record.key);
            }
        }
    }


    // ============================================================
    // CAPTIONS
    // ============================================================

    const MAX_LINES = 300;
    // English only: a translation appears only when asked (the icon), to spare the translator.
    let mode = "en";
    const TRANSLATE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.87 15.07l-2.54-2.51.03-.03A17.52 17.52 0 0 0 14.07 6H17V4h-7V2H8v2H1v1.99h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z"/></svg>';
    let lineSeq = 0;
    const lines = [];                 // { id, text, translation, el }
    const interim = { text: "", translation: "", el: null, timer: null, requested: "" };
    let followLive = true;

    function lineElement(text, extraClass = "") {
        const el = document.createElement("div");
        el.className = "line " + extraClass;
        const en = document.createElement("p");
        en.className = "en";
        fillWords(en, text);
        const pt = document.createElement("p");
        pt.className = "pt pending";
        el.append(en, pt);
        if (!extraClass.includes("interim")) el.append(translateButton());
        return el;
    }

    function translateButton() {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "tr-btn";
        button.dataset.act = "showpt";
        button.setAttribute("aria-label", "Mostrar tradução");
        button.innerHTML = TRANSLATE_ICON;
        return button;
    }

    /** The translation icon of a caption line: shows/hides its translation (asks only once). */
    async function toggleLineTranslation(lineEl) {
        const line = lines.find(l => String(l.id) === lineEl.dataset.id);
        if (!line) return;
        const show = !lineEl.classList.contains("shown");
        lineEl.classList.toggle("shown", show);
        if (!show || line.translation) return;
        const pt = lineEl.querySelector(".pt");
        pt.textContent = "…";
        const translation = await Translate.sentence(line.text, { urgent: true }).catch(() => null);
        if (translation) {
            line.translation = translation;
            setPt(lineEl, line.text, translation);
        } else {
            pt.textContent = "Não consegui traduzir agora. Toque no ícone de novo para tentar outra vez.";
        }
    }

    function fillWords(container, text) {
        const fragment = document.createDocumentFragment();
        const tokens = tokenize(text);
        const marks = savedMarks(text, tokens);
        container.dataset.ft = text;
        tokens.forEach((token, index) => {
            if (index > 0) fragment.append(" ");
            if (token.w) {
                const span = document.createElement("span");
                const zw = ZWordsLink.statusOf(token.w);
                span.className = "w" + (marks.has(index) ? " saved" : "") + (zw ? ` st-${zw}` : "");
                span.dataset.w = token.w;
                span.dataset.i = String(index);
                if (marks.get(index)) span.dataset.lv = String(marks.get(index));
                span.textContent = token.t;
                fragment.append(span);
            } else {
                fragment.append(token.t);
            }
        });
        container.replaceChildren(fragment);
    }

    function setPt(el, text, translation) {
        const pt = el.querySelector(".pt");
        if (translation) {
            pt.textContent = translation;
            pt.classList.remove("pending");
        } else {
            pt.textContent = mode === "pt" ? text : "…";
            pt.classList.add("pending");
        }
    }

    function ensureInterimElement() {
        if (!interim.el) {
            interim.el = lineElement("", "interim");
            interim.el.hidden = true;
            els.lines.append(interim.el);
        }
        return interim.el;
    }

    function addFinal(text) {
        const clean = text.replace(/\s+/g, " ").trim();
        if (!clean) return;
        els.empty.hidden = true;
        splitSentences(clean).flatMap(chunkSentence).forEach(sentence => {
            const line = { id: ++lineSeq, text: sentence, translation: Translate.cached(sentence), el: null };
            line.el = lineElement(sentence);
            line.el.dataset.id = line.id;
            setPt(line.el, line.text, line.translation);
            els.lines.insertBefore(line.el, ensureInterimElement());
            lines.push(line);
        });
        while (lines.length > MAX_LINES) {
            const old = lines.shift();
            old.el.remove();
        }
        markCurrent();
        scrollToLive();
    }

    async function translateLine(line) {
        const translation = await Translate.sentence(line.text);
        if (!translation) return;
        line.translation = translation;
        if (line.el?.isConnected) setPt(line.el, line.text, translation);
    }

    function setInterim(text) {
        const el = ensureInterimElement();
        const clean = text.replace(/\s+/g, " ").trim();
        if (clean === interim.text) return;
        interim.text = clean;
        el.hidden = !clean;
        if (clean) {
            els.empty.hidden = true;
            fillWords(el.querySelector(".en"), clean);
            setPt(el, clean, interim.translation && interim.requested && clean.startsWith(interim.requested.slice(0, 12)) ? interim.translation : "");
            scheduleInterimTranslation();
        } else {
            interim.translation = "";
            interim.requested = "";
        }
        markCurrent();
        scrollToLive();
    }

    function scheduleInterimTranslation() {
        if (mode === "en") return;
        clearTimeout(interim.timer);
        interim.timer = setTimeout(async () => {
            const text = interim.text;
            if (!text || text.split(" ").length < 3) return;
            interim.requested = text;
            const translation = await Translate.sentence(text);
            if (translation && interim.text.startsWith(text.slice(0, 12))) {
                interim.translation = translation;
                setPt(interim.el, interim.text, translation);
            }
        }, 900);
    }

    function markCurrent() {
        els.lines.querySelectorAll(".line.current").forEach(el => el.classList.remove("current"));
        const timed = (Video.active && Video.currentLine()) || (typeof Radio !== "undefined" && Radio.currentLine());
        const target = timed
            ? timed.el
            : (interim.text ? interim.el : lines[lines.length - 1]?.el);
        target?.classList.add("current");
    }

    function scrollToLive(force = false) {
        if (Video.active && Video.currentLine()) return;          // the video keeps its own position
        if (typeof Radio !== "undefined" && Radio.active) return;  // so does the radio
        if (!followLive && !force) return;
        requestAnimationFrame(() => {
            els.captions.scrollTop = els.captions.scrollHeight;
        });
    }

    els.captions.addEventListener("scroll", () => {
        const distance = els.captions.scrollHeight - els.captions.scrollTop - els.captions.clientHeight;
        followLive = distance < 80;
        els.jumpLive.hidden = followLive || lines.length === 0 || Video.active;
    }, { passive: true });

    els.jumpLive.addEventListener("click", () => {
        followLive = true;
        els.jumpLive.hidden = true;
        scrollToLive(true);
    });

    els.lines.addEventListener("click", event => {
        const trButton = event.target.closest(".tr-btn");
        if (trButton) {
            toggleLineTranslation(trButton.closest(".line"));
            return;
        }
        const seek = event.target.closest(".seek");
        if (seek) {
            Video.seek(Number(seek.dataset.start));
            return;
        }
        const span = event.target.closest(".w");
        if (!span) return;
        const lineEl = span.closest(".line");
        let sentence;
        let translation;
        if (lineEl === interim.el) {
            sentence = interim.text;
            translation = interim.translation;
        } else {
            const line = lines.find(l => String(l.id) === lineEl.dataset.id);
            if (!line) return;
            sentence = line.text;
            translation = line.translation;
        }
        wordTap(span, lineEl, sentence, translation);
    });

    function flash(spans) {
        spans.forEach(span => {
            span.classList.add("flash");
            setTimeout(() => span.classList.remove("flash"), 600);
        });
    }

    /** No translator answered: show ZWords' own (offline) definition meanwhile. */
    function showDictionaryFallback(bubble, target) {
        const senses = target.senses || [];
        const sense = senses.find(([pos]) => target.posHint && String(pos).toLowerCase() === target.posHint) || senses[0];
        Bubble.label(bubble, headerLabel(target.headword, targetPos(target), target.level));
        Bubble.fill(bubble, sense ? cleanDefinition(sense[1]) : "Salva na biblioteca.");
    }

    /** Tap → balloon with the meaning in context + saved to the library. Captions keep running. */
    // One tap: meaning + save. Two quick taps on the same word: remove it from the library.
    let lastTap = null;
    function wordTap(span, lineEl, sentence, translation) {
        const now = Date.now();
        if (lastTap && lastTap.span === span && now - lastTap.at < 450) {
            lastTap = null;
            removeTapped(span);
            return;
        }
        lastTap = { span, at: now };
        onWordTap(span, lineEl, sentence, translation);
    }

    async function removeTapped(span) {
        if ("speechSynthesis" in window) speechSynthesis.cancel();
        const bubble = Bubble.show(span);
        // The first tap may still be looking the word up / saving it.
        for (let i = 0; i < 40 && !span.dataset.savedKey; i++) await sleep(50);
        const key = span.dataset.savedKey;
        if (!key) { Bubble.hide(); return; }
        await saveChain;
        const record = await Store.get(key);
        if (record) await Store.del(key);
        await loadSavedForms();
        if (!els.library.hidden) renderLibrary();
        Bubble.label(bubble, record?.headword || key);
        Bubble.fill(bubble, "removida da biblioteca");
        ZWordsLink.unsync(key);
    }

    async function onWordTap(span, lineEl, fullSentence, fullTranslation) {
        delete span.dataset.savedKey;          // a quick second tap waits for THIS save, then removes it
        const tapped = Number(span.dataset.i);
        if (tokenize(fullSentence)[tapped]?.w !== span.dataset.w) return;
        const focus = focusSentence(fullSentence, tapped);
        const sentence = focus.sentence;
        const index = focus.index;
        const offset = tapped - index;
        const translation = sentence === fullSentence ? fullTranslation : null;
        const tokens = tokenize(sentence);
        // The voice starts inside the tap (iPhone requires it) and says the
        // whole expression once it is known ("gave up", not just "gave").
        // (Not while a video, the radio or an audio file plays: on iPhone the voice would pause it.)
        if (!els.app.classList.contains("video-tab") && !els.app.classList.contains("radio-tab") && !els.app.classList.contains("ear-tab") && !EMBED && els.fileAudio.hidden) {
            const plain = text => String(text || "").replace(/^[^\p{L}\p{N}'’]+|[^\p{L}\p{N}'’]+$/gu, "");
            const positions = Phrasal.quick(tokens, index);
            const words = positions
                ? tokens.slice(Math.min(...positions), Math.max(...positions) + 1).map(t => plain(t.t)).filter(Boolean)
                : [plain(span.textContent)];
            speak(words.join(" "));
        }
        if (navigator.vibrate) navigator.vibrate(12);
        flash([span]);
        const bubble = Bubble.show(span);

        const target = await resolveTarget(tokens, index);
        target.tap = index;
        if (span.dataset.past && !target.isPhrase && !target.pastKind) {
            // Palavras: the past form after its base ("found" of find → encontrou, "read" → leu).
            const kind = (await loadPastTable())[target.form]?.[1] === "pp" ? "pp" : "past";
            if (target.alsoPast) target.translations = target.alsoPast.translations;
            target.alsoPast = null;
            target.pastKind = kind;
            target.posHint = "verb";
        }
        if (!target.isPhrase && (target.pastKind || target.alsoPast)) {
            // The verb meanings of the base ("sized": dimensionou, not "tamanho").
            const verbs = String((await loadPastTable())[target.form]?.[2] || "").split(" · ").filter(Boolean);
            if (verbs.length) {
                const holder = target.alsoPast || target;
                holder.translations = [...verbs.map(v => [v, "verb"]), ...(holder.translations || [])];
            }
        }
        span.dataset.savedKey = target.key;
        if (sentence !== fullSentence) {
            target.full = fullSentence;
            target.fullTap = tapped;
            if (!target.isPhrase) Object.assign(target, hintFields(tokenize(fullSentence), tapped));
        }
        const spans = target.positions
            .map(position => lineEl.querySelector(`.w[data-i="${position + offset}"]`))
            .filter(Boolean);
        flash(spans);
        spans.forEach(el => {
            el.classList.add("saved");
            if (target.level) el.dataset.lv = String(target.level);
        });
        if (!target.isPhrase) markSaved(target.form, target.level);

        // Instant and offline: the 3 most used translations.
        const pick = pickTranslations(target, translation || Translate.cached(sentence));
        if (span.dataset.plural && !target.isPhrase) {
            pick.top = span.dataset.plural.split(" · ").slice(0, 3);
            pick.contextual = false;
        }
        Bubble.label(bubble, headerLabel(target.headword, targetPos(target, pick), target.level));
        if (pick.top.length) {
            Bubble.fillWords(bubble, pick.top, Boolean(pick.contextual));
        } else {
            showDictionaryFallback(bubble, target);
            WikiTranslations.get(target.lookup || target.key).then(list => {
                if (!list?.length) return;
                target.translations = list;
                const later = pickTranslations(target, translation || Translate.cached(sentence));
                Bubble.fillWords(bubble, later.top, Boolean(later.contextual));
            });
        }

        if (!target.isPhrase) {
            const tappedWord = String(span.textContent || "").replace(/^[^\p{L}\p{N}'’]+|[^\p{L}\p{N}'’]+$/gu, "").toLowerCase();
            inVocab(tappedWord, target.form, target.key).then(inside => {
                Bubble.vocab(bubble, inside);
                if (inside === false) OutOfVocab.add(target.key || tappedWord, fullSentence, fullTranslation);
            });
            const said = String(span.textContent || "").replace(/^[^\p{L}\p{N}'’]+|[^\p{L}\p{N}'’]+$/gu, "").toLowerCase();
            loadHomophones().then(table => Bubble.sound(bubble, soundsLike(table[span.dataset.past ? `${said}|past` : span.dataset.plural ? `${said}|plural` : said])));
        }

        // In the background (once): the exact word used in this sentence.
        const translationPromise = translation
            ? Promise.resolve(translation)
            : Translate.sentence(sentence).catch(() => null);
        // The contextual meaning does not wait for the sentence translation.
        const meaningPromise = explainTarget(target, translation || Translate.cached(sentence), { urgent: true });
        Bubble.waiting(bubble, true);
        meaningPromise.finally(() => Bubble.waiting(bubble, false)).catch(() => {});
        meaningPromise.then(meaning => {
            if (meaning.collocation) Bubble.extra(bubble, `${meaning.collocation.phrase} · ${meaning.collocation.translation}`);
            if (!meaning.viaNetwork || !meaning.gloss || span.dataset.plural || span.dataset.past) return;
            const others = (meaning.alternatives.length ? meaning.alternatives : pick.top)
                .filter(t => fold(t) !== fold(meaning.gloss)).slice(0, 2);
            Bubble.fillWords(bubble, [meaning.gloss, ...others], true);
            // The label follows the meaning shown ("well · verbo" for "transbordar").
            const pos = target.isPhrase ? "" : (meaning.aiPos || meaning.pos);
            if (pos) Bubble.label(bubble, headerLabel(target.headword, pos, target.level));
        }).catch(() => {});

        saveTarget(target, sentence, translationPromise, meaningPromise);
    }


    // ============================================================
    // MEANING BALLOON (over the tapped word; never blocks the captions)
    // ============================================================

    const Bubble = (() => {
        let current = null;
        let timer = null;

        /** Video and Radio: captions keep moving, so the balloon is pinned at the bottom
         *  of the screen and stays (even after its caption is gone) until the next tap or ✕. */
        const pinnedTab = () => !els.app.classList.contains("book-tab");      // Ouvir, Vídeo, Rádio

        function place(state) {
            const { el, anchor } = state;
            if (state.pinned) return;
            if (!anchor.isConnected) return;
            const host = (anchor.closest(".bubble-host") || els.lines).getBoundingClientRect();
            const view = els.captions.getBoundingClientRect();
            const rect = anchor.getBoundingClientRect();
            const width = el.offsetWidth;
            const center = rect.left - host.left + rect.width / 2;
            const left = Math.max(0, Math.min(center - width / 2, host.width - width));
            let top = rect.top - host.top - el.offsetHeight - 10;
            const below = state.below || rect.top - el.offsetHeight - 10 < view.top;
            if (below) top = rect.bottom - host.top + 10;
            el.classList.toggle("below", below);
            el.style.left = `${left}px`;
            el.style.top = `${top}px`;
            el.style.setProperty("--arrow-x", `${Math.max(14, Math.min(center - left, width - 14))}px`);
        }

        function hide() {
            clearTimeout(timer);
            if (!current) return;
            const old = current.el;
            old.classList.add("out");
            setTimeout(() => old.remove(), 200);
            if (current.pinned) els.app.classList.remove("has-pinned-bubble");
            current = null;
        }

        /** Pinned balloons only close on the next tap or ✕; the others after a few seconds. */
        function later(ms) {
            clearTimeout(timer);
            if (!current?.pinned) timer = setTimeout(hide, ms);
        }

        function show(anchor, { below = false } = {}) {
            hide();
            const el = document.createElement("div");
            el.className = "bubble";
            el.setAttribute("role", "status");
            el.innerHTML = `<span class="bubble-label" hidden></span><span class="bubble-text loading">…</span>`;
            const pinned = pinnedTab();
            if (pinned) {
                el.classList.add("pinned");
                const close = document.createElement("button");
                close.type = "button";
                close.className = "bubble-close";
                close.setAttribute("aria-label", "Fechar");
                close.textContent = "✕";
                close.addEventListener("click", event => { event.stopPropagation(); hide(); });
                el.prepend(close);
                document.body.append(el);
                els.app.classList.add("has-pinned-bubble");
                // Ouvir: just above the microphone, never over it.
                const controls = document.querySelector(".controls");
                const box = controls && controls.offsetParent !== null ? controls.getBoundingClientRect() : null;
                if (box && box.height) el.style.bottom = `${Math.max(14, window.innerHeight - box.top + 8)}px`;
            } else {
                (anchor.closest(".bubble-host") || els.lines).append(el);
            }
            current = { el, anchor, below, pinned };
            place(current);
            later(8000);
            return el;
        }

        function label(el, text) {
            if (current?.el !== el) return;
            const node = el.querySelector(".bubble-label");
            node.textContent = text;
            node.hidden = !text;
            place(current);
        }

        function fill(el, text) {
            if (current?.el !== el) return;
            const node = el.querySelector(".bubble-text");
            node.textContent = text;
            node.classList.remove("loading");
            place(current);
            later(3800);
        }

        /** "prosperar · dar lucro · crescer" (the first in bold when it fits the sentence). */
        /** The words in context are coming: keep the balloon (up to 15 s) with a "…" line. */
        function waiting(el, on) {
            if (current?.el !== el) return;
            el.classList.toggle("waiting", on);
            let node = el.querySelector(".bubble-extra");
            if (on && !node) {
                node = document.createElement("span");
                node.className = "bubble-extra pending";
                node.textContent = "…";
                el.append(node);
            } else if (!on && node?.classList.contains("pending")) {
                node.remove();
            }
            place(current);
            later(on ? 15000 : 4000);
        }

        function fillWords(el, words, firstFits) {
            if (current?.el !== el) return;
            const node = el.querySelector(".bubble-text");
            node.innerHTML = words.map(cleanGloss).filter(Boolean).slice(0, 3).map((word, i) => (i === 0 && firstFits
                ? `<strong>${escapeHtml(word)}</strong>`
                : escapeHtml(word))).join(" · ");
            node.classList.remove("loading");
            node.classList.add("words");
            place(current);
            if (el.classList.contains("waiting")) return;          // the context is still coming
            later(4000);
        }

        /** A third line, e.g. the collocation: "heavy rain · chuva forte". */
        function extra(el, text) {
            if (current?.el !== el) return;
            let node = el.querySelector(".bubble-extra");
            if (!node) {
                node = document.createElement("span");
                node.className = "bubble-extra";
                el.append(node);
            }
            node.classList.remove("pending");
            el.classList.remove("waiting");
            node.textContent = text;
            place(current);
            later(6000);
        }

        /** A line under the translation: "soa como there (lá)". */
        function sound(el, text) {
            if (current?.el !== el || !text) return;
            const node = document.createElement("span");
            node.className = "bubble-sound";
            node.textContent = text;
            el.querySelector(".bubble-text").after(node);
            place(current);
        }

        /** The first line turns green (in the ZWords vocabulary) or red (not in it). */
        function vocab(el, inside) {
            if (current?.el !== el || inside === null || inside === undefined) return;
            const node = el.querySelector(".bubble-label");
            node.classList.toggle("vocab-in", inside);
            node.classList.toggle("vocab-out", !inside);
        }

        return { show, label, fill, fillWords, extra, waiting, hide, sound, vocab };
    })();

    function setMode(next) {
        mode = next;
        els.app.classList.remove("mode-en", "mode-pt", "mode-both");
        els.app.classList.add("mode-" + mode);
        document.querySelectorAll(".mode").forEach(button => {
            button.setAttribute("aria-checked", String(button.dataset.mode === mode));
        });
        lines.forEach(line => {
            setPt(line.el, line.text, line.translation);
            if (!line.translation && mode !== "en" && !("start" in line)) translateLine(line);
        });
        Video.translateNearby();
        Books.translateVisible();
        if (interim.el && interim.text) setPt(interim.el, interim.text, interim.translation);
    }



    // ============================================================
    // SPEECH RECOGNITION
    // ============================================================

    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent)
        || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

    let listening = false;
    let recognizer = null;
    let lastFinal = "";
    let restartTimer = null;
    let quickRestarts = 0;
    let lastStart = 0;
    let wakeLock = null;

    // Accent of the speaker (US, UK, Australia): the device's recognizer has a model for each,
    // and the right one hears British or Australian English much better. Remembered.
    const ACCENTS = ["en-US", "en-GB", "en-AU"];
    let accent = "en-US";
    try { if (ACCENTS.includes(localStorage.getItem("zwl_accent"))) accent = localStorage.getItem("zwl_accent"); } catch (error) { /* ignore */ }

    function paintAccents() {
        document.querySelectorAll(".accent").forEach(button => {
            button.setAttribute("aria-checked", String(button.dataset.lang === accent));
        });
    }
    paintAccents();
    document.querySelectorAll(".accent").forEach(button => button.addEventListener("click", () => {
        if (button.dataset.lang === accent) return;
        accent = button.dataset.lang;
        try { localStorage.setItem("zwl_accent", accent); } catch (error) { /* ignore */ }
        paintAccents();
        // Listening: switch at once (what was heard so far is kept).
        if (listening && recognizer) {
            try { recognizer.stop(); } catch (error) { /* ignore */ }
        }
    }));

    function showNotice(message) {
        els.notice.textContent = message || "";
        els.notice.hidden = !message;
    }

    function commitFinal(transcript) {
        let text = transcript.trim();
        if (!text) return;
        // Chrome on Android repeats earlier final text in later results.
        const folded = text.toLowerCase();
        if (lastFinal) {
            if (folded === lastFinal) return;
            if (folded.startsWith(lastFinal)) text = text.slice(lastFinal.length).trim();
        }
        lastFinal = folded;
        addFinal(text);
    }

    function createRecognizer() {
        const r = new Recognition();
        r.lang = accent;                      // the speaker's accent: each has its own model
        r.continuous = true;
        r.interimResults = true;
        r.maxAlternatives = 1;

        r.onresult = event => {
            quickRestarts = 0;
            let pending = "";
            for (let i = event.resultIndex; i < event.results.length; i++) {
                const result = event.results[i];
                const transcript = result[0]?.transcript || "";
                if (result.isFinal) {
                    commitFinal(transcript);
                } else {
                    pending += transcript;
                }
            }
            let shown = pending.trim();
            if (lastFinal && shown.toLowerCase().startsWith(lastFinal)) shown = shown.slice(lastFinal.length).trim();
            setInterim(shown);
        };

        r.onerror = event => {
            const error = event.error;
            if (error === "not-allowed" || error === "service-not-allowed") {
                stopListening();
                showNotice(isIOS
                    ? "Permita o Microfone e o Reconhecimento de Fala para o Safari: Ajustes › Apps › Safari › Microfone (e Ajustes › Privacidade › Reconhecimento de Fala)."
                    : "Permita o microfone para este site (ícone de cadeado na barra de endereço) e tente de novo.");
            } else if (error === "audio-capture") {
                stopListening();
                showNotice("Nenhum microfone disponível. Verifique se outro app está usando o microfone.");
            } else if (error === "network") {
                showNotice("Sem conexão: o reconhecimento de fala do navegador precisa de internet.");
            } else if (error === "language-not-supported") {
                stopListening();
                showNotice("Este navegador não reconhece inglês (en-US).");
            }
        };

        r.onend = () => {
            if (interim.text) {
                // Keep what was heard even if the engine stopped mid-phrase.
                commitFinal(interim.text);
                setInterim("");
            }
            recognizer = null;
            if (!listening) return;
            // The device ends a session by itself every so often: start the next one at once,
            // so (almost) no word is lost in between. Only an engine that keeps failing waits.
            const quick = Date.now() - lastStart < 1500;
            quickRestarts = quick ? quickRestarts + 1 : 0;
            clearTimeout(restartTimer);
            if (quickRestarts > 4) restartTimer = setTimeout(startRecognizer, 2000);
            else startRecognizer();
        };

        return r;
    }

    function startRecognizer() {
        if (!listening || recognizer || document.hidden) return;
        try {
            recognizer = createRecognizer();
            lastFinal = "";
            lastStart = Date.now();
            recognizer.start();
        } catch (error) {
            recognizer = null;
            clearTimeout(restartTimer);
            restartTimer = setTimeout(startRecognizer, 300);
        }
    }

    async function requestWakeLock() {
        try {
            if ("wakeLock" in navigator && !wakeLock) {
                wakeLock = await navigator.wakeLock.request("screen");
                wakeLock.addEventListener("release", () => { wakeLock = null; });
            }
        } catch (error) {
            wakeLock = null;
        }
    }

    function releaseWakeLock() {
        wakeLock?.release().catch(() => {});
        wakeLock = null;
    }

    function startListening() {
        if (source === "file") { FileSound.pick(); return; }      // listening starts once a file is chosen
        if (!Recognition && source !== "system") return;
        listening = true;
        showNotice("");
        els.app.classList.add("listening");
        els.mic.setAttribute("aria-label", "Parar de ouvir");
        els.micLabel.textContent = "Ouvindo… toque para parar";
        Translate.prepareOnDevice();
        requestWakeLock();
        if (source === "system") SystemSound.start();
        else startRecognizer();
    }

    /** A file is playing: the same "listening" look (the button stops it). The screen may lock. */
    function startFileListening() {
        listening = true;
        showNotice("");
        els.app.classList.add("listening");
        els.mic.setAttribute("aria-label", "Parar o áudio");
        els.micLabel.textContent = "Tocando… toque para parar";
        Translate.prepareOnDevice();
        FileSound.place();
    }

    function stopListening() {
        listening = false;
        clearTimeout(restartTimer);
        els.app.classList.remove("listening");
        els.mic.setAttribute("aria-label", "Começar a ouvir");
        els.micLabel.textContent = source === "file" ? "Toque para escolher um áudio" : "Toque para ouvir";
        releaseWakeLock();
        SystemSound.stop();
        FileSound.stop();
        FileSound.place();
        if (recognizer) {
            try { recognizer.stop(); } catch (error) { /* ignore */ }
        }
    }

    // ---------- Ouvir: the computer's own sound (a tab, a window or the whole system) ----------
    // The browser's speech recognition only hears the microphone, so the shared sound is
    // transcribed on this device by the Radio's recognizer (no credits). Computers only:
    // phones do not let a site capture other apps' sound.
    const canShareSound = Boolean(navigator.mediaDevices?.getDisplayMedia)
        && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
        && !(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    let source = "mic";
    try {
        const saved = localStorage.getItem("zwl_source");
        if ((canShareSound && saved === "system") || saved === "file") source = saved;
    } catch (error) { /* ignore */ }

    const SystemSound = (() => {
        const RATE = 16000;
        let stream = null;
        let audioCtx = null;
        let node = null;
        let chunks = [];
        let length = 0;
        let busy = false;
        let run = 0;

        function take(n) {
            const out = new Float32Array(n);
            let o = 0;
            while (o < n && chunks.length) {
                const c = chunks[0];
                const k = Math.min(c.length, n - o);
                out.set(c.subarray(0, k), o);
                o += k;
                if (k === c.length) chunks.shift(); else chunks[0] = c.subarray(k);
            }
            length -= n;
            return out;
        }

        function peek() {
            const out = new Float32Array(length);
            let o = 0;
            chunks.forEach(c => { out.set(c, o); o += c.length; });
            return out;
        }

        const rms = (pcm, from, to) => {
            let e = 0;
            for (let i = from; i < to; i++) e += pcm[i] * pcm[i];
            return Math.sqrt(e / Math.max(1, to - from));
        };

        /** Where to cut: at a pause after the speech (a sentence ends) or, by 8 s, the quietest moment. */
        function cutAt(pcm) {
            const n = pcm.length;
            if (n < RATE * 2) return 0;
            const level = rms(pcm, 0, n);
            if (n >= RATE * 2.5 && rms(pcm, n - RATE * 0.45, n) < level * 0.25) return n;      // a pause now
            if (n < RATE * 8) return 0;
            const win = Math.round(RATE * 0.3);
            let best = RATE * 8;
            let bestE = Infinity;
            for (let i = RATE * 2.5; i <= RATE * 8 - win; i += RATE * 0.05) {
                const e = rms(pcm, i, i + win);
                if (e < bestE) { bestE = e; best = i + win / 2; }
            }
            return Math.round(best);
        }

        async function work(myRun) {
            if (busy) return;
            busy = true;
            try {
                while (myRun === run) {
                    const pcm = peek();
                    const cut = cutAt(pcm);
                    if (!cut) break;
                    const piece = take(cut);
                    if (rms(piece, 0, piece.length) < 0.004) continue;             // silence: nothing to say
                    let text = "";
                    try {
                        text = await Radio.asr.transcribe(piece);
                    } catch (error) {
                        console.warn("system sound", error);
                    }
                    if (myRun !== run) return;
                    setInterim("");
                    if (text) {
                        showNotice("");
                        addFinal(text);
                    }
                }
            } finally {
                busy = false;
            }
        }

        async function start() {
            const myRun = ++run;
            try {
                stream = await navigator.mediaDevices.getDisplayMedia({
                    video: { width: 320, height: 180, frameRate: 1 },
                    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
                    systemAudio: "include",
                    selfBrowserSurface: "exclude",
                    surfaceSwitching: "include"
                });
            } catch (error) {
                if (myRun === run) {
                    stopListening();
                    showNotice("Para legendar o som do computador, escolha uma aba, janela ou a tela e marque “Compartilhar áudio”.");
                }
                return;
            }
            if (myRun !== run) { stream.getTracks().forEach(t => t.stop()); return; }
            const audio = stream.getAudioTracks()[0];
            if (!audio) {
                stream.getTracks().forEach(t => t.stop());
                stopListening();
                showNotice("Nenhum som foi compartilhado. Tente de novo e marque “Compartilhar áudio” (ou “Compartilhar áudio do sistema”) na janela.");
                return;
            }
            // The browser's "stop sharing" button also stops the captions.
            stream.getTracks().forEach(t => t.addEventListener("ended", () => { if (listening && source === "system") stopListening(); }));
            audioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: RATE });
            const input = audioCtx.createMediaStreamSource(new MediaStream([audio]));
            node = audioCtx.createScriptProcessor(4096, 1, 1);
            const mute = audioCtx.createGain();
            mute.gain.value = 0;                                          // you keep hearing the original
            node.onaudioprocess = event => {
                if (myRun !== run) return;
                chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
                length += event.inputBuffer.length;
                if (length > RATE * 30) take(length - RATE * 30);             // never more than 30 s waiting
                work(myRun);
            };
            input.connect(node);
            node.connect(mute);
            mute.connect(audioCtx.destination);
            showNotice("Ouvindo o som do computador… a legenda aparece a cada frase.");
            setInterim("");
            Radio.asr.load().catch(() => {
                if (myRun === run) showNotice("O reconhecedor de voz não conseguiu rodar neste computador.");
            });
        }

        function stop() {
            run++;
            try { node?.disconnect(); } catch (error) { /* ignore */ }
            try { audioCtx?.close(); } catch (error) { /* ignore */ }
            stream?.getTracks().forEach(t => t.stop());
            stream = null;
            audioCtx = null;
            node = null;
            chunks = [];
            length = 0;
        }

        return { start, stop };
    })();

    // ---------- Ouvir: an audio file from the device (podcast, class, audiobook…) ----------
    // It plays in the page's own audio player, so it keeps playing with the screen locked
    // (controls on the lock screen). The file is transcribed on this device by the Radio's
    // recognizer, a little ahead of what is playing; each line shows when its moment plays.
    const FileSound = (() => {
        const RATE = 16000;
        const AHEAD = 120;                         // transcribe up to 2 min ahead of what plays
        const SLICE = 1536 * 1024;                 // MP3 is read in slices (any length, little memory)
        const picker = document.createElement("input");
        picker.type = "file";
        picker.accept = "audio/*,video/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac,.mp4,.webm";
        // iPhone opens the file picker only for a real tap on the file field (not from code):
        // the field lies, invisible, right over the round button while "Arquivo" is chosen.
        picker.className = "file-picker";
        picker.setAttribute("aria-label", "Escolher um áudio");
        els.mic.insertAdjacentElement("afterend", picker);

        function place() {
            // Not playing: over the round button. Playing: over the "Arquivo" chip (another file);
            // the round button is hidden then, the player below has pause.
            els.app.classList.toggle("file-playing", source === "file" && listening);
            const chip = document.querySelector('.source[data-source="file"]');
            const target = source !== "file" ? null : listening ? chip : els.mic.disabled ? null : els.mic;
            picker.style.display = target ? "block" : "none";
            if (!target) return;
            picker.style.left = target.offsetLeft + "px";
            picker.style.top = target.offsetTop + "px";
            picker.style.width = target.offsetWidth + "px";
            picker.style.height = target.offsetHeight + "px";
        }
        addEventListener("resize", place);
        new ResizeObserver(place).observe(els.mic.parentElement);
        const audio = els.fileAudio;
        let file = null;
        let url = "";
        let run = 0;
        let segments = [];                         // { start, end, text } in time order
        let shown = 0;
        let doneUntil = 0;                         // transcribed up to (seconds)
        let whole = null;                          // non-MP3: the whole file, 16 kHz mono
        let working = false;                       // still transcribing
        let diag = {};                             // what the MP3 reader saw (shown when nothing works)

        // Where each file stopped (like YouTube): the same file picked again goes on from there.
        // A file is known by its name and size; a finished file starts over next time.
        const positionKey = f => `zwl_file_pos_${f.name}|${f.size}`;
        function savedPosition(f) {
            try {
                const value = JSON.parse(localStorage.getItem(positionKey(f)) || "null");
                return value && Number.isFinite(value.t) ? value.t : 0;
            } catch (error) {
                return 0;
            }
        }
        let lastSaved = 0;
        function savePosition(force = false) {
            if (!file || !audio.duration || audio.seeking) return;
            if (!force && Date.now() - lastSaved < 2000) return;
            lastSaved = Date.now();
            const t = audio.currentTime;
            const d = audio.duration;
            try {
                if (Number.isFinite(d) && t > d - 5) localStorage.removeItem(positionKey(file));
                else if (t > 3) localStorage.setItem(positionKey(file), JSON.stringify({ t, at: Date.now() }));
            } catch (error) { /* ignore */ }
        }
        const clock = t => {
            const s = Math.floor(t);
            const h = Math.floor(s / 3600);
            const m = Math.floor((s % 3600) / 60);
            const ss = String(s % 60).padStart(2, "0");
            return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
        };

        const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
        const isMp3 = f => /mpeg|mp3/i.test(f.type) || /\.mp3$/i.test(f.name);

        async function decode(bytes) {
            const offline = new OfflineAudioContext(1, RATE * 30, RATE);
            const buffer = await new Promise((resolve, reject) => {
                const done = offline.decodeAudioData(bytes, resolve, reject);     // callback form: older Safari
                if (done?.then) done.then(resolve, reject);
            });
            const n = buffer.numberOfChannels;
            let mono = buffer.getChannelData(0);
            if (n > 1) {
                const mix = new Float32Array(mono.length);
                for (let c = 0; c < n; c++) {
                    const data = buffer.getChannelData(c);
                    for (let i = 0; i < mix.length; i++) mix[i] += data[i] / n;
                }
                mono = mix;
            }
            if (buffer.sampleRate === RATE) return mono;
            const ratio = buffer.sampleRate / RATE;                       // (a browser that ignored the rate)
            const out = new Float32Array(Math.floor(mono.length / ratio));
            for (let i = 0; i < out.length; i++) out[i] = mono[Math.floor(i * ratio)];
            return out;
        }

        // MP3 = a chain of small frames. Each slice is cut exactly between two frames (Safari
        // decodes nothing from a slice that starts mid-frame) and its time is counted in frames.
        const MP3_RATES = [[11025, 12000, 8000], null, [22050, 24000, 16000], [44100, 48000, 32000]];
        const MP3_KBPS = [
            [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],          // MPEG-2 / 2.5
            [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]        // MPEG-1
        ];

        /** { size, samples, rate } of the MP3 frame at i, or null. */
        function mp3Frame(b, i) {
            if (i + 4 > b.length || b[i] !== 0xFF || (b[i + 1] & 0xE0) !== 0xE0) return null;
            const version = (b[i + 1] >> 3) & 3;
            const layer = (b[i + 1] >> 1) & 3;
            const kbpsIndex = b[i + 2] >> 4;
            const rateIndex = (b[i + 2] >> 2) & 3;
            if (version === 1 || layer !== 1 || kbpsIndex === 0 || kbpsIndex === 15 || rateIndex === 3) return null;
            const mpeg1 = version === 3;
            const rate = MP3_RATES[version][rateIndex];
            const kbps = MP3_KBPS[mpeg1 ? 1 : 0][kbpsIndex];
            const size = Math.floor((mpeg1 ? 144000 : 72000) * kbps / rate) + ((b[i + 2] >> 1) & 1);
            return { size, samples: mpeg1 ? 1152 : 576, rate };
        }

        /** First real frame at or after i (its next frame must follow right after it). */
        function mp3Sync(b, i) {
            for (; i + 4 < b.length; i++) {
                const frame = mp3Frame(b, i);
                if (!frame) continue;
                const next = mp3Frame(b, i + frame.size);
                const third = next && mp3Frame(b, i + frame.size + next.size);
                if (next && third && next.rate === frame.rate && third.rate === frame.rate) return i;
                if (i + frame.size + 4 > b.length) return -1;
            }
            return -1;
        }

        /** Gives the sound from `from` seconds on, in pieces: { pcm, start } (null at the end). */
        // ---- M4A / M4B / MP4 (AAC): like the Radio, the AAC frames are taken out of the file
        // a few seconds at a time, each given a small ADTS header, and decoded piece by piece:
        // any length, little memory, and the same decoding the Radio uses on iPhone. ----
        let kindOf = "";
        let mp4 = null;

        async function sniff() {
            if (kindOf) return kindOf;
            const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
            const text = (from, to) => String.fromCharCode(...b.slice(from, to));
            if (["ftyp", "moov", "wide", "mdat", "free", "skip"].includes(text(4, 8))) return (kindOf = "mp4");
            if (text(0, 4) === "RIFF" && text(8, 12) === "WAVE") return (kindOf = "wav");
            // Formats the browser decodes as a whole (Ogg/Opus/Vorbis, FLAC, WebM/MKV, AIFF, CAF).
            if (["OggS", "fLaC", "FORM", "caff"].includes(text(0, 4)) || (b[0] === 0x1A && b[1] === 0x45 && b[2] === 0xDF && b[3] === 0xA3)) {
                return (kindOf = "other");
            }
            // Past an ID3 tag: AAC (ADTS) or MP3 frames?
            const start = await tagEnd();
            const h = new Uint8Array(await file.slice(start, start + 4).arrayBuffer());
            if (h[0] === 0xFF && (h[1] & 0xF6) === 0xF0) return (kindOf = "adts");
            if (h[0] === 0xFF && (h[1] & 0xE0) === 0xE0) return (kindOf = "mp3");
            kindOf = isMp3(file) || start > 0 ? "mp3" : "other";
            return kindOf;
        }

        const fourcc = (view, at) => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));

        function boxes(view, start, end) {
            const out = [];
            let at = start;
            while (at + 8 <= end) {
                let size = view.getUint32(at);
                const type = fourcc(view, at + 4);
                let header = 8;
                if (size === 1) { size = view.getUint32(at + 8) * 2 ** 32 + view.getUint32(at + 12); header = 16; }
                else if (size === 0) size = end - at;
                if (size < header) break;
                out.push({ type, start: at + header, end: Math.min(end, at + size) });
                at += size;
            }
            return out;
        }

        const child = (view, box, type) => box && boxes(view, box.start, box.end).find(b => b.type === type);

        function descriptor(view, at) {
            const tag = view.getUint8(at++);
            let length = 0;
            for (let k = 0; k < 4; k++) {
                const c = view.getUint8(at++);
                length = (length << 7) | (c & 0x7F);
                if (!(c & 0x80)) break;
            }
            return { tag, start: at, end: at + length };
        }

        async function mp4Index() {
            if (mp4) return mp4;
            let at = 0;
            let view = null;
            while (at + 8 <= file.size) {                                // the "moov" box: the file's table
                const h = new DataView(await file.slice(at, at + 16).arrayBuffer());
                let size = h.getUint32(0);
                const type = fourcc(h, 4);
                if (size === 1) size = h.getUint32(8) * 2 ** 32 + h.getUint32(12);
                else if (size === 0) size = file.size - at;
                if (size < 8) throw new Error("mp4 box");
                if (type === "moov") { view = new DataView(await file.slice(at, at + size).arrayBuffer()); at += size; break; }
                at += size;
            }
            if (!view) throw new Error("no moov");
            const moovEnd = at;
            const moov = { start: 8, end: view.byteLength };
            const trak = boxes(view, moov.start, moov.end).filter(b => b.type === "trak").find(t => {
                const hdlr = child(view, child(view, t, "mdia"), "hdlr");
                return hdlr && fourcc(view, hdlr.start + 8) === "soun";
            });
            if (!trak) throw new Error("no sound track");
            const mdia = child(view, trak, "mdia");
            const mdhd = child(view, mdia, "mdhd");
            const timescale = view.getUint8(mdhd.start) === 1 ? view.getUint32(mdhd.start + 20) : view.getUint32(mdhd.start + 12);
            const stbl = child(view, child(view, mdia, "minf"), "stbl");

            // Codec settings (AudioSpecificConfig, inside stsd › mp4a › esds).
            const stsd = child(view, stbl, "stsd");
            const entry = boxes(view, stsd.start + 8, stsd.end)[0];
            if (!entry || entry.type !== "mp4a") throw new Error("codec " + (entry?.type || "?"));
            const soundVersion = view.getUint16(entry.start + 8);
            const esds = child(view, { start: entry.start + 28 + (soundVersion === 1 ? 16 : soundVersion === 2 ? 36 : 0), end: entry.end }, "esds");
            if (!esds) throw new Error("no esds");
            let d = descriptor(view, esds.start + 4);                   // ES descriptor
            let p = d.start + 2;
            const flags = view.getUint8(p++);
            if (flags & 0x80) p += 2;
            if (flags & 0x40) p += 1 + view.getUint8(p);
            if (flags & 0x20) p += 2;
            d = descriptor(view, p);                                    // decoder config
            d = descriptor(view, d.start + 13);                         // AudioSpecificConfig
            const a = view.getUint8(d.start), b = view.getUint8(d.start + 1);
            const aot = a >> 3;
            const freqIndex = ((a & 7) << 1) | (b >> 7);
            const channels = (b >> 3) & 15;
            if (freqIndex > 12) throw new Error("rate");
            const profile = aot === 5 || aot === 29 ? 1 : Math.max(0, Math.min(3, aot - 1));    // HE-AAC: its AAC core

            // Where each frame is and when it plays.
            const stsz = child(view, stbl, "stsz");
            const fixed = view.getUint32(stsz.start + 4);
            const count = view.getUint32(stsz.start + 8);
            const sizes = new Uint32Array(count);
            for (let i = 0; i < count; i++) sizes[i] = fixed || view.getUint32(stsz.start + 12 + i * 4);
            const co64 = child(view, stbl, "co64");
            const stco = co64 || child(view, stbl, "stco");
            const chunks = view.getUint32(stco.start + 4);
            const chunkAt = k => co64 ? view.getUint32(stco.start + 8 + k * 8) * 2 ** 32 + view.getUint32(stco.start + 12 + k * 8)
                : view.getUint32(stco.start + 8 + k * 4);
            const stsc = child(view, stbl, "stsc");
            const runs = view.getUint32(stsc.start + 4);
            const offsets = new Float64Array(count);
            let n = 0;
            for (let r = 0; r < runs && n < count; r++) {
                const firstChunk = view.getUint32(stsc.start + 8 + r * 12) - 1;
                const perChunk = view.getUint32(stsc.start + 12 + r * 12);
                const lastChunk = r + 1 < runs ? view.getUint32(stsc.start + 8 + (r + 1) * 12) - 1 : chunks;
                for (let c = firstChunk; c < lastChunk && n < count; c++) {
                    let o = chunkAt(c);
                    for (let k = 0; k < perChunk && n < count; k++) { offsets[n] = o; o += sizes[n]; n++; }
                }
            }
            const stts = child(view, stbl, "stts");
            const starts = new Float64Array(count);
            let t = 0;
            n = 0;
            for (let e = 0, entries = view.getUint32(stts.start + 4); e < entries && n < count; e++) {
                const samples = view.getUint32(stts.start + 8 + e * 8);
                const delta = view.getUint32(stts.start + 12 + e * 8) / timescale;
                for (let k = 0; k < samples && n < count; k++) { starts[n++] = t; t += delta; }
            }
            mp4 = { profile, freqIndex, channels, sizes, offsets, starts, count, end: t };
            if (!count) {
                // Fragmented MP4 (e.g. audio saved from YouTube or streaming): the frames are listed
                // in small "moof" boxes spread along the file, each before its own sound.
                const tkhd = child(view, trak, "tkhd");
                const trackId = view.getUint32(tkhd.start + (view.getUint8(tkhd.start) === 1 ? 20 : 12));
                const trex = boxes(view, ...(b => [b.start, b.end])(child(view, moov, "mvex") || { start: 0, end: 0 }))
                    .filter(b => b.type === "trex").find(b => view.getUint32(b.start + 4) === trackId);
                Object.assign(mp4, {
                    fragmented: true, timescale, trackId,
                    defaultDuration: trex ? view.getUint32(trex.start + 12) : 1024,
                    defaultSize: trex ? view.getUint32(trex.start + 16) : 0,
                    refs: null, firstMoof: -1
                });
                // The segment index (sidx), if the file has one, says where each part starts.
                let p2 = moovEnd;
                while (p2 + 8 <= file.size) {
                    const h = new DataView(await file.slice(p2, p2 + 16).arrayBuffer());
                    let size = h.getUint32(0);
                    const type = fourcc(h, 4);
                    if (size === 1) size = h.getUint32(8) * 2 ** 32 + h.getUint32(12);
                    else if (size === 0) size = file.size - p2;
                    if (size < 8) break;
                    if (type === "moof") { mp4.firstMoof = p2; break; }
                    if (type === "sidx" && !mp4.refs) {
                        const v = new DataView(await file.slice(p2, p2 + size).arrayBuffer());
                        const version = v.getUint8(8);
                        const scale = v.getUint32(16);
                        let q = 20;
                        let time = version ? v.getUint32(q) * 2 ** 32 + v.getUint32(q + 4) : v.getUint32(q);
                        q += version ? 8 : 4;
                        let offset = p2 + size + (version ? v.getUint32(q) * 2 ** 32 + v.getUint32(q + 4) : v.getUint32(q));
                        q += (version ? 8 : 4) + 2;
                        const n = v.getUint16(q);
                        q += 2;
                        const refs = [];
                        for (let r = 0; r < n; r++, q += 12) {
                            const word = v.getUint32(q);
                            if (word >>> 31) { refs.length = 0; break; }       // nested index: scan instead
                            refs.push({ offset, time: time / scale });
                            offset += word & 0x7FFFFFFF;
                            time += v.getUint32(q + 4);
                        }
                        if (refs.length) mp4.refs = refs;
                    }
                    p2 += size;
                }
                if (mp4.firstMoof < 0 && !mp4.refs) throw new Error("no fragments");
                diag.frag = mp4.refs ? "sidx" + mp4.refs.length : "scan";
            }
            diag.aac = `${aot}/${freqIndex}/${channels}/${count}`;
            return mp4;
        }

        function adtsFrame(frame, m, out, at) {
            const length = frame.length + 7;
            out[at] = 0xFF;
            out[at + 1] = 0xF1;
            out[at + 2] = (m.profile << 6) | (m.freqIndex << 2) | (m.channels >> 2);
            out[at + 3] = ((m.channels & 3) << 6) | (length >> 11);
            out[at + 4] = (length >> 3) & 0xFF;
            out[at + 5] = ((length & 7) << 5) | 0x1F;
            out[at + 6] = 0xFC;
            out.set(frame, at + 7);
            return at + length;
        }

        /** One fragment: its frames ({ offset, size, time }) and where the next one starts. */
        async function readFragment(m, at) {
            const h = new DataView(await file.slice(at, at + 8).arrayBuffer());
            const size = h.getUint32(0);
            if (fourcc(h, 4) !== "moof" || size < 8) throw new Error("not a fragment");
            const v = new DataView(await file.slice(at, at + size).arrayBuffer());
            const trafs = boxes(v, 8, size).filter(b => b.type === "traf");
            const samples = [];
            let time = null;
            for (const traf of trafs) {
                const tfhd = child(v, traf, "tfhd");
                if (!tfhd || v.getUint32(tfhd.start + 4) !== m.trackId) continue;
                const flags = v.getUint32(tfhd.start) & 0xFFFFFF;
                let q = tfhd.start + 8;
                let base = at;
                if (flags & 0x01) { base = v.getUint32(q) * 2 ** 32 + v.getUint32(q + 4); q += 8; }
                if (flags & 0x02) q += 4;
                let duration = m.defaultDuration, sampleSize = m.defaultSize;
                if (flags & 0x08) { duration = v.getUint32(q); q += 4; }
                if (flags & 0x10) { sampleSize = v.getUint32(q); q += 4; }
                const tfdt = child(v, traf, "tfdt");
                let tick = tfdt ? (v.getUint8(tfdt.start) === 1 ? v.getUint32(tfdt.start + 4) * 2 ** 32 + v.getUint32(tfdt.start + 8) : v.getUint32(tfdt.start + 4)) : 0;
                if (time === null) time = tick / m.timescale;
                let next = base;                                          // data of several truns follows on
                for (const trun of boxes(v, traf.start, traf.end).filter(b => b.type === "trun")) {
                    const tf = v.getUint32(trun.start) & 0xFFFFFF;
                    const n = v.getUint32(trun.start + 4);
                    let r = trun.start + 8;
                    let offset = next;
                    if (tf & 0x01) { offset = base + v.getInt32(r); r += 4; }
                    if (tf & 0x04) r += 4;
                    for (let k = 0; k < n; k++) {
                        let d = duration, sz = sampleSize;
                        if (tf & 0x100) { d = v.getUint32(r); r += 4; }
                        if (tf & 0x200) { sz = v.getUint32(r); r += 4; }
                        if (tf & 0x400) r += 4;
                        if (tf & 0x800) r += 4;
                        samples.push({ offset, size: sz, time: tick / m.timescale });
                        offset += sz;
                        tick += d;
                    }
                    next = offset;
                }
            }
            // The next fragment: skip the sound (mdat) and anything else.
            let p = at + size;
            let following = null;
            while (p + 8 <= file.size) {
                const b = new DataView(await file.slice(p, p + 16).arrayBuffer());
                let bs = b.getUint32(0);
                if (bs === 1) bs = b.getUint32(8) * 2 ** 32 + b.getUint32(12);
                else if (bs === 0) bs = file.size - p;
                if (bs < 8) break;
                if (fourcc(b, 4) === "moof") { following = p; break; }
                p += bs;
            }
            return { time: time ?? 0, samples, next: following };
        }

        /** The fragment where "from" is. */
        async function fragmentAt(m, from) {
            if (m.refs) {
                let k = 0;
                while (k + 1 < m.refs.length && m.refs[k + 1].time <= from) k++;
                return m.refs[k].offset;
            }
            if (from > 1 && Number.isFinite(audio.duration) && audio.duration > 0) {
                // No index: guess the place from the size, find a fragment nearby, then walk.
                for (const back of [0, 2, 8, 32]) {
                    let guess = Math.floor(m.firstMoof + (file.size - m.firstMoof) * from / audio.duration) - back * 1024 * 1024;
                    if (guess <= m.firstMoof) break;
                    const b = new Uint8Array(await file.slice(guess, guess + 1024 * 1024).arrayBuffer());
                    for (let i = 4; i + 4 < b.length; i++) {
                        if (b[i] !== 0x6D || b[i + 1] !== 0x6F || b[i + 2] !== 0x6F || b[i + 3] !== 0x66) continue;   // "moof"
                        const at = guess + i - 4;
                        try {
                            const f = await readFragment(m, at);
                            if (f.time <= from) return at;
                        } catch (error) { continue; }
                        break;
                    }
                }
            }
            return m.firstMoof;
        }

        async function fragmentReader(m, from) {
            let at = await fragmentAt(m, from);
            let queue = [];                                   // frames of the current fragment not used yet
            let failures = 0;
            return async () => {
                while (true) {
                    const parts = [];
                    let bytes = 0;
                    let start = null;
                    // About 20 s of sound: from one or more fragments, or a part of a long one.
                    while (start === null || queue.length === 0 || queue[0].time - start < 20) {
                        if (!queue.length) {
                            if (at === null || at === undefined) break;
                            const f = await readFragment(m, at);
                            at = f.next;
                            queue = f.samples.filter(smp => smp.time + 0.1 >= from);
                            continue;
                        }
                        if (start === null) start = queue[0].time;
                        let n = 0;
                        while (n < queue.length && queue[n].time - start < 20) n++;
                        const take = queue.splice(0, Math.max(1, n));
                        const first = take[0].offset;
                        const end = take[take.length - 1].offset + take[take.length - 1].size;
                        parts.push({ raw: new Uint8Array(await file.slice(first, end).arrayBuffer()), first, samples: take });
                        bytes += take.reduce((sum, smp) => sum + smp.size + 7, 0);
                        if (queue.length) break;                      // 20 s reached inside this fragment
                    }
                    if (!parts.length) return null;
                    const out = new Uint8Array(bytes);
                    let o = 0;
                    for (const part of parts) {
                        for (const smp of part.samples) {
                            const x = smp.offset - part.first;
                            if (x >= 0 && x + smp.size <= part.raw.length) o = adtsFrame(part.raw.subarray(x, x + smp.size), m, out, o);
                        }
                    }
                    from = 0;
                    try {
                        const pcm = await decodeAdts(out.subarray(0, o));
                        failures = 0;
                        diag.ok = (diag.ok || 0) + 1;
                        return { pcm, start };
                    } catch (error) {
                        diag.bad = (diag.bad || 0) + 1;
                        diag.err = String(error?.name || error).slice(0, 30);
                        if (++failures >= 3) throw error;
                    }
                }
            };
        }

        async function mp4Reader(from) {
            const m = await mp4Index();
            if (m.fragmented) return fragmentReader(m, from);
            let lo = 0, hi = m.count;                                    // first frame at "from"
            while (lo < hi) { const mid = (lo + hi) >> 1; if (m.starts[mid] < from) lo = mid + 1; else hi = mid; }
            let index = Math.max(0, lo - 1);
            let failures = 0;
            return async () => {
                while (index < m.count) {
                    const first = index;
                    let last = index;
                    let bytes = 0;
                    // About 20 s of sound, read in one go (frames lie next to each other in the file).
                    while (last < m.count && m.starts[last] - m.starts[first] < 20 && m.offsets[last] - m.offsets[first] < 4 * 1024 * 1024) {
                        bytes += m.sizes[last] + 7;
                        last++;
                    }
                    if (last === first) last = first + 1;
                    index = last;
                    const begin = m.offsets[first];
                    const raw = new Uint8Array(await file.slice(begin, m.offsets[last - 1] + m.sizes[last - 1]).arrayBuffer());
                    const out = new Uint8Array(bytes || (m.sizes[first] + 7));
                    let at = 0;
                    for (let k = first; k < last; k++) {
                        const o = m.offsets[k] - begin;
                        if (o < 0 || o + m.sizes[k] > raw.length) continue;
                        at = adtsFrame(raw.subarray(o, o + m.sizes[k]), m, out, at);
                    }
                    try {
                        const pcm = await decodeAdts(out.subarray(0, at));
                        failures = 0;
                        diag.ok = (diag.ok || 0) + 1;
                        return { pcm, start: m.starts[first] };
                    } catch (error) {
                        diag.bad = (diag.bad || 0) + 1;
                        diag.err = String(error?.name || error).slice(0, 30);
                        if (++failures >= 3) throw error;
                    }
                }
                return null;
            };
        }

        async function decodeAdts(bytes) {
            if (window.__zwordsFileDecode) return window.__zwordsFileDecode(bytes.slice());      // tests only
            return decode(bytes.slice().buffer);
        }

        /** WAV: plain samples, read straight from the file (any length). */
        async function wavReader(from) {
            const head = new DataView(await file.slice(0, Math.min(file.size, 1024 * 1024)).arrayBuffer());
            let at = 12, fmt = null, data = null;
            while (at + 8 <= head.byteLength) {
                const id = fourcc(head, at);
                const size = head.getUint32(at + 4, true);
                if (id === "fmt ") fmt = { format: head.getUint16(at + 8, true), channels: head.getUint16(at + 10, true),
                    rate: head.getUint32(at + 12, true), align: head.getUint16(at + 20, true), bits: head.getUint16(at + 22, true) };
                if (id === "data") { data = { start: at + 8, end: Math.min(file.size, at + 8 + (size || file.size)) }; break; }
                at += 8 + size + (size & 1);
            }
            if (!fmt || !data) throw new Error("wav");
            const float = fmt.format === 3 || (fmt.format === 0xFFFE && fmt.bits === 32 && head.getUint16(at, true) === 3);
            const bytesPer = fmt.bits / 8;
            let byte = data.start + Math.floor(from * fmt.rate) * fmt.align;
            return async () => {
                if (byte >= data.end) return null;
                const frames = Math.min(Math.floor((data.end - byte) / fmt.align), fmt.rate * 20);
                if (frames <= 0) return null;
                const v = new DataView(await file.slice(byte, byte + frames * fmt.align).arrayBuffer());
                const start = (byte - data.start) / fmt.align / fmt.rate;
                byte += frames * fmt.align;
                const mono = new Float32Array(frames);
                for (let i = 0; i < frames; i++) {
                    let sum = 0;
                    for (let c = 0; c < fmt.channels; c++) {
                        const o = i * fmt.align + c * bytesPer;
                        sum += float ? v.getFloat32(o, true)
                            : bytesPer === 2 ? v.getInt16(o, true) / 32768
                            : bytesPer === 3 ? ((v.getUint8(o) | v.getUint8(o + 1) << 8 | v.getInt8(o + 2) << 16) / 8388608)
                            : bytesPer === 4 ? v.getInt32(o, true) / 2147483648
                            : (v.getUint8(o) - 128) / 128;
                    }
                    mono[i] = sum / fmt.channels;
                }
                const ratio = fmt.rate / RATE;
                const out = new Float32Array(Math.floor(frames / ratio));
                const span = Math.max(1, Math.round(ratio));
                for (let i = 0; i < out.length; i++) {
                    const x = Math.floor(i * ratio);
                    let sum = 0;
                    for (let k = 0; k < span; k++) sum += mono[x + k] || 0;
                    out[i] = sum / span;
                }
                return { pcm: out, start };
            };
        }

        /** AAC file (.aac, ADTS frames, like the Radio): read in pieces cut between frames. */
        async function adtsReader(from) {
            const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
            const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
            let byte = await tagEnd();
            if (duration && from > 0) byte = Math.floor(byte + (file.size - byte) * Math.min(1, from / duration));
            let time = duration ? from : 0;
            let synced = byte === (await tagEnd());
            let failures = 0;
            return async () => {
                while (byte < file.size) {
                    const b = new Uint8Array(await file.slice(byte, byte + SLICE + 8192).arrayBuffer());
                    const frameAt = i => (i + 7 <= b.length && b[i] === 0xFF && (b[i + 1] & 0xF6) === 0xF0)
                        ? ((b[i + 3] & 3) << 11) | (b[i + 4] << 3) | (b[i + 5] >> 5) : 0;
                    let i = 0;
                    if (!synced) {
                        while (i + 7 < b.length && !(frameAt(i) > 7 && frameAt(i + frameAt(i)) > 7)) i++;
                        if (i + 7 >= b.length) { byte += SLICE; continue; }
                        synced = true;
                    }
                    const first = i;
                    let frames = 0;
                    const rate = AAC_RATES[(b[i + 2] >> 2) & 15] || 44100;
                    while (i < SLICE || i === first) {
                        const length = frameAt(i);
                        if (length <= 7 || i + length > b.length) break;
                        i += length;
                        frames++;
                    }
                    if (i === first) { synced = false; byte += first + 1; continue; }
                    const start = time;
                    time += frames * 1024 / rate;
                    byte += i;
                    try {
                        const pcm = await decodeAdts(b.subarray(first, i));
                        failures = 0;
                        return { pcm, start };
                    } catch (error) {
                        diag.err = String(error?.name || error).slice(0, 30);
                        if (++failures >= 3) throw error;
                    }
                }
                return null;
            };
        }

        async function reader(from) {
            const kind = await sniff();
            diag = { size: file.size, kind };
            if (kind === "mp4") {
                try {
                    return await mp4Reader(from);
                } catch (error) {
                    diag.mp4 = String(error?.message || error).slice(0, 30);   // e.g. not AAC: the browser decodes it
                }
            }
            if (kind === "wav") return wavReader(from);
            if (kind === "adts") return adtsReader(from);
            if (kind !== "mp3") {
                // Any other format: the browser decodes the whole file (up to about 1.5 h on a phone).
                const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
                if (duration > 95 * 60 || (!duration && file.size > 150 * 1024 * 1024)) throw new Error("too big");
                let at = Math.floor(from * RATE);
                return async () => {
                    if (!whole) whole = await decode(await file.arrayBuffer());
                    if (at >= whole.length) return null;
                    const piece = { pcm: whole.subarray(at, at + RATE * 30), start: at / RATE };
                    at += RATE * 30;
                    return piece;
                };
            }
            const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
            let byte = duration ? Math.floor(file.size * Math.min(1, from / duration)) : 0;
            let time = duration ? from : 0;
            let synced = false;
            let failures = 0;
            Object.assign(diag, { slices: 0, syncs: 0, ok: 0, bad: 0 });
            return async () => {
                if (byte === 0) {
                    byte = await tagEnd();
                    diag.tag = byte;
                    const peek = new Uint8Array(await file.slice(byte, byte + 6).arrayBuffer());
                    diag.at = [...peek].map(x => x.toString(16).padStart(2, "0")).join("");
                }
                while (byte < file.size) {
                    const b = new Uint8Array(await file.slice(byte, byte + SLICE + 8192).arrayBuffer());
                    diag.slices++;
                    diag.read = b.length;
                    let i = 0;
                    if (!synced) {
                        i = mp3Sync(b, 0);
                        if (i < 0) {
                            // Frames not recognized: hand the raw piece to the browser (as before).
                            const raw = b.slice(0, Math.min(b.length, SLICE));
                            byte += raw.length;
                            diag.raw = (diag.raw || 0) + 1;
                            try {
                                const pcm = await decodeMp3(raw);
                                const start = time;
                                time += pcm.length / RATE;
                                diag.ok++;
                                return { pcm, start };
                            } catch (error) {
                                diag.bad++;
                                diag.err = String(error?.name || error).slice(0, 30);
                                continue;
                            }
                        }
                        synced = true;
                        diag.syncs++;
                    }
                    const first = i;
                    let samples = 0;
                    let rate = 44100;
                    while (i < SLICE || i === first) {
                        const frame = mp3Frame(b, i);
                        if (!frame || i + frame.size > b.length) break;
                        samples += frame.samples;
                        rate = frame.rate;
                        i += frame.size;
                    }
                    if (i === first) {                               // lost the chain: find it again
                        synced = false;
                        byte += first + 1;
                        continue;
                    }
                    const start = time;
                    time += samples / rate;
                    byte += i;
                    if (byte >= file.size - 4) byte = file.size;
                    try {
                        const pcm = await decodeMp3(b.slice(first, i));
                        failures = 0;
                        diag.ok++;
                        diag.len = pcm.length;
                        return { pcm, start };
                    } catch (error) {
                        console.warn("mp3 piece", error);
                        diag.bad++;
                        diag.err = String(error?.name || error).slice(0, 30);
                        if (++failures >= 3) throw new Error("undecodable");
                    }
                }
                return null;
            };
        }

        /** Where the sound starts: after the ID3 tag at the start of the file (title, cover…). */
        async function tagEnd() {
            const b = new Uint8Array(await file.slice(0, 10).arrayBuffer());
            if (b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return 0;            // "ID3"
            const size = (b[6] & 0x7F) << 21 | (b[7] & 0x7F) << 14 | (b[8] & 0x7F) << 7 | (b[9] & 0x7F);
            return 10 + size + (b[5] & 0x10 ? 10 : 0);
        }

        const join = (a, b) => { const out = new Uint8Array(a.length + b.length); out.set(a); out.set(b, a.length); return out; };
        const EMPTY_TAG = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]);     // an empty ID3 tag
        let head = null;

        /**
         * Safari only decodes something that looks like a whole MP3 file: each piece goes with an
         * empty tag in front or, if that isn't enough, with the file's real beginning (its sound
         * is then cut off again).
         */
        async function decodeMp3(frames) {
            try {
                return await decode(join(EMPTY_TAG, frames).buffer);
            } catch (error) { /* try with the real beginning */ }
            if (!head) {
                const start = await tagEnd();
                const b = new Uint8Array(await file.slice(0, start + 65536).arrayBuffer());
                let i = mp3Sync(b, start);
                if (i < 0) i = b.length;                         // no frames found: the raw beginning
                for (let n = 0; n < 40; n++) {
                    const frame = mp3Frame(b, i);
                    if (!frame || i + frame.size > b.length) break;
                    i += frame.size;
                }
                const bytes = b.slice(0, i);
                head = { bytes, samples: (await decode(bytes.slice().buffer)).length };
            }
            const pcm = await decode(join(head.bytes, frames).buffer);
            return pcm.subarray(Math.min(pcm.length, head.samples));
        }

        const rms = (pcm, from, to) => {
            let e = 0;
            for (let i = from; i < to; i++) e += pcm[i] * pcm[i];
            return Math.sqrt(e / Math.max(1, to - from));
        };

        /** A line of 2.5–8 s, cut at a pause (the quietest moment). */
        function cutAt(pcm) {
            if (pcm.length <= RATE * 8) return pcm.length;
            const win = Math.round(RATE * 0.3);
            let best = RATE * 8;
            let bestE = Infinity;
            for (let i = RATE * 2.5; i <= RATE * 8 - win; i += RATE * 0.05) {
                const e = rms(pcm, i, i + win);
                if (e < bestE) { bestE = e; best = i + win / 2; }
            }
            return Math.round(best);
        }

        let jumped = false;                        // the person moved the player: skipped lines stay out

        function reveal() {
            if (audio.seeking) return;
            if (jumped) {
                jumped = false;
                const t = audio.currentTime;
                shown = segments.findIndex(seg => seg.end >= t);
                if (shown < 0) shown = segments.length;
            }
            const now = audio.currentTime + 0.25;
            while (shown < segments.length && segments[shown].start <= now) {
                setInterim("");
                addFinal(segments[shown++].text);
            }
            if (listening && source === "file" && working && !audio.paused && shown >= segments.length && doneUntil < now - 1) {
                setInterim("…");                                   // the recognizer is catching up
            }
        }

        async function transcribeFrom(from) {
            const myRun = ++run;
            segments = [];
            shown = 0;
            doneUntil = from;
            working = true;
            try {
                await transcribeRun(myRun, from);
            } finally {
                if (myRun === run) { working = false; setInterim(""); }
            }
        }

        async function transcribeRun(myRun, from) {
            let next;
            try {
                next = await reader(from);
            } catch (error) {
                if (myRun !== run) return;
                showNotice(/too big/.test(error?.message)
                    ? "Este arquivo é longo demais para legendar neste formato. Use MP3, M4A, AAC ou WAV (funcionam com qualquer duração). O áudio toca normalmente."
                    : `Não consegui ler este arquivo para legendar. O áudio toca normalmente. [${Object.entries(diag).map(([k, v]) => k + ":" + v).join(" ")} ${String(error?.message || error).slice(0, 40)}]`);
                return;
            }
            let buf = new Float32Array(0);
            let bufStart = from;
            let ended = false;
            try {
                await Radio.asr.load();
            } catch (error) {
                if (myRun === run) showNotice("O reconhecedor de voz não conseguiu rodar neste aparelho. O áudio toca sem legenda.");
                return;
            }
            while (myRun === run) {
                if (bufStart - audio.currentTime > AHEAD) { await sleep(1000); continue; }
                if (buf.length < RATE * 8 && !ended) {
                    let piece = null;
                    try {
                        piece = await next();
                    } catch (error) {
                        if (myRun === run) showNotice(`Não consegui ler este arquivo para legendar (${file.name.split(".").pop() || "?"}, ${file.type || "tipo desconhecido"}). O áudio toca normalmente. ` +
                            `[${Object.entries(diag).map(([k, v]) => k + ":" + v).join(" ")} ${String(error?.message || error).slice(0, 40)}]`);
                        return;
                    }
                    if (myRun !== run) return;
                    if (!piece) { ended = true; continue; }
                    if (!buf.length) bufStart = piece.start;
                    const joined = new Float32Array(buf.length + piece.pcm.length);
                    joined.set(buf);
                    joined.set(piece.pcm, buf.length);
                    buf = joined;
                    continue;
                }
                if (!buf.length) {
                    if (!segments.length && myRun === run && from === 0) {
                        showNotice(`Não encontrei fala para legendar neste arquivo (${file.name.split(".").pop() || "?"}, ${file.type || "tipo desconhecido"}). ` +
                            `[${Object.entries(diag).map(([k, v]) => k + ":" + v).join(" ")}]`);
                    }
                    break;
                }
                const cut = cutAt(buf);
                const pcm = buf.slice(0, cut);
                buf = buf.slice(cut);
                const start = bufStart;
                bufStart += cut / RATE;
                if (rms(pcm, 0, pcm.length) < 0.004) { doneUntil = bufStart; continue; }   // silence
                let text = "";
                try { text = await Radio.asr.transcribe(pcm); } catch (error) { console.warn("file", error); }
                if (myRun !== run) return;
                doneUntil = bufStart;
                if (text) segments.push({ start, end: bufStart, text });
                reveal();
            }
        }

        function pick() {
            picker.value = "";
            picker.click();
        }

        picker.addEventListener("change", () => {
            const chosen = picker.files?.[0];
            if (!chosen) return;
            stop();
            file = chosen;
            whole = null;
            head = null;
            kindOf = "";
            mp4 = null;
            url = URL.createObjectURL(file);
            const resumeAt = savedPosition(file);
            audio.src = resumeAt > 0 ? `${url}#t=${resumeAt.toFixed(1)}` : url;
            audio.hidden = false;
            const title = file.name.replace(/\.[^.]+$/, "");
            if ("mediaSession" in navigator) {
                try { navigator.mediaSession.metadata = new MediaMetadata({ title, artist: "ZWords" }); } catch (error) { /* ignore */ }
            }
            startFileListening();
            Radio.asr.load().catch(() => {});
            audio.play().catch(() => showNotice("Toque ▶ no player para começar."));
            const begin = () => {
                if (resumeAt > 0 && (!Number.isFinite(audio.duration) || resumeAt < audio.duration - 5)) {
                    if (Math.abs(audio.currentTime - resumeAt) > 1) audio.currentTime = resumeAt;
                    transcribeFrom(Math.max(0, resumeAt - 0.5));
                    showNotice(`Continuando de onde parou (${clock(resumeAt)}).`);
                    setTimeout(() => { if (/^Continuando de onde parou/.test(els.notice.textContent)) showNotice(""); }, 4000);
                } else {
                    transcribeFrom(0);
                }
            };
            if (audio.readyState >= 1) begin(); else audio.addEventListener("loadedmetadata", begin, { once: true });
        });

        // Speed (0.5×–2×), remembered. The captions follow the player's time at any speed.
        const speed = document.getElementById("fileSpeed");
        let rate = 1;
        try { rate = Number(localStorage.getItem("zwl_file_rate")) || 1; } catch (error) { /* ignore */ }
        const applyRate = () => {
            audio.defaultPlaybackRate = rate;
            audio.playbackRate = rate;
            if ("preservesPitch" in audio) audio.preservesPitch = true;
            speed.value = String(rate);
        };
        applyRate();
        speed.addEventListener("change", () => {
            rate = Number(speed.value) || 1;
            try { localStorage.setItem("zwl_file_rate", String(rate)); } catch (error) { /* ignore */ }
            applyRate();
        });
        audio.addEventListener("loadedmetadata", applyRate);
        audio.addEventListener("ratechange", () => {
            if (audio.playbackRate && Math.abs(audio.playbackRate - rate) > 0.01 && [...speed.options].some(o => Number(o.value) === audio.playbackRate)) {
                rate = audio.playbackRate;                      // changed in the player's own menu
                speed.value = String(rate);
            }
        });

        audio.addEventListener("timeupdate", () => { if (file) { reveal(); savePosition(); } });
        audio.addEventListener("pause", () => savePosition(true));
        addEventListener("pagehide", () => savePosition(true));
        document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") savePosition(true); });
        audio.addEventListener("playing", () => {
            if (/no player para começar/.test(els.notice.textContent)) showNotice("");
        });
        audio.addEventListener("seeking", () => { jumped = true; });
        audio.addEventListener("seeked", () => {
            if (!file) return;
            jumped = true;
            const now = audio.currentTime;
            const first = segments.length ? segments[0].start : doneUntil;
            if (now < first - 1 || now > doneUntil + 5) {
                transcribeFrom(Math.max(0, now - 0.5));          // somewhere new: start the captions there
            }
            reveal();
        });
        audio.addEventListener("ended", () => {
            if (!file) return;
            try { localStorage.removeItem(positionKey(file)); } catch (error) { /* ignore */ }
            reveal();
            setInterim("");
        });

        function stop() {
            run++;
            setInterim("");
            if (!file) return;
            savePosition(true);
            audio.pause();
            audio.removeAttribute("src");
            audio.load();
            audio.hidden = true;
            if (url) URL.revokeObjectURL(url);
            file = null;
            whole = null;
            url = "";
            segments = [];
            shown = 0;
        }

        return { pick, stop, place, debug: () => ({ segments: segments.length, doneUntil, diag, texts: segments.slice(0, 4).map(seg => seg.start.toFixed(1) + " " + seg.text) }) };
    })();

    function paintSources() {
        document.querySelectorAll(".source").forEach(button => {
            button.setAttribute("aria-checked", String(button.dataset.source === source));
        });
        const computer = document.querySelector('.source[data-source="system"]');
        if (computer) computer.hidden = !canShareSound;
        const accents = document.querySelector(".accents");
        if (accents) accents.hidden = source !== "mic";                 // the device's accents are for the mic
        // Without speech recognition (e.g. the iPhone home-screen app) the mic can't work, a file can.
        const blocked = source === "mic" && !Recognition;
        els.mic.disabled = blocked || !window.isSecureContext;
        els.mic.style.opacity = blocked ? "0.4" : "";
        if (!listening) els.micLabel.textContent = source === "file" ? "Toque para escolher um áudio" : "Toque para ouvir";
        FileSound.place();
    }
    paintSources();
    document.querySelectorAll(".source").forEach(button => button.addEventListener("click", () => {
        if (button.dataset.source === source) return;
        const wasListening = listening;
        if (wasListening) stopListening();
        const wasFile = source === "file";
        source = button.dataset.source;
        try { localStorage.setItem("zwl_source", source); } catch (error) { /* ignore */ }
        paintSources();
        if (wasListening && !wasFile) startListening();        // (leaving a file: the mic waits for a tap)
    }));

    els.mic.addEventListener("click", () => {
        if (listening) stopListening(); else startListening();
    });

    document.addEventListener("visibilitychange", () => {
        if (document.hidden) return;
        if (listening && source !== "file") {
            requestWakeLock();
            if (source === "mic") startRecognizer();
        }
    });

    function checkSupport() {
        if (!window.isSecureContext) {
            showNotice("Abra esta página por https para usar o microfone.");
            els.mic.disabled = true;
            return;
        }
        if (Recognition) return;
        paintSources();
        if (source !== "mic") return;
        if (isIOS && isStandalone) {
            showNotice("No app da tela de início o iPhone bloqueia o reconhecimento de fala. Abra esta página no Safari.");
        } else if (isIOS) {
            showNotice("Use o Safari para ouvir (navegadores dentro de outros apps, como Instagram, não têm reconhecimento de fala).");
        } else {
            showNotice("Este navegador não tem reconhecimento de fala. Use o Chrome (Android/computador) ou o Safari (iPhone).");
        }
    }


    // ============================================================
    // SPEECH SYNTHESIS
    // ============================================================

    // ZWords' own recordings (data/audio_map.json → R2) play even with the
    // iPhone's silent switch on, unlike the browser's synthetic voice.
    // Phrasal verbs and irregular forms ready before the first tap (voice and highlights).
    Promise.all([Phrasal.load(), Dict.forms()]).then(() => {
        Phrasal.reindex();
        rebuildSaved();
        repaintSaved();
    });

    // Voices load late on some phones: ask early so the first tap has one.
    if ("speechSynthesis" in window) {
        speechSynthesis.getVoices();
        speechSynthesis.addEventListener?.("voiceschanged", () => speechSynthesis.getVoices());
    }


    function synthetic(text) {
        if (!("speechSynthesis" in window)) return;
        if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = "en-US";
        utterance.rate = 0.9;
        const voice = speechSynthesis.getVoices().find(v => /^en[-_]US/i.test(v.lang));
        if (voice) utterance.voice = voice;
        speechSynthesis.resume();
        speechSynthesis.speak(utterance);
    }

    /** Pronunciation always with the device's own voice. */
    function speak(text) {
        synthetic(String(text || "").trim());
    }


    // ============================================================
    // LIBRARY
    // ============================================================

    async function renderLibrary() {
        const all = await Store.all();
        all.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
        updateLibraryBadge(all.length);
        const query = fold(els.librarySearch.value.trim());
        const filtered = query
            ? all.filter(record => fold([
                record.headword,
                ...record.contexts.flatMap(c => [c.form, c.sentence, c.translation, c.gloss, c.definition])
            ].join(" ")).includes(query))
            : all;

        els.libraryEmpty.hidden = all.length > 0;
        const vocabSet = await loadVocab();
        const outside = record => Boolean(vocabSet && !record.phrase && !vocabSet.has(String(record.key).toLowerCase()));
        OutOfVocab.current().then(list => {
            $("outOfVocab").textContent = list.length ? `Fora do vocabulário (${list.length})` : "Fora do vocabulário";
        });
        const profiles = new Map(await Promise.all(filtered.map(async r => [r.key, await wordProfile(r)])));
        completeMissingTranslations(filtered, profiles);
        els.wordList.innerHTML = filtered.map(record => {
            const profile = profiles.get(record.key);
            return `
            <li>
                <button type="button" class="word-item" data-key="${escapeHtml(record.key)}">
                    <span class="word-main">
                        <span class="word-head">${escapeHtml(record.headword)}${profile.pos ? ` <span class="word-pos">${escapeHtml(posLabel(profile.pos))}</span>` : ""}${profile.level ? ` <span class="level-pill level-${profile.level}">${escapeHtml(levelLabel(profile.level))}</span>` : ""}${ZWordsLink.statusOfKey(record.key) ? ` <span class="zw-pill zw-${ZWordsLink.statusOfKey(record.key)}">${ZWordsLink.statusOfKey(record.key) === "known" ? "conhecida" : "aprendendo"}</span>` : ""}${outside(record) ? ` <span class="vocab-pill">fora do vocabulário</span>` : ""}</span>
                        <span class="word-gloss">${escapeHtml(profile.summary || "…")}</span>
                    </span>
                    ${record.contexts.length > 1 ? `<span class="word-count">${record.contexts.length}</span>` : ""}
                </button>
            </li>`;
        }).join("")
            || (all.length ? `<li class="library-empty">Nada encontrado para “${escapeHtml(els.librarySearch.value)}”.</li>` : "");
    }

    let completing = false;

    /** Words without short translations get them from Wiktionary, one at a time. */
    async function completeMissingTranslations(records, profiles) {
        if (completing || !navigator.onLine) return;
        const missing = records.filter(r => !profiles.get(r.key)?.translations.length);
        if (!missing.length) return;
        completing = true;
        let found = false;
        try {
            for (const record of missing) {
                const list = await WikiTranslations.get(record.phrase ? (record.lookup || record.key) : record.key);
                if (list?.length) found = true;
                await sleep(400);
            }
        } finally {
            completing = false;
        }
        if (found && !els.library.hidden) renderLibrary();
        if (found && !els.detail.hidden) openDetail(els.detail.dataset.key);
    }

    function openSheet(sheet) {
        sheet.hidden = false;
    }

    function closeSheet(sheet) {
        sheet.hidden = true;
    }

    $("openLibrary").addEventListener("click", async () => {
        await renderLibrary();
        openSheet(els.library);
        pendingCount().then(updatePendingNote);
        enrichPending().then(refreshOutdated);
    });

    $("closeLibrary").addEventListener("click", () => closeSheet(els.library));
    els.librarySearch.addEventListener("input", renderLibrary);

    els.wordList.addEventListener("click", event => {
        const item = event.target.closest(".word-item");
        if (item) openDetail(item.dataset.key);
    });

    async function openDetail(key) {
        const record = await Store.get(key);
        if (!record) {
            closeSheet(els.detail);
            return;
        }
        els.detail.dataset.key = key;
        els.detail.querySelector("h2").textContent = "";
        const contexts = [...record.contexts].reverse();
        const entry = record.phrase
            ? (record.senses?.length ? [record.headword, record.senses] : null)
            : await Dict.entry(record.key).catch(() => null);

        const extraSenses = record.extra?.senses || [];
        const allSenses = [...(entry ? entry[1] : []), ...extraSenses];
        if (!record.extra) ensureExtras(record.key);

        // Every translation from the fixed dictionary, grouped by part of speech.
        const profile = await wordProfile(record);
        const translations = profile.translations;
        if (!translations.length) completeMissingTranslations([record], new Map([[record.key, profile]]));
        const groups = [];
        translations.forEach(([text, pos], i) => {
            let group = groups.find(g => g.pos === pos);
            if (!group) groups.push(group = { pos, items: [] });
            group.items.push(i < 3 ? `<strong>${escapeHtml(cleanGloss(text))}</strong>` : escapeHtml(cleanGloss(text)));
        });

        els.detailBody.innerHTML = `
            <div class="detail-head">
                <div>
                    <h3>${escapeHtml(record.headword)}</h3>
                    ${profile.pos || profile.level ? `<p class="detail-pos">${escapeHtml([posLabel(profile.pos), levelLabel(profile.level)].filter(Boolean).join(" · "))}</p>` : ""}
                </div>
                <button type="button" class="speak" data-speak="${escapeHtml(record.headword)}" aria-label="Ouvir pronúncia">🔊</button>
            </div>

            ${groups.length ? `
                <div class="translations">
                    ${groups.map(g => `<p>${g.pos && groups.length > 1 ? `<em>${escapeHtml(posLabel(g.pos))}</em> ` : ""}${g.items.join(", ")}</p>`).join("")}
                </div>` : ""}

            <p class="section-label">${contexts.length === 1 ? "Onde você encontrou" : `${contexts.length} contextos reais`}</p>
            ${contexts.map(c => `
                <article class="context">
                    ${liveBlock(record, c)}
                    <p class="context-sentence">${highlightForm(c.sentence, c.form)}</p>
                    <p class="context-translation">${escapeHtml(c.translation || "Tradução da frase pendente (precisa de internet).")}</p>
                    <div class="context-meta">
                        <span>${escapeHtml(new Date(c.at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }))}</span>
                        <button type="button" data-remove="${escapeHtml(c.sentence)}">remover</button>
                    </div>
                </article>`).join("")}

            ${allSenses.length ? `
                <p class="section-label">Todos os sentidos</p>
                <ol class="senses">
                    ${allSenses.map(([pos, definition, source]) => `<li>${escapeHtml(cleanDefinition(definition))} <em>${escapeHtml(posLabel(pos))}${source === "wiktionary" ? " · Wiktionary" : ""}</em></li>`).join("")}
                </ol>
                ${extraSenses.length ? `<p class="source-note">Sentidos marcados com Wiktionary: dicionário aberto (CC BY-SA), traduzidos automaticamente.</p>` : ""}
                ${groups.length ? `<p class="source-note">Traduções: FreeDict (GPL) e Wiktionary (CC BY-SA), ordenadas pelas mais usadas no português.</p>` : ""}`
                : (record.extra ? "" : `<p class="source-note">Buscando todos os sentidos…</p>`)}
        `;
        openSheet(els.detail);
        fillLive(els.detail, record);
    }

    els.detailBody.addEventListener("click", async event => {
        const speakButton = event.target.closest("[data-speak]");
        if (speakButton) {
            speak(speakButton.dataset.speak);
            return;
        }
        const remove = event.target.closest("[data-remove]");
        if (remove) {
            const key = els.detail.dataset.key;
            const record = await Store.get(key);
            if (!record) return;
            record.contexts = record.contexts.filter(c => c.sentence !== remove.dataset.remove);
            if (record.contexts.length) {
                await Store.put(record);
                openDetail(key);
            } else {
                await Store.del(key);
                closeSheet(els.detail);
            }
            await loadSavedForms();
            renderLibrary();
        }
    });

    $("closeDetail").addEventListener("click", () => closeSheet(els.detail));

    // One tap, no question (a confirm() dialog would also pause the video on iPhone).
    $("deleteWord").addEventListener("click", async () => {
        const key = els.detail.dataset.key;
        const record = await Store.get(key);
        if (!record) return;
        await Store.del(key);
        closeSheet(els.detail);
        await loadSavedForms();
        renderLibrary();
        if (!(await Store.all()).some(r => r.key === key)) await ZWordsLink.unsync(key);
    });

    $("exportLibrary").addEventListener("click", async () => {
        const all = await Store.all();
        const blob = new Blob([JSON.stringify({ app: "zwords-listen", version: 1, words: all }, null, 2)], { type: "application/json" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `zwords-palavras-${new Date().toISOString().slice(0, 10)}.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    });

    // The words tapped that are not in the vocabulary: shared or copied as plain text,
    // one per line with the sentence it came from, to create their cards later.
    $("outOfVocab").addEventListener("click", async () => {
        const list = (await OutOfVocab.current()).sort((a, b) => a.word.localeCompare(b.word));
        if (!list.length) {
            alert("Nenhuma palavra fora do vocabulário ainda. Quando você tocar numa palavra que não está no vocabulário, ela entra nesta lista.");
            return;
        }
        const text = list.map(i => {
            const s = i.sentences[0];
            return s ? `${i.word} — ${s.en}${s.pt ? ` (${s.pt})` : ""}` : i.word;
        }).join("\n");
        const title = `ZWords: ${list.length} palavras fora do vocabulário`;
        try {
            if (navigator.share) { await navigator.share({ title, text: `${title}\n\n${text}` }); return; }
        } catch (error) {
            if (error?.name === "AbortError") return;
        }
        try {
            await navigator.clipboard.writeText(`${title}\n\n${text}`);
            alert(`${list.length} palavras copiadas. Cole na conversa para criarmos os cards.`);
        } catch (error) {
            const blob = new Blob([`${title}\n\n${text}\n`], { type: "text/plain" });
            const link = document.createElement("a");
            link.href = URL.createObjectURL(blob);
            link.download = `zwords-fora-do-vocabulario-${new Date().toISOString().slice(0, 10)}.txt`;
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 2000);
        }
    });

    $("importLibrary").addEventListener("change", async event => {
        const file = event.target.files?.[0];
        if (!file) return;
        try {
            const data = JSON.parse(await file.text());
            const words = Array.isArray(data) ? data : data.words;
            let count = 0;
            for (const incoming of words || []) {
                if (!incoming?.key || !Array.isArray(incoming.contexts)) continue;
                const existing = await Store.get(incoming.key);
                if (existing) {
                    incoming.contexts.forEach(c => {
                        if (!existing.contexts.some(e => e.sentence === c.sentence)) existing.contexts.push(c);
                    });
                    await Store.put(existing);
                } else {
                    await Store.put(incoming);
                }
                count++;
            }
            await loadSavedForms();
            renderLibrary();
            alert(`${count} palavra(s) importada(s).`);
        } catch (error) {
            alert("Arquivo inválido.");
        }
        event.target.value = "";
    });


    // ============================================================
    // REVIEW (spaced repetition with the real sentences)
    // ============================================================

    const INTERVAL_DAYS = [0, 1, 3, 7, 16, 35];
    let reviewQueue = [];
    let reviewDone = 0;
    let revealed = false;

    $("startReview").addEventListener("click", async () => {
        const all = await Store.all();
        reviewQueue = all.filter(r => (r.due || 0) <= Date.now()).sort((a, b) => (a.due || 0) - (b.due || 0));
        reviewDone = 0;
        revealed = false;
        renderReview(all.length);
        openSheet(els.review);
    });

    $("closeReview").addEventListener("click", () => {
        closeSheet(els.review);
        renderLibrary();
    });

    async function renderReview(total = 0) {
        const record = reviewQueue[0];
        if (!record) {
            els.reviewTitle.textContent = "Revisão";
            els.reviewBody.innerHTML = `
                <div class="review-done">
                    <p><strong>${reviewDone ? "Revisão concluída 🎉" : "Tudo em dia"}</strong></p>
                    <p>${reviewDone ? `${reviewDone} palavra(s) revisada(s).` : "Nenhuma palavra para revisar agora."}</p>
                    ${total || reviewDone ? `<button type="button" class="text-button strong" id="reviewAll">Revisar todas mesmo assim</button>` : ""}
                </div>`;
            return;
        }
        els.reviewTitle.textContent = `${reviewQueue.length} restante(s)`;
        if (!record.reviewContext || !record.contexts.includes(record.reviewContext)) {
            record.reviewContext = record.contexts[Math.floor(Math.random() * record.contexts.length)];
        }
        const context = record.reviewContext;
        const profile = await wordProfile(record);
        els.reviewBody.innerHTML = `
            <div class="card">
                <div class="detail-head">
                    <div>
                        <h3>${escapeHtml(record.headword)}</h3>
                        ${profile.pos || profile.level ? `<p class="detail-pos">${escapeHtml([posLabel(profile.pos), levelLabel(profile.level)].filter(Boolean).join(" · "))}</p>` : ""}
                    </div>
                    <button type="button" class="speak" data-speak="${escapeHtml(record.headword)}" aria-label="Ouvir pronúncia">🔊</button>
                </div>
                <p class="context-sentence">${highlightForm(context.sentence, context.form)}</p>
                ${revealed ? `
                    <div class="card-answer">
                        ${profile.summary ? `<p class="card-top">${escapeHtml(profile.summary)}</p>` : ""}
                        ${liveBlock(record, context)}
                        <p class="context-translation">${escapeHtml(context.translation || "")}</p>
                    </div>` : ""}
            </div>
            <div class="review-actions">
                ${revealed
                    ? `<button type="button" class="again" data-answer="again">Não lembrei</button>
                       <button type="button" class="good" data-answer="good">Lembrei</button>`
                    : `<button type="button" data-answer="reveal">Mostrar significado</button>`}
            </div>`;
        if (revealed) fillLive(els.reviewBody, record);
    }

    els.reviewBody.addEventListener("click", async event => {
        const speakButton = event.target.closest("[data-speak]");
        if (speakButton) {
            speak(speakButton.dataset.speak);
            return;
        }
        if (event.target.id === "reviewAll") {
            reviewQueue = (await Store.all()).sort(() => Math.random() - 0.5);
            revealed = false;
            renderReview();
            return;
        }
        const answer = event.target.closest("[data-answer]")?.dataset.answer;
        if (!answer) return;
        if (answer === "reveal") {
            revealed = true;
            renderReview();
            return;
        }
        const record = reviewQueue.shift();
        const latest = await Store.get(record.key);
        if (latest) {
            if (answer === "good") {
                latest.box = Math.min((latest.box || 0) + 1, INTERVAL_DAYS.length - 1);
                latest.due = Date.now() + INTERVAL_DAYS[latest.box] * 86400000;
            } else {
                latest.box = 0;
                latest.due = Date.now() + 10 * 60000;
            }
            await Store.put(latest);
        }
        reviewDone++;
        revealed = false;
        renderReview();
    });


    // ============================================================
    // VIDEO (YouTube player + its own captions, synced and tappable)
    // ============================================================

    // ---------- instructions: same structure and words in every tab ----------
    const GUIDE = {
        embed: {
            title: "Assista. Leia. Toque.",
            text: "Ligue a <strong>legenda em inglês</strong> no filme ou série. Cada fala aparece aqui; toque nas palavras."
        },
        listen: {
            title: "Ouça. Leia. Toque.",
            text: "Toque no <strong>microfone</strong> e deixe o celular ouvir o inglês ao seu redor: conversas, aulas, vídeos em outro aparelho."
        },
        video: {
            title: "Assista. Leia. Toque.",
            text: "Cole acima o link de um vídeo do YouTube em inglês e toque em <strong>Abrir</strong>. A legenda acompanha o vídeo."
        },
        radio: {
            title: "Sintonize. Leia. Toque.",
            text: "Escolha uma <strong>rádio</strong> acima. A legenda aparece junto com a fala."
        },
        books: {
            title: "Abra. Leia. Toque.",
            text: "Abra um livro em <strong>EPUB</strong> ou <strong>PDF</strong> (sem proteção). Leia frase por frase no <strong>Foco</strong> ou o texto corrido no <strong>Roteiro</strong>."
        }
    };
    const GUIDE_TAPS = `
        <ul class="guide-taps">
            <li><strong>1 toque</strong> na palavra: significado e salva na biblioteca</li>
            <li><strong>2 toques</strong> na palavra: tira da biblioteca</li>
            <li><strong>文A</strong> embaixo da frase: tradução da frase</li>
        </ul>`;

    function guideHtml(tab) {
        const guide = GUIDE[tab] || GUIDE.listen;
        return `<h1>${guide.title}</h1><p>${guide.text}</p>${GUIDE_TAPS}`;
    }

    /** The empty screen of the current tab (hidden once there are captions). */
    function showGuide(tab) {
        els.empty.innerHTML = guideHtml(tab);
        els.empty.hidden = lines.length > 0;
    }

    function resetCaptions() {
        lines.forEach(line => line.el.remove());
        lines.length = 0;
        els.empty.hidden = false;
        interim.text = "";
        if (interim.el) interim.el.hidden = true;
        Bubble.hide();
    }

    function formatTime(seconds) {
        const s = Math.max(0, Math.floor(seconds));
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const sec = String(s % 60).padStart(2, "0");
        return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
    }

    /** YouTube cues are short fragments: join them into readable subtitle lines. */
    function groupCues(cues) {
        const blocks = [];
        let current = null;
        for (const cue of cues) {
            const text = String(cue.text || "").replace(/\s+/g, " ").trim();
            if (!text || /^\[[^\]]*\]$/.test(text)) continue;             // "[Music]"
            const gap = current ? cue.start - current.end : 0;
            const words = current ? current.text.split(" ").length : 0;
            const closed = current && (/[.!?]["”']?$/.test(current.text) && words >= 6);
            if (!current || closed || words >= 16 || gap > 2) {
                if (current) blocks.push(current);
                current = { start: cue.start, end: cue.start + (cue.dur || 2), text };
            } else {
                current.text += " " + text;
                current.end = cue.start + (cue.dur || 2);
            }
        }
        if (current) blocks.push(current);
        return blocks;
    }

    /** The element of one video caption (built only while it is near what is playing). */
    function cueElement(line) {
        line.translation = line.translation || Translate.cached(line.text);
        line.el = lineElement(line.text, "cue");
        line.el.dataset.id = line.id;
        const seek = document.createElement("button");
        seek.type = "button";
        seek.className = "seek";
        seek.dataset.start = String(line.start);
        seek.textContent = formatTime(line.start);
        seek.setAttribute("aria-label", `Ir para ${formatTime(line.start)}`);
        line.el.prepend(seek);
        setPt(line.el, line.text, line.translation);
        return line.el;
    }

    function addCueLines(blocks) {
        els.empty.hidden = true;
        blocks.forEach(block => {
            const line = { id: ++lineSeq, text: block.text, translation: Translate.cached(block.text), el: null, start: block.start };
            line.el = lineElement(block.text, "cue");
            line.el.dataset.id = line.id;
            const seek = document.createElement("button");
            seek.type = "button";
            seek.className = "seek";
            seek.dataset.start = String(block.start);
            seek.textContent = formatTime(block.start);
            seek.setAttribute("aria-label", `Ir para ${formatTime(block.start)}`);
            line.el.prepend(seek);
            setPt(line.el, line.text, line.translation);
            els.lines.insertBefore(line.el, ensureInterimElement());
            lines.push(line);
        });
    }

    const Video = (() => {
        let player = null;
        let apiPromise = null;
        let timer = null;
        let current = null;
        let active = false;
        let lastManualScroll = 0;
        let retryNow = false;        // back online / app reopened: try the captions again at once
        window.addEventListener("online", () => { retryNow = true; });
        document.addEventListener("visibilitychange", () => { if (!document.hidden) retryNow = true; });

        ["touchmove", "wheel"].forEach(type => els.captions.addEventListener(type, () => {
            lastManualScroll = Date.now();
        }, { passive: true }));

        function status(message) {
            els.videoStatus.textContent = message || "";
            els.videoStatus.hidden = !message;
        }

        function parseId(text) {
            const value = String(text || "").trim();
            if (/^[\w-]{11}$/.test(value)) return value;
            try {
                const url = new URL(value);
                if (url.hostname.endsWith("youtu.be")) return url.pathname.slice(1, 12);
                if (url.searchParams.get("v")) return url.searchParams.get("v").slice(0, 11);
                const match = url.pathname.match(/\/(?:shorts|embed|live|v)\/([\w-]{11})/);
                return match ? match[1] : "";
            } catch (error) {
                return "";
            }
        }

        function loadApi() {
            if (window.YT?.Player) return Promise.resolve();
            if (!apiPromise) {
                apiPromise = new Promise((resolve, reject) => {
                    const previous = window.onYouTubeIframeAPIReady;
                    window.onYouTubeIframeAPIReady = () => {
                        if (typeof previous === "function") previous();
                        resolve();
                    };
                    const script = document.createElement("script");
                    script.src = "https://www.youtube.com/iframe_api";
                    script.onerror = () => { apiPromise = null; reject(new Error("youtube api")); };
                    document.head.append(script);
                });
            }
            return apiPromise;
        }

        // ---- Source 1: public Invidious servers (open YouTube front-ends whose
        // API allows other sites). No setup; servers come and go, so the
        // live public list is used and several are tried in turn.
        const INVIDIOUS_FALLBACK = ["https://yt.chocolatemoo53.com"];
        let invidiousList = null;

        async function invidiousServers() {
            if (invidiousList) return invidiousList;
            let servers = [];
            try {
                const response = await fetchWithTimeout("https://api.invidious.io/instances.json?sort_by=health", 8000);
                const list = await response.json();
                servers = list
                    .filter(([, info]) => info?.type === "https" && info?.api === true && info?.cors === true)
                    .map(([, info]) => String(info.uri).replace(/\/$/, ""));
            } catch (error) {
                servers = [];
            }
            invidiousList = [...new Set([...servers, ...INVIDIOUS_FALLBACK])].slice(0, 6);
            return invidiousList;
        }

        /** WebVTT → [{ start, dur, text }], cleaning YouTube's rolling auto-captions. */
        function parseVtt(vtt) {
            const toSeconds = stamp => {
                const parts = stamp.trim().split(":").map(Number);
                return parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
            };
            const cues = [];
            let previous = "";
            for (const block of String(vtt).replace(/\r/g, "").split(/\n\n+/)) {
                const lines = block.split("\n");
                const timing = lines.findIndex(line => line.includes("-->"));
                if (timing < 0) continue;
                const [from, to] = lines[timing].split("-->").map(part => part.trim().split(" ")[0]);
                const textLines = lines.slice(timing + 1)
                    .map(line => line.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
                        .replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim())
                    .filter(Boolean)
                    .filter(line => line !== previous);               // auto-captions repeat the last line
                if (!textLines.length) continue;
                previous = textLines[textLines.length - 1];
                const start = toSeconds(from);
                cues.push({ start, dur: Math.max(0, toSeconds(to) - start), text: textLines.join(" ") });
            }
            return cues;
        }

        async function fromInvidious(id) {
            for (const server of await invidiousServers()) {
                try {
                    const list = await (await fetchWithTimeout(`${server}/api/v1/captions/${id}`, 12000)).json();
                    const tracks = list?.captions || [];
                    const english = tracks.filter(t => String(t.languageCode || "").startsWith("en"));
                    const track = english.find(t => !/auto/i.test(t.label)) || english[0];
                    if (!tracks.length) continue;
                    if (!track) return { problem: "Este vídeo não tem legenda em inglês no YouTube." };
                    const vtt = await (await fetchWithTimeout(server + track.url, 20000)).text();
                    const cues = parseVtt(vtt);
                    if (cues.length) return { data: { cues, auto: /auto/i.test(track.label) } };
                } catch (error) {
                    /* next server */
                }
            }
            return null;
        }

        /** { data } on success, or { problem } with a message for the user. */
        async function fetchTranscript(id) {
            const open = await fromInvidious(id);
            if (open) return open;
            const viaWorker = await fromWorker(id);
            if (viaWorker.data) return viaWorker;
            return { problem: viaWorker.problem.startsWith("O serviço de legendas")
                ? "Não consegui buscar a legenda deste vídeo agora (os servidores públicos não responderam). Tente de novo em alguns minutos."
                : viaWorker.problem };
        }

        // ---- Source 2: our own Cloudflare Worker, if it has been deployed.
        async function fromWorker(id) {
            let response;
            try {
                response = await fetchWithTimeout(`${TRANSCRIPT_API}?v=${encodeURIComponent(id)}&lang=en`, 25000);
            } catch (error) {
                return { problem: navigator.onLine
                    ? "O serviço de legendas não respondeu. Ele já foi publicado na Cloudflare (zwords-transcript)?"
                    : "Sem internet para buscar a legenda do YouTube." };
            }
            let data = null;
            try { data = await response.json(); } catch (error) { data = null; }
            if (response.ok && data?.cues?.length) return { data };
            if (!data) {
                return { problem: "O serviço de legendas ainda não foi publicado na Cloudflare (zwords-transcript). Veja as instruções em tools/transcript-worker/README.md." };
            }
            const reason = String(data.error || "");
            if (/no .*captions|empty captions/.test(reason)) return { problem: "Este vídeo não tem legenda em inglês no YouTube." };
            return { problem: `O YouTube não entregou a legenda deste vídeo (${reason || response.status}).` };
        }

        // Where each video was left (survives reloads and app updates).
        let videoId = null;
        let lastSaved = 0;
        const positionKey = id => `zwl_video_pos_${id}`;
        function savedPosition(id) {
            try {
                const value = JSON.parse(localStorage.getItem(positionKey(id)) || "null");
                return value && Number.isFinite(value.t) ? value.t : 0;
            } catch (error) {
                return 0;
            }
        }
        function savePosition(force = false) {
            if (!videoId || !player?.getCurrentTime) return;
            if (!force && Date.now() - lastSaved < 2000) return;
            lastSaved = Date.now();
            try {
                const t = player.getCurrentTime();
                const d = player.getDuration?.() || 0;
                if (d && t > d - 5) localStorage.removeItem(positionKey(videoId));   // finished: start over next time
                else if (t > 1) localStorage.setItem(positionKey(videoId), JSON.stringify({ t, at: Date.now() }));
            } catch (error) { /* ignore */ }
        }
        window.addEventListener("pagehide", () => savePosition(true));
        document.addEventListener("visibilitychange", () => { if (document.hidden) savePosition(true); });

        let openSeq = 0;
        async function open(text) {
            const mine = ++openSeq;
            const id = parseId(text);
            if (!id) {
                status("Esse link não parece ser de um vídeo do YouTube.");
                return;
            }
            try { localStorage.setItem("zwl_last_video", text); } catch (error) { /* ignore */ }
            active = true;
            current = null;
            all = [];
            from = to = 0;
            index = -1;
            els.app.classList.add("video-mode");
            els.videoFrame.hidden = false;
            resetCaptions();
            status("Buscando a legenda do YouTube…");
            savePosition(true);
            videoId = id;
            const resumeAt = Math.floor(savedPosition(id));
            try {
                await loadApi();
                if (player?.cueVideoById) {
                    player.cueVideoById({ videoId: id, startSeconds: resumeAt });
                } else {
                    player = new YT.Player("ytPlayer", {
                        videoId: id,
                        playerVars: { playsinline: 1, rel: 0, modestbranding: 1, cc_load_policy: 0, start: resumeAt },
                        events: { onStateChange: onState }
                    });
                }
            } catch (error) {
                status("Não foi possível carregar o player do YouTube (precisa de internet).");
                return;
            }
            // The public caption servers fail now and then: keep trying on our own
            // (the video plays meanwhile) until the captions come.
            let data = null;
            for (let attempt = 1; active && mine === openSeq; attempt++) {
                const result = await fetchTranscript(id);
                if (!active || mine !== openSeq) return;
                if (result.data) { data = result.data; break; }
                if (/não tem legenda em inglês/.test(result.problem)) {          // no point in retrying
                    status(result.problem);
                    return;
                }
                const wait = Math.min(60, 5 * 2 ** Math.min(attempt - 1, 4));
                for (let left = wait; left > 0 && active && mine === openSeq && !retryNow; left--) {
                    status(`Os servidores de legenda não responderam. Tentando de novo em ${left} s… (tentativa ${attempt + 1})`);
                    await sleep(1000);
                }
                retryNow = false;
                if (active && mine === openSeq) status(`Buscando a legenda do YouTube… (tentativa ${attempt + 1})`);
            }
            if (!data) return;
            all = groupCues(data.cues).map(block => ({
                id: ++lineSeq, text: block.text, translation: null, el: null, start: block.start
            }));
            els.empty.hidden = true;
            index = -1;
            renderRange(0, 0);
            const at = indexAt(resumeAt + 0.2);
            renderRange(at - BEFORE, at + AFTER);
            status(data.auto ? "Legenda automática do YouTube." : "");
            sync();
        }

        let playing = false;
        // Back to the app: the screen lock is asked again while the video plays.
        document.addEventListener("visibilitychange", () => { if (!document.hidden && active && playing) requestWakeLock(); });

        function close() {
            savePosition(true);
            if (!listening) releaseWakeLock();
            playing = false;
            active = false;
            current = null;
            stopSync();
            try { player?.pauseVideo?.(); } catch (error) { /* ignore */ }
            els.app.classList.remove("video-mode");
        }

        function onState(event) {
            // While the video plays the screen does not lock by itself (iPhone pauses
            // YouTube when the screen locks); it may sleep again once paused.
            playing = event.data === YT.PlayerState.PLAYING;
            if (playing) requestWakeLock();
            else if (!listening) releaseWakeLock();
            if (event.data === YT.PlayerState.PLAYING) startSync();
            else stopSync();
            if (event.data === YT.PlayerState.PAUSED) savePosition(true);
            sync();
        }

        function startSync() {
            stopSync();
            timer = setInterval(sync, 250);
        }

        function stopSync() {
            clearInterval(timer);
            timer = null;
        }

        // Long videos (audiobooks have thousands of captions): only the captions near
        // what is playing are on the screen; more appear as you scroll.
        let all = [];                // every caption: { id, text, translation, el, start }
        let from = 0;                // captions [from, to) are on the screen
        let to = 0;
        let index = -1;              // the caption being played
        const BEFORE = 30;
        const AFTER = 50;
        const MAX_ON_SCREEN = 160;

        function indexAt(time) {
            let low = 0;
            let high = all.length - 1;
            let found = 0;
            while (low <= high) {
                const mid = (low + high) >> 1;
                if (all[mid].start <= time) { found = mid; low = mid + 1; } else { high = mid - 1; }
            }
            return found;
        }

        /** Puts captions [a, b) on the screen, keeping what is visible in place. */
        function renderRange(a, b) {
            a = Math.max(0, Math.min(a, all.length));
            b = Math.max(a, Math.min(b, all.length));
            if (a === from && b === to) return;
            // A caption that stays: the screen is kept still around it.
            const keep = all.slice(Math.max(a, from), Math.min(b, to)).find(line => line.el?.isConnected);
            const before = keep ? keep.el.getBoundingClientRect().top : 0;
            for (let i = from; i < to; i++) {
                if (i >= a && i < b) continue;
                all[i].el?.remove();
                all[i].el = null;
            }
            const tail = ensureInterimElement();
            const firstKept = keep ? all.slice(Math.max(a, from), Math.min(b, to))[0].el : null;
            for (let i = a; i < b; i++) {
                const line = all[i];
                if (line.el) continue;
                cueElement(line);
                if (i < from && firstKept) els.lines.insertBefore(line.el, firstKept);
                else els.lines.insertBefore(line.el, tail);
            }
            from = a;
            to = b;
            lines.length = 0;
            lines.push(...all.slice(a, b));
            // Instant (the captions scroll smoothly by default): what you read does not move.
            if (keep) {
                els.captions.scrollTo({ top: els.captions.scrollTop + keep.el.getBoundingClientRect().top - before, behavior: "instant" });
            }
            repaintSaved();
        }

        // Scrolling near the top or the bottom brings the captions before / after.
        els.captions.addEventListener("scroll", () => {
            if (!active || !all.length) return;
            const view = els.captions;
            if (view.scrollTop < 400 && from > 0) {
                const a = Math.max(0, from - 40);
                renderRange(a, Math.min(to, a + MAX_ON_SCREEN));
            } else if (view.scrollHeight - view.scrollTop - view.clientHeight < 400 && to < all.length) {
                const b = Math.min(all.length, to + 40);
                renderRange(Math.max(from, b - MAX_ON_SCREEN), b);
            }
        }, { passive: true });

        function sync() {
            if (!active || !player?.getCurrentTime) return;
            savePosition();
            if (!all.length) return;
            const now = indexAt(player.getCurrentTime() + 0.2);
            const manual = Date.now() - lastManualScroll < 5000;
            // The playing caption is always on the screen (unless you are reading elsewhere).
            if (!manual && (now < from + 10 || now >= to - 15)) renderRange(now - BEFORE, now + AFTER);
            if (now === index && current) return;
            index = now;
            const line = all[now];
            current = line;
            markCurrent();
            translateNearby();
            if (Date.now() - lastManualScroll > 5000) {
                line.el?.scrollIntoView({ block: "center", behavior: "smooth" });
            }
        }

        /** Translate only what is about to be read (saves the free translators). */
        function translateNearby() {
            if (!active || mode === "en") return;
            all.slice(Math.max(index, 0), Math.max(index, 0) + 4).forEach(line => {
                if (!line.translation && !line.translating) {
                    line.translating = true;
                    translateLine(line).finally(() => { line.translating = false; });
                }
            });
        }

        function seek(seconds) {
            if (!player?.seekTo || !Number.isFinite(seconds)) return;
            player.seekTo(seconds, true);
            player.playVideo?.();
        }

        return {
            open, close, seek, translateNearby, parseVtt,
            get active() { return active; },
            currentLine: () => current
        };
    })();


    // ============================================================
    // BOOKS (EPUB read on the phone, every word tappable)
    // Books are kept on this device (IndexedDB "zwords_books_db");
    // words go to the same library and ZWords link as the captions.
    // ============================================================

    const Books = (() => {
        let dbPromise = null;
        let book = null;
        let chapter = 0;
        let active = false;
        let observer = null;
        let saveTimer = null;

        function db() {
            if (!dbPromise) {
                dbPromise = new Promise((resolve, reject) => {
                    const request = indexedDB.open("zwords_books_db", 1);
                    request.onupgradeneeded = () => request.result.createObjectStore("books", { keyPath: "id" });
                    request.onsuccess = () => resolve(request.result);
                    request.onerror = () => { dbPromise = null; reject(request.error); };
                });
            }
            return dbPromise;
        }

        async function store(mode, fn) {
            const database = await db();
            return new Promise((resolve, reject) => {
                const tx = database.transaction("books", mode);
                const request = fn(tx.objectStore("books"));
                tx.oncomplete = () => resolve(request?.result);
                tx.onerror = () => reject(tx.error);
            });
        }

        const allBooks = () => store("readonly", s => s.getAll()).then(r => r || []);
        const getBook = id => store("readonly", s => s.get(id));
        const putBook = item => store("readwrite", s => s.put(item));
        const deleteBook = id => store("readwrite", s => s.delete(id));

        // ---------- EPUB → chapters of text blocks ----------

        const CONTAINERS = new Set(["div", "section", "article", "body", "main", "blockquote", "ul", "ol", "table",
            "tbody", "tr", "figure", "aside", "header", "footer", "dl"]);
        const TEXT_BLOCKS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "td", "th", "dd", "dt", "pre",
            "figcaption", "blockquote", "div"]);
        const SKIP = new Set(["script", "style", "head", "nav", "svg", "img", "aside"]);

        function resolvePath(base, href) {
            const parts = (base + href).split("/");
            const out = [];
            for (const part of parts) {
                if (part === "..") out.pop();
                else if (part && part !== ".") out.push(part);
            }
            return out.join("/");
        }

        function collect(node, out) {
            for (const el of node.children) {
                const tag = el.localName.toLowerCase();
                if (SKIP.has(tag)) continue;
                const hasBlockChild = [...el.children].some(child => {
                    const t = child.localName.toLowerCase();
                    return CONTAINERS.has(t) || TEXT_BLOCKS.has(t);
                });
                if (TEXT_BLOCKS.has(tag) && !hasBlockChild) {
                    const text = el.textContent.replace(/\s+/g, " ").trim();
                    if (text) out.push({ h: /^h[1-6]$/.test(tag), text });
                } else {
                    collect(el, out);
                }
            }
        }

        function parseEpub(buffer, fileName) {
            const files = fflate.unzipSync(new Uint8Array(buffer));
            const read = path => (files[path] ? fflate.strFromU8(files[path]) : null);
            const container = read("META-INF/container.xml");
            const opfPath = container?.match(/full-path="([^"]+)"/)?.[1];
            if (!opfPath || !read(opfPath)) throw new Error("not an epub");
            const opf = new DOMParser().parseFromString(read(opfPath), "application/xml");
            const base = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
            const meta = name => opf.getElementsByTagNameNS("*", name)[0]?.textContent?.trim() || "";
            const items = {};
            for (const item of opf.getElementsByTagNameNS("*", "item")) items[item.getAttribute("id")] = item.getAttribute("href");
            const spine = [...opf.getElementsByTagNameNS("*", "itemref")].map(r => items[r.getAttribute("idref")]).filter(Boolean);
            const chapters = [];
            for (const href of spine) {
                const html = read(resolvePath(base, decodeURIComponent(href.split("#")[0])));
                if (!html) continue;
                let doc = new DOMParser().parseFromString(html, "application/xhtml+xml");
                if (doc.getElementsByTagName("parsererror").length) doc = new DOMParser().parseFromString(html, "text/html");
                const blocks = [];
                collect(doc.body || doc.documentElement, blocks);
                if (!blocks.length) continue;
                const heading = blocks.find(b => b.h)?.text;
                chapters.push({ title: (heading || `Capítulo ${chapters.length + 1}`).slice(0, 90), blocks });
            }
            if (!chapters.length) throw new Error("empty book");
            return {
                id: `b${Date.now().toString(36)}`,
                title: meta("title") || fileName.replace(/\.epub$/i, ""),
                author: meta("creator"),
                chapters,
                addedAt: new Date().toISOString()
            };
        }

        // ---------- PDF → the same chapters ----------
        // The text comes from the PDF itself; pages that are only a picture
        // (scanned books) are read with OCR (Tesseract), all on the phone.

        const absUrl = path => new URL(path, location.href).href;
        let pdfjsPromise = null;
        let ocrPromise = null;
        let ocrLog = null;

        function loadPdfJs() {
            if (!pdfjsPromise) {
                pdfjsPromise = import(absUrl("libs/pdfjs/pdf.min.mjs?v=1")).then(lib => {
                    lib.GlobalWorkerOptions.workerSrc = absUrl("libs/pdfjs/pdf.worker.min.mjs?v=1");
                    return lib;
                }).catch(error => { pdfjsPromise = null; throw error; });
            }
            return pdfjsPromise;
        }

        function loadOcr() {
            if (!ocrPromise) {
                ocrPromise = new Promise((resolve, reject) => {
                    if (window.Tesseract) return resolve();
                    const script = document.createElement("script");
                    script.src = "libs/tesseract/tesseract.min.js?v=19";
                    script.onload = resolve;
                    script.onerror = reject;
                    document.head.appendChild(script);
                }).then(() => Tesseract.createWorker("eng", 1, {
                    workerPath: absUrl("libs/tesseract/worker.min.js"),
                    corePath: absUrl("libs/tesseract/"),
                    langPath: absUrl("libs/tesseract/lang"),
                    workerBlobURL: false,
                    logger: message => ocrLog?.(message)
                })).catch(error => { ocrPromise = null; throw error; });
            }
            return ocrPromise;
        }

        // ---------- words glued together ("ofthe", "specificpairing") ----------
        // Some PDFs (often scanned books with a text layer) leave no space between
        // words. A word missing from the dictionary that splits into common words
        // is split; names (capitalised) are left alone unless a common word starts them.

        let wordRankPromise = null;
        function loadWordRank() {
            if (!wordRankPromise) {
                wordRankPromise = fetch("data/listen/en_words.txt?v=1").then(r => {
                    if (!r.ok) throw new Error(r.status);
                    return r.text();
                }).then(text => {
                    const rank = new Map();
                    text.split("\n").forEach((word, i) => { if (word) rank.set(word, i + 1); });
                    return rank;
                }).catch(error => { wordRankPromise = null; throw error; });
            }
            return wordRankPromise;
        }

        const GLUE_ENDINGS = [["ally", [""]], ["ly", ["", "le"]], ["ness", [""]], ["ment", [""]], ["ments", [""]], ["able", ["", "e"]],
            ["ities", ["ity"]], ["ies", ["y"]], ["es", [""]], ["s", [""]], ["ed", ["", "e"]], ["ing", ["", "e"]], ["ers", ["", "e"]],
            ["er", ["", "e"]], ["ation", ["", "e", "ate"]], ["less", [""]], ["ity", ["", "e"]], ["ism", [""]], ["ist", [""]]];

        const LITTLE = new Set("a an the of in on at to by for and or but as is was are be it its he she we you they his her our my not no so if all one two new old way out off up has had may can yet how who why now too any few".split(" "));

        // "para centric", "pre album in": a prefix glued to a word is one word
        const GLUE_PAIRS = new Set(["it is", "is it", "to be", "of a", "is a", "in a", "on a", "as a", "of it", "in it", "on it", "to it", "by it", "is an", "of an", "a lot"]);
        const GLUE_PREFIXES = new Set("para pre pro anti non sub super inter trans micro macro poly mono hyper hypo multi semi co re un de dis mis neo pan".split(" "));

        function splitGlued(word, rank) {
            const lower = word.toLowerCase();
            if (lower.length < 4 || rank.has(lower) || /[A-Z]/.test(word.slice(1))) return word;
            // a listed word plus an ending ("heuristically", "scarcities") is a word, not two
            for (const [end, back] of GLUE_ENDINGS) {
                if (!lower.endsWith(end)) continue;
                const stem = lower.slice(0, -end.length);
                if (stem.length > 3 && back.some(add => rank.has(stem + add))) return word;
            }
            // best[i] = cheapest split of lower[0..i] (cost grows with rarity and with each extra word);
            // odd[i] = the same with one unlisted word of 7+ letters ("myotonic"), allowed only in long runs
            const best = [{ cost: 0, cut: -1 }], odd = [null];
            const step = (from, j, i, cost) => ({ cost: from.cost + cost, cut: j, from });
            for (let i = 1; i <= lower.length; i++) {
                best[i] = odd[i] = null;
                for (let j = Math.max(0, i - 24); j < i; j++) {
                    const r = rank.get(lower.slice(j, i));
                    if (r && i - j < 3 && r > 300) continue;    // short pieces only if very common (of, in, a, to)
                    const cost = r ? Math.log(r + 1) + 4 + (r > 30000 ? 6 : 0) : 40;   // rare pieces ("longlist") cost more
                    if (r && best[j] && (!best[i] || best[j].cost + cost < best[i].cost)) best[i] = step(best[j], j, i, cost);
                    const prev = r ? odd[j] : i - j >= 7 ? best[j] : null;
                    if (prev && (!odd[i] || prev.cost + cost < odd[i].cost)) odd[i] = step(prev, j, i, cost);
                }
            }
            const end = best[lower.length] || odd[lower.length];
            if (!end) return word;
            const parts = [];
            for (let node = end, i = lower.length; node && node.cut >= 0; i = node.cut, node = node.from) parts.unshift(word.slice(node.cut, i));
            const low = parts.map(part => part.toLowerCase());
            const ranks = low.map(part => rank.get(part));
            const little = low.filter(part => LITTLE.has(part)).length;
            if (!best[lower.length] && (parts.length < 5 || little < 2)) return word;
            if (parts.length < 2 || parts.length > Math.max(4, lower.length / (little * 2 >= parts.length ? 2.5 : 3))) return word;
            // "Itis": a four-letter run only as a known pair of little words
            if (lower.length < 5 && !GLUE_PAIRS.has(low.join(" "))) return word;
            // short runs of three or more pieces only from common words ("attheend")
            if (parts.length > 2 && lower.length < 10 && ranks.some(r => r > 1000)) return word;
            if (GLUE_PREFIXES.has(low[0])) return word;
            // grammar: "an" before a vowel, "a" before a consonant ("andando" is not "and an do")
            if (low.some((part, i) => i < low.length - 1 &&
                ((part === "an" && !/^[aeiou]/.test(low[i + 1])) || (part === "a" && /^[aeiou]/.test(low[i + 1]))))) return word;
            // a final "a" only after "of", "is", "be", "as", "and", "for", "was", "with" ("sequenceofa")
            if (low.length > 1 && low[low.length - 1] === "a" && !/^(of|is|be|as|and|for|was|with)$/.test(low[low.length - 2])) return word;
            // a one-letter piece only as "a": first ("alot"), last after a little word ("willbea",
            // "sequenceofa"), or between a little or longer word and a longer word ("foundasecond")
            if (low.some((part, i) => part.length === 1 && (part !== "a" || (i > 0 && (i === parts.length - 1
                ? !LITTLE.has(low[i - 1])
                : low[i + 1].length < 4 || (!LITTLE.has(low[i - 1]) && (low[i - 1].length < 4 || ranks[i - 1] > 5000))))))) return word;
            // Every piece a common word (a short one very common); one long piece may be rarer
            // ("pyrimidine bases"). Otherwise it is more likely a rare word or a name.
            const fits = (r, part) => (part.length <= 3 ? r <= 2000 : part.length >= 7 ? true : r <= 30000);
            if (!parts.every((part, i) => fits(ranks[i], part))) return word;
            if (parts.filter((part, i) => part.length >= 7 && ranks[i] > 30000).length > (parts.length >= 5 && little >= 2 ? 2 : 1)) return word;
            // In long runs ("longlistofdiseases…") short pieces must be little words, not "in vigil at or".
            const short = low.filter(part => part.length <= 3);
            if (parts.length > 2 && short.filter(part => !LITTLE.has(part)).length > (parts.length > 4 ? 0 : 1)) return word;
            if (parts.length > 2 && ranks.some(r => r > 300) &&
                short.length > (short.every(part => LITTLE.has(part)) ? parts.length - 1 : Math.ceil(parts.length / 2))) return word;
            // Capitalised: "Ofthe", "Strictlyspeaking", "Byastrangequirk" yes; a name ("Crowninshield", "Handyside") no.
            if (/[A-Z]/.test(word[0]) && ranks[0] > 1000 && parts.length < 4 && little < 2 &&
                !(parts.length === 2 && ranks.every(r => r <= 20000) && (/ly$/.test(low[0]) || LITTLE.has(low[1])))) return word;
            return parts.join(" ");
        }

        // "ofwhatNaturegenetics", "NationalInstitutesofHealth": unglue each capitalised stretch
        // when any stretch was glued
        function unglueCamel(word, rank) {
            const segs = word.split(/(?<=[a-z]{2})(?=[A-Z][a-z]{2})/);
            if (segs.length < 2) return word;
            const done = segs.map(seg => splitGlued(seg, rank));
            if (!done.some(seg => seg.includes(" "))) return word;
            return done.join(" ");
        }

        const unglue = (text, rank) => text
            .replace(/([a-z][,;:])([A-Za-z])/g, "$1 $2")             // "anaemia,for"
            .replace(/[A-Za-z]{4,}/g, word => /[a-z]{2}[A-Z][a-z]{2}/.test(word) ? unglueCamel(word, rank) : splitGlued(word, rank))
            // "ofDNA", "inBritain": a small word glued to a capitalised one
            .replace(/\b(of|in|on|at|to|by|for|from|with|and|the|as|is|was|that|into)([A-Z]{2,}\b|[A-Z][a-z]{2,})/g, "$1 $2");

        function unglueBook(item, rank) {
            item.chapters.forEach(chapter => chapter.blocks.forEach(block => { block.text = unglue(block.text, rank); }));
            item.unglued = 4;
            return item;
        }

        /**
         * Cleans a PDF book's paragraphs after import: drops running headers/footers that slipped
         * through ("© 1994 Nature Publishing Group", "npg", page numbers), joins a drop cap to its
         * word ("T" + "he gene…"), and when a caption or box cuts a sentence ("…by the Institute of"
         * | caption | "religion…"), brings the rest of the sentence back next to its start.
         */
        const MONTHS = /\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\b/g;
        const LINKING = /\s(?:of|the|and|to|in|a|an|for|with|by|from|at|on|as|or|that|than|into|between|about)$/;
        function tidyBook(item) {
            const key = text => text.toLowerCase().replace(/\b[lio]?\d[\dlio]*\b|\b[li]\b/g, "#").replace(/\d+/g, "#").replace(MONTHS, "@").replace(/\s+/g, " ").trim();
            const count = new Map();
            item.chapters.forEach(chapter => chapter.blocks.forEach(block => {
                if (!block.h && block.text.length < 100) count.set(key(block.text), (count.get(key(block.text)) || 0) + 1);
            }));
            const pages = item.chapters.reduce((sum, chapter) => sum + chapter.blocks.length, 0);
            const many = Math.max(4, pages / 400);
            // repeated short lines that never end a sentence: page furniture
            const furniture = new Set([...count].filter(([k, n]) => n >= many && k.length > 1 && !/[.!?]["”’)]?$/.test(k) && k.split(" ").length <= 12).map(([k]) => k));
            // the same lines inside paragraphs, digits and months as in the key ("© # nature publishing group")
            const tailRes = [...furniture].filter(k => k.length >= 20).map(k => new RegExp(
                k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/#/g, "\\d+").replace(/@/g, MONTHS.source).replace(/ /g, "\\s*"), "gi"));
            const isFurniture = block => {
                const k = key(block.text);
                return furniture.has(k) || (!/^[a-z]$/i.test(block.text) && PAGE_NUMBER.test(block.text)) || /^[\W_]*$/.test(block.text) ||
                    (/©|\bcopyright\b/i.test(block.text) && block.text.length < 120 && !/[a-z]{3,}[.!?]$/.test(block.text)) ||
                    (block.text.length < 200 && /^©|all rights reserved/i.test(block.text) && (block.text.replace(/all rights reserved|part of/gi, "").match(/\b[a-z]{2,}\b/g) || []).length <= 3);
            };
            // running prose (not a title, a table row or a header): mostly lowercase words
            const prose = (text, min = 6) => {
                const words = text.split(" ");
                return words.length >= min && !/\bvolume\s+\d/i.test(text) &&
                    (text.match(/(?:^|\s)[a-z][a-z'’-]*/g) || []).length >= words.length * 0.5;
            };
            item.chapters.forEach(chapter => {
                let list = chapter.blocks.map(b => ({ ...b, text: b.text.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() }));
                // furniture glued into a paragraph: "…learned about the © 1992 Nature Publishing Group http://…"
                list.forEach(b => {
                    if (b.h) return;
                    for (const re of tailRes) b.text = b.text.replace(re, " ");
                    // what an earlier cleanup left behind: "…about the © 1"
                    b.text = b.text.replace(/\s*©\s*\d{0,4}\s*$/, "").replace(/\s+/g, " ").trim();
                });
                list = list.filter(b => b.h || !isFurniture(b));
                // a pull quote repeats a line of the article in big type ("Molecular diagnostic
                // technology is moving so rapidly…"): drop it when the article has the same words
                const letters = text => text.toLowerCase().replace(/[^a-z]/g, "");
                const whole = list.map(b => letters(b.text));
                list = list.filter((b, i) => {
                    if (b.h || b.text.length < 30 || b.text.length > 400 || b.text.split(" ").length < 6) return true;
                    const own = whole[i];
                    return !whole.some((other, k) => k !== i && other.length > own.length + 20 && other.includes(own));
                });
                // footnotes ("* Genetics, Religion and Ethics Conference: … M.D." + "Anderson Cancer
                // Center, … 1992.") go to the end of the article instead of cutting a sentence
                const notes = [];
                for (let i = 1; i < list.length - 1; i++) {
                    const b = list[i];
                    if (b.h || !/^[*'’†‡]\s?[A-Z]/.test(b.text) || !/[a-z,]$/.test(list[i - 1].text)) continue;
                    let end = i + 1;
                    if (!/[.!?]$/.test(b.text) || /\b[A-Z]\.$/.test(b.text)) if (/^[A-Z]/.test(list[end]?.text || "") && /[.!?]$/.test(list[end].text)) end++;
                    const group = list.splice(i, end - i);
                    notes.push({ ...group[0], text: group.map(x => x.text).join(" ").replace(/^['’]\s?/, "* ") });
                    i--;
                }
                list.push(...notes);
                // "• editorial nature volume 1 no.2 may 1992 From genetics to revelation?" → the title
                const title = chapter.title || "";
                if (title.length > 8 && list[0] && list[0].text.endsWith(title) && list[0].text.length < title.length + 80 &&
                    !/[.!?]\s/.test(list[0].text.slice(0, -title.length))) list[0] = { h: true, text: title };
                const out = [];
                for (let i = 0; i < list.length; i++) {
                    const b = list[i];
                    const last = out[out.length - 1];
                    // drop cap: "T" then "he gene…"
                    if (last && !last.h && /^[A-Za-z]$/.test(last.text) && !b.h && /^[a-z]/.test(b.text)) {
                        last.text = last.text.toUpperCase() + b.text;
                        continue;
                    }
                    out.push(b);
                    // a sentence cut by a caption/box: its rest is the next lowercase paragraph within 4
                    // Only when everything in between is a whole paragraph of its own (a caption or box:
                    // starts with a capital, ends a sentence), never a title or a table row.
                    if (!b.h && b.text.length >= 60 && prose(b.text) && /[a-z,]$/.test(b.text)) {
                        for (let k = i + 1; k <= i + 4 && k < list.length; k++) {
                            const x = list[k];
                            if (k > i + 1 && !x.h && /^[a-z]/.test(x.text) && prose(x.text, 3)) {
                                b.text = joinLines(b.text, x.text);
                                list.splice(k, 1);
                                break;
                            }
                            // a footnote ("* Genetics, Religion and Ethics Conference… M.D.") is skipped too
                            const footnote = /^[*'’†‡]\s?[A-Z]/.test(x.text) || (/^[A-Z]/.test(x.text) && /^[*'’†‡]\s?[A-Z]/.test(list[k - 1].text) && k > i + 1);
                            if (footnote) continue;
                            if (x.h || !/^[A-Z•■"“(]/.test(x.text) || !/[.!?]["”’)]?$/.test(x.text) || /(?:\bal|\b[A-Z])\.$/.test(x.text)) break;
                        }
                    }
                }
                // a paragraph that still runs on into the next one
                const joined = [];
                out.forEach(b => {
                    const last = joined[joined.length - 1];
                    // "…convened recently by the Institute of" + "Religion and the Baylor College…"
                    const runsOn = /^[a-z]/.test(b.text) || (/^[A-Z]/.test(b.text) && LINKING.test(last?.text || "") && prose(last.text));
                    // a page number left on the line: "…in a doctor's office under 78" + "local anaesthetic"
                    if (last && !last.h && !b.h && /^[a-z]/.test(b.text) && /[a-z] (?:\d{1,3}|(?!1[5-9]|20)\d{4})$/.test(last.text)) last.text = last.text.replace(/ \d+$/, "");
                    // "…adenosine deaminase (ADA)" + "deficiency, was treated…"
                    const open = /[a-z,-]$/.test(last?.text || "") || (/\)$/.test(last?.text || "") && /^[a-z]/.test(b.text));
                    if (last && !last.h && !b.h && open && runsOn) last.text = joinLines(last.text, b.text);
                    else joined.push(b);
                });
                chapter.blocks = joined.filter(b => b.text);
            });
            item.chapters = item.chapters.filter(chapter => chapter.blocks.length);
            item.tidied = 4;
            return item;
        }

        const median = values => {
            const sorted = values.filter(v => v > 0).sort((a, b) => a - b);
            return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
        };

        /** Text items → lines, in the PDF's own reading order (keeps columns apart). */
        function pdfLines(items) {
            const lines = [];
            let line = null;
            for (const item of items) {
                if (typeof item.str !== "string" || !item.str.trim()) continue;
                const [a, b, c, d, x, y] = item.transform;
                const size = Math.hypot(c, d) || item.height || 10;
                const width = item.width || 0;
                // a wide gap on the same line is the gutter between two columns: a new line
                if (line && Math.abs(y - line.y) < size * 0.5 && x > line.x1 - size && x - line.x1 < size * 1.2) {
                    const gap = x - line.x1;
                    if (gap > size * 0.12 && !/\s$/.test(line.text) && !/^\s/.test(item.str)) line.text += " ";
                    line.text += item.str;
                    line.x1 = Math.max(line.x1, x + width);
                    line.size = Math.max(line.size, size);
                } else {
                    line = { text: item.str, x0: x, x1: x + width, y, size };
                    lines.push(line);
                }
            }
            lines.forEach(l => { l.text = l.text.replace(/\s+/g, " ").trim(); });
            return orderColumns(lines.filter(l => l.text));
        }

        /**
         * Two columns read row by row (old scans: "…prostate cancer. shown to reduce…") → the
         * left column first, then the right one. A line across both columns (a title) keeps its
         * place and starts a new pair of columns below it.
         */
        function orderColumns(lines) {
            if (lines.length < 10) return lines;
            const x0 = Math.min(...lines.map(l => l.x0));
            const x1 = Math.max(...lines.map(l => l.x1));
            const width = x1 - x0;
            const size = median(lines.map(l => l.size)) || 10;
            // where the right column starts: the most common start in the middle of the page
            const starts = new Map();
            lines.forEach(l => {
                if (l.x0 > x0 + width * 0.3 && l.x0 < x0 + width * 0.7) {
                    const k = Math.round(l.x0 / size);
                    starts.set(k, (starts.get(k) || 0) + 1);
                }
            });
            const top = [...starts].sort((a, b) => b[1] - a[1])[0];
            if (!top || top[1] < 5) return lines;
            const gutter = (top[0] - 1) * size;
            const side = l => (l.x0 >= gutter ? "R" : l.x1 <= gutter + size * 0.5 ? "L" : "S");
            let sides = lines.map(side);
            // above or below the right column (running header, page number): keeps its place
            const rightYs = lines.filter((l, i) => sides[i] === "R").map(l => l.y);
            const topY = Math.max(...rightYs), bottomY = Math.min(...rightYs);
            sides = sides.map((s, i) => (s === "L" && (lines[i].y > topY + size * 1.5 || lines[i].y < bottomY - size * 1.5) ? "S" : s));
            const n = side => sides.filter(s => s === side).length;
            if (n("L") < 5 || n("R") < 5 || n("S") > lines.length * 0.2) return lines;
            // already in column order (all the left column, then the right): nothing to do
            const switches = sides.filter((s, i) => i && s !== "S" && sides[i - 1] !== "S" && s !== sides[i - 1]).length;
            if (switches < 4) return lines;
            const colLeft = { L: Math.min(...lines.filter((l, i) => sides[i] === "L").map(l => l.x0)), R: Math.min(...lines.filter((l, i) => sides[i] === "R").map(l => l.x0)) };
            const colRight = { L: Math.max(...lines.filter((l, i) => sides[i] === "L").map(l => l.x1)), R: x1 };
            const out = [];
            let left = [], right = [];
            const flush = () => { out.push(...left, ...right); left = []; right = []; };
            lines.forEach((l, i) => {
                const s = sides[i];
                if (s === "S") { flush(); out.push(l); return; }
                l.col = s;
                l.colLeft = colLeft[s];
                l.colRight = colRight[s];
                (s === "L" ? left : right).push(l);
            });
            flush();
            return out;
        }

        const pageKey = text => text.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
        const PAGE_NUMBER = /^[\W_]*(?:\d{1,4}|[ivxlcdm]{1,7}|page\s+\d+(?:\s+of\s+\d+)?)[\W_]*$/i;

        /** Drops page numbers and the running header/footer repeated on many pages. */
        function dropFurniture(pages) {
            const count = new Map();
            pages.forEach(lines => {
                const edges = new Set([...lines.slice(0, 2), ...lines.slice(-2)].map(l => pageKey(l.text)));
                edges.forEach(key => count.set(key, (count.get(key) || 0) + 1));
            });
            const repeated = Math.max(3, pages.length * 0.25);
            const typical = median(pages.flatMap(lines => lines.slice(1).map((l, i) => lines[i].y - l.y)));
            return pages.map(lines => lines.filter((l, i) => {
                const edge = i < 2 || i >= lines.length - 2;
                if (!edge) return true;
                if (PAGE_NUMBER.test(l.text)) return false;
                // a running header/footer: same text on many pages, set apart from the body by extra space
                const gap = i < 2 ? l.y - (lines[i + 1]?.y ?? -Infinity) : (lines[i - 1]?.y ?? Infinity) - l.y;
                return !(l.text.length < 90 && gap > typical * 1.3 && (count.get(pageKey(l.text)) || 0) >= repeated);
            }));
        }

        const joinLines = (text, next) => (/[a-z]-$/.test(text) && /^[a-z]/.test(next) ? text.slice(0, -1) + next : `${text} ${next}`);

        /** Lines of every page → paragraphs (blocks), each knowing the page it starts on. */
        function pdfBlocks(pages) {
            const all = pages.filter(p => !p.ocr).flat();
            const body = median(all.flatMap(l => Array(Math.min(20, Math.ceil(l.text.length / 10))).fill(l.size)));
            const gaps = [];
            pages.forEach(lines => lines.forEach((l, i) => {
                const prev = lines[i - 1];
                if (prev && Math.abs(prev.size - body) < body * 0.15 && Math.abs(l.size - body) < body * 0.15) gaps.push(prev.y - l.y);
            }));
            const lineGap = median(gaps) || body * 1.3;
            const blocks = [];
            let block = null;
            pages.forEach((lines, page) => {
                if (lines.ocr) {                                  // OCR pages come as paragraphs already
                    lines.forEach(text => {
                        if (block && !block.h && /[a-z,;-]$/.test(block.text) && /^[a-z]/.test(text) && blocks.length) {
                            block.text = joinLines(block.text, text);  // a paragraph running onto the next page
                        } else {
                            block = { text, page };
                            blocks.push(block);
                        }
                    });
                    return;
                }
                const left = median(lines.map(l => Math.round(l.x0)));
                const right = Math.max(...lines.map(l => l.x1), 0);
                lines.forEach((l, i) => {
                    const prev = lines[i - 1];
                    const heading = l.size > body * 1.2 && l.text.length < 120;
                    let start = !block || heading || block.h;
                    if (!start && prev) {
                        const gap = prev.y - l.y;
                        const lineLeft = l.colLeft ?? left;
                        const prevRight = prev.colRight ?? right;
                        const prevLeft = prev.colLeft ?? left;
                        const indented = l.x0 > lineLeft + body * 0.8 && l.x0 < lineLeft + body * 6;
                        const shortEnd = prev.x1 < prevRight - Math.max(body * 2.5, (prevRight - prevLeft) * 0.3) && /[.!?:"”’)]$/.test(prev.text);
                        // up to the top of the next column: the same paragraph unless the last one ended
                        const nextColumn = gap < 0 && l.col && prev.col && l.col !== prev.col && !/[.!?:"”’)]$/.test(prev.text);
                        start = gap > lineGap * 1.45 || (gap < 0 && !nextColumn) || indented || shortEnd;
                    } else if (!start && !prev) {
                        // first line of a page: carries on unless the last paragraph clearly ended
                        start = /[.!?"”’)]$/.test(block.text) && l.x0 > left + body * 0.8;
                    }
                    if (start) {
                        block = { text: l.text, page, h: heading || undefined };
                        blocks.push(block);
                    } else {
                        block.text = joinLines(block.text, l.text);
                    }
                });
            });
            // A heading broken over two lines is one heading.
            const out = [];
            for (const b of blocks) {
                const last = out[out.length - 1];
                if (b.h && last?.h && last.page === b.page && last.text.length + b.text.length < 140) last.text += ` ${b.text}`;
                else out.push(b);
            }
            return out;
        }

        async function outlineStarts(pdf) {
            try {
                const outline = await pdf.getOutline();
                if (!outline || outline.length < 2) return null;
                const starts = [];
                for (const item of outline) {
                    let dest = item.dest;
                    if (typeof dest === "string") dest = await pdf.getDestination(dest);
                    if (!Array.isArray(dest)) continue;
                    const page = typeof dest[0] === "number" ? dest[0] : await pdf.getPageIndex(dest[0]);
                    if (!starts.length || page > starts[starts.length - 1].page) starts.push({ page, title: item.title });
                }
                return starts.length >= 2 ? starts : null;
            } catch (error) {
                return null;
            }
        }

        function pdfChapters(blocks, starts, pageCount) {
            const chapters = [];
            const add = (title, list) => {
                const clean = list.map(({ text, h }) => (h ? { h: true, text } : { h: false, text })).filter(b => b.text);
                if (clean.length) chapters.push({ title: (title || `Capítulo ${chapters.length + 1}`).slice(0, 90), blocks: clean });
            };
            if (starts) {
                const before = blocks.filter(b => b.page < starts[0].page);
                if (before.length) add("Início", before);
                starts.forEach((s, i) => {
                    const end = starts[i + 1]?.page ?? Infinity;
                    add(s.title, blocks.filter(b => b.page >= s.page && b.page < end));
                });
                return chapters;
            }
            // No table of contents: big headings start chapters, else 10 pages per part.
            const big = blocks.filter(b => b.h);
            if (big.length >= 2 && big.length <= 150) {
                let list = [];
                let title = "";
                blocks.forEach(b => {
                    if (b.h && list.some(x => !x.h)) { add(title, list); list = []; title = ""; }
                    if (b.h && !title) title = b.text;
                    list.push(b);
                });
                add(title, list);
                return chapters;
            }
            for (let p = 0; p < pageCount; p += 10) {
                add(`Páginas ${p + 1}–${Math.min(pageCount, p + 10)}`, blocks.filter(b => b.page >= p && b.page < p + 10));
            }
            return chapters;
        }

        /** Reads a scanned page: render it, then OCR into paragraphs. */
        async function ocrPage(page, canvas) {
            const base = page.getViewport({ scale: 1 });
            const scale = Math.min(3, 1800 / Math.max(base.width, 1));
            const viewport = page.getViewport({ scale });
            canvas.width = Math.floor(viewport.width);
            canvas.height = Math.floor(viewport.height);
            const context = canvas.getContext("2d", { willReadFrequently: true });
            context.fillStyle = "#fff";
            context.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: context, canvas, viewport }).promise;
            const worker = await loadOcr();
            const { data } = await worker.recognize(canvas, {}, { blocks: true, text: false });
            const paragraphs = [];
            (data.blocks || []).forEach(blockItem => (blockItem.paragraphs || []).forEach(paragraph => {
                if ((paragraph.confidence ?? 100) < 35) return;     // a picture or noise read as letters
                const text = (paragraph.lines || []).map(line => line.text.replace(/\s+/g, " ").trim()).filter(Boolean)
                    .reduce((acc, line) => (acc ? joinLines(acc, line) : line), "");
                if (text && /[a-z]{2}/i.test(text)) paragraphs.push(text);
            }));
            return paragraphs;
        }

        let pdfCancelled = false;

        async function parsePdf(buffer, fileName, progress) {
            const lib = await loadPdfJs();
            const task = lib.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false });
            const pdf = await task.promise;
            const info = (await pdf.getMetadata().catch(() => null))?.info || {};
            const pages = [];
            const canvas = document.createElement("canvas");
            let ocrPages = 0;
            pdfCancelled = false;
            for (let n = 1; n <= pdf.numPages && !pdfCancelled; n++) {
                const page = await pdf.getPage(n);
                const content = await page.getTextContent();
                const lines = pdfLines(content.items);
                if (lines.reduce((sum, l) => sum + l.text.length, 0) >= 25) {
                    pages.push(lines);
                    progress(`Lendo a página ${n} de ${pdf.numPages}…`, false);
                } else {
                    progress(`Página ${n} de ${pdf.numPages} é imagem: lendo com OCR${ocrPages ? "" : " (a primeira demora mais)"}…`, true);
                    const paragraphs = await ocrPage(page, canvas);
                    const noNumbers = paragraphs.filter((p, i) => !((i === 0 || i === paragraphs.length - 1) && PAGE_NUMBER.test(p)));
                    // the page number read as the end of the last paragraph: "…ask him. 12"
                    if (noNumbers.length) noNumbers[noNumbers.length - 1] = noNumbers[noNumbers.length - 1].replace(/([.!?"”’])\s+\d{1,4}$/, "$1");
                    noNumbers.ocr = true;
                    pages.push(noNumbers);
                    ocrPages++;
                }
                page.cleanup();
            }
            canvas.width = canvas.height = 0;
            const textPages = dropFurniture(pages.map(p => (p.ocr ? [] : p)));
            const merged = pages.map((p, i) => (p.ocr ? p : textPages[i]));
            const blocks = pdfBlocks(merged);
            const starts = await outlineStarts(pdf);
            const chapters = pdfChapters(blocks, starts && pdfCancelled ? starts.filter(s => s.page < pages.length) : starts, pages.length);
            task.destroy();
            if (!chapters.length) throw new Error(ocrPages ? "ocr found nothing" : "empty pdf");
            const rank = await loadWordRank().catch(() => null);
            const result = {
                id: `b${Date.now().toString(36)}`,
                title: (info.Title && String(info.Title).trim()) || fileName.replace(/\.pdf$/i, ""),
                author: (info.Author && String(info.Author).trim()) || "",
                chapters,
                source: "pdf",
                addedAt: new Date().toISOString()
            };
            // listen.html#texto: also saves the PDF's raw text (before any fixing), to check a book.
            if (location.hash === "#texto") {
                const raw = result.chapters.map(c => `## ${c.title}\n\n${c.blocks.map(b => b.text).join("\n\n")}`).join("\n\n");
                const link = document.createElement("a");
                link.href = URL.createObjectURL(new Blob([raw], { type: "text/plain" }));
                link.download = `${result.title.replace(/[^\w -]+/g, "").slice(0, 60) || "livro"}.txt`;
                document.body.appendChild(link);
                link.click();
                setTimeout(() => { URL.revokeObjectURL(link.href); link.remove(); }, 60000);
            }
            tidyBook(result);
            return rank ? unglueBook(result, rank) : result;
        }

        // ---------- sentences (the unit of reading) ----------

        const ABBREV = /(?:^|[\s(“"])(?:Mr|Mrs|Ms|Mx|Dr|St|Jr|Sr|Prof|Mt|Ft|vs|etc|No|Nos|Vol|Ch|Fig|Gen|Col|Capt|Lt|Sgt|Rev|Hon|Gov|Sen|Rep|Inc|Ltd|Co|Corp|Ave|Rd|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|e\.g|i\.e|a\.m|p\.m)\.$/i;

        /** Breaks only at sentence-final punctuation (. ! ? …), never at commas. */
        function bookSentences(text) {
            const out = [];
            const re = /(?:[.!?]+|…)["”’')\]]*(?=\s|$)/g;
            let start = 0;
            let m;
            while ((m = re.exec(text))) {
                const end = m.index + m[0].length;
                const piece = text.slice(start, end);
                if (/^\.["”’')\]]*$/.test(m[0])) {
                    const bare = piece.replace(/["”’')\]]+$/, "");
                    if (ABBREV.test(bare) || /(?:^|[\s(“"])[A-Z]\.$/.test(bare)) continue; // Mr. / J. K.
                }
                const next = text.slice(end).trimStart()[0];
                if (next && /[a-z,;:)]/.test(next)) continue; // "Stop!" she said.
                const sentence = piece.trim();
                if (sentence) out.push(sentence);
                start = end;
            }
            const rest = text.slice(start).trim();
            if (rest) out.push(rest);
            return out;
        }

        const unitCache = new Map();
        function unitsOf(index) {
            const key = `${book.id}:${index}`;
            if (!unitCache.has(key)) {
                const units = [];
                book.chapters[index].blocks.forEach(block => {
                    if (block.h) units.push({ text: block.text, h: true });
                    else bookSentences(block.text).forEach(text => units.push({ text }));
                });
                unitCache.set(key, units);
            }
            return unitCache.get(key);
        }

        // ---------- view + position (light, kept apart from the heavy book) ----------

        let view = "focus";
        let unit = 0;
        try { if (localStorage.getItem("zwl_book_view") === "script") view = "script"; } catch (error) { /* ignore */ }

        function readPosition(id) {
            try { return JSON.parse(localStorage.getItem(`zwl_book_pos_${id}`) || "null") || { chapter: 0, index: 0 }; }
            catch (error) { return { chapter: 0, index: 0 }; }
        }

        function savePosition() {
            if (!book) return;
            clearTimeout(saveTimer);
            saveTimer = setTimeout(() => {
                try {
                    localStorage.setItem(`zwl_book_pos_${book.id}`, JSON.stringify({ chapter, index: unit, at: Date.now() }));
                } catch (error) { /* ignore */ }
            }, 300);
        }

        // ---------- screens ----------

        async function showLibrary() {
            book = null;
            observer?.disconnect();
            const books = (await allBooks().catch(() => []))
                .map(b => ({ ...b, pos: readPosition(b.id) }))
                .sort((a, b) => (b.pos.at || 0) - (a.pos.at || 0));
            els.bookView.innerHTML = `
                <div class="book-library">
                    <div class="guide book-guide">${books.length ? `<h1>${GUIDE.books.title}</h1>` : guideHtml("books")}</div>
                    <label class="book-upload">
                        Abrir EPUB ou PDF
                        <input type="file" accept=".epub,application/epub+zip,.pdf,application/pdf" hidden>
                    </label>
                    <p class="book-status" hidden></p>
                    <button type="button" class="book-cancel" hidden>Parar aqui</button>
                    <ul class="book-list">
                        ${books.map(b => `
                            <li>
                                <button type="button" class="book-item" data-open="${escapeHtml(b.id)}">
                                    <span class="book-item-title">${escapeHtml(b.title)}</span>
                                    <span class="book-item-meta">${escapeHtml([b.author, `capítulo ${b.pos.chapter + 1} de ${b.chapters.length}`].filter(Boolean).join(" · "))}</span>
                                </button>
                                <button type="button" class="book-remove" data-remove="${escapeHtml(b.id)}" aria-label="Remover livro">✕</button>
                            </li>`).join("")}
                    </ul>
                </div>`;
            els.captions.scrollTop = 0;
        }

        function status(message) {
            const node = els.bookView.querySelector(".book-status");
            if (!node) return;
            node.textContent = message || "";
            node.hidden = !message;
        }

        async function openBook(id) {
            const found = await getBook(id);
            if (!found) return showLibrary();
            if (found.source === "pdf" && ((found.tidied || 0) < 4 || (found.unglued || 0) < 4)) {
                if ((found.tidied || 0) < 4) tidyBook(found);
                const rank = found.unglued >= 4 ? null : await loadWordRank().catch(() => null);
                if (rank) unglueBook(found, rank);
                putBook(found).catch(() => {});
            }
            book = found;
            const pos = readPosition(id);
            const ch = Math.min(pos.chapter || 0, book.chapters.length - 1);
            const total = unitsOf(ch).length;
            const index = Number.isInteger(pos.index) ? pos.index : Math.round((pos.ratio || 0) * (total - 1));
            renderChapter(ch, index);
        }

        function unitHtml(item, i) {
            return `<div class="book-unit${item.h ? " book-heading" : ""}" data-i="${i}">
                    <p class="en book-en"></p>
                    <p class="pt book-pt"></p>
                    <button type="button" class="tr-btn book-show-pt" data-act="showpt" aria-label="Mostrar tradução">${TRANSLATE_ICON}</button>
                </div>`;
        }

        function fillUnit(node, item) {
            node.dataset.text = item.text;
            const en = node.querySelector(".book-en");
            const span = document.createElement("span");
            span.className = "book-s";
            span.dataset.text = item.text;
            fillWords(span, item.text);
            en.append(span);
        }

        function renderChapter(index, at = 0, direction = 0) {
            chapter = Math.max(0, Math.min(index, book.chapters.length - 1));
            const units = unitsOf(chapter);
            unit = Math.max(0, Math.min(at, units.length - 1));
            const current = book.chapters[chapter];
            observer?.disconnect();
            Bubble.hide();
            els.bookView.innerHTML = `
                <div class="book-bar">
                    <button type="button" data-act="library">‹ Livros</button>
                    <button type="button" class="book-bar-title" data-act="chapters" aria-label="Escolher capítulo">${escapeHtml(current.title)} <span aria-hidden="true">▾</span></button>
                    <span class="book-bar-nav">
                        <button type="button" data-act="prev" ${chapter === 0 ? "disabled" : ""} aria-label="Capítulo anterior">‹</button>
                        <span>${chapter + 1}/${book.chapters.length}</span>
                        <button type="button" data-act="next" ${chapter === book.chapters.length - 1 ? "disabled" : ""} aria-label="Próximo capítulo">›</button>
                    </span>
                </div>
                <div class="book-tools">
                    <div class="book-views" role="radiogroup" aria-label="Modo de leitura">
                        <button type="button" data-view="focus" role="radio" aria-checked="${view === "focus"}">Foco</button>
                        <button type="button" data-view="script" role="radio" aria-checked="${view === "script"}">Roteiro</button>
                    </div>
                    <span class="book-count"></span>
                </div>
                <div class="book-body"></div>`;
            if (view === "focus") renderFocus(direction);
            else renderScript();
        }

        function updateCount() {
            const node = els.bookView.querySelector(".book-count");
            if (node) node.textContent = `Trecho ${unit + 1} de ${unitsOf(chapter).length}`;
        }

        function renderFocus(direction = 0) {
            const units = unitsOf(chapter);
            const body = els.bookView.querySelector(".book-body");
            body.innerHTML = `
                <div class="book-card book-focus">
                    <div class="book-progress"><span style="width:${((unit + 1) / units.length) * 100}%"></span></div>
                    ${unitHtml(units[unit], unit)}
                </div>`;
            const node = body.querySelector(".book-unit");
            fillUnit(node, units[unit]);
            if (direction) node.classList.add(direction > 0 ? "from-right" : "from-left");
            if (unit === units.length - 1 && chapter < book.chapters.length - 1) {
                body.querySelector(".book-card").insertAdjacentHTML("beforeend", `<p class="book-end-hint">Arraste para o próximo capítulo ›</p>`);
            } else if (unit === units.length - 1) {
                body.querySelector(".book-card").insertAdjacentHTML("beforeend", `<p class="book-end-hint">Fim do livro</p>`);
            }
            let swiped = false;
            try { swiped = localStorage.getItem("zwl_book_swiped") === "1"; } catch (error) { /* ignore */ }
            if (!swiped) body.insertAdjacentHTML("beforeend", `<p class="book-swipe-hint">‹ Arraste ou toque nas bordas para mudar de frase ›</p>`);
            updateCount();
            jump(0);
            savePosition();
            if (mode !== "en") {
                // Close to the end of what is translated: fetch the next 15 at once.
                const ahead = units.slice(unit, unit + 15).map(item => item.text);
                if (ahead.slice(0, 4).some(text => !Translate.cached(text))) {
                    node.dataset.translating = "1";
                    node.querySelector(".book-pt").textContent = "…";
                    Translate.batch(ahead).finally(() => {
                        delete node.dataset.translating;
                        node.querySelector(".book-pt").textContent = "";
                        translateUnit(node);
                    });
                } else {
                    translateUnit(node);
                }
            }
        }

        function renderScript() {
            const units = unitsOf(chapter);
            const body = els.bookView.querySelector(".book-body");
            body.innerHTML = `<div class="book-script">${units.map(unitHtml).join("")}</div>` +
                (chapter < book.chapters.length - 1 ? `<button type="button" class="book-next" data-act="next">Próximo capítulo ›</button>` : "");
            body.querySelectorAll(".book-unit").forEach((node, i) => fillUnit(node, units[i]));
            updateCount();
            const start = unit;
            const place = () => {
                if (view !== "script" || unit !== start) return;
                const target = body.querySelector(`.book-unit[data-i="${start}"]`);
                if (!target || start === 0) { jump(0); return; }
                const bar = els.bookView.querySelector(".book-bar").offsetHeight;
                jump(els.captions.scrollTop + target.getBoundingClientRect().top - els.captions.getBoundingClientRect().top - bar - 8);
                unit = start;
                updateCount();
            };
            restoring = true;
            requestAnimationFrame(() => {
                place();
                setTimeout(() => { place(); restoring = false; savePosition(); watchVisible(); }, 150);
            });
        }

        function showChapters() {
            if (els.bookView.querySelector(".book-chapters")) return hideChapters();
            Bubble.hide();
            const panel = document.createElement("div");
            panel.className = "book-chapters";
            panel.innerHTML = `<ol>${book.chapters.map((c, i) => `
                <li><button type="button" data-chapter="${i}" ${i === chapter ? 'aria-current="true"' : ""}>
                    <span class="book-ch-n">${i + 1}</span><span class="book-ch-t">${escapeHtml(c.title)}</span>
                </button></li>`).join("")}</ol>`;
            els.bookView.querySelector(".book-bar").after(panel);
            panel.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "center" });
        }

        function hideChapters() {
            els.bookView.querySelector(".book-chapters")?.remove();
        }

        function step(delta) {
            const units = unitsOf(chapter);
            const next = unit + delta;
            if (next >= 0 && next < units.length) {
                unit = next;
                renderFocus(delta);
            } else if (next < 0 && chapter > 0) {
                renderChapter(chapter - 1, unitsOf(chapter - 1).length - 1, delta);
            } else if (next >= units.length && chapter < book.chapters.length - 1) {
                renderChapter(chapter + 1, 0, delta);
            } else {
                const card = els.bookView.querySelector(".book-card");
                card?.classList.remove("bump");
                void card?.offsetWidth;
                card?.classList.add("bump");
            }
        }

        function setView(next) {
            if (next === view) return;
            view = next;
            try { localStorage.setItem("zwl_book_view", view); } catch (error) { /* ignore */ }
            renderChapter(chapter, unit);
        }

        // Translate only what is on screen (and only in PT / EN+PT).
        function watchVisible() {
            observer?.disconnect();
            if (!("IntersectionObserver" in window)) return;
            observer = new IntersectionObserver(entries => {
                entries.forEach(entry => {
                    if (entry.isIntersecting && mode !== "en") queueUnit(entry.target);
                });
            }, { root: els.captions, rootMargin: "200px 0px" });
            els.bookView.querySelectorAll(".book-script .book-unit").forEach(node => observer.observe(node));
        }

        // Visible sentences are translated together (one request for many).
        const queued = new Set();
        let queueTimer = null;
        function queueUnit(node) {
            if (node.dataset.translated || node.dataset.translating) return;
            const hit = Translate.cached(node.dataset.text);
            if (hit) return translateUnit(node);
            queued.add(node);
            clearTimeout(queueTimer);
            queueTimer = setTimeout(flushQueue, 200);
        }

        async function flushQueue() {
            const nodes = [...queued].filter(n => n.isConnected).slice(0, 12);
            nodes.forEach(n => queued.delete(n));
            if (!nodes.length) return;
            nodes.forEach(n => { n.dataset.translating = "1"; n.querySelector(".book-pt").textContent = "…"; });
            await Translate.batch(nodes.map(n => n.dataset.text));
            nodes.forEach(n => {
                delete n.dataset.translating;
                const pt = n.querySelector(".book-pt");
                const hit = Translate.cached(n.dataset.text);
                if (hit) { pt.textContent = hit; pt.classList.remove("failed"); n.dataset.translated = "1"; }
                else pt.textContent = "";
            });
            if (queued.size) queueTimer = setTimeout(flushQueue, 400);
        }

        async function translateUnit(node, asked = false) {
            if (node.dataset.translated || node.dataset.translating) return;
            const pt = node.querySelector(".book-pt");
            const text = node.dataset.text;
            const hit = Translate.cached(text);
            if (hit) {
                pt.textContent = hit;
                pt.classList.remove("failed");
                node.dataset.translated = "1";
                return;
            }
            node.dataset.translating = "1";
            pt.classList.remove("failed");
            pt.textContent = "Traduzindo…";
            const translation = await Translate.sentence(text, { urgent: asked }).catch(() => null);
            delete node.dataset.translating;
            if (translation) {
                pt.textContent = translation;
                node.dataset.translated = "1";
            } else if (asked || node.classList.contains("shown")) {
                const wait = Translate.pausedMinutes();
                pt.textContent = wait
                    ? `O tradutor está indisponível agora (volta em até ${wait} min). Toque para tentar de novo.`
                    : "Não consegui traduzir agora. Toque para tentar de novo.";
                pt.classList.add("failed");
            } else {
                pt.textContent = "";
            }
        }

        // Instant jumps (the captions area scrolls smoothly for live captions).
        function jump(top) {
            const box = els.captions;
            box.style.scrollBehavior = "auto";
            box.scrollTop = top;
            box.style.scrollBehavior = "";
        }

        function translateVisible() {
            if (!active || !book || mode === "en") return;
            const box = els.captions.getBoundingClientRect();
            els.bookView.querySelectorAll(".book-unit").forEach(node => {
                const rect = node.getBoundingClientRect();
                if (rect.bottom > box.top - 200 && rect.top < box.bottom + 200) queueUnit(node);
            });
        }

        // In Roteiro the position is the first sentence still on screen.
        let restoring = false;
        function trackScript() {
            if (view !== "script" || restoring) return;
            const bar = els.bookView.querySelector(".book-bar")?.offsetHeight || 0;
            const box = els.captions.getBoundingClientRect();
            const top = box.top + bar;
            // At the very end of a short chapter the page can't scroll any further:
            // keep the sentence the reader was on if it is still on screen.
            const atEnd = els.captions.scrollTop >= els.captions.scrollHeight - els.captions.clientHeight - 2;
            const kept = els.bookView.querySelector(`.book-script .book-unit[data-i="${unit}"]`)?.getBoundingClientRect();
            if (atEnd && kept && kept.top >= top - 2 && kept.bottom <= box.bottom) {
                updateCount();
                return savePosition();
            }
            for (const node of els.bookView.querySelectorAll(".book-script .book-unit")) {
                if (node.getBoundingClientRect().bottom > top + 24) {
                    unit = Number(node.dataset.i);
                    break;
                }
            }
            updateCount();
            savePosition();
        }

        // ---------- events ----------

        els.bookView.addEventListener("click", async event => {
            const word = event.target.closest(".w");
            if (word) {
                const sentenceEl = word.closest(".book-s");
                const sentence = sentenceEl?.dataset.text;
                if (sentence) wordTap(word, sentenceEl, sentence, Translate.cached(sentence));
                return;
            }
            const pick = event.target.closest("[data-view]")?.dataset.view;
            if (pick) return setView(pick);
            const act = event.target.closest("[data-act]")?.dataset.act;
            if (act === "library") return showLibrary();
            if (act === "prev") return renderChapter(chapter - 1);
            if (act === "next") return renderChapter(chapter + 1);
            if (act === "chapters") return showChapters();
            const pickChapter = event.target.closest("[data-chapter]")?.dataset.chapter;
            if (pickChapter != null) return renderChapter(Number(pickChapter), 0);
            if (act === "showpt") {
                const node = event.target.closest(".book-unit");
                const show = !node.classList.contains("shown");
                node.classList.toggle("shown", show);
                return show ? translateUnit(node, true) : undefined;
            }
            const failed = event.target.closest(".book-pt.failed");
            if (failed) return translateUnit(failed.closest(".book-unit"), true);
            const open = event.target.closest("[data-open]")?.dataset.open;
            if (open) return openBook(open);
            const remove = event.target.closest("[data-remove]")?.dataset.remove;
            if (remove) {
                const item = (await allBooks()).find(b => b.id === remove);
                if (item && confirm(`Remover “${item.title}” deste aparelho? As palavras salvas continuam na biblioteca.`)) {
                    await deleteBook(remove);
                    try { localStorage.removeItem(`zwl_book_pos_${remove}`); } catch (error) { /* ignore */ }
                    showLibrary();
                }
            }
        });

        els.bookView.addEventListener("click", event => {
            if (!event.target.closest(".book-cancel")) return;
            pdfCancelled = true;   // keeps the pages read so far
            event.target.closest(".book-cancel").hidden = true;
            status("Parando depois desta página…");
        });

        els.bookView.addEventListener("change", async event => {
            const input = event.target.closest('input[type="file"]');
            const file = input?.files?.[0];
            if (!file) return;
            const isPdf = /\.pdf$/i.test(file.name) || file.type === "application/pdf";
            const upload = els.bookView.querySelector(".book-upload");
            const cancel = els.bookView.querySelector(".book-cancel");
            status("Abrindo o livro…");
            try {
                let parsed;
                if (isPdf) {
                    upload?.classList.add("busy");
                    ocrLog = message => {
                        if (/loading|initializ/i.test(message.status || "") && message.progress < 1) {
                            status(`Preparando o OCR… ${Math.round((message.progress || 0) * 100)}%`);
                        }
                    };
                    parsed = await parsePdf(await file.arrayBuffer(), file.name, (message, ocr) => {
                        status(message);
                        if (cancel) cancel.hidden = !ocr;
                    });
                } else {
                    if (typeof fflate === "undefined") throw new Error("unzip unavailable");
                    parsed = parseEpub(await file.arrayBuffer(), file.name);
                }
                await putBook(parsed);
                await openBook(parsed.id);
            } catch (error) {
                console.error(error);
                status(isPdf
                    ? "Não consegui ler esse PDF. Ele não pode ter senha ou proteção."
                    : "Não consegui abrir esse arquivo. Ele precisa ser um EPUB sem proteção (DRM).");
            } finally {
                ocrLog = null;
                upload?.classList.remove("busy");
                if (cancel) cancel.hidden = true;
            }
            input.value = "";
        });

        els.captions.addEventListener("scroll", () => {
            if (!active || !book) return;
            trackScript();
        }, { passive: true });

        // Foco: a tap near the right edge = next sentence, near the left edge = previous.
        els.captions.addEventListener("click", event => {
            if (!active || !book || view !== "focus") return;
            if (event.target.closest(".w, button, a, input, .bubble, .book-bar, .book-tools, .book-chapters, .book-pt.failed")) return;
            if (!window.getSelection()?.isCollapsed) return;
            const box = els.captions.getBoundingClientRect();
            const x = (event.clientX - box.left) / box.width;
            if (x <= 0.22) { Bubble.hide(); step(-1); }
            else if (x >= 0.78) { Bubble.hide(); step(1); }
        });

        // Foco: swipe left = next sentence, swipe right = previous.
        let touch = null;
        els.captions.addEventListener("touchstart", event => {
            if (!active || !book || view !== "focus" || event.touches.length !== 1) { touch = null; return; }
            if (event.target.closest(".book-bar, .book-tools, .book-chapters")) { touch = null; return; }
            if (!window.getSelection()?.isCollapsed) { touch = null; return; }
            touch = { x: event.touches[0].clientX, y: event.touches[0].clientY };
        }, { passive: true });
        els.captions.addEventListener("touchend", event => {
            if (!touch) return;
            const t = event.changedTouches[0];
            const dx = t.clientX - touch.x;
            const dy = t.clientY - touch.y;
            touch = null;
            if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
            Bubble.hide();
            try { localStorage.setItem("zwl_book_swiped", "1"); } catch (error) { /* ignore */ }
            step(dx < 0 ? 1 : -1);
        }, { passive: true });

        document.addEventListener("keydown", event => {
            if (!active || !book || view !== "focus" || event.target.closest?.("input, textarea")) return;
            if (event.key === "ArrowRight") step(1);
            if (event.key === "ArrowLeft") step(-1);
        });

        function open() {
            active = true;
            els.bookView.hidden = false;
            els.app.classList.add("book-tab");
            els.booksButton.setAttribute("aria-pressed", "true");
            if (listening) stopListening();
            if (book) renderChapter(chapter, unit);
            else showLibrary();
        }

        function close() {
            active = false;
            observer?.disconnect();
            els.bookView.hidden = true;
            els.app.classList.remove("book-tab");
            els.booksButton.setAttribute("aria-pressed", "false");
            Bubble.hide();
        }

        return {
            open, close, translateVisible, parseEpub, parsePdf, bookSentences,
            get active() { return active; }
        };
    })();

    // ============================================================
    // PALAVRAS: every ZWords word, most frequent first, said by one voice,
    // captioned like the radio (one word per line). Tap a word → library.
    // Audio in blocks of 500 words (ear/001.mp3 …) with their timings (ear/001.json).
    // ============================================================
    const Ear = (() => {
        const EAR_VERSION = 453;
        const audio = new Audio();
        audio.preload = "auto";
        // Paused + tap on a word: that word, in the same voice, from the same block.
        const voice = new Audio();
        voice.preload = "auto";
        let voiceStop = 0;
        // Each word's own small clip (ear_w/, a few KB): a tap plays it at once, even on a slow
        // connection, instead of downloading the whole block. Only in the English-only list.
        let clips = null;
        const clipAudio = new Audio();
        const clipUrl = h => `ear_w/${h.slice(0, 2)}/${h}.aac`;
        function playClipUrl(src) {
            if (!clipAudio.src.endsWith(src)) clipAudio.src = src;
            clipAudio.muted = false;
            clipAudio.currentTime = 0;
            clipAudio.play().catch(() => {});
        }
        const clipOf = entry => {
            if (withPt || !clips) return null;
            const i = words.indexOf(entry);
            return i >= 0 && clips[i] ? clipUrl(clips[i]) : null;
        };
        let active = false;
        let index = null;               // { parts, per, total } of the current set
        const indexes = {};
        // "ear": English only; "ear_pt": English, 3 s, its Portuguese translation, 3 s.
        let withPt = false;
        const base = () => (withPt ? "ear_pt" : "ear");
        let part = 0;                   // 1-based block number
        let words = [];                 // [[word, pt, startMs, endMs], ...] of the block
        let first = 1;                  // number of the block's first word
        let current = -1;               // index in words of the line on screen
        let lastManualScroll = 0;
        let frame = 0;
        let holdUntil = 0;              // after a swipe while playing: wait for the seek
        let built = false;

        const saved = () => { try { return JSON.parse(localStorage.getItem("zwl_ear") || "null") || {}; } catch (error) { return {}; } };
        let mixNote = 0;
        // Background: "" (none), a study sound under the voice ("brown1" … "rain2": sound + level),
        // or "mix" (plays along with music from other apps).
        let bg = saved().bg || (saved().mix ? "mix" : "");
        if (!/^(alpha|beta|gamma)[12]$|^mix$/.test(bg)) bg = "";
        let mix = bg === "mix";
        const ptAll = true;   // the translation is always shown: it is the only way the card is seen
        withPt = Boolean(saved().pt);   // true: every line shows its translation under the English
        const BG_NOTE = {
            mix: "Tocando junto com a música de outros apps. No modo silencioso fica mudo, e para com a tela bloqueada.",
            binaural: "Use fones de ouvido: o efeito binaural só funciona com um som diferente em cada ouvido."
        };
        // Binaural beats made live (no file, so no click when a loop restarts):
        // a tone in each ear, a few Hz apart; the brain hears the difference as a slow pulse.
        const BEATS = { alpha: [180, 10], beta: [200, 14], gamma: [220, 40] };   // [left Hz, beat Hz]
        let synth = null;
        function stopSynth() {
            if (!synth) return;
            const { ctx: c, gain, nodes } = synth;
            synth = null;
            gain.gain.setTargetAtTime(0, c.currentTime, 0.4);
            setTimeout(() => nodes.forEach(n => { try { n.stop(); } catch (error) { /* stopped */ } }), 2500);
        }
        function startSynth(kind, level) {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (!AudioContextClass) return;
            context = context || new AudioContextClass();
            if (context.state !== "running") context.resume().catch(() => {});
            const [left, beat] = BEATS[kind];
            const gain = context.createGain();
            gain.gain.value = 0;
            const merger = context.createChannelMerger(2);
            merger.connect(gain).connect(context.destination);
            const nodes = [];
            const tone = (freq, amp, channels) => {
                const osc = context.createOscillator();
                osc.frequency.value = freq;
                const g = context.createGain();
                g.gain.value = amp;
                osc.connect(g);
                channels.forEach(ch => g.connect(merger, 0, ch));
                osc.start();
                nodes.push(osc);
            };
            tone(left, 0.5, [0]);
            tone(left + beat, 0.5, [1]);
            tone(left * 1.5, 0.12, [0, 1]);   // a soft fifth in both ears: warmer than a bare tone
            // About 18 dB (low) or 12 dB (medium) under the voice.
            gain.gain.setTargetAtTime(level === "2" ? 0.068 : 0.034, context.currentTime, 0.8);
            synth = { ctx: context, gain, nodes, key: kind + level };
        }
        // iPhone suspends the audio context while paused and only lets it start
        // again inside a tap, so the play tap wakes it before the voice starts.
        function wakeSynth() {
            if (!/^(alpha|beta|gamma)[12]$/.test(bg || "")) return;
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (!AudioContextClass) return;
            context = context || new AudioContextClass();
            if (context.state !== "running") context.resume().catch(() => {});
            const unlock = context.createBufferSource();
            unlock.buffer = context.createBuffer(1, 1, 22050);
            unlock.connect(context.destination);
            unlock.start(0);
        }
        function syncBg() {
            const m = /^(alpha|beta|gamma)([12])$/.exec(bg || "");
            // Once started, it keeps going while the words are paused;
            // only "Sem som de fundo" stops it.
            if (!m) { stopSynth(); return; }
            if (audio.paused && !synth) return;
            if (synth?.key === bg) return;
            stopSynth();
            startSynth(m[1], m[2]);
        }
        const save = () => { try { localStorage.setItem("zwl_ear", JSON.stringify({ part, word: Math.max(current, 0), rate: audio.playbackRate, bg, ptAll, pt: withPt })); } catch (error) { /* ignore */ } };
        // "ambient" mixes with other apps' audio (but obeys the silent switch and stops when locked);
        // "playback" (default) pauses them and keeps playing with the screen locked.
        const setSession = () => { try { if (navigator.audioSession) navigator.audioSession.type = mix ? "ambient" : "playback"; } catch (error) { /* ignore */ } };
        const fmt = n => n.toLocaleString("pt-BR");

        async function loadIndex() {
            const key = base();
            if (!indexes[key]) indexes[key] = await fetch(`${key}/index.json?v=${EAR_VERSION}`).then(r => r.json());
            index = indexes[key];
            return index;
        }

        function build() {
            if (built) return;
            built = true;
            els.earView.innerHTML = `
                <div class="book-bar ear-bar">
                    <button type="button" class="ear-play" data-act="play" aria-label="Tocar">
                        <svg class="i-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.2-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z"/></svg>
                        <svg class="i-pause" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>
                    </button>
                    <button type="button" class="ear-pos" data-act="goto" aria-label="Ir para a palavra número…"></button>
                    <button type="button" class="ear-ptaudio" data-act="ptaudio" aria-pressed="false" aria-label="Ouvir também a tradução em português">PT</button>
                    <label class="ear-mix" aria-pressed="false">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l11-2v12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>
                        <select class="ear-bg" aria-label="Som de fundo">
                            <option value="">Sem som de fundo</option>
                            <optgroup label="Binaural · foco (beta 14 Hz)">
                                <option value="beta1">Foco · baixo</option>
                                <option value="beta2">Foco · médio</option>
                            </optgroup>
                            <optgroup label="Binaural · calma (alfa 10 Hz)">
                                <option value="alpha1">Calma · baixo</option>
                                <option value="alpha2">Calma · médio</option>
                            </optgroup>
                            <optgroup label="Binaural · gama 40 Hz">
                                <option value="gamma1">Gama · baixo</option>
                                <option value="gamma2">Gama · médio</option>
                            </optgroup>
                            <option value="mix">Música de outro app</option>
                        </select>
                    </label>
                    <select class="ear-rate" aria-label="Velocidade">
                        <option value="0.75">0.75×</option>
                        <option value="1" selected>1×</option>
                        <option value="1.25">1.25×</option>
                        <option value="1.5">1.5×</option>
                    </select>
                </div>
                <p class="ear-status" hidden></p>
                <div class="ear-stage">
                    <button type="button" class="ear-step" data-act="prev" aria-label="Palavra anterior"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
                    <div class="lines ear-lines bubble-host"></div>
                    <button type="button" class="ear-step" data-act="next" aria-label="Próxima palavra"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
                </div>
                <p class="ear-hint">Arraste para cima para avançar e para baixo para voltar</p>`;
            els.earView.querySelector(".ear-rate").value = String(saved().rate || 1);
            els.earView.querySelector(".ear-mix").setAttribute("aria-pressed", String(Boolean(bg)));
            els.earView.querySelector(".ear-bg").value = bg;
            paintPtAll();
            paintPtAudio();
        }
        function paintPtAudio() {
            els.earView.querySelector(".ear-ptaudio").setAttribute("aria-pressed", String(withPt));
        }
        function paintPtAll() {
            els.earView.classList.toggle("pt-all", ptAll);
        }

        const linesEl = () => els.earView.querySelector(".ear-lines");
        const status = text => {
            const node = els.earView.querySelector(".ear-status");
            node.textContent = text;
            node.hidden = !text;
        };

        function paintPosition() {
            const node = els.earView.querySelector(".ear-pos");
            if (!index) return;
            const n = first + Math.max(current, 0);
            node.textContent = `${fmt(n)} / ${fmt(index.all || index.total)}`;
        }

        function paintPlay() {
            els.earView.querySelector(".ear-play").classList.toggle("playing", !audio.paused);
            els.earView.querySelector(".ear-play").setAttribute("aria-label", audio.paused ? "Tocar" : "Pausar");
        }

        function lineFor(i) {
            const [word, pt] = words[i];
            const el = document.createElement("div");
            el.className = "line ahead";
            el.dataset.i = String(i);
            const en = document.createElement("p");
            en.className = "en";
            fillWords(en, word);
            const enWord = document.createElement("span");
            enWord.className = "en-word";   // the word alone is centred; the pronunciation sits beside it
            enWord.append(...en.childNodes);
            en.append(enWord);
            // The word in the colour of its class: past forms are verbs, plurals nouns, the rest from the game's table.
            const colourWord = key => {
                enWord.className = "en-word" + (key ? ` fw-${key}` : "");
            };
            if (String(pt).startsWith("passado de ")) colourWord("conj");
            else if (String(pt).startsWith("plural de ")) colourWord("subst");
            else loadPosTable().then(table => {
                const code = table[word] ?? table[String(word).toLowerCase()];
                if (POS_GROUP[code]) colourWord(POS_GROUP[code]);
            });
            // "the /ðiː/": the pronunciation after the English word (last item of the row).
            const ipa = words[i][withPt ? 6 : 4];
            if (typeof ipa === "string" && ipa) {
                const ipaEl = document.createElement("span");
                ipaEl.className = "ipa";
                ipaEl.textContent = `/${ipa}/`;
                en.append(ipaEl);
            }
            // "read" / "found" right after their base: this line is the past form.
            if (String(pt).startsWith("passado de ")) {
                en.querySelectorAll(".w").forEach(w => { w.dataset.past = "1"; });
                // The line already says what the audio says ("passado de go · foi"); participles get their own label.
                const [head, verbs] = String(pt).split(/ · (.*)/s);
                if (verbs) loadPastTable().then(table => {
                    if (table[word]?.[1] === "pp") paintPt(ptEl, `particípio de ${head.slice(11)} · ${verbs}`);
                });
            }
            // "men" right after "man": the plural line shows plural translations.
            const plural = String(pt).match(/^plural de [^·]+· (.+)$/)?.[1];
            if (plural) en.querySelectorAll(".w").forEach(w => { w.dataset.plural = plural; });
            const ptEl = document.createElement("p");
            ptEl.className = "pt";
            paintPt(ptEl, pt);
            // One example per meaning, the word highlighted, with its translation.
            const exEl = document.createElement("div");
            exEl.className = "pt ex";
            el.append(en, ptEl, exEl, translateButton());
            // "their" · soa como there (lá): words that sound the same.
            const rowKey = String(pt).startsWith("passado de ") ? `${word}|past` : String(pt).startsWith("plural de ") ? `${word}|plural` : word;
            loadExamples().then(table => {
                const list = table[rowKey];
                if (!list?.length) return;
                const title = document.createElement("p");
                title.className = "ex-title";
                title.textContent = list.length > 1 ? "Exemplos" : "Exemplo";
                exEl.append(title);
                const hit = wordFormsRegex(word);
                for (const [sense, sentence, translation] of list) {
                    const item = document.createElement("div");
                    item.className = "ex-item";
                    const enEx = document.createElement("p");
                    enEx.className = "ex-en";
                    sentence.split(hit).forEach((part, k) => {
                        if (!part) return;
                        if (k % 2) { const b = document.createElement("b"); b.textContent = part; enEx.append(b); }
                        else enEx.append(part);
                    });
                    const ptEx = document.createElement("p");
                    ptEx.className = "ex-pt";
                    ptEx.textContent = translation;
                    item.append(enEx, ptEx);
                    exEl.append(item);
                }
                if (el.classList.contains("current")) fitCard();
            });
            loadFamilyIndex().then(table => {
                const lw = String(word).toLowerCase();
                // A past row uses the past key; a base row uses its own key, or the past key when the row says it is
                // also that past (tired = "cansado · cansou (passado de tire)"), never for a different word (found = fundar).
                const head = String(pt).startsWith("passado de ") ? (table[lw + "|past"] || table[lw])
                    : (table[lw] || (/\(passado de /.test(String(pt)) ? table[lw + "|past"] : undefined));
                if (!head) return;
                const link = document.createElement("a");
                link.className = "fam-btn";
                link.href = `families.html?w=${encodeURIComponent(word)}`;
                link.setAttribute("aria-label", `Ver a família de ${head}`);
                link.title = `Família ${head}`;
                link.innerHTML = FAMILY_ICON;
                link.addEventListener("click", event => event.stopPropagation());
                link.addEventListener("pointerdown", event => event.stopPropagation());
                link.addEventListener("touchstart", event => event.stopPropagation(), { passive: true });
                el.prepend(link);
                loadFamilies().then(map => {
                    const fam = map[head];
                    if (!fam?.g?.length) return;
                    if (fam.x?.length) addAffixes(el, fam);
                    const box = document.createElement("div");
                    box.className = "pt fam-sec";
                    if (localStorage.getItem(FAMILY_OPEN_KEY) === "0") box.classList.add("closed");
                    const top = document.createElement("button");
                    top.type = "button";
                    top.className = "fam-top";
                    top.innerHTML = `${FAMILY_LAYERS}<span>Família de palavras</span><i aria-hidden="true"></i>`;
                    top.addEventListener("click", event => {
                        event.stopPropagation();
                        const closed = box.classList.toggle("closed");
                        localStorage.setItem(FAMILY_OPEN_KEY, closed ? "0" : "1");
                        fitCard();
                    });
                    top.addEventListener("pointerdown", event => event.stopPropagation());
                    const grid = document.createElement("div");
                    grid.className = "fam-grid";
                    const me = String(word).toLowerCase();
                    // The family's head word is its title on the Famílias page; on the card it goes first in its own group.
                    const groups = fam.g.map(([key, items]) => [key, items.slice()]);
                    const headKey = { v: "conj", s: "subst", a: "adj", d: "adv" }[fam.pos];
                    // The base form goes first in its group, even when the same spelling is also a past or participle further down (come · came · come).
                    const headListed = headKey === "conj"
                        ? groups.some(([key, items]) => key === "conj" && items[0] && items[0][0] === fam.h)
                        : groups.some(([key, items]) => key === headKey && items.some(it => it[0] === fam.h));   // free: verb row in Verbo does not stand for the adjective
                    if (headKey && !headListed) {
                        let g = groups.find(([key]) => key === headKey);
                        if (!g) { g = [headKey, []]; const order = Object.keys(FAMILY_GROUPS), at = groups.findIndex(([key]) => order.indexOf(key) > order.indexOf(headKey)); groups.splice(at < 0 ? groups.length : at, 0, g); }
                        g[1].unshift([fam.h, fam.pt, fam.a]);
                    }
                    // The card's word takes the colour of its group.
                    const own = groups.find(([key, items]) => FAMILY_GROUPS[key] && items.some(it => it[0].toLowerCase() === me));
                    const enWordEl = en.querySelector(".en-word");
                    if (own && enWordEl && !/\bfw-/.test(enWordEl.className)) loadPosTable().then(table => {
                        if (!POS_GROUP[table[word]] && !/\bfw-/.test(enWordEl.className)) enWordEl.classList.add(`fw-${own[0]}`);
                    });
                    // Highlight one row only: the participle row on a past card, the base row otherwise.
                    const isPast = String(pt).startsWith("passado de ");
                    let meRow = null;
                    for (const [key, items] of groups) {
                        if (!FAMILY_GROUPS[key]) continue;
                        items.forEach((it, i) => { if (it[0].toLowerCase() === me && (isPast || !meRow)) meRow = `${key}:${i}`; });
                    }
                    // A verb form that is also an adjective or noun (trying = difícil) highlights that row, the card's colour.
                    if (!isPast && meRow && meRow.startsWith("conj:")) {
                        const g = groups.find(([key, items]) => key !== "conj" && FAMILY_GROUPS[key] && items.some(it => it[0].toLowerCase() === me));
                        if (g) meRow = `${g[0]}:${g[1].findIndex(it => it[0].toLowerCase() === me)}`;
                    }
                    // The title word's own card highlights the row of its main class (free = livre in Adjetivos, not libertar in Verbo).
                    if (!isPast && me === String(fam.h).toLowerCase() && headKey) {
                        const g = groups.find(([key]) => key === headKey), i = g ? g[1].findIndex(it => it[0].toLowerCase() === me) : -1;
                        if (i >= 0) meRow = `${headKey}:${i}`;
                    }
                    warmFamily(groups.flatMap(([key, items]) => FAMILY_GROUPS[key] ? items.map(it => [it[0], it[2] ?? (it[0] === fam.h ? fam.a : null)]) : []));
                    for (const [key, items] of groups) {
                        if (!FAMILY_GROUPS[key] || !items.length) continue;
                        const g = document.createElement("div");
                        g.className = `fam-g fg-${key}`;
                        const name = document.createElement("p");
                        name.className = "fam-gn";
                        name.textContent = FAMILY_GROUPS[key];
                        g.append(name);
                        items.forEach(([en, ptText, ref], i) => {
                            const row = document.createElement("p");
                            row.className = "fam-it";
                            if (meRow === `${key}:${i}`) row.classList.add("me");
                            const e = document.createElement("span");
                            e.className = "fam-en";
                            e.textContent = en;
                            e.addEventListener("click", event => { event.stopPropagation(); famSay(en, ref ?? (en === fam.h ? fam.a : null)); });
                            const t = document.createElement("span");
                            t.className = "fam-pt";
                            t.textContent = String(ptText).split(" · ")[0].replace(/\s*\([^)]*\)/g, "").trim();
                            row.append(e, t);
                            g.append(row);
                        });
                        grid.append(g);
                    }
                    if (!grid.children.length) return;
                    box.append(top, grid);
                    el.append(box);
                    if (el.classList.contains("current")) fitCard();
                });
            });
            loadHomophones().then(table => {
                const text = soundsLike(table[rowKey]);
                if (!text) return;
                const hm = document.createElement("p");
                hm.className = "pt hm";   // below a thin line, apart from the meanings
                hm.textContent = text;
                exEl.after(hm);
                if (el.classList.contains("current")) fitCard();
            });
            return el;
        }

        // The card's translation: a small tag for "passado de lose" / "plural de man",
        // then one meaning per line (at most 4; the rest share the last line),
        // with a pronunciation "(ɪnˈkriːs)" or a context "(grupo)" small and grey.
        const IPA_CHARS = /[ˈˌːəɪʊʃʒθðŋæɒʌɜɔɑɐɚɝ]/;
        function paintPt(el, text) {
            el.replaceChildren();
            let rest = String(text);
            const head = rest.match(/^(passado|particípio|plural) de ([^·]+?)(?: · |$)(.*)$/s);
            if (head) {
                const tag = document.createElement("span");
                tag.className = "pt-tag";
                tag.textContent = `${head[1]} de ${head[2].trim()}`;
                el.append(tag);
                rest = head[3];
            }
            let items = rest.split(" · ").map(s => s.trim()).filter(Boolean);
            if (items.length > 4) items = [...items.slice(0, 3), items.slice(3).join(" · ")];
            el.classList.toggle("two-col", items.length >= 3);
            for (const item of items) {
                const line = document.createElement("span");
                line.className = "pt-sense";
                // "aumentar (ɪnˈkriːs)" / "roda (grupo)": the bracket part goes small and grey.
                item.split(/(\([^()]*\))/).forEach(part => {
                    if (!part) return;
                    const bracket = /^\((.*)\)$/.exec(part);
                    if (!bracket) { if (part.trim()) line.append(part.trim()); return; }
                    const small = document.createElement("span");
                    const ipa = IPA_CHARS.test(bracket[1]);
                    small.className = ipa ? "pt-ipa" : "pt-ctx";
                    small.textContent = ipa ? `/${bracket[1]}/` : `(${bracket[1]})`;
                    line.append(small);
                });
                el.append(line);
            }
        }

        /** Loads block `p` and shows its lines up to word `at` (index in the block). */
        async function loadPart(p, at = 0) {
            await loadIndex();
            p = Math.min(Math.max(1, p), index.parts);
            const name = String(p).padStart(3, "0");
            status("Carregando…");
            const data = await fetch(`${base()}/${name}.json?v=${EAR_VERSION}`).then(r => r.json());
            part = p;
            words = data.words;
            clips = data.clips || null;
            first = data.first;
            const host = linesEl();
            host.replaceChildren(...words.map((_, i) => lineFor(i)));
            audio.src = `${base()}/${name}.m4a?v=${EAR_VERSION}`;
            voice.src = audio.src;
            current = -1;
            show(Math.min(Math.max(0, at), words.length - 1), true);
            const startAt = at > 0 ? Math.max(0, words[at][2] / 1000 - 0.25) : 0;
            if (startAt) {
                if (audio.readyState >= 1) audio.currentTime = startAt;
                else audio.addEventListener("loadedmetadata", () => { audio.currentTime = startAt; }, { once: true });
            }
            status("");
            mediaSession();
        }

        /** Line i becomes the current one: it and every earlier line are visible. */
        function show(i, jump = false) {
            if (i === current) return;
            // Download ahead: this word's clip and the next one's, so a tap plays at once.
            if (!withPt && clips) for (const k of [i, i + 1]) if (clips[k]) fetch(clipUrl(clips[k])).catch(() => {});
            const host = linesEl();
            const nodes = host.children;
            const back = current >= 0 && i < current;
            for (let k = 0; k < nodes.length; k++) {
                nodes[k].classList.toggle("ahead", k > i);
                nodes[k].classList.toggle("current", k === i);
                nodes[k].classList.remove("in-next", "in-prev", "show-back", "flipping");
            }
            // One word at a time: the new card slides in from the side it came from.
            if (nodes[i] && current >= 0) {
                void nodes[i].offsetWidth;
                nodes[i].classList.add(back ? "in-prev" : "in-next");
            }
            current = i;
            paintPosition();
            save();
            fitCard();
        }

        function wordAt(ms) {
            let i = Math.max(0, current);
            if (words[i] && words[i][2] > ms) i = 0;
            while (i + 1 < words.length && words[i + 1][2] <= ms + 60) i++;
            return i;
        }

        function tick() {
            cancelAnimationFrame(frame);
            if (!active || audio.paused) return;
            if (Date.now() > holdUntil) show(wordAt(audio.currentTime * 1000));
            frame = requestAnimationFrame(tick);
        }

        async function play() {
            if (!words.length) {
                const s = saved();
                await loadPart(s.part || 1, s.word || 0);
            }
            audio.playbackRate = Number(els.earView.querySelector(".ear-rate").value) || 1;
            setSession();
            try {
                await audio.play();
            } catch (error) {
                status("Não consegui tocar o áudio. Verifique a internet e toque de novo.");
            }
        }

        audio.addEventListener("play", () => {
            clearTimeout(voiceStop);
            voice.pause();
            try { source?.stop(); } catch (error) { /* already stopped */ }
            paintPlay();
            tick();
            syncBg();
        });
        audio.addEventListener("pause", () => { paintPlay(); save(); syncBg(); });
        audio.addEventListener("ended", async () => {
            if (!index || part >= index.parts) {
                paintPlay();
                status(index && index.all > index.total ? "As próximas palavras ainda estão sendo preparadas." : "Fim! Você ouviu todas as palavras.");
                return;
            }
            await loadPart(part + 1, 0).catch(() => status("Não consegui carregar a próxima parte."));
            play();
        });
        audio.addEventListener("error", () => { if (audio.src) status("Não consegui carregar o áudio. Verifique a internet."); });
        // Keeps playing with the screen locked; the lock screen shows where you are.
        audio.addEventListener("timeupdate", () => { if (document.hidden && words.length) show(wordAt(audio.currentTime * 1000)); });

        function mediaSession() {
            if (!("mediaSession" in navigator)) return;
            try {
                navigator.mediaSession.metadata = new MediaMetadata({
                    title: `Palavras ${fmt(first)}–${fmt(first + words.length - 1)}`,
                    artist: "ZWords", album: "Treino de ouvido"
                });
            } catch (error) { /* ignore */ }
        }

        // Paused + tap: the block is decoded once (Web Audio) and the word is played
        // from it whole, so iPhone never cuts its start or end. The <audio> way below is the fallback.
        let context = null;
        let source = null;
        let decoded = { url: "", promise: null };
        function say(entry) {
            const own = clipOf(entry);
            if (own) { setSession(); try { source?.stop(); } catch (error) { /* already stopped */ } playClipUrl(own); return; }
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (!AudioContextClass || !audio.src) { sayWithElement(entry); return; }
            setSession();
            context = context || new AudioContextClass();
            if (context.state !== "running") context.resume().catch(() => {});
            // Unlocks iPhone audio inside the tap; the real sound comes a moment later.
            const unlock = context.createBufferSource();
            unlock.buffer = context.createBuffer(1, 1, 22050);
            unlock.connect(context.destination);
            unlock.start(0);
            try { source?.stop(); } catch (error) { /* already stopped */ }
            const from = Math.max(0, entry[2] / 1000 - 0.3);
            const to = ((withPt && entry[5]) || entry[3]) / 1000 + 0.45;   // with its translation in "inglês + português"
            const url = audio.src;
            if (decoded.url !== url) {
                decoded = {
                    url,
                    promise: fetch(url).then(response => response.arrayBuffer())
                        .then(bytes => new Promise((resolve, reject) => context.decodeAudioData(bytes, resolve, reject)))
                };
                decoded.promise.catch(() => { decoded = { url: "", promise: null }; });
            }
            decoded.promise
                .then(buffer => {
                    if (!audio.paused || audio.src !== url) return;
                    source = context.createBufferSource();
                    source.buffer = buffer;
                    source.connect(context.destination);
                    source.start(0, from, to - from);
                })
                .catch(() => sayWithElement(entry));
        }

        /** A word of the card's family, said on tap: its place in a word block, or its own clip. */
        const famVoice = new Audio();
        famVoice.preload = "auto";
        const famParts = {};
        const famData = {};   // parts already loaded (their clips can be played from the tap)
        /** Download ahead: the clips of the family words on the card. */
        function warmFamily(items) {
            for (const [word, ref] of items) {
                if (!Array.isArray(ref)) continue;
                const [p, i] = ref, name = String(p).padStart(3, "0");
                famParts[p] = famParts[p] || fetch(`ear/${name}.json?v=${EAR_VERSION}`).then(r => r.json()).then(d => { famData[p] = d; return d; }).catch(() => null);
                famParts[p].then(d => {
                    if (!d || !d.clips) return;
                    const w = String(word).split("|")[0];
                    const ri = d.words[i]?.[0] === w ? i : d.words.findIndex(r => r[0] === w);
                    if (ri >= 0 && d.clips[ri]) fetch(clipUrl(d.clips[ri])).catch(() => {});
                });
            }
        }
        let famStop = 0;
        function famPlay(src, start, end) {
            clearTimeout(famStop);
            famVoice.pause();
            if (famVoice.src !== new URL(src, location.href).href) famVoice.src = src;
            try { famVoice.currentTime = start; } catch (error) { /* not loaded yet */ }
            const watch = () => {
                if (famVoice.paused) return;
                if (end && famVoice.currentTime >= end) { famVoice.pause(); return; }
                requestAnimationFrame(watch);
            };
            famVoice.play().then(() => {
                if (Math.abs(famVoice.currentTime - start) > 0.5) famVoice.currentTime = start;
                watch();
                if (end) famStop = setTimeout(() => famVoice.pause(), (end - start) * 1000 + 2000);
            }).catch(() => {});
        }
        async function famSay(word, ref) {
            if (!audio.paused) audio.pause();
            if (typeof ref === "string") {
                famPlay(ref.startsWith("het:") ? `data/game/het/${ref.slice(4)}.m4a?v=1` : `media/families/${encodeURIComponent(ref)}.mp3?v=${EAR_VERSION}`, 0, 0);
                return;
            }
            if (!Array.isArray(ref)) { famPlay(`media/families/${encodeURIComponent(word)}.mp3?v=${EAR_VERSION}`, 0, 0); return; }
            const [p, i] = ref, name = String(p).padStart(3, "0");
            // The word's own clip when its part is known: played straight from the tap.
            const known = famData[p];
            if (known && known.clips) {
                const ri = known.words[i]?.[0] === word ? i : known.words.findIndex(r => r[0] === word);
                if (ri >= 0 && known.clips[ri]) { famPlay(clipUrl(known.clips[ri]), 0, 0); return; }
            }
            const src = `ear/${name}.m4a?v=${EAR_VERSION}`;
            if (famVoice.src !== new URL(src, location.href).href) { famVoice.src = src; famVoice.muted = true; famVoice.play().catch(() => {}); }   // started inside the tap (iPhone)
            famParts[p] = famParts[p] || fetch(`ear/${name}.json?v=${EAR_VERSION}`).then(r => r.json()).then(d => { famData[p] = d; return d; }).catch(() => null);
            const data = await famParts[p];
            famVoice.muted = false;
            const ri = data ? (data.words[i]?.[0] === word ? i : data.words.findIndex(r => r[0] === word)) : -1;
            const row = ri >= 0 ? data.words[ri] : null;
            if (!row) { famPlay(`media/families/${encodeURIComponent(word)}.mp3?v=${EAR_VERSION}`, 0, 0); return; }
            if (data.clips && data.clips[ri]) { famPlay(clipUrl(data.clips[ri]), 0, 0); return; }
            famPlay(src, Math.max(0, row[2] / 1000 - 0.15), row[3] / 1000 + 0.35);
        }

        function sayWithElement(entry) {
            setSession();
            // A margin on both sides (the block has 2 s of silence around each word),
            // and it stops by the audio's own clock: iPhone starts the sound late.
            const start = Math.max(0, entry[2] / 1000 - 0.15);
            const end = ((withPt && entry[5]) || entry[3]) / 1000 + 0.35;
            clearTimeout(voiceStop);
            voice.pause();
            try { voice.currentTime = start; } catch (error) { /* not loaded yet */ }
            const watch = () => {
                if (voice.paused) return;
                if (voice.currentTime >= end) { voice.pause(); return; }
                requestAnimationFrame(watch);
            };
            voice.play().then(() => {
                if (Math.abs(voice.currentTime - start) > 0.5) voice.currentTime = start;
                watch();
                voiceStop = setTimeout(() => voice.pause(), (end - start) * 1000 + 2000);   // safety net
            }).catch(() => {});
        }

        /** The card always fits the screen: its text shrinks (everything is sized in em) until it does. */
        const CARD_EMS = 41.5;
        /** Top-right button: the card turns over and shows the prefixes and suffixes of the family's words. */
        function addAffixes(el, fam) {
            if (el.querySelector(".aff-btn")) return;
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "aff-btn";
            btn.setAttribute("aria-label", "Prefixos e sufixos da família");
            btn.title = "Prefixos e sufixos";
            btn.innerHTML = AFFIX_ICON;
            const back = document.createElement("div");
            back.className = "aff-back";
            const title = document.createElement("p");
            title.className = "aff-title";
            title.textContent = `Prefixos e sufixos · família ${fam.h}`;
            back.append(title);
            const pre = fam.x.filter(a => a[0].endsWith("-")), suf = fam.x.filter(a => !a[0].endsWith("-"));
            for (const [name, list] of [["Prefixos", pre], ["Sufixos", suf]]) {
                if (!list.length) continue;
                const h = document.createElement("p");
                h.className = "aff-head";
                h.textContent = name;
                back.append(h);
                for (const [aff, meaning, example] of list) {
                    const row = document.createElement("p");
                    row.className = "aff-row";
                    const b = document.createElement("b");
                    b.textContent = aff;
                    const i = document.createElement("i");
                    i.textContent = example;
                    row.append(b, `: ${meaning} (`, i, ")");
                    back.append(row);
                }
            }
            const turn = event => {
                event.stopPropagation();
                if (el.classList.contains("flipping")) return;
                el.classList.add("flipping");
                setTimeout(() => {
                    el.classList.toggle("show-back");
                    btn.setAttribute("aria-pressed", String(el.classList.contains("show-back")));
                    el.classList.remove("flipping");
                }, 160);
            };
            for (const node of [btn, back]) {
                node.addEventListener("click", turn);
                node.addEventListener("pointerdown", event => event.stopPropagation());
            }
            el.append(back);
            el.prepend(btn);
        }

        function fitCard() {
            const card = linesEl()?.children[current];
            if (!card || !active) return;
            els.captions.scrollTop = 0;
            const hint = els.earView.querySelector(".ear-hint");
            const room = els.captions.getBoundingClientRect().bottom - card.getBoundingClientRect().top - (hint ? hint.offsetHeight + 14 : 0) - 2;
            // One letter size for every card: the size at which the fullest card (about 41.5 em tall) still fits.
            let size = Math.max(9, Math.min(16, Math.floor(room / CARD_EMS * 2) / 2));
            card.style.fontSize = `${size}px`;
            // A long word leaves no room beside it: the pronunciation goes under it.
            const enRow = card.querySelector(".en"), ipaEl = enRow?.querySelector(".ipa");
            if (enRow && ipaEl) {
                enRow.classList.remove("ipa-below");
                if (ipaEl.scrollWidth > ipaEl.clientWidth + 1) enRow.classList.add("ipa-below");
            }
            while (card.offsetHeight > room && size > 7) {   // a rare card fuller than that one
                size -= 0.5;
                card.style.fontSize = `${size}px`;
            }
        }
        window.addEventListener("resize", () => { if (active) fitCard(); });

        /** Previous (-1) or next (+1) word: playing, the audio jumps there; paused, the word is said. */
        async function step(d) {
            if (!words.length || !index) return;
            const i = current + d;
            if (i >= 0 && i < words.length) {
                const wasPlaying = !audio.paused;
                show(i, true);
                if (wasPlaying) { holdUntil = Date.now() + 400; audio.currentTime = Math.max(0, words[i][2] / 1000 - 0.25); }
                else say(words[i]);
                return;
            }
            const n = first + current + d;
            if (n < 1 || n > index.total) return;
            const wasPlaying = !audio.paused;
            await goTo(n);
            if (!wasPlaying && words[current]) say(words[current]);
        }

        async function goTo(n) {
            await loadIndex();
            n = Math.min(Math.max(1, Math.round(n)), index.total);
            const wasPlaying = !audio.paused;
            audio.pause();
            await loadPart(Math.ceil(n / index.per), (n - 1) % index.per);
            if (wasPlaying) play();
        }

        els.earView.addEventListener("click", event => {
            const act = event.target.closest("[data-act]")?.dataset.act;
            if (act === "play") {
                if (audio.paused) { wakeSynth(); play(); } else audio.pause();
                return;
            }
            if (act === "prev" || act === "next") {
                step(act === "prev" ? -1 : 1).catch(() => status("Não consegui carregar essa parte."));
                return;
            }
            if (act === "ptaudio") {
                // Same word, the other set of blocks.
                const n = first + Math.max(current, 0);
                const wasPlaying = !audio.paused;
                audio.pause();
                withPt = !withPt;
                paintPtAudio();
                status(withPt ? "Inglês e, em seguida, a tradução em português." : "");
                clearTimeout(mixNote);
                mixNote = setTimeout(() => status(""), 4000);
                goTo(n).then(() => { save(); if (wasPlaying) play(); })
                    .catch(() => status("Não consegui carregar essa parte."));
                return;
            }
            if (act === "goto") {
                const n = Number(prompt(`Ir para a palavra número (1 a ${fmt(index?.total || 1)}):`, String(first + Math.max(current, 0))));
                if (n) goTo(n).catch(() => status("Não consegui carregar essa parte."));
                return;
            }
            const tr = event.target.closest(".tr-btn");
            if (tr) {
                tr.closest(".line").classList.toggle("shown");
                fitCard();
                return;
            }
            const span = event.target.closest(".w");
            if (span) {
                const lineEl = span.closest(".line");
                const entry = words[Number(lineEl.dataset.i)];
                if (entry && audio.paused) say(entry);
                if (entry) wordTap(span, lineEl, entry[0], entry[1]);
            }
        });

        els.earView.addEventListener("change", event => {
            if (event.target.matches(".ear-bg")) {
                bg = event.target.value;
                mix = bg === "mix";
                els.earView.querySelector(".ear-mix").setAttribute("aria-pressed", String(Boolean(bg)));
                save();
                setSession();
                if (mix && !audio.paused) { audio.pause(); play(); }   // the new mode takes effect on play
                stopSynth();
                if (/^(alpha|beta|gamma)[12]$/.test(bg)) { wakeSynth(); startSynth(bg.slice(0, -1), bg.slice(-1)); }
                const note = BG_NOTE[bg] || (bg ? BG_NOTE.binaural : "");
                status(note);
                clearTimeout(mixNote);
                if (note) mixNote = setTimeout(() => status(""), 5000);
                return;
            }
            if (event.target.matches(".ear-rate")) {
                audio.playbackRate = Number(event.target.value) || 1;
                save();
            }
        });

        // Swipe like Instagram: up → next word, down → previous word.
        let swipe = null;
        // Anywhere on the screen, not only on the card.
        document.addEventListener("touchstart", event => {
            if (!active || event.touches.length !== 1 || event.target.closest("select, input, textarea")) { swipe = null; return; }
            swipe = { x: event.touches[0].clientX, y: event.touches[0].clientY };
        }, { passive: true });
        document.addEventListener("touchend", event => {
            if (!swipe || !active) return;
            const t = event.changedTouches[0];
            const dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
            swipe = null;
            if (Math.abs(dy) < 50 || Math.abs(dy) < Math.abs(dx) * 1.5) return;
            step(dy > 0 ? -1 : 1).catch(() => status("Não consegui carregar essa parte."));
        }, { passive: true });
        document.addEventListener("keydown", event => {
            if (!active || event.target.closest("input, select, textarea")) return;
            if (event.key === "ArrowLeft" || event.key === "ArrowUp") { event.preventDefault(); step(-1).catch(() => {}); }
            if (event.key === "ArrowRight" || event.key === "ArrowDown") { event.preventDefault(); step(1).catch(() => {}); }
        });

        els.captions.addEventListener("touchmove", () => { if (active) lastManualScroll = Date.now(); }, { passive: true });
        els.captions.addEventListener("wheel", () => { if (active) lastManualScroll = Date.now(); }, { passive: true });

        async function open() {
            active = true;
            build();
            els.earView.hidden = false;
            els.app.classList.add("ear-tab");
            document.documentElement.classList.add("ear-swipe");
            if (listening) stopListening();
            if (!words.length) {
                const s = saved();
                await loadPart(s.part || 1, s.word || 0).catch(() => status("Não consegui carregar as palavras. Verifique a internet."));
            } else {
                fitCard();
                tick();
            }
        }

        function close() {
            active = false;
            audio.pause();
            cancelAnimationFrame(frame);
            els.earView.hidden = true;
            els.app.classList.remove("ear-tab");
            document.documentElement.classList.remove("ear-swipe");
            Bubble.hide();
        }

        return {
            open, close, goTo,
            get active() { return active; },
            debug: () => ({ part, first, current, time: audio.currentTime, paused: audio.paused })
        };
    })();


    // ============================================================
    // RADIO (live English radio, captioned ON THE DEVICE: no server, no credits)
    // ============================================================

    /** MPEG-TS → raw ADTS AAC (the audio stream of the first audio PID). */
    function tsToAdts(bytes) {
        const out = [];
        let pmtPid = -1;
        let audioPid = -1;
        let pes = null;
        const flush = () => {
            if (!pes || !pes.length) return;
            const total = pes.reduce((n, c) => n + c.length, 0);
            const buf = new Uint8Array(total);
            let o = 0;
            pes.forEach(c => { buf.set(c, o); o += c.length; });
            if (buf[0] === 0 && buf[1] === 0 && buf[2] === 1) {
                const headerLen = 9 + buf[8];
                out.push(buf.subarray(headerLen));
            }
            pes = null;
        };
        for (let i = 0; i + 188 <= bytes.length; i += 188) {
            if (bytes[i] !== 0x47) { while (i < bytes.length && bytes[i] !== 0x47) i++; i -= 188; continue; }
            const start = (bytes[i + 1] & 0x40) !== 0;
            const pid = ((bytes[i + 1] & 0x1f) << 8) | bytes[i + 2];
            const afc = (bytes[i + 3] >> 4) & 3;
            let p = i + 4;
            if (afc === 2 || afc === 3) p += 1 + bytes[p];
            if (afc === 2 || p >= i + 188) continue;
            const payload = bytes.subarray(p, i + 188);
            if (pid === 0 && start) {                       // PAT
                const s = payload.subarray(1 + payload[0]);
                pmtPid = ((s[10] & 0x1f) << 8) | s[11];
            } else if (pid === pmtPid && start) {           // PMT: first AAC (0x0f) stream
                const s = payload.subarray(1 + payload[0]);
                const sectionEnd = 3 + (((s[1] & 0x0f) << 8) | s[2]) - 4;
                let q = 12 + (((s[10] & 0x0f) << 8) | s[11]);
                while (q + 5 <= sectionEnd) {
                    const type = s[q];
                    const epid = ((s[q + 1] & 0x1f) << 8) | s[q + 2];
                    if (type === 0x0f && audioPid < 0) audioPid = epid;
                    q += 5 + (((s[q + 3] & 0x0f) << 8) | s[q + 4]);
                }
            } else if (pid === audioPid) {
                if (start) { flush(); pes = []; }
                if (pes) pes.push(payload);
            }
        }
        flush();
        const total = out.reduce((n, c) => n + c.length, 0);
        const adts = new Uint8Array(total);
        let o = 0;
        out.forEach(c => { adts.set(c, o); o += c.length; });
        return adts;
    }

    const Radio = (() => {
        const STATIONS = {
            bbc: {
                name: "BBC World Service",
                sources: [
                    "https://as-hls-ww-live.akamaized.net/pool_87948813/live/ww/bbc_world_service/bbc_world_service.isml/bbc_world_service-audio%3d96000.norewind.m3u8",
                    "https://as-hls-ww-live.akamaized.net/pool_904/live/ww/bbc_world_service/bbc_world_service.isml/bbc_world_service-audio%3d96000.norewind.m3u8"
                ]
            },
            abc: {
                name: "ABC Radio National",
                sources: [
                    "https://streaming.abc-cdn.net.au/audio/hls/rnnsw.m3u8",
                    "https://mediaserviceslive.akamaized.net/hls/live/2038318/rnnsw/index.m3u8"
                ]
            }
        };
        const RATE = 16000;

        let active = false;          // the Radio tab is open
        let station = null;          // key of the station playing
        let run = 0;                 // increases on every start/stop: stale async work stops
        let mediaUrl = null;
        let pollTimer = null;
        let syncTimer = null;
        let worker = null;
        let workerReady = null;
        let jobSeq = 0;
        const jobs = new Map();
        const seen = new Set();
        const queue = [];
        let working = false;
        let current = null;
        let lastManualScroll = 0;

        ["touchmove", "wheel"].forEach(type => els.captions.addEventListener(type, () => {
            lastManualScroll = Date.now();
        }, { passive: true }));

        function status(message) {
            els.radioStatus.textContent = message || "";
            els.radioStatus.hidden = !message;
        }

        function paintStations() {
            els.radioPanel.querySelectorAll("[data-station]").forEach(button => {
                const on = button.dataset.station === station;
                button.setAttribute("aria-pressed", String(on));
                button.querySelector(".station-state").textContent = on ? "● ao vivo · tocar para parar" : "Ouvir ao vivo";
            });
        }

        // ---------- recognizer (Web Worker, on the device) ----------

        let workerAnswered = false;          // the recognizer already transcribed once (warm)

        /** Throws away the recognizer (stuck or closed by the phone); the next call starts a new one. */
        function resetRecognizer(reason) {
            try { worker?.terminate(); } catch (error) { /* ignore */ }
            worker = null;
            workerReady = null;
            workerAnswered = false;
            jobs.forEach(job => job.reject(new Error(reason)));
            jobs.clear();
        }

        function recognizer() {
            if (!worker) {
                worker = new Worker("asr-worker.js?v=23", { type: "module" });
                loadingSince = performance.now();
                const mine = worker;
                worker.onmessage = event => {
                    const data = event.data || {};
                    if (data.type === "progress" && active && !captioned && data.total > 1048576) {
                        const mb = n => (n / 1048576).toFixed(0);
                        status(`Baixando o reconhecedor de voz para o seu celular: ${mb(data.loaded)} de ${mb(data.total)} MB (só na primeira vez)…`);
                    } else if (data.type === "text" || data.type === "error") {
                        const job = jobs.get(data.id);
                        jobs.delete(data.id);
                        if (job) data.type === "text" ? job.resolve(data.text) : job.reject(new Error(data.message));
                    }
                };
                // The phone may close the recognizer (memory): fail fast, it is restarted.
                worker.onerror = event => { if (worker === mine) resetRecognizer("recognizer closed: " + (event.message || "error")); };
                workerReady = Promise.race([
                    new Promise((resolve, reject) => {
                        const onReady = event => {
                            if (event.data?.type === "ready") { mine.removeEventListener("message", onReady); resolve(); }
                            if (event.data?.type === "error" && event.data.id === undefined) { mine.removeEventListener("message", onReady); reject(new Error(event.data.message)); }
                        };
                        mine.addEventListener("message", onReady);
                        mine.addEventListener("error", event => reject(new Error(event.message || "worker")));
                    }),
                    sleep(90000).then(() => { throw new Error("recognizer load timeout"); })
                ]);
                workerReady.catch(() => { if (worker === mine) resetRecognizer("recognizer failed to load"); });
                worker.postMessage({ type: "load" });
            }
            return workerReady;
        }

        /** One piece of audio → text. Never waits forever: a stuck recognizer is restarted. */
        function transcribe(pcm) {
            const id = ++jobSeq;
            const seconds = pcm.length / RATE;
            const limit = window.__zwordsRadioLimitMs                                // tests only
                || (workerAnswered ? 15 : 45) * 1000 + seconds * 2000;               // the first one also warms up
            const mine = worker;
            const hang = window.__zwordsRadioHang > 0 && window.__zwordsRadioHang--;     // tests only: a stuck recognizer
            // The timeout is cleared as soon as the answer comes (a forgotten timer
            // used to restart a healthy recognizer every ~30 s: endless reloading, a hot phone).
            return new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    jobs.delete(id);
                    if (worker === mine) resetRecognizer("recognizer timeout");
                    reject(new Error("recognizer timeout"));
                }, limit);
                jobs.set(id, {
                    resolve: text => { clearTimeout(timer); workerAnswered = true; resolve(text); },
                    reject: error => { clearTimeout(timer); reject(error); }
                });
                if (!hang) mine.postMessage({ type: "transcribe", id, pcm, seconds }, [pcm.buffer]);
            });
        }

        // ---------- HLS playlists (both stations allow other sites to read them) ----------

        async function getText(url) {
            const response = await fetchWithTimeout(url, 10000);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return { text: (await response.text()).replace(/\r/g, ""), url: response.url || url };
        }

        /** The media playlist (AAC-LC variant when there is a choice). */
        async function resolveMedia(source) {
            const { text, url } = await getText(source);
            if (!text.includes("#EXT-X-STREAM-INF")) return url;
            const lines = text.split("\n");
            let first = null;
            let lc = null;
            lines.forEach((line, i) => {
                if (!line.startsWith("#EXT-X-STREAM-INF")) return;
                const uri = lines.slice(i + 1).find(l => l && !l.startsWith("#"));
                if (!uri) return;
                const href = new URL(uri, url).href;
                first = first || href;
                if (!lc && /mp4a\.40\.2"/.test(line)) lc = href;
            });
            return lc || first;
        }

        function parseMedia(text, base) {
            const segments = [];
            let seq = 0;
            let pdt = null;
            let duration = 0;
            let target = 6;
            text.split("\n").forEach(line => {
                if (line.startsWith("#EXT-X-MEDIA-SEQUENCE:")) seq = Number(line.split(":")[1]);
                else if (line.startsWith("#EXT-X-TARGETDURATION:")) target = Number(line.split(":")[1]) || 6;
                else if (line.startsWith("#EXT-X-PROGRAM-DATE-TIME:")) pdt = Date.parse(line.slice(25));
                else if (line.startsWith("#EXTINF:")) duration = parseFloat(line.slice(8));
                else if (line && !line.startsWith("#")) {
                    segments.push({ seq, url: new URL(line, base).href, duration, pdt });
                    if (pdt !== null) pdt += duration * 1000;
                    seq++;
                }
            });
            return { segments, target, edge: pdt };
        }

        // ---------- playback: the app plays the very audio it transcribes ----------
        // Each piece of audio is played only once its captions are ready, so
        // the caption on screen is always the one being heard (like YouTube).
        let ctx = null;              // AudioContext (created inside the tap, as iPhone requires)
        let native = false;          // the browser's own player plays the station (Safari)
        let audio = null;            // that player
        let liveEdge = null;         // broadcast time (ms) at the end of the playlist
        let loudness = 1;            // gain of the previous piece (the radio is played louder)
        const pending = [];          // decoded pieces not played yet: { t0, dur, buffer }
        const timeline = [];         // pieces scheduled/played: { ctxStart, t0, dur }
        const sources = [];
        let nextAt = 0;              // where the next piece starts on the AudioContext clock
        let started = false;
        let transcribedUntil = -Infinity;   // stream seconds already captioned
        let streamZero = null;       // broadcast time (ms) of stream second 0
        let streamCursor = 0;        // when the broadcast gives no time stamps
        let prevTail = null;         // last AAC frames of the previous piece (gapless decoding)
        let prevEnd = null;          // last 20 ms of the previous piece, as decoded (to find the exact join)
        let prevLast = null;         // its very last sample, as decoded
        let playedLast = null;       // last sample of the previous piece, as played (after the gain)
        let asr = null;              // audio waiting to be transcribed: { pcm (16 kHz), t0 }
        let captioned = false;       // the first caption line already arrived
        let captioning = false;      // the caption loop is running
        let loadingSince = performance.now();

        function adtsFrames(adts) {
            const frames = [];
            let i = 0;
            while (i + 7 <= adts.length) {
                if (adts[i] !== 0xff || (adts[i + 1] & 0xf0) !== 0xf0) { i++; continue; }
                const len = ((adts[i + 3] & 0x03) << 11) | (adts[i + 4] << 3) | ((adts[i + 5] & 0xe0) >> 5);
                if (len < 7 || i + len > adts.length) break;
                frames.push(adts.subarray(i, i + len));
                i += len;
            }
            return frames;
        }

        function concat(parts) {
            const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
            let o = 0;
            parts.forEach(p => { out.set(p, o); o += p.length; });
            return out;
        }

        /**
         * Decodes one piece with the last frames of the previous one in front
         * (then drops them): the decoder's start-up silence falls there, so
         * the pieces join without gaps or clicks.
         */
        async function decodePiece(adts) {
            const frames = adtsFrames(adts);
            const prefix = prevTail || [];
            prevTail = frames.slice(-2);
            const input = concat([...prefix, ...frames]);
            let decoded;
            if (window.__zwordsRadioDecode) {                          // tests only
                const pcm = await window.__zwordsRadioDecode(input);
                decoded = ctx.createBuffer(1, pcm.length, RATE);
                decoded.copyToChannel(pcm, 0);
            } else {
                // Light decoding, exactly as in the versions that worked on
                // iPhone: 16 kHz mono (≈1/6 of the memory of 48 kHz stereo,
                // which made iOS close parts of the page). The same light copy
                // is played (clear speech) and transcribed. Never wait forever.
                const offline = new OfflineAudioContext(1, RATE * 30, RATE);
                const bytes = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
                decoded = await Promise.race([
                    new Promise((resolve, reject) => {
                        const done = offline.decodeAudioData(bytes, resolve, reject);   // callback form: older Safari
                        if (done?.then) done.then(resolve, reject);
                    }),
                    sleep(10000).then(() => { throw new Error("decode timeout"); })
                ]);
            }
            let drop = Math.round(decoded.length * prefix.length / Math.max(1, prefix.length + frames.length));
            const data = decoded.getChannelData(0);
            // Each decoder (Safari's differs) adds its own start-up delay, so the estimate above
            // can be off by tens of milliseconds: a jump in the sound, heard as a click. Find the
            // exact join by matching the end of the previous piece inside the new one.
            if (prevEnd && prevEnd.length && prefix.length) {
                const m = prevEnd.length;
                const span = Math.round(decoded.sampleRate * 0.12);
                let best = drop;
                let bestErr = Infinity;
                let energy = 0;
                for (let k = 0; k < m; k++) energy += prevEnd[k] * prevEnd[k];
                for (let p = Math.max(m, drop - span); p <= Math.min(data.length, drop + span); p++) {
                    let err = 0;
                    for (let k = 0; k < m && err < bestErr; k++) { const d = data[p - m + k] - prevEnd[k]; err += d * d; }
                    if (err < bestErr) { bestErr = err; best = p; }
                }
                if (bestErr < energy * 0.25 + 1e-6) drop = best;        // a real match (else keep the estimate)
            }
            const out = ctx.createBuffer(decoded.numberOfChannels, Math.max(1, decoded.length - drop), decoded.sampleRate);
            for (let c = 0; c < decoded.numberOfChannels; c++) out.copyToChannel(decoded.getChannelData(c).subarray(drop), c);
            const first = out.getChannelData(0);
            // Whatever is left of a step at the join is smoothed over 4 ms.
            if (prevLast !== null) {
                const step = prevLast - first[0];
                const n = Math.min(first.length, Math.round(out.sampleRate * 0.004));
                for (let i = 0; i < n; i++) first[i] += step * (1 - i / n);
            }
            prevEnd = first.slice(Math.max(0, first.length - Math.round(out.sampleRate * 0.02)));
            prevLast = first[first.length - 1];
            return out;
        }

        /** Mono 16 kHz copy for the recognizer. */
        function to16k(buffer) {
            const n = buffer.numberOfChannels;
            let mono = buffer.getChannelData(0);
            if (n > 1) {
                const mix = new Float32Array(mono.length);
                for (let c = 0; c < n; c++) {
                    const data = buffer.getChannelData(c);
                    for (let i = 0; i < mix.length; i++) mix[i] += data[i] / n;
                }
                mono = mix;
            }
            if (buffer.sampleRate === RATE) return mono.slice();
            const ratio = buffer.sampleRate / RATE;
            const out = new Float32Array(Math.floor(mono.length / ratio));
            const span = Math.max(1, Math.round(ratio));
            for (let i = 0; i < out.length; i++) {
                const x = Math.floor(i * ratio);
                let sum = 0;
                for (let k = 0; k < span; k++) sum += mono[x + k] || 0;
                out[i] = sum / span;                                      // average = gentle low-pass
            }
            return out;
        }

        function schedule() {
            if (!ctx || native) return;
            const now = ctx.currentTime;
            // The sound starts at once and never waits for captions: they join it when ready.
            if (!started) {
                if (!pending.length) return;
                started = true;
                if (!captioned) status("A legenda aparece em instantes…");
            }
            while (pending.length) {
                const piece = pending[0];
                if (nextAt < now + 0.05) nextAt = now + 0.12;                  // (re)start after a wait
                const source = ctx.createBufferSource();
                source.buffer = piece.buffer;
                source.connect(ctx.destination);
                source.start(nextAt);
                sources.push(source);
                source.onended = () => { const i = sources.indexOf(source); if (i >= 0) sources.splice(i, 1); };
                timeline.push({ ctxStart: nextAt, t0: piece.t0, dur: piece.dur });
                nextAt += piece.dur;
                pending.shift();
                if (nextAt - now > 4) break;                                   // a few seconds ahead is enough
            }
            while (timeline.length > 2 && timeline[1].ctxStart + timeline[1].dur < now) timeline.shift();
        }

        /** Broadcast second being heard right now (exact: the app plays it itself). */
        function streamNow() {
            if (native) {
                if (!audio || !started || streamZero === null) return null;
                const date = audio.getStartDate ? audio.getStartDate().getTime() : NaN;
                if (Number.isFinite(date)) return (date + audio.currentTime * 1000 - streamZero) / 1000;
                // No broadcast date from the player: estimate from the live edge.
                if (liveEdge === null || !audio.seekable.length) return null;
                return (liveEdge - streamZero) / 1000 - (audio.seekable.end(0) - audio.currentTime);
            }
            if (!ctx) return null;
            const now = ctx.currentTime;
            for (let i = timeline.length - 1; i >= 0; i--) {
                const entry = timeline[i];
                if (now >= entry.ctxStart) return entry.t0 + Math.min(now - entry.ctxStart, entry.dur);
            }
            return null;
        }

        // ---------- captions: download the pieces, cut at pauses, transcribe ----------

        async function poll(myRun) {
            if (myRun !== run) return;
            let next = 3000;
            try {
                const { text } = await getText(mediaUrl);
                const { segments, target, edge } = parseMedia(text, mediaUrl);
                if (edge !== null) liveEdge = edge;
                next = Math.max(2000, target * 500);
                const fresh = segments.filter(seg => !seen.has(seg.seq));       // the whole window first: ~30–60 s behind live
                fresh.forEach(seg => seen.add(seg.seq));
                queue.push(...fresh);
                work(myRun);
            } catch (error) {
                if (myRun === run) status("A rádio não respondeu. Tentando de novo…");
            }
            if (myRun === run) pollTimer = setTimeout(() => poll(myRun), next);
        }

        /** Index of the quietest 0.3 s between `from` and `to` seconds: a pause between words. */
        function cutPoint(pcm, from = 2.5, to = 8) {
            const win = Math.round(RATE * 0.3);
            const start = Math.round(RATE * from);
            const end = Math.min(pcm.length - win, Math.round(RATE * to));
            let best = end;
            let bestEnergy = Infinity;
            for (let i = start; i <= end; i += Math.round(RATE * 0.05)) {
                let e = 0;
                for (let k = i; k < i + win; k += 4) e += pcm[k] * pcm[k];
                if (e < bestEnergy) { bestEnergy = e; best = i + Math.round(win / 2); }
            }
            return best;
        }

        /** Captions run beside the sound (never in its way): lines of 2.5–8 s, each cut at a pause. */
        async function captions(myRun) {
            if (captioning) return;
            captioning = true;
            try {
                while (asr && myRun === run) {
                    // Too slow for this stretch (recognizer warming up)? Skip what was already
                    // heard, so the captions catch up with the sound instead of trailing it.
                    const heard = streamNow();
                    if (heard !== null && heard - asr.t0 > 1) {
                        const drop = Math.min(asr.pcm.length, Math.round((heard - asr.t0) * RATE));
                        asr = { pcm: asr.pcm.slice(drop), t0: asr.t0 + drop / RATE };
                        transcribedUntil = Math.max(transcribedUntil, asr.t0);
                    }
                    if (asr.pcm.length < RATE * 8) break;
                    const cut = cutPoint(asr.pcm);
                    const piece = asr.pcm.slice(0, cut);
                    const start = asr.t0;
                    asr = { pcm: asr.pcm.slice(cut), t0: asr.t0 + cut / RATE };
                    let text = "";
                    for (let attempt = 1; attempt <= 2; attempt++) {
                        try {
                            if ((!worker || !workerAnswered) && !captioned) {
                                status(`Preparando a legenda (${Math.round((performance.now() - loadingSince) / 1000)} s)… o som já está tocando.`);
                            }
                            await recognizer();
                            text = await transcribe(piece.slice());
                            break;
                        } catch (error) {
                            console.warn("radio recognizer", error);
                            if (myRun !== run) return;
                            if (attempt === 2 && !captioned) status("O reconhecedor de voz falhou neste trecho; tentando o próximo…");
                        }
                    }
                    if (myRun !== run) return;
                    if (text) {
                        addLine(text, start, start + cut / RATE);
                        if (!captioned) { captioned = true; status(""); }
                    }
                    transcribedUntil = Math.max(transcribedUntil, start + cut / RATE);
                }
            } catch (error) {
                console.error("radio captions", error);
            } finally {
                if (myRun === run) captioning = false;
            }
        }

        /** Louder without distortion: the stations are quiet (peaks ~0.4), so each piece is
         *  multiplied by up to 2.2×, never past its own peak (no clipping, no compressor:
         *  a compressor's fast gain changes were heard as crackles). Rises are gradual. */
        function louder(buffer) {
            const data = buffer.getChannelData(0);
            let peak = 0;
            for (let i = 0; i < data.length; i++) { const v = Math.abs(data[i]); if (v > peak) peak = v; }
            const target = Math.min(2.2, 0.95 / Math.max(peak, 1e-4), loudness * 1.25);
            // The gain glides from the previous piece's (a sudden change of gain is itself a click):
            // slowly when rising, in 30 ms when lowering.
            const from = loudness;
            const ramp = Math.min(data.length, Math.round(buffer.sampleRate * (target > from ? 0.5 : 0.03)));
            for (let i = 0; i < data.length; i++) {
                const v = data[i] * (i < ramp ? from + (target - from) * (i / ramp) : target);
                data[i] = v > 0.99 ? 0.99 : v < -0.99 ? -0.99 : v;
            }
            if (playedLast !== null) {                                   // no step at the join
                const step = playedLast - data[0];
                const n = Math.min(data.length, Math.round(buffer.sampleRate * 0.004));
                for (let i = 0; i < n; i++) data[i] += step * (1 - i / n);
            }
            playedLast = data[data.length - 1];
            loudness = target;
        }

        async function work(myRun) {
            if (working) return;
            working = true;
            try {
                while (queue.length && myRun === run) {
                    const seg = queue.shift();
                    const response = await fetchWithTimeout(seg.url, 15000);
                    if (!response.ok) continue;
                    const buffer = await decodePiece(tsToAdts(new Uint8Array(await response.arrayBuffer())));
                    if (myRun !== run) return;
                    if (streamZero === null && seg.pdt !== null) streamZero = seg.pdt;
                    const t0 = seg.pdt !== null && streamZero !== null ? (seg.pdt - streamZero) / 1000 : streamCursor;
                    streamCursor = t0 + buffer.duration;
                    if (!native) pending.push({ t0, dur: buffer.duration, buffer });
                    // Memory budget: never more than ~90 s of audio waiting to be played.
                    while (pending.length > 1 && pending.reduce((n, piece) => n + piece.dur, 0) > 90) pending.shift();

                    const pcm = to16k(buffer);
                    if (!native) louder(buffer);
                    if (!asr || Math.abs(asr.t0 + asr.pcm.length / RATE - t0) > 1) {
                        asr = { pcm, t0 };                                      // (re)start after a gap
                        transcribedUntil = Math.max(transcribedUntil, t0);
                    } else {
                        const joined = new Float32Array(asr.pcm.length + pcm.length);
                        joined.set(asr.pcm);
                        joined.set(pcm, asr.pcm.length);
                        asr.pcm = joined;
                    }
                    schedule();
                    captions(myRun);
                }
            } catch (error) {
                console.error("radio", error);
                if (myRun === run) {
                    const what = String(error?.message || error) + " " + String(error?.name || "");
                    status(/decode|EncodingError|Unable/i.test(what)
                        ? `Não consegui ler o áudio desta rádio neste aparelho (${what.trim()}).`
                        : `O reconhecedor de voz não conseguiu rodar neste aparelho (${what.trim()}).`);
                }
            } finally {
                working = false;
            }
        }

        function addLine(text, start, end) {
            els.empty.hidden = true;
            const line = { id: ++lineSeq, text, translation: Translate.cached(text), el: null, start, end };
            line.el = lineElement(text, "cue radio-line");
            line.el.dataset.id = line.id;
            line.el.classList.add("ahead");
            els.lines.insertBefore(line.el, ensureInterimElement());
            lines.push(line);
            // Memory budget (like games unload what is behind): the radio keeps
            // the last 150 lines on screen.
            while (lines.length > 150) lines.shift().el.remove();
        }

        /** Captions appear when their words are heard, the current one highlighted. */
        function sync() {
            if (!active) return;
            schedule();
            if (!captioned && els.radioStatus.textContent.startsWith("Preparando a legenda (")) {
                status(`Preparando a legenda (${Math.round((performance.now() - loadingSince) / 1000)} s)… o som já está tocando.`);
            }
            const now = streamNow();
            let latest = null;
            lines.forEach(line => {
                const heard = now !== null && line.start <= now + 0.1;
                line.el.classList.toggle("ahead", !heard);
                if (heard) latest = line;
            });
            if (latest && latest !== current) {
                current = latest;
                markCurrent();
                if (Date.now() - lastManualScroll > 5000) latest.el.scrollIntoView({ block: "center", behavior: "smooth" });
            }
        }

        // ---------- start / stop ----------

        async function start(key) {
            stop();
            const myRun = ++run;
            // Inside the tap: iPhone only lets sound start from a touch.
            // "playback" (media volume, loudspeaker) before any sound is made.
            try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (error) { /* ignore */ }
            if (!ctx) {
                ctx = new (window.AudioContext || window.webkitAudioContext)();
            }
            // iPhone/iPad/Mac Safari play the station themselves (their own player: normal volume,
            // no crackles, little battery); the captions follow its exact broadcast time.
            // Elsewhere (Android, Windows) the app plays the decoded pieces itself.
            native = Boolean(window.__zwordsRadioNative)
                || (!window.__zwordsRadioWebAudio
                    && typeof HTMLMediaElement.prototype.getStartDate === "function"         // WebKit: exact broadcast time
                    && document.createElement("audio").canPlayType("application/vnd.apple.mpegurl") !== "");
            if (native) {
                const sources = STATIONS[key].sources;
                let index = 0;
                audio = new Audio();
                audio.preload = "auto";
                audio.addEventListener("error", () => {
                    if (myRun !== run || ++index >= sources.length) return;
                    audio.src = sources[index];
                    audio.play().catch(() => { /* ignore */ });
                });
                audio.addEventListener("loadedmetadata", () => {
                    // About half a minute behind live: time for the captions to be ready first.
                    try {
                        if (myRun === run && audio.seekable.length) {
                            const from = audio.seekable.start(0);
                            const to = audio.seekable.end(0);
                            if (to - from > 20) audio.currentTime = Math.max(from + 4, to - 40);
                        }
                    } catch (error) { /* plays from where it is */ }
                }, { once: true });
                audio.addEventListener("playing", () => {
                    if (myRun !== run || started) return;
                    started = true;
                    if (!captioned) status(`Preparando a legenda (${Math.round((performance.now() - loadingSince) / 1000)} s)… o som já está tocando.`);
                });
                audio.src = sources[0];
                audio.play().catch(() => { /* ignore */ });
            } else {
                ctx.resume();
            }
            station = key;
            paintStations();
            resetCaptions();
            status(`Conectando à ${STATIONS[key].name}…`);
            mediaUrl = null;
            for (const candidate of STATIONS[key].sources) {
                try {
                    mediaUrl = await resolveMedia(candidate);
                    break;
                } catch (error) { /* next address */ }
            }
            if (myRun !== run) return;
            if (!mediaUrl) {
                status("Não consegui conectar a essa rádio agora. Tente de novo em alguns minutos.");
                station = null;
                paintStations();
                return;
            }
            status("O som começa em instantes…");
            recognizer().catch(() => {
                if (myRun === run) status("O reconhecedor de voz não conseguiu rodar neste aparelho.");
            });
            syncTimer = setInterval(sync, 200);
            poll(myRun);
        }

        function stop() {
            run++;
            clearTimeout(pollTimer);
            clearInterval(syncTimer);
            pollTimer = null;
            syncTimer = null;
            queue.length = 0;
            seen.clear();
            sources.splice(0).forEach(source => { try { source.stop(); } catch (error) { /* ignore */ } });
            if (audio) {
                try { audio.pause(); audio.removeAttribute("src"); audio.load(); } catch (error) { /* ignore */ }
                audio = null;
            }
            native = false;
            liveEdge = null;
            pending.length = 0;
            timeline.length = 0;
            nextAt = 0;
            started = false;
            loudness = 1;
            captioned = false;
            captioning = false;
            transcribedUntil = -Infinity;
            streamZero = null;
            streamCursor = 0;
            prevTail = null;
            prevEnd = null;
            prevLast = null;
            playedLast = null;
            asr = null;
            current = null;
            station = null;
            paintStations();
        }

        els.radioPanel.addEventListener("click", event => {
            const button = event.target.closest("[data-station]");
            if (!button) return;
            if (station === button.dataset.station) {
                stop();
                status("");
            } else {
                start(button.dataset.station);
            }
        });

        function open() {
            active = true;
            els.radioPanel.hidden = false;
            els.app.classList.add("radio-tab");
            if (listening) stopListening();
            if (!station) resetCaptions();
            paintStations();
            // Start the recognizer as soon as the tab opens: by the tap it is (nearly) ready.
            recognizer().catch(() => { /* retried when a station plays */ });
        }

        function close() {
            active = false;
            Bubble.hide();
            stop();
            status("");
            els.radioPanel.hidden = true;
            els.app.classList.remove("radio-tab");
        }

        return {
            open, close,
            get active() { return active; },
            currentLine: () => (active ? current : null),
            parseMedia,
            // The on-device recognizer, shared with Ouvir (computer sound).
            asr: { load: () => recognizer(), transcribe: pcm => recognizer().then(() => transcribe(pcm)) },
            debug: () => ({ now: streamNow(), started, transcribedUntil, pending: pending.length,
                current: current && { start: current.start, end: current.end } })
        };
    })();

    function closeVideoTab() {
        if (els.videoPanel.hidden) return;
        els.videoPanel.hidden = true;
        els.app.classList.remove("video-tab");
        Bubble.hide();
        Video.close();
    }

    const listenButton = document.getElementById("openListen");

    /** Header tabs: Ouvir (microphone), Vídeo, Livros. */
    function syncTabs() {
        const current = Ear.active ? "ear" : Books.active ? "books" : (!els.videoPanel.hidden ? "video" : (Radio.active ? "radio" : "listen"));
        if (!EMBED) try { localStorage.setItem("zwl_tab", current); } catch (error) { /* ignore */ }
        if (EMBED) { showGuide("embed"); return; }
        if (current !== "books" && current !== "ear") showGuide(current);
        [[listenButton, "listen"], [els.videoButton, "video"], [els.radioButton, "radio"], [els.booksButton, "books"], [els.earButton, "ear"]].forEach(([button, name]) => {
            button.setAttribute("aria-selected", String(name === current));
        });
    }

    listenButton.addEventListener("click", () => {
        if (Ear.active) Ear.close();
        if (Radio.active) Radio.close();
        if (Books.active) {
            Books.close();
            history.replaceState(null, "", location.pathname);
        }
        closeVideoTab();
        syncTabs();
    });

    els.booksButton.addEventListener("click", () => {
        if (!Books.active) {
            if (Ear.active) Ear.close();
            if (Radio.active) Radio.close();
            closeVideoTab();
            Books.open();
        }
        syncTabs();
    });

    els.videoButton.addEventListener("click", () => {
        if (els.videoPanel.hidden) {
            if (Ear.active) Ear.close();
            if (Radio.active) Radio.close();
            if (Books.active) Books.close();
            els.videoPanel.hidden = false;
            // The video brings its own captions: no microphone on this tab.
            els.app.classList.add("video-tab");
            if (listening) stopListening();
            try { els.videoUrl.value = els.videoUrl.value || localStorage.getItem("zwl_last_video") || ""; } catch (error) { /* ignore */ }
            if (!els.videoUrl.value) els.videoUrl.focus();
        }
        syncTabs();
    });

    els.radioButton.addEventListener("click", () => {
        if (!Radio.active) {
            if (Ear.active) Ear.close();
            if (Books.active) {
                Books.close();
                history.replaceState(null, "", location.pathname);
            }
            closeVideoTab();
            Radio.open();
        }
        syncTabs();
    });

    els.earButton.addEventListener("click", () => {
        if (!Ear.active) {
            if (Radio.active) Radio.close();
            if (Books.active) {
                Books.close();
                history.replaceState(null, "", location.pathname);
            }
            closeVideoTab();
            Ear.open();
        }
        syncTabs();
    });

    els.videoForm.addEventListener("submit", event => {
        event.preventDefault();
        els.videoUrl.blur();
        Video.open(els.videoUrl.value);
    });


    // ============================================================
    // START
    // ============================================================

    setMode(mode);
    checkSupport();
    ZWordsLink.refresh();
    // Inside the ZWords browser extension (side panel next to Netflix, Prime Video…):
    // the subtitles of the film arrive as messages and become tappable lines.
    if (EMBED) {
        els.app.classList.add("embed");
        let lastCaption = "";
        window.addEventListener("message", event => {
            if (event.source !== window.parent || !/^(chrome|moz)-extension:\/\//.test(event.origin)) return;
            const data = event.data || {};
            if (data.type !== "zwords-caption") return;
            const text = String(data.text || "").replace(/\s+/g, " ").trim().slice(0, 600);
            if (!text || text === lastCaption) return;
            lastCaption = text;
            addFinal(text);
        });
        window.parent.postMessage({ type: "zwords-ready" }, "*");
    }
    // Back where you were: the same tab and, on Vídeo, the same video at the same point.
    let lastTab = "listen";
    try { lastTab = localStorage.getItem("zwl_tab") || "listen"; } catch (error) { /* ignore */ }
    if (EMBED) {
        lastTab = "listen";
    } else if (location.hash === "#books" || lastTab === "books") {
        Books.open();
    } else if (lastTab === "video") {
        els.videoButton.click();
        if (els.videoUrl.value) Video.open(els.videoUrl.value);
    } else if (lastTab === "radio") {
        els.radioButton.click();
    } else if (lastTab === "ear") {
        els.earButton.click();
    }
    syncTabs();
    // Saved words used to keep the meaning found for each sentence; it is now shown live.
    async function dropSavedMeanings() {
        if (localStorage.getItem("zwl_live_meaning_v1")) return;
        try {
            for (const record of await Store.all()) {
                let changed = false;
                for (const c of record.contexts) {
                    for (const k of ["gloss", "definition", "pos", "senseId", "net", "mv", "coll", "tries"]) {
                        if (k in c) { delete c[k]; changed = true; }
                    }
                }
                if (changed) await Store.put(record);
            }
            localStorage.setItem("zwl_live_meaning_v1", "1");
        } catch (error) { console.error("cleanup failed", error); }
    }
    dropSavedMeanings().then(loadSavedForms).then(enrichPending).then(refreshOutdated);
    window.addEventListener("online", () => enrichPending().then(refreshOutdated));

    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("./service-worker.js?v=20260931-3").catch(() => {});
    }

    const versionLabel = document.getElementById("appVersion");
    if (versionLabel) versionLabel.textContent = `Versão ${APP_VERSION}`;

    /**
     * If the server has newer code than the copy this phone is running,
     * drop every cached copy and reload once (no manual cache clearing).
     */
    async function ensureLatestVersion() {
        if (!navigator.onLine) return;
        try {
            const response = await fetch(`listen.js?check=${Date.now()}`, { cache: "reload" });
            if (!response.ok) return;
            const latest = (await response.text()).match(/const APP_VERSION = "([^"]+)"/)?.[1];
            if (!latest || latest === APP_VERSION) return;
            const key = "zwl_reloaded_for";
            if (sessionStorage.getItem(key) === latest) return;            // never loop
            sessionStorage.setItem(key, latest);
            if ("caches" in window) {
                const names = await caches.keys();
                await Promise.all(names.filter(n => n.startsWith("zwords-static")).map(n => caches.delete(n)));
            }
            const registrations = await navigator.serviceWorker?.getRegistrations?.() || [];
            await Promise.all(registrations.map(r => r.update().catch(() => {})));
            location.reload();
        } catch (error) {
            /* offline or blocked: try next time */
        }
    }

    ensureLatestVersion();

    // Exposed for automated tests only.
    window.__zwordsListen = { FileSound, Radio, Ear, pickTranslations, tsToAdts, Books, ZWordsLink, Video, groupCues, WikiTranslations, Wiki, ensureExtras, newSenses, markSentence, extractMarked, chunkSentence, focusSentence, refreshOutdated, MEANING_VERSION, addFinal, setInterim, explain, explainTarget, resolveTarget, Phrasal, Dict, Translate, Store, splitSentences, tokenize };

})();
