// ============================================================
// STATE
// ============================================================

let cards = [];

let audioMap = {};

let irregularFormsAudioMap = {};

let definitionAudioMap = {};

let exampleAudioMap = {};

let currentIndex = 0;

let currentDeck = "";

let currentStudyMode = null;

let currentSide = "front";

let currentAudio = null;

let currentAudioObjectUrl = null;

let audioRequestId = 0;

const deckCache = {};

let searchIndex = [];

let searchReady = false;

let searchLoading = false;

let searchTimer = null;


// ============================================================
// STUDY PROGRESS STATE
// ============================================================

const PROGRESS_STORAGE_KEY =
    "zwords_progress_v1";

let studyProgress = {};

// In-memory mirror of the shared per-word status store
// (zwords_shared_db, see shared/word-status.js), keyed by
// ZWordsSharedStatus.normalizeSharedWord(word). This is what ZWords and
// ZBooks both read/write, so a word marked here shows the same status
// there and vice versa. Populated by initSharedWordStatus() at startup.
let sharedWordStatusMap = {};

const MIGRATION_DONE_KEY =
    "zwords_shared_migration_v1_done";


// ============================================================
// ELEMENTS
// ============================================================

const app =
    document.querySelector(
        ".app"
    );

const home =
    document.querySelector(
        ".home"
    );

const collections =
    document.querySelector(
        ".collections"
    );

const wordsButton =
    document.getElementById(
        "words"
    );

const phrasesButton =
    document.getElementById(
        "phrases"
    );

const irregularsButton =
    document.getElementById(
        "irregulars"
    );

const phrasalVerbsButton =
    document.getElementById(
        "phrasalVerbs"
    );

const pendingWordsButton =
    document.getElementById(
        "pendingWords"
    );

const pendingWordsCountLabel =
    document.getElementById(
        "pendingWordsCount"
    );


// ============================================================
// MEDIA HOST (Cloudflare R2)
//
// Images and audio are served from R2 instead of this same origin
// (they don't fit GitHub Pages' 1GB limit). This must match exactly
// what installOfflinePackage() uses to build cache keys, and what
// service-worker.js's MEDIA_BASE_URL points at, or offline-installed
// media and on-demand media end up under different cache keys.
// ============================================================

const MEDIA_BASE_URL =
    "https://pub-278133aaa2ee4e8c96dc7c89f8a6ef6e.r2.dev/";


// Some phones/networks block *.r2.dev (ad blockers, "Private DNS", some
// browsers). When an image or audio fails there, the same file is asked
// from our own Worker instead -- automatically, nothing to tap. Once that
// happened, the backup is used first for a day.
const MEDIA_FALLBACK_URL =
    /(^|\.)github\.io$|^localhost$|^127\./.test(location.hostname)
        ? "https://zwords-translate.zwords-api.workers.dev/media/"
        : `${location.origin}/api/media/`;

// No "Install app" suggestion (the site works the same without installing).
window.addEventListener(
    "beforeinstallprompt",
    event => event.preventDefault()
);


const MEDIA_FALLBACK_KEY =
    "zwords_media_fallback_until";


function mediaUseFallback() {

    try {
        return Number(localStorage.getItem(MEDIA_FALLBACK_KEY) || 0) > Date.now();
    } catch (error) {
        return false;
    }

}


function mediaMarkPrimaryDown() {

    try {
        localStorage.setItem(MEDIA_FALLBACK_KEY, String(Date.now() + 24 * 60 * 60 * 1000));
    } catch (error) {
        // ignore
    }

}


function mediaFallbackUrl(url) {

    return url && url.startsWith(MEDIA_BASE_URL)
        ? MEDIA_FALLBACK_URL + url.slice(MEDIA_BASE_URL.length)
        : url;

}


/**
 * The address to use now. After the one-time download everything is saved
 * on the phone under the usual address, so that one is always used (it is
 * answered from the phone, even when the network blocks it). Otherwise the
 * backup is used first if the usual address failed recently.
 */
function mediaUrl(url) {

    // The service worker tries the usual address, the backup and GitHub by
    // itself, and keeps one copy per file: always ask the usual address.
    if (navigator.serviceWorker?.controller) {
        return url;
    }

    let downloaded = false;

    try {
        downloaded = localStorage.getItem("zwords_offline_done") === "1";
    } catch (error) {
        downloaded = false;
    }

    return !downloaded && mediaUseFallback() ? mediaFallbackUrl(url) : url;

}


/** <img onerror>: try the other address once (usual ⇄ backup), then give up quietly. */
window.zwImageError = function (img) {

    if (img.dataset.fallback) {
        img.hidden = true;
        return;
    }

    const src = img.src;
    const backupPrefix = MEDIA_FALLBACK_URL;
    const other = src.startsWith(backupPrefix)
        ? MEDIA_BASE_URL + src.slice(backupPrefix.length)    // the copy saved on the phone
        : mediaFallbackUrl(src);

    if (!other || other === src) {
        img.hidden = true;
        return;
    }

    img.dataset.fallback = "1";

    if (!src.startsWith(backupPrefix)) {
        mediaMarkPrimaryDown();
    }

    img.src = other;

};


// ============================================================
// DECK FILES
// ============================================================

const deckFiles = {
    words:
        "data/02_cards_words.json",

    phrases:
        "data/03_cards_phrases.json?v=2",

    irregulars:
        "data/04_cards_irregular_verbs.json?v=3",

    phrasalVerbs:
        "data/05_cards_phrasal_verbs.json"
};

const DECK_TITLES = {
    words: "Words",
    phrases: "Phrases",
    irregulars: "Irregular Verbs",
    phrasalVerbs: "Phrasal Verbs"
};


// ============================================================
// INDEXEDDB
// ============================================================

const DB_NAME =
    "zwords_db";

const DB_VERSION =
    1;

const CARD_STORE =
    "cards";


function openDatabase() {

    return new Promise(
        (
            resolve,
            reject
        ) => {

            const request =
                indexedDB.open(
                    DB_NAME,
                    DB_VERSION
                );


            request.onupgradeneeded =
                event => {

                    const db =
                        event.target.result;


                    if (
                        !db.objectStoreNames.contains(
                            CARD_STORE
                        )
                    ) {

                        const store =
                            db.createObjectStore(
                                CARD_STORE,
                                {
                                    keyPath:
                                        "db_key"
                                }
                            );


                        store.createIndex(
                            "deck",
                            "deck",
                            {
                                unique:
                                    false
                            }
                        );

                    }

                };


            request.onsuccess =
                () => {

                    resolve(
                        request.result
                    );

                };


            request.onerror =
                () => {

                    reject(
                        request.error
                    );

                };

        }
    );

}


// ============================================================
// SAVE DECK TO INDEXEDDB
// ============================================================

async function saveDeckToDatabase(
    deck,
    deckCards
) {

    const db =
        await openDatabase();


    return new Promise(
        (
            resolve,
            reject
        ) => {

            const transaction =
                db.transaction(
                    CARD_STORE,
                    "readwrite"
                );

            const store =
                transaction.objectStore(
                    CARD_STORE
                );


            for (
                let index = 0;
                index < deckCards.length;
                index++
            ) {

                const card =
                    deckCards[
                        index
                    ];


                store.put({
                    ...card,

                    db_key:
                        `${deck}:${index}`,

                    deck,

                    deck_index:
                        index
                });

            }


            transaction.oncomplete =
                () => {

                    db.close();

                    resolve();

                };


            transaction.onerror =
                () => {

                    db.close();

                    reject(
                        transaction.error
                    );

                };

        }
    );

}


// ============================================================
// LOAD DECK FROM INDEXEDDB
// ============================================================

async function loadDeckFromDatabase(
    deck
) {

    const db =
        await openDatabase();


    return new Promise(
        (
            resolve,
            reject
        ) => {

            const transaction =
                db.transaction(
                    CARD_STORE,
                    "readonly"
                );

            const store =
                transaction.objectStore(
                    CARD_STORE
                );

            const index =
                store.index(
                    "deck"
                );

            const request =
                index.getAll(
                    deck
                );


            request.onsuccess =
                () => {

                    const result =
                        request.result
                            .sort(
                                (
                                    a,
                                    b
                                ) =>
                                    a.deck_index
                                    -
                                    b.deck_index
                            );

                    db.close();

                    resolve(
                        result
                    );

                };


            request.onerror =
                () => {

                    db.close();

                    reject(
                        request.error
                    );

                };

        }
    );

}


// ============================================================
// CHECK DECK IN INDEXEDDB
// ============================================================

async function hasDeckInDatabase(
    deck
) {

    const db =
        await openDatabase();


    return new Promise(
        (
            resolve,
            reject
        ) => {

            const transaction =
                db.transaction(
                    CARD_STORE,
                    "readonly"
                );

            const store =
                transaction.objectStore(
                    CARD_STORE
                );

            const index =
                store.index(
                    "deck"
                );

            const request =
                index.count(
                    deck
                );


            request.onsuccess =
                () => {

                    db.close();

                    resolve(
                        request.result > 0
                    );

                };


            request.onerror =
                () => {

                    db.close();

                    reject(
                        request.error
                    );

                };

        }
    );

}


// ============================================================
// HOME BUTTONS
// ============================================================

wordsButton?.addEventListener(
    "click",
    () =>
        openLevelList(
            "words"
        )
);


phrasesButton?.addEventListener(
    "click",
    () =>
        openLevelList(
            "phrases"
        )
);


irregularsButton?.addEventListener(
    "click",
    () =>
        openLevelList(
            "irregulars"
        )
);


phrasalVerbsButton?.addEventListener(
    "click",
    () =>
        openLevelList(
            "phrasalVerbs"
        )
);


pendingWordsButton?.addEventListener(
    "click",
    openPendingWordsView
);


(async function initPendingWordsCount() {

    if (
        !pendingWordsCountLabel
    ) {

        return;

    }


    try {

        const pendingWords =
            await ZWordsSharedStatus.loadAllPendingWords();

        pendingWordsCountLabel.textContent =
            `${pendingWords.length.toLocaleString("en-US")} words`;

    } catch (
        error
    ) {

        console.error(
            "Could not load pending words count:",
            error
        );

        pendingWordsCountLabel.textContent =
            "0 words";

    }

})();


// ============================================================
// HOME SEARCH UI
// ============================================================

const searchContainer =
    document.createElement(
        "section"
    );

searchContainer.className =
    "home-search";


searchContainer.innerHTML = `
    <div class="home-search-box">

        <input
            id="dictionarySearch"
            class="home-search-input"
            type="search"
            autocomplete="off"
            spellcheck="false"
            placeholder="Search a word or phrase..."
            aria-label="Search a word or phrase"
        >

        <span class="home-search-icon">
            🔍
        </span>

    </div>

    <div
        id="searchStatus"
        class="search-status"
    ></div>

    <div
        id="searchResults"
        class="search-results"
    ></div>
`;


if (
    home
    &&
    collections
) {

    home.insertBefore(
        searchContainer,
        collections
    );

}


const searchInput =
    document.getElementById(
        "dictionarySearch"
    );

const searchResults =
    document.getElementById(
        "searchResults"
    );

const searchStatus =
    document.getElementById(
        "searchStatus"
    );


// ============================================================
// LOAD JSON
// ============================================================

// Files over Cloudflare's 25 MB limit are stored in parts (tools/split_large_data.py).
const SPLIT_FILES = {
    "data/02_cards_words.json":
        "data/parts/02_cards_words.parts.json"
};


async function loadSplitJson(
    manifestPath
) {

    const base =
        manifestPath.slice(
            0,
            manifestPath.lastIndexOf("/") + 1
        );

    const manifestResponse =
        await fetch(
            `${manifestPath}?v=20261223-pv3-parts`
        );

    if (
        !manifestResponse.ok
    ) {

        throw new Error(
            `HTTP ${manifestResponse.status}: ${manifestPath}`
        );

    }

    const manifest =
        await manifestResponse.json();

    const texts =
        await Promise.all(
            manifest.parts.map(
                async part => {

                    const response =
                        await fetch(
                            `${base}${part}?v=20261223-pv3-parts`
                        );

                    if (
                        !response.ok
                    ) {

                        throw new Error(
                            `HTTP ${response.status}: ${part}`
                        );

                    }

                    return response.text();

                }
            )
        );

    return JSON.parse(
        texts.join("")
    );

}


async function loadJson(
    path
) {

    const split =
        SPLIT_FILES[
            path.split("?")[0]
        ];

    if (
        split
    ) {

        return loadSplitJson(
            split
        );

    }

    const separator =
        path.includes(
            "?"
        )
            ? "&"
            : "?";


    const url =
        `${path}${separator}v=20261223-pv3`;


    const response =
        await fetch(
            url,
            {
                cache:
                    "default"
            }
        );


    if (
        !response.ok
    ) {

        throw new Error(
            `HTTP ${response.status}: ${url}`
        );

    }


    return await response.json();

}


// ============================================================
// LOAD DECK
// ============================================================

async function loadDeck(
    deck
) {

    if (
        deckCache[
            deck
        ]
    ) {

        return deckCache[
            deck
        ];

    }


    const file =
        deckFiles[
            deck
        ];


    if (
        !file
    ) {

        throw new Error(
            `Unknown deck: ${deck}`
        );

    }


    const data =
        await loadJson(
            file
        );


    deckCache[
        deck
    ] =
        data;


    return data;

}


// ============================================================
// STUDY PROGRESS
// ============================================================

function loadStudyProgress() {

    try {

        const savedProgress =
            localStorage.getItem(
                PROGRESS_STORAGE_KEY
            );


        if (
            !savedProgress
        ) {

            return {};

        }


        const parsedProgress =
            JSON.parse(
                savedProgress
            );


        return (
            parsedProgress
            &&
            typeof parsedProgress
            ===
            "object"
        )
            ? parsedProgress
            : {};


    } catch (
        error
    ) {

        console.error(
            "Could not load study progress:",
            error
        );


        return {};

    }

}


function saveStudyProgress() {

    try {

        localStorage.setItem(
            PROGRESS_STORAGE_KEY,
            JSON.stringify(
                studyProgress
            )
        );


    } catch (
        error
    ) {

        console.error(
            "Could not save study progress:",
            error
        );

    }

}


function getCardProgressKey(
    deck,
    card
) {

    const cardIdentifier =
        card.sense_id
        ||
        card.id
        ||
        [
            card.word
            ||
            "",

            card.part_of_speech
            ||
            "",

            card.definition_number
            ||
            "",

            card.definition
            ||
            ""
        ].join(
            "::"
        );


    return `${deck}::${cardIdentifier}`;

}


// getCardStatus/setCardStatus are per-SENSE again (studyProgress,
// sense_id-keyed), exactly like before the shared store existed --
// marking one definition of a word must not repaint every other
// definition of that word (a real bug: ZBooks only ever shows a word's
// first/primary definition, since an EPUB gives no sense to disambiguate,
// and briefly this file made ALL senses follow that single word-level
// status). The shared per-word store (zwords_shared_db) is still kept in
// sync as a side effect (updateSharedWordAggregate below) so ZBooks
// sees an accurate word-level signal, and a card with NO sense-level
// mark of its own falls back to that shared status ONLY if it is the
// word's primary definition (definition_number 1) -- the one card that
// corresponds to what ZBooks actually displayed and let the user mark.

function getCardStatus(
    deck,
    card
) {

    const progressKey =
        getCardProgressKey(
            deck,
            card
        );

    const senseStatus =
        studyProgress[
            progressKey
        ];


    if (
        senseStatus ===
        "learning"
        ||
        senseStatus ===
        "known"
    ) {

        return senseStatus;

    }


    const isPrimaryDefinition =
        card.definition_number ===
        1
        ||
        card.definition_number ===
        undefined;


    if (
        isPrimaryDefinition
    ) {

        const key =
            ZWordsSharedStatus.normalizeSharedWord(
                card.word ||
                ""
            );

        const record =
            sharedWordStatusMap[
                key
            ];

        const sharedStatus =
            record &&
            record.explicitStatus;


        if (
            sharedStatus ===
            "learning"
            ||
            sharedStatus ===
            "known"
        ) {

            return sharedStatus;

        }

    }


    return "new";

}


function setCardStatus(
    deck,
    card,
    status
) {

    if (
        status !==
        "new"
        &&
        status !==
        "learning"
        &&
        status !==
        "known"
    ) {

        return;

    }


    const progressKey =
        getCardProgressKey(
            deck,
            card
        );


    if (
        status ===
        "new"
    ) {

        delete studyProgress[
            progressKey
        ];

    } else {

        studyProgress[
            progressKey
        ] =
            status;

    }


    saveStudyProgress();

    updateSharedWordAggregate(
        card.word
    );

}


// Recomputes the shared per-word status for `word` from every sense of
// it currently loaded in any deck (known beats learning beats no mark),
// and writes that to zwords_shared_db. Only decks already loaded into
// deckCache this session are considered -- good enough for a best-
// effort cross-app signal; studyProgress itself (read above) remains
// the exact, complete source of truth for ZWords' own per-card display.
function updateSharedWordAggregate(
    word
) {

    const key =
        ZWordsSharedStatus.normalizeSharedWord(
            word ||
            ""
        );

    if (
        !key
    ) {

        return;

    }


    let aggregate = null;


    for (
        const otherDeck of Object.keys(
            deckCache
        )
    ) {

        const otherDeckCards =
            deckCache[
                otherDeck
            ] ||
            [];


        for (
            const otherCard of otherDeckCards
        ) {

            if (
                ZWordsSharedStatus.normalizeSharedWord(
                    otherCard.word ||
                    ""
                ) !==
                key
            ) {

                continue;

            }


            const otherStatus =
                studyProgress[
                    getCardProgressKey(
                        otherDeck,
                        otherCard
                    )
                ];


            if (
                otherStatus ===
                "known"
            ) {

                aggregate =
                    "known";

                break;

            }


            if (
                otherStatus ===
                "learning"
                &&
                aggregate !==
                "known"
            ) {

                aggregate =
                    "learning";

            }

        }


        if (
            aggregate ===
            "known"
        ) {

            break;

        }

    }


    const record =
        sharedWordStatusMap[
            key
        ] ||
        {
            word: key
        };


    if (
        aggregate
    ) {

        record.explicitStatus =
            aggregate;

    } else {

        delete record.explicitStatus;

    }


    record.updatedAt =
        new Date()
            .toISOString();

    record.updatedFrom =
        "zwords";


    sharedWordStatusMap[
        key
    ] =
        record;


    ZWordsSharedStatus
        .putWordStatusRecord(
            record
        )
        .catch(
            error => {

                console.error(
                    "Could not save shared word status:",
                    error
                );

            }
        );

}


// Called when a word is actively looked up (search result tapped), not
// on passive flashcard navigation -- otherwise plain review would count
// as "consulted" and inflate the amarelo-suave (seen) status. Shared
// with ZBooks: any lookup, in either app, counts toward the same record.
function recordWordLookup(
    word
) {

    const key =
        ZWordsSharedStatus.normalizeSharedWord(
            word ||
            ""
        );

    if (
        !key
    ) {

        return;

    }


    const record =
        sharedWordStatusMap[
            key
        ] ||
        {
            word: key
        };


    record.lookupCount =
        (
            record.lookupCount ||
            0
        ) +
        1;

    record.lastLookupAt =
        new Date()
            .toISOString();


    sharedWordStatusMap[
        key
    ] =
        record;


    ZWordsSharedStatus
        .putWordStatusRecord(
            record
        )
        .catch(
            error => {

                console.error(
                    "Could not save word lookup:",
                    error
                );

            }
        );

}


// ============================================================
// OUVIR CONTEXTS (same device)
//
// Words saved on the "Ouvir" page (listen.html) live in their own
// IndexedDB (zwords_listen_db). Cards of the same word show those real
// sentences: English on the front, the Portuguese translation on the
// back. Opening it here must create the exact same schema, since this
// may be the first page to open that database.
// ============================================================

let listenContexts =
    {};

function loadListenContexts() {

    return new Promise(
        resolve => {

            try {

                const request =
                    indexedDB.open(
                        "zwords_listen_db",
                        1
                    );

                request.onupgradeneeded =
                    () => {
                        request.result.createObjectStore(
                            "vocab",
                            {
                                keyPath:
                                    "key"
                            }
                        );
                    };

                request.onerror =
                    () => resolve(
                        listenContexts
                    );

                request.onsuccess =
                    () => {

                        const db =
                            request.result;

                        const getAll =
                            db.transaction(
                                "vocab",
                                "readonly"
                            )
                                .objectStore(
                                    "vocab"
                                )
                                .getAll();

                        getAll.onsuccess =
                            () => {

                                const map =
                                    {};

                                for (
                                    const record
                                    of getAll.result || []
                                ) {
                                    map[
                                        ZWordsSharedStatus.normalizeSharedWord(
                                            record.key
                                        )
                                    ] =
                                        [...(record.contexts || [])]
                                            .reverse();
                                }

                                listenContexts =
                                    map;

                                db.close();

                                resolve(
                                    map
                                );

                            };

                        getAll.onerror =
                            () => {
                                db.close();
                                resolve(
                                    listenContexts
                                );
                            };

                    };

            } catch (
                error
            ) {
                resolve(
                    listenContexts
                );
            }

        }
    );

}

function renderListenContexts(
    card,
    isBack
) {

    const contexts =
        (
            listenContexts[
                ZWordsSharedStatus.normalizeSharedWord(
                    card.word || ""
                )
            ] || []
        ).slice(
            0,
            2
        );

    if (
        !contexts.length
    ) {
        return "";
    }

    const items =
        contexts.map(
            context => {

                if (
                    isBack
                ) {
                    return `<li>${escapeHtml(context.translation || context.sentence)}</li>`;
                }

                const form =
                    String(
                        context.form || ""
                    ).replace(
                        /[.*+?^${}()|[\]\\]/g,
                        "\\$&"
                    );

                const sentence =
                    escapeHtml(
                        context.sentence
                    );

                return `<li>${
                    form
                        ? sentence.replace(
                            new RegExp(
                                `\\b(${form})\\b`,
                                "i"
                            ),
                            "<strong>$1</strong>"
                        )
                        : sentence
                }</li>`;

            }
        );

    return `
        <div class="heard-in-ouvir">
            <p class="heard-label">🎧 Heard in Ouvir</p>
            <ul>${items.join("")}</ul>
        </div>
    `;

}

loadListenContexts();

document.addEventListener(
    "visibilitychange",
    () => {
        if (
            !document.hidden
        ) {
            loadListenContexts();
        }
    }
);


// ============================================================
// LEVELS (by how common the word is in English)
//
// Same thresholds as tools/build_listen_index.py and listen.js:
// the zipf frequency of the 1,000th / 3,000th / 6,000th / 12,000th /
// 25,000th most common ZWords word. Words and irregular verbs use the
// card's own zipf_frequency; phrases and phrasal verbs use
// data/levels.json (one level above their rarest meaningful word).
// ============================================================

const LEVEL_ZIPF =
    [4.87, 4.19, 3.66, 3.03, 2.03];

const LEVEL_NAMES = [
    "Basic",
    "Pre-intermediate",
    "Intermediate",
    "Upper-intermediate",
    "Advanced",
    "Rare"
];

let phraseLevels =
    null;

async function loadPhraseLevels() {

    if (
        !phraseLevels
    ) {

        try {
            phraseLevels =
                await loadJson(
                    "data/levels.json?lv=1"
                );
        } catch (
            error
        ) {
            console.error(
                "Could not load levels:",
                error
            );
            phraseLevels =
                {};
        }

    }

    return phraseLevels;

}

function levelFromZipf(
    zipf
) {

    const index =
        LEVEL_ZIPF.findIndex(
            limit =>
                zipf >= limit
        );

    return index === -1
        ? 6
        : index + 1;

}

function getCardLevel(
    deck,
    card
) {

    if (
        deck === "words"
        ||
        deck === "irregulars"
    ) {
        return levelFromZipf(
            Number(
                card.zipf_frequency
            ) || 0
        );
    }

    return phraseLevels?.[deck]?.[
        String(
            card.word || ""
        ).toLowerCase()
    ] || 6;

}

function getSelectedLevel(
    deck
) {

    const level =
        Number(
            localStorage.getItem(
                `zwords_level_${deck}`
            )
        );

    return level >= 1 && level <= 6
        ? level
        : 0;

}

function setSelectedLevel(
    deck,
    level
) {

    try {
        localStorage.setItem(
            `zwords_level_${deck}`,
            String(level)
        );
    } catch (
        error
    ) {
        // best effort
    }

}

function filterByLevel(
    deck,
    deckCards
) {

    const level =
        getSelectedLevel(
            deck
        );

    return level
        ? deckCards.filter(
            card =>
                getCardLevel(
                    deck,
                    card
                ) === level
        )
        : deckCards;

}


function getStudyModeCards(
    deck,
    deckCards,
    status
) {

    return deckCards.filter(
        card =>
            getCardStatus(
                deck,
                card
            ) ===
            status
    );

}


// ============================================================
// MIGRATE OLD (per-sense) PROGRESS INTO SHARED (per-word) STATUS
//
// Runs once, ever (gated by MIGRATION_DONE_KEY). Old studyProgress
// entries are per sense_id; the shared store is per word, so this
// collapses all senses of a word into one record. If senses disagree
// (e.g. one sense "known", another "learning"), "known" wins. The old
// localStorage data is left untouched as a backup -- it just stops
// being read after this point.
// ============================================================

async function migrateOldProgressToSharedStatus() {

    if (
        localStorage.getItem(
            MIGRATION_DONE_KEY
        )
    ) {

        return;

    }


    const oldEntries =
        Object.entries(
            studyProgress
        );


    if (
        oldEntries.length ===
        0
    ) {

        localStorage.setItem(
            MIGRATION_DONE_KEY,
            "1"
        );

        return;

    }


    const wordByStatus = {};


    for (
        const deck of Object.keys(
            deckFiles
        )
    ) {

        let deckCards;

        try {

            deckCards =
                await loadDeck(
                    deck
                );

        } catch (
            error
        ) {

            console.error(
                "Could not load deck for migration:",
                deck,
                error
            );

            continue;

        }


        for (
            const card of deckCards
        ) {

            if (
                !card.word
            ) {

                continue;

            }


            const progressKey =
                getCardProgressKey(
                    deck,
                    card
                );

            const oldStatus =
                studyProgress[
                    progressKey
                ];


            if (
                oldStatus !==
                "learning"
                &&
                oldStatus !==
                "known"
            ) {

                continue;

            }


            const key =
                ZWordsSharedStatus.normalizeSharedWord(
                    card.word
                );

            if (
                !key
            ) {

                continue;

            }


            const existingStatus =
                wordByStatus[
                    key
                ];


            if (
                existingStatus ===
                "known"
            ) {

                continue;

            }


            wordByStatus[
                key
            ] =
                oldStatus;

        }

    }


    const migratedAt =
        new Date()
            .toISOString();


    for (
        const [
            key,
            status
        ] of Object.entries(
            wordByStatus
        )
    ) {

        const record =
            sharedWordStatusMap[
                key
            ] ||
            {
                word: key
            };


        if (
            record.explicitStatus ===
            "known"
        ) {

            continue;

        }


        record.explicitStatus =
            status;

        record.updatedAt =
            migratedAt;

        record.updatedFrom =
            "zwords-migration";


        sharedWordStatusMap[
            key
        ] =
            record;


        try {

            await ZWordsSharedStatus.putWordStatusRecord(
                record
            );

        } catch (
            error
        ) {

            console.error(
                "Could not save migrated word status:",
                key,
                error
            );

        }

    }


    localStorage.setItem(
        MIGRATION_DONE_KEY,
        "1"
    );

}


// ============================================================
// INITIALIZE SHARED WORD STATUS
// ============================================================

async function initSharedWordStatus() {

    studyProgress =
        loadStudyProgress();


    try {

        const records =
            await ZWordsSharedStatus.loadAllWordStatus();


        sharedWordStatusMap = {};


        for (
            const record of records
        ) {

            sharedWordStatusMap[
                record.word
            ] =
                record;

        }


        await migrateOldProgressToSharedStatus();


    } catch (
        error
    ) {

        console.error(
            "Could not load shared word status:",
            error
        );

    }

}


const sharedWordStatusReady =
    initSharedWordStatus();


// ============================================================
// STUDY MENU
// ============================================================

// ============================================================
// LEVEL LIST (first screen of every deck)
// Each level opens its own New / Learning / Known menu.
// ============================================================

async function openLevelList(
    deck
) {

    try {

        await sharedWordStatusReady;

        currentDeck =
            deck;

        currentStudyMode =
            null;

        stopCurrentAudio();

        hideSearch();

        app.innerHTML =
            "<p>Loading...</p>";

        const deckCards =
            await loadDeck(
                deck
            );

        await loadPhraseLevels();

        // index 0 = all levels
        const stats =
            Array.from(
                { length: 7 },
                () => ({
                    total: 0,
                    learning: 0,
                    known: 0
                })
            );

        for (
            const card
            of deckCards
        ) {

            const level =
                getCardLevel(
                    deck,
                    card
                );

            const status =
                getCardStatus(
                    deck,
                    card
                );

            for (
                const index
                of [0, level]
            ) {

                stats[index].total++;

                if (
                    status === "learning"
                    ||
                    status === "known"
                ) {
                    stats[index][status]++;
                }

            }

        }

        const deckTitle =
            DECK_TITLES[
                deck
            ] ||
            deck;

        const levelCard =
            level => {

                const stat =
                    stats[level];

                const progress =
                    [
                        stat.learning
                            ? `${stat.learning.toLocaleString("en-US")} learning`
                            : "",
                        stat.known
                            ? `${stat.known.toLocaleString("en-US")} known`
                            : ""
                    ]
                        .filter(Boolean)
                        .join(" · ");

                return `
                    <button
                        class="study-menu-card level-card level-card-${level}"
                        data-level="${level}"
                        type="button"
                    >

                        <span class="level-card-main">

                            <span class="study-menu-card-title">
                                ${level ? LEVEL_NAMES[level - 1] : "All levels"}
                            </span>

                            ${
                                progress
                                    ? `<span class="level-card-progress">${progress}</span>`
                                    : ""
                            }

                        </span>

                        <span class="study-menu-card-count">
                            ${stat.total.toLocaleString("en-US")} cards
                        </span>

                    </button>
                `;

            };

        app.innerHTML = `

            <div class="card-header">

                <button
                    id="levelListBackButton"
                    type="button"
                >
                    ← Back
                </button>

            </div>


            <section class="study-menu">

                <div class="study-menu-header">

                    <h1>
                        ${escapeHtml(deckTitle)}
                    </h1>

                    <p>
                        Choose a level
                    </p>

                </div>


                <div class="study-menu-grid">

                    ${
                        [1, 2, 3, 4, 5, 6, 0]
                            .filter(
                                level =>
                                    stats[level].total > 0
                            )
                            .map(levelCard)
                            .join("")
                    }

                </div>

            </section>
        `;


        document
            .getElementById(
                "levelListBackButton"
            )
            ?.addEventListener(
                "click",
                goHome
            );


        document
            .querySelectorAll(
                ".level-card"
            )
            .forEach(
                button => {

                    button.addEventListener(
                        "click",
                        () => {

                            setSelectedLevel(
                                deck,
                                Number(
                                    button.dataset.level
                                )
                            );

                            openStudyMenu(
                                deck
                            );

                        }
                    );

                }
            );


    } catch (
        error
    ) {

        console.error(
            error
        );

        app.innerHTML =
            "<p>Error loading collection.</p>";

    }

}


async function openStudyMenu(
    deck
) {

    try {

        await sharedWordStatusReady;


        currentDeck =
            deck;

        currentStudyMode =
            null;

        currentIndex =
            0;

        currentSide =
            "front";

        stopCurrentAudio();

        hideSearch();


        app.innerHTML =
            "<p>Loading...</p>";


        const deckCards =
            await loadDeck(
                deck
            );


        await loadPhraseLevels();

        const selectedLevel =
            getSelectedLevel(
                deck
            );

        const levelCounts =
            [0, 0, 0, 0, 0, 0, 0];

        for (
            const card
            of deckCards
        ) {
            levelCounts[
                getCardLevel(
                    deck,
                    card
                )
            ]++;
        }

        const levelCards =
            filterByLevel(
                deck,
                deckCards
            );

        const counts = {
            new:
                0,

            learning:
                0,

            known:
                0
        };


        for (
            const card
            of levelCards
        ) {

            const status =
                getCardStatus(
                    deck,
                    card
                );


            if (
                Object.prototype
                    .hasOwnProperty.call(
                        counts,
                        status
                    )
            ) {

                counts[
                    status
                ]++;

            }

        }


        const deckTitle =
            DECK_TITLES[
                deck
            ] ||
            deck;


        app.innerHTML = `

            <div class="card-header">

                <button
                    id="studyMenuBackButton"
                    type="button"
                >
                    ← Back
                </button>

            </div>


            <section class="study-menu">

                <div class="study-menu-header">

                    <h1>
                        ${
                            escapeHtml(
                                deckTitle
                            )
                        }
                    </h1>

                    <p>
                        ${
                            selectedLevel
                                ? LEVEL_NAMES[selectedLevel - 1]
                                : "All levels"
                        }
                    </p>

                </div>





                <div class="study-menu-grid">


                    <button
                        class="study-menu-card"
                        data-study-mode="new"
                        type="button"
                    >

                        <span
                            class="study-menu-card-title"
                        >
                            New
                        </span>

                        <span
                            class="study-menu-card-count"
                        >
                            ${
                                counts.new
                                    .toLocaleString(
                                        "en-US"
                                    )
                            }
                            cards
                        </span>

                    </button>


                    <button
                        class="study-menu-card"
                        data-study-mode="learning"
                        type="button"
                    >

                        <span
                            class="study-menu-card-title"
                        >
                            Learning
                        </span>

                        <span
                            class="study-menu-card-count"
                        >
                            ${
                                counts.learning
                                    .toLocaleString(
                                        "en-US"
                                    )
                            }
                            cards
                        </span>

                    </button>


                    <button
                        class="study-menu-card"
                        data-study-mode="known"
                        type="button"
                    >

                        <span
                            class="study-menu-card-title"
                        >
                            Known
                        </span>

                        <span
                            class="study-menu-card-count"
                        >
                            ${
                                counts.known
                                    .toLocaleString(
                                        "en-US"
                                    )
                            }
                            cards
                        </span>

                    </button>

                </div>

            </section>
        `;


        document
            .getElementById(
                "studyMenuBackButton"
            )
            ?.addEventListener(
                "click",
                () =>
                    openLevelList(
                        deck
                    )
            );


        document
            .querySelectorAll(
                ".study-menu-card"
            )
            .forEach(
                button => {

                    button
                        .addEventListener(
                            "click",
                            () => {

                                const studyMode =
                                    button.dataset
                                        .studyMode;


                                openStudyDeck(
                                    deck,
                                    studyMode
                                );

                            }
                        );

                }
            );


    } catch (
        error
    ) {

        console.error(
            error
        );


        app.innerHTML =
            "<p>Error loading collection.</p>";

    }

}


// ============================================================
// PENDING WORDS (found in ZBooks, not yet a real ZWords card)
// ============================================================

async function openPendingWordsView() {

    try {

        stopCurrentAudio();

        hideSearch();


        app.innerHTML =
            "<p>Loading...</p>";


        const pendingWords =
            await ZWordsSharedStatus.loadAllPendingWords();


        pendingWords.sort(
            (a, b) =>
                (b.addedAt || "").localeCompare(
                    a.addedAt || ""
                )
        );


        const listHtml =
            pendingWords.length
                ? pendingWords
                    .map(
                        entry => `
                            <li class="pending-word-item" data-word="${escapeHtml(entry.word)}">

                                <button
                                    class="pending-word-info"
                                    type="button"
                                    data-word="${escapeHtml(entry.word)}"
                                >

                                    <span class="pending-word-text">
                                        ${escapeHtml(entry.displayWord || entry.word)}
                                        ${
                                            entry.draft
                                                ? `<span class="pending-word-draft-badge">Draft</span>`
                                                : ""
                                        }
                                    </span>

                                    <span class="pending-word-meta">
                                        ${escapeHtml(entry.source || "")}
                                        ${
                                            entry.addedAt
                                                ? `&middot; ${escapeHtml(new Date(entry.addedAt).toLocaleDateString())}`
                                                : ""
                                        }
                                    </span>

                                </button>

                                <button
                                    class="pending-word-remove"
                                    type="button"
                                    data-word="${escapeHtml(entry.word)}"
                                >
                                    Remove
                                </button>

                            </li>
                        `
                    )
                    .join("")
                : `<p class="pending-words-empty">No new words yet. Words you mark "Add to ZWords" while reading in ZBooks show up here.</p>`;


        app.innerHTML = `

            <div class="card-header">

                <button
                    id="pendingWordsBackButton"
                    type="button"
                >
                    ← Back
                </button>

            </div>


            <section class="study-menu">

                <div class="study-menu-header">

                    <h1>
                        New Words
                    </h1>

                    <p>
                        Found while reading in ZBooks. Tap a word to
                        fill in its card (definition, translation,
                        example) and export it for the pipeline --
                        or just Remove it once it's been handled.
                    </p>

                </div>


                <ul class="pending-word-list">
                    ${listHtml}
                </ul>

            </section>
        `;


        document
            .getElementById(
                "pendingWordsBackButton"
            )
            ?.addEventListener(
                "click",
                goHome
            );


        document
            .querySelectorAll(
                ".pending-word-remove"
            )
            .forEach(
                button => {

                    button.addEventListener(
                        "click",
                        async () => {

                            const word =
                                button.dataset.word;

                            button.disabled =
                                true;

                            try {

                                await ZWordsSharedStatus.deletePendingWord(
                                    word
                                );

                                button
                                    .closest(".pending-word-item")
                                    ?.remove();

                            } catch (
                                error
                            ) {

                                console.error(
                                    "Could not remove pending word:",
                                    error
                                );

                                button.disabled =
                                    false;

                            }

                        }
                    );

                }
            );


        document
            .querySelectorAll(
                ".pending-word-info"
            )
            .forEach(
                button => {

                    button.addEventListener(
                        "click",
                        () => {

                            const entry =
                                pendingWords.find(
                                    item =>
                                        item.word ===
                                        button.dataset.word
                                );

                            if (
                                entry
                            ) {

                                openPendingWordEditor(
                                    entry
                                );

                            }

                        }
                    );

                }
            );


    } catch (
        error
    ) {

        console.error(
            error
        );


        app.innerHTML =
            "<p>Error loading new words.</p>";

    }

}


// ============================================================
// PENDING WORD EDITOR
//
// Fills in the fields a real card needs (word/pronunciation/part of
// speech/definition/translation/example, plus base/past forms for
// irregular verbs) and picks which deck it belongs in. ZWords is a
// static site with no backend, so this can't publish the card to
// every user by itself -- "Save Draft" keeps the filled-in fields
// locally (in the same pending_words record, so it survives a reload
// and syncs to ZBooks too), and "Export Card JSON" downloads a file in
// the exact shape 11_merge_new_card.py expects, which merges it into
// the right data/*.json file for the next pipeline run + redeploy,
// which is what actually ships it to every user.
// ============================================================

const PENDING_EDITOR_FIELDS = [
    { key: "pronunciation", label: "Pronunciation (IPA)", placeholder: "/wɜːd/" },
    { key: "part_of_speech", label: "Part of speech", placeholder: "noun, verb, adjective..." },
    { key: "definition", label: "Definition (English)", multiline: true },
    { key: "definition_pt", label: "Translation (Portuguese)", multiline: true },
    { key: "example", label: "Example sentence (English)", multiline: true },
    { key: "example_pt", label: "Example sentence (Portuguese)", multiline: true },
    {
        key: "imageSourceUrl",
        label: "Image URL",
        placeholder: "https://... (link to an image)",
        isImageUrl: true
    }
];

const IRREGULAR_EDITOR_FIELDS = [
    { key: "base_form", label: "Base form", placeholder: "go" },
    { key: "past_simple", label: "Past simple (comma-separated)", placeholder: "went" },
    { key: "past_participle", label: "Past participle (comma-separated)", placeholder: "gone" }
];

function openPendingWordEditor(
    entry
) {

    stopCurrentAudio();
    hideSearch();

    const draft =
        entry.draft ||
        {};

    const targetDeck =
        draft.targetDeck ||
        "words";


    const fieldsHtml = (
        fields,
        values
    ) =>
        fields
            .map(
                field => `
                    <label class="card-editor-field">
                        <span class="card-editor-label">
                            ${escapeHtml(field.label)}
                        </span>
                        ${
                            field.multiline
                                ? `<textarea
                                    name="${field.key}"
                                    rows="2"
                                    placeholder="${escapeHtml(field.placeholder || "")}"
                                >${escapeHtml(values[field.key] || "")}</textarea>`
                                : `<input
                                    type="text"
                                    name="${field.key}"
                                    placeholder="${escapeHtml(field.placeholder || "")}"
                                    value="${escapeHtml(values[field.key] || "")}"
                                    ${field.isImageUrl ? `class="card-editor-image-url-input"` : ""}
                                >`
                        }
                        ${
                            field.isImageUrl
                                ? `<img
                                    class="card-editor-image-preview"
                                    alt="Image preview"
                                    src="${escapeHtml(values[field.key] || "")}"
                                    onerror="this.hidden=true"
                                    onload="this.hidden=false"
                                    ${values[field.key] ? "" : "hidden"}
                                >`
                                : ""
                        }
                    </label>
                `
            )
            .join("");


    app.innerHTML = `

        <div class="card-header">

            <button id="pendingEditorBackButton" type="button">
                ← Back
            </button>

        </div>


        <section class="study-menu">

            <div class="study-menu-header">

                <h1>
                    ${escapeHtml(entry.displayWord || entry.word)}
                </h1>

                <p>
                    Fill in what you can, save a draft any time, and
                    export the finished card when it's ready.
                </p>

            </div>


            <form id="pendingEditorForm" class="card-editor-form">

                <label class="card-editor-field">
                    <span class="card-editor-label">
                        Word
                    </span>
                    <input
                        type="text"
                        name="word"
                        value="${escapeHtml(draft.word || entry.displayWord || entry.word)}"
                    >
                </label>

                <label class="card-editor-field">
                    <span class="card-editor-label">
                        Deck
                    </span>
                    <select name="targetDeck" id="pendingEditorDeck">
                        <option value="words" ${targetDeck === "words" ? "selected" : ""}>Words</option>
                        <option value="phrases" ${targetDeck === "phrases" ? "selected" : ""}>Phrases</option>
                        <option value="phrasalVerbs" ${targetDeck === "phrasalVerbs" ? "selected" : ""}>Phrasal Verbs</option>
                        <option value="irregulars" ${targetDeck === "irregulars" ? "selected" : ""}>Irregular Verbs</option>
                    </select>
                </label>

                ${fieldsHtml(PENDING_EDITOR_FIELDS, draft)}

                <div id="pendingEditorIrregularFields">
                    ${
                        targetDeck === "irregulars"
                            ? fieldsHtml(IRREGULAR_EDITOR_FIELDS, draft)
                            : ""
                    }
                </div>

                <div class="card-editor-actions">

                    <button type="button" id="pendingEditorSaveButton" class="card-editor-button">
                        Save Draft
                    </button>

                    <button type="submit" class="card-editor-button card-editor-button-primary">
                        Export Card JSON
                    </button>

                </div>

                <p id="pendingEditorNote" class="pending-editor-note"></p>

            </form>

        </section>
    `;


    document
        .getElementById("pendingEditorBackButton")
        ?.addEventListener(
            "click",
            openPendingWordsView
        );


    const form =
        document.getElementById(
            "pendingEditorForm"
        );

    form
        .querySelector(".card-editor-image-url-input")
        ?.addEventListener(
            "input",
            event => {

                const preview =
                    form.querySelector(".card-editor-image-preview");

                if (!preview) {
                    return;
                }

                const url = event.target.value.trim();

                if (url) {
                    preview.src = url;
                    preview.hidden = false;
                } else {
                    preview.hidden = true;
                }

            }
        );

    document
        .getElementById("pendingEditorDeck")
        ?.addEventListener(
            "change",
            event => {

                const irregularArea =
                    document.getElementById(
                        "pendingEditorIrregularFields"
                    );

                irregularArea.innerHTML =
                    event.target.value ===
                    "irregulars"
                        ? fieldsHtml(
                            IRREGULAR_EDITOR_FIELDS,
                            readFormDraft(
                                form
                            )
                        )
                        : "";

            }
        );


    document
        .getElementById("pendingEditorSaveButton")
        ?.addEventListener(
            "click",
            async () => {

                const note =
                    document.getElementById(
                        "pendingEditorNote"
                    );

                try {

                    await ZWordsSharedStatus.putPendingWord({
                        ...entry,
                        draft:
                            readFormDraft(
                                form
                            )
                    });

                    if (
                        note
                    ) {

                        note.textContent =
                            "Draft saved.";

                    }

                } catch (
                    error
                ) {

                    console.error(
                        "Could not save draft:",
                        error
                    );

                    if (
                        note
                    ) {

                        note.textContent =
                            "Could not save draft.";

                    }

                }

            }
        );


    form?.addEventListener(
        "submit",
        async event => {

            event.preventDefault();

            const draftFields =
                readFormDraft(
                    form
                );

            await ZWordsSharedStatus.putPendingWord({
                ...entry,
                draft:
                    draftFields
            });

            exportCardJson(
                draftFields
            );

        }
    );

}


function readFormDraft(
    form
) {

    const formData =
        new FormData(
            form
        );

    const draft = {
        targetDeck:
            formData.get(
                "targetDeck"
            ) ||
            "words",

        word:
            (
                formData.get(
                    "word"
                ) ||
                ""
            ).trim()
    };


    for (
        const field of PENDING_EDITOR_FIELDS
    ) {

        draft[
            field.key
        ] =
            (
                formData.get(
                    field.key
                ) ||
                ""
            ).trim();

    }


    if (
        draft.targetDeck ===
        "irregulars"
    ) {

        for (
            const field of IRREGULAR_EDITOR_FIELDS
        ) {

            const raw =
                (
                    formData.get(
                        field.key
                    ) ||
                    ""
                ).trim();

            draft[
                field.key
            ] =
                field.key ===
                "base_form"
                    ? raw
                    : raw
                        .split(
                            ","
                        )
                        .map(
                            item =>
                                item.trim()
                        )
                        .filter(
                            Boolean
                        );

        }

    }


    return draft;

}


function exportCardJson(
    draft
) {

    const blob =
        new Blob(
            [
                JSON.stringify(
                    draft,
                    null,
                    2
                )
            ],
            {
                type:
                    "application/json"
            }
        );

    const url =
        URL.createObjectURL(
            blob
        );

    const link =
        document.createElement(
            "a"
        );

    link.href =
        url;

    link.download =
        `${draft.word || "new-word"}.json`;

    document.body.appendChild(
        link
    );

    link.click();

    link.remove();

    URL.revokeObjectURL(
        url
    );

}


// ============================================================
// OPEN STUDY DECK
// ============================================================

async function openStudyDeck(
    deck,
    studyMode
) {

    if (
        studyMode !==
        "new"
        &&
        studyMode !==
        "learning"
        &&
        studyMode !==
        "known"
    ) {

        return;

    }


    currentDeck =
        deck;

    currentStudyMode =
        studyMode;

    currentIndex =
        0;

    currentSide =
        "front";


    await openDeck(
        deck,
        {
            studyMode:
                studyMode
        }
    );

}


// ============================================================
// OPEN DECK
// ============================================================

async function openDeck(
    deck,
    target = null
) {

    try {

        await sharedWordStatusReady;


        currentDeck =
            deck;

        currentSide =
            "front";

        stopCurrentAudio();

        hideSearch();

        app.innerHTML =
            "<p>Loading...</p>";


        const [
            deckCards,
            loadedAudioMap,
            loadedIrregularFormsAudioMap,
            loadedDefinitionAudioMap,
            loadedExampleAudioMap
        ] =
            await Promise.all(
                [

                    loadDeck(
                        deck
                    ),

                    Object.keys(
                        audioMap
                    ).length
                        ? Promise.resolve(
                            audioMap
                        )
                        : loadJson(
                            "data/audio_map.json"
                        ),

                    Object.keys(
                        irregularFormsAudioMap
                    ).length
                        ? Promise.resolve(
                            irregularFormsAudioMap
                        )
                        : loadJson(
                            "data/irregular_forms_audio_map.json"
                        ),

                    Object.keys(
                        definitionAudioMap
                    ).length
                        ? Promise.resolve(
                            definitionAudioMap
                        )
                        : loadJson(
                            "data/definition_audio_map.json"
                        ),

                    Object.keys(
                        exampleAudioMap
                    ).length
                        ? Promise.resolve(
                            exampleAudioMap
                        )
                        : loadJson(
                            "data/example_audio_map.json"
                        )

                ]
            );


        audioMap =
            loadedAudioMap;

        irregularFormsAudioMap =
            loadedIrregularFormsAudioMap;

        definitionAudioMap =
            loadedDefinitionAudioMap;

        exampleAudioMap =
            loadedExampleAudioMap;


        const requestedStudyMode =
            target?.studyMode
            ||
            null;


        if (
            requestedStudyMode ===
            "new"
            ||
            requestedStudyMode ===
            "learning"
            ||
            requestedStudyMode ===
            "known"
        ) {

            currentStudyMode =
                requestedStudyMode;

            await loadPhraseLevels();

            cards =
                getStudyModeCards(
                    deck,
                    filterByLevel(
                        deck,
                        deckCards
                    ),
                    requestedStudyMode
                );

        } else {

            currentStudyMode =
                null;

            cards =
                deckCards;

        }


        if (
            currentStudyMode
            &&
            !cards.length
        ) {

            openStudyMenu(
                deck
            );

            return;

        }


        currentIndex =
            0;


        if (
            target?.senseId
            &&
            !currentStudyMode
        ) {

            const foundIndex =
                cards.findIndex(
                    card =>
                        card.sense_id
                        ===
                        target.senseId
                );


            if (
                foundIndex >=
                0
            ) {

                currentIndex =
                    foundIndex;

            }

        } else if (
            Number.isInteger(
                target?.index
            )
            &&
            target.index >=
            0
            &&
            target.index <
            cards.length
            &&
            !currentStudyMode
        ) {

            currentIndex =
                target.index;

        }


        showCard({
            playAudio:
                true
        });


    } catch (
        error
    ) {

        console.error(
            error
        );


        app.innerHTML =
            "<p>Error loading cards.</p>";

    }

}


// ============================================================
// CAPITALIZE FIRST LETTER
// ============================================================

function capitalizeFirstLetter(
    text
) {

    if (
        !text
    ) {

        return "";

    }


    const characters =
        Array.from(
            text
        );


    for (
        let i = 0;
        i < characters.length;
        i++
    ) {

        if (
            /\p{L}/u.test(
                characters[
                    i
                ]
            )
        ) {

            characters[
                i
            ] =
                characters[
                    i
                ]
                    .toUpperCase();


            break;

        }

    }


    return characters.join(
        ""
    );

}


// ============================================================
// ESCAPE HTML
// ============================================================

function escapeHtml(
    value
) {

    return String(
        value ??
        ""
    )
        .replaceAll(
            "&",
            "&amp;"
        )
        .replaceAll(
            "<",
            "&lt;"
        )
        .replaceAll(
            ">",
            "&gt;"
        )
        .replaceAll(
            '"',
            "&quot;"
        )
        .replaceAll(
            "'",
            "&#039;"
        );

}


// ============================================================
// NORMALIZE SEARCH
// ============================================================

function normalizeSearch(
    value
) {

    return String(
        value ??
        ""
    )
        .normalize(
            "NFD"
        )
        .replace(
            /[\u0300-\u036f]/g,
            ""
        )
        .trim()
        .replace(
            /\s+/g,
            " "
        )
        .toLowerCase();

}


// ============================================================
// AUDIO PATH
// ============================================================

function getAudioPath(
    card
) {

    const normalizedWord =
        String(
            card.word ??
            ""
        )
            .trim()
            .replace(
                /\s+/g,
                " "
            );


    const audioFile =
        audioMap[
            normalizedWord
        ];


    if (
        !audioFile
    ) {

        return null;

    }


    // Audio recorded for cards added later lives in this repo, not in the media bucket.
    if (
        audioFile.startsWith("local:")
    ) {

        return audioFile.slice(6);

    }


    return `${MEDIA_BASE_URL}audio/${
        audioFile.replace(
            "audio_all/",
            ""
        )
    }`;

}


// ============================================================
// AUDIO
// ============================================================

function stopCurrentAudio() {

    if (
        currentAudio
    ) {

        currentAudio.pause();

        currentAudio.currentTime =
            0;

        currentAudio =
            null;

    }


    if (
        currentAudioObjectUrl
    ) {

        URL.revokeObjectURL(
            currentAudioObjectUrl
        );

        currentAudioObjectUrl =
            null;

    }

}


// Audio()/<audio> elements are not reliably intercepted by the
// service worker's fetch handler in every browser (a long-standing
// gap for media elements), so a cached file can still fail to play
// offline if we hand the element the raw URL. Going through fetch()
// first guarantees the service worker's cache-first logic actually
// runs, then we play the result from a local blob: URL instead.
async function playCardAudio(
    audioPath
) {

    if (
        !audioPath
    ) {

        return;

    }


    stopCurrentAudio();


    audioRequestId +=
        1;

    const requestId =
        audioRequestId;


    try {

        let response =
            null;

        try {
            response =
                await fetch(
                    mediaUrl(audioPath)
                );
        } catch (error) {
            response =
                null;
        }

        // Usual address blocked or failing: same file from the backup address.
        if (
            (!response || !response.ok)
            &&
            mediaFallbackUrl(audioPath) !== mediaUrl(audioPath)
        ) {

            response =
                await fetch(
                    mediaFallbackUrl(audioPath)
                ).catch(() => null);

            if (response?.ok) {
                mediaMarkPrimaryDown();
            }

        }

        if (
            !response
            ||
            !response.ok
        ) {

            return;

        }

        const blob =
            await response.blob();

        if (
            requestId !==
            audioRequestId
        ) {

            // A newer playCardAudio() call started while this
            // fetch was in flight -- drop this stale result.
            return;

        }

        const objectUrl =
            URL.createObjectURL(
                blob
            );

        currentAudioObjectUrl =
            objectUrl;

        currentAudio =
            new Audio(
                objectUrl
            );

        currentAudio
            .play()
            .catch(
                () => {}
            );

    } catch (
        error
    ) {

        // Offline and not cached, or a genuine network error.

    }

}


// ============================================================
// IRREGULAR FORM AUDIO
// ============================================================

function getIrregularFormAudioPath(
    form
) {

    const normalizedForm =
        String(
            form ??
            ""
        )
            .trim()
            .replace(
                /\s+/g,
                " "
            );


    const audioFile =
        irregularFormsAudioMap[
            normalizedForm
        ];


    if (
        !audioFile
    ) {

        return null;

    }


    // Audio recorded for cards added later lives in this repo, not in the media bucket.
    if (
        audioFile.startsWith("local:")
    ) {

        return audioFile.slice(6);

    }


    return `${MEDIA_BASE_URL}audio/${audioFile}`;

}


function renderIrregularForm(
    form
) {

    const audioPath =
        getIrregularFormAudioPath(
            form
        );


    return `
        <span class="irregular-word">

            <span class="irregular-word-text">
                ${
                    escapeHtml(
                        form
                    )
                }
            </span>

            ${
                audioPath
                    ? `
                        <button
                            type="button"
                            class="irregular-audio-button"
                            data-audio="${
                                escapeHtml(
                                    audioPath
                                )
                            }"
                            aria-label="Play ${escapeHtml(form)}"
                            title="Play ${escapeHtml(form)}"
                        >
                            🔊
                        </button>
                    `
                    : ""
            }

        </span>
    `;

}


function renderIrregularForms(
    forms
) {

    const normalizedForms =
        Array.isArray(
            forms
        )
            ? forms
            : (
                forms
                    ? [
                        forms
                    ]
                    : []
            );


    return normalizedForms
        .map(
            renderIrregularForm
        )
        .join(
            `<span class="irregular-separator"> / </span>`
        );

}


// ============================================================
// DEFINITION / EXAMPLE AUDIO
// ============================================================

function normalizeAudioText(
    text
) {

    return String(
        text ??
        ""
    )
        .trim()
        .replace(
            /\s+/g,
            " "
        );

}


function getDefinitionAudioPath(
    text
) {

    const normalizedText =
        normalizeAudioText(
            text
        );


    if (
        !normalizedText
    ) {

        return null;

    }


    const audioFile =
        definitionAudioMap[
            normalizedText
        ];


    if (
        !audioFile
    ) {

        return null;

    }


    // Audio recorded for cards added later lives in this repo, not in the media bucket.
    if (
        audioFile.startsWith("local:")
    ) {

        return audioFile.slice(6);

    }


    return `${MEDIA_BASE_URL}audio/${audioFile}`;

}


function getExampleAudioPath(
    text
) {

    const normalizedText =
        normalizeAudioText(
            text
        );


    if (
        !normalizedText
    ) {

        return null;

    }


    const audioFile =
        exampleAudioMap[
            normalizedText
        ];


    if (
        !audioFile
    ) {

        return null;

    }


    // Audio recorded for cards added later lives in this repo, not in the media bucket.
    if (
        audioFile.startsWith("local:")
    ) {

        return audioFile.slice(6);

    }


    return `${MEDIA_BASE_URL}audio/${audioFile}`;

}


// ============================================================
// SHOW CARD
// ============================================================

/** Images of the next 3 cards and audio of the next one, quietly, in the background. */
function prefetchNextCards() {

    for (let k = 1; k <= 3; k++) {

        const next =
            cards[currentIndex + k];

        if (!next) {
            break;
        }

        const image =
            ZWordsSharedStatus.buildImageUrl(next.image);

        if (image) {
            const preload = new Image();
            preload.decoding = "async";
            preload.src = image;
        }

        if (k === 1) {
            const audio = getAudioPath(next);
            if (audio) {
                fetch(audio).catch(() => {});
            }
        }

    }

}


function showCard({
    playAudio = false
} = {}) {

    if (
        !cards.length
        ||
        !cards[
            currentIndex
        ]
    ) {

        return;

    }


    const card =
        cards[
            currentIndex
        ];


    const imagePath =
        mediaUrl(
            ZWordsSharedStatus.buildImageUrl(
                card.image
            )
        );


    const audioPath =
        getAudioPath(
            card
        );


    const isBack =
        currentSide
        ===
        "back";


    const displayedDefinition =
        capitalizeFirstLetter(
            isBack
                ? (
                    card.definition_pt
                    ||
                    "Translation not available yet."
                )
                : (
                    card.definition
                    ||
                    ""
                )
        );


    const definitionAudioPath =
        !isBack
            ? getDefinitionAudioPath(
                card.definition
                ||
                ""
            )
            : null;


    let displayedExample =
        "";


    if (
        isBack
    ) {

        if (
            card.example
        ) {

            displayedExample =
                capitalizeFirstLetter(
                    card.example_pt
                    ||
                    "Translation not available yet."
                );

        }

    } else {

        displayedExample =
            capitalizeFirstLetter(
                card.example
                ||
                ""
            );

    }


    const exampleAudioPath =
        !isBack
            ? getExampleAudioPath(
                card.example
                ||
                ""
            )
            : null;


    const irregularForms =
        currentDeck ===
        "irregulars"

            ? `
                <div class="irregular-forms">

                    <div class="irregular-form">

                        <span class="irregular-form-label">
                            Past Simple
                        </span>

                        <span class="irregular-form-value">
                            ${
                                renderIrregularForms(
                                    card.past_simple
                                    ||
                                    []
                                )
                            }
                        </span>

                    </div>


                    <div class="irregular-form">

                        <span class="irregular-form-label">
                            Past Participle
                        </span>

                        <span class="irregular-form-value">
                            ${
                                renderIrregularForms(
                                    card.past_participle
                                    ||
                                    []
                                )
                            }
                        </span>

                    </div>

                </div>
            `

            : "";


    const partOfSpeech =
        (
            card.part_of_speech
            &&
            currentDeck !==
            "irregulars"
        )
            ? `
                <div class="part-of-speech">
                    ${
                        escapeHtml(
                            card.part_of_speech
                        )
                    }
                </div>
            `
            : "";


    const metaContent =
        currentDeck ===
        "irregulars"
            ? irregularForms
            : partOfSpeech;


    const flipButtonText =
        isBack
            ? "Show English"
            : "Show Translation";


    const mediaContent =
        imagePath
            ? `
                <img
                    class="card-image"
                    onerror="zwImageError(this)"
                    src="${
                        escapeHtml(
                            imagePath
                        )
                    }"
                    alt="${
                        escapeHtml(
                            card.word
                            ||
                            ""
                        )
                    }"
                >
            `
            : `
                <div
                    class="card-image-placeholder"
                ></div>
            `;


    const frequencyRankBadge =
        (
            currentDeck ===
            "words"
            ||
            currentDeck ===
            "irregulars"
        )
        &&
        Number.isInteger(
            Number(
                card.frequency_rank
            )
        )
            ? `
                <div
                    class="frequency-rank-badge"
                    title="Frequency rank among 34,002 words"
                    aria-label="Frequency rank ${
                        Number(
                            card.frequency_rank
                        )
                            .toLocaleString(
                                "en-US"
                            )
                    }"
                >
                    #${
                        Number(
                            card.frequency_rank
                        )
                            .toLocaleString(
                                "en-US"
                            )
                    }
                </div>
            `
            : "";


    app.innerHTML = `

        <div class="card-header">

            <button id="backButton">
                ← Back
            </button>

            <span>
                ${currentIndex + 1}
                /
                ${cards.length}
            </span>

        </div>


        <div class="card-stage">

            <button
                id="previousCardButton"
                class="card-nav-button previous"
                aria-label="Previous card"
                title="Previous card"
            >
                ‹
            </button>


            <article
                class="flashcard ${
                    isBack
                        ? "flashcard-back"
                        : "flashcard-front"
                }"
            >

                <div class="card-media">
                    ${mediaContent}
                    ${frequencyRankBadge}
                </div>


                <div class="card-content">

                    <h1>
                        ${
                            escapeHtml(
                                card.word
                                ||
                                ""
                            )
                        }
                    </h1>


                    <div
                        class="pronunciation-row ${
                            !card.pronunciation
                                ? "audio-only"
                                : ""
                        }"
                    >

                        ${
                            card.pronunciation
                                ? `
                                    <div class="pronunciation">
                                        ${
                                            escapeHtml(
                                                card.pronunciation
                                            )
                                        }
                                    </div>
                                `
                                : ""
                        }

                        ${
                            audioPath
                                ? `
                                    <button
                                        id="audioButton"
                                        class="audio-button"
                                        type="button"
                                        aria-label="Play pronunciation"
                                        title="Play pronunciation"
                                    >
                                        🔊
                                    </button>
                                `
                                : ""
                        }

                    </div>


                    <div class="card-meta-row">
                        ${metaContent}
                    </div>


                    <div class="definition-row">

                        <p class="definition">
                            ${
                                escapeHtml(
                                    displayedDefinition
                                )
                            }
                        </p>

                        ${
                            definitionAudioPath
                                ? `
                                    <button
                                        id="definitionAudioButton"
                                        class="text-audio-button"
                                        type="button"
                                        aria-label="Play definition"
                                        title="Play definition"
                                    >
                                        🔊
                                    </button>
                                `
                                : ""
                        }

                    </div>


                    <div class="example-row">

                        <p class="example">
                            ${
                                displayedExample
                                    ? escapeHtml(
                                        displayedExample
                                    )
                                    : ""
                            }
                        </p>

                        ${
                            (
                                displayedExample
                                &&
                                exampleAudioPath
                            )
                                ? `
                                    <button
                                        id="exampleAudioButton"
                                        class="text-audio-button"
                                        type="button"
                                        aria-label="Play example"
                                        title="Play example"
                                    >
                                        🔊
                                    </button>
                                `
                                : ""
                        }

                    </div>

                    ${
                        renderListenContexts(
                            card,
                            isBack
                        )
                    }

                </div>

            </article>


            <button
                id="nextCardButton"
                class="card-nav-button next"
                aria-label="Next card"
                title="Next card"
            >
                ›
            </button>

        </div>


        <div class="answer-buttons">

            <button
                id="shouldLearnButton"
                class="should-learn-button"
                type="button"
            >
                Should Learn
            </button>

            <button
                id="flipButton"
                class="flip-button"
                type="button"
            >
                ${flipButtonText}
            </button>

            <button
                id="alreadyKnewButton"
                class="already-knew-button"
                type="button"
            >
                Already Knew
            </button>

        </div>
    `;


    document
        .getElementById(
            "backButton"
        )
        ?.addEventListener(
            "click",
            () => {

                if (
                    currentStudyMode
                ) {

                    openStudyMenu(
                        currentDeck
                    );

                } else {

                    goHome();

                }

            }
        );


    document
        .getElementById(
            "previousCardButton"
        )
        ?.addEventListener(
            "click",
            previousCard
        );


    document
        .getElementById(
            "nextCardButton"
        )
        ?.addEventListener(
            "click",
            nextCard
        );


    document
        .getElementById(
            "flipButton"
        )
        ?.addEventListener(
            "click",
            flipCard
        );


    document
        .getElementById(
            "shouldLearnButton"
        )
        ?.addEventListener(
            "click",
            () => {

                const currentCard =
                    cards[
                        currentIndex
                    ];


                if (
                    !currentCard
                ) {

                    return;

                }


                const previousStatus =
                    getCardStatus(
                        currentDeck,
                        currentCard
                    );


                setCardStatus(
                    currentDeck,
                    currentCard,
                    "learning"
                );


                if (
                    !currentStudyMode
                ) {

                    nextCard();

                    return;

                }


                if (
                    previousStatus ===
                    "learning"
                ) {

                    nextCard();

                    return;

                }


                removeCurrentCardFromStudyDeck();

            }
        );


    document
        .getElementById(
            "alreadyKnewButton"
        )
        ?.addEventListener(
            "click",
            () => {

                const currentCard =
                    cards[
                        currentIndex
                    ];


                if (
                    !currentCard
                ) {

                    return;

                }


                const previousStatus =
                    getCardStatus(
                        currentDeck,
                        currentCard
                    );


                setCardStatus(
                    currentDeck,
                    currentCard,
                    "known"
                );


                if (
                    !currentStudyMode
                ) {

                    nextCard();

                    return;

                }


                if (
                    previousStatus ===
                    "known"
                ) {

                    nextCard();

                    return;

                }


                removeCurrentCardFromStudyDeck();

            }
        );


    document
        .querySelectorAll(
            ".irregular-audio-button"
        )
        .forEach(
            button => {

                button
                    .addEventListener(
                        "click",
                        event => {

                            event.stopPropagation();


                            const audioPath =
                                button.dataset
                                    .audio;


                            if (
                                audioPath
                            ) {

                                playCardAudio(
                                    audioPath
                                );

                            }

                        }
                    );

            }
        );


    if (
        definitionAudioPath
    ) {

        document
            .getElementById(
                "definitionAudioButton"
            )
            ?.addEventListener(
                "click",
                event => {

                    event.stopPropagation();


                    playCardAudio(
                        definitionAudioPath
                    );

                }
            );

    }


    if (
        exampleAudioPath
    ) {

        document
            .getElementById(
                "exampleAudioButton"
            )
            ?.addEventListener(
                "click",
                event => {

                    event.stopPropagation();


                    playCardAudio(
                        exampleAudioPath
                    );

                }
            );

    }


    if (
        audioPath
    ) {

        document
            .getElementById(
                "audioButton"
            )
            ?.addEventListener(
                "click",
                event => {

                    event.stopPropagation();


                    playCardAudio(
                        audioPath
                    );

                }
            );

    }


    if (
        playAudio
        &&
        audioPath
    ) {

        setTimeout(
            () =>
                playCardAudio(
                    audioPath
                ),
            30
        );

    }


    // Like open-world games load what is just ahead: the next cards' images
    // (and the next audio) are fetched now, so they appear at once.
    prefetchNextCards();

}


// ============================================================
// FLIP CARD
// ============================================================

function flipCard() {

    currentSide =
        currentSide ===
        "front"
            ? "back"
            : "front";


    showCard({
        playAudio:
            false
    });

}


// ============================================================
// REMOVE CURRENT CARD FROM STUDY DECK
// ============================================================

function removeCurrentCardFromStudyDeck() {

    if (
        !cards.length
    ) {

        return;

    }


    stopCurrentAudio();


    cards.splice(
        currentIndex,
        1
    );


    if (
        !cards.length
    ) {

        openStudyMenu(
            currentDeck
        );

        return;

    }


    if (
        currentIndex >=
        cards.length
    ) {

        currentIndex =
            cards.length -
            1;

    }


    currentSide =
        "front";


    showCard({
        playAudio:
            true
    });

}


// ============================================================
// MOVE CARD
// ============================================================

function moveCard(
    direction
) {

    if (
        !cards.length
    ) {

        return;

    }


    currentIndex =
        (
            currentIndex
            +
            direction
            +
            cards.length
        )
        %
        cards.length;


    currentSide =
        "front";


    showCard({
        playAudio:
            true
    });

}


// ============================================================
// NEXT / PREVIOUS
// ============================================================

function nextCard() {

    moveCard(
        1
    );

}


function previousCard() {

    moveCard(
        -1
    );

}


// ============================================================
// KEYBOARD NAVIGATION
// ============================================================

document.addEventListener(
    "keydown",
    event => {

        const element =
            document.activeElement;


        const typing =
            element
            &&
            (
                element.tagName ===
                "INPUT"
                ||
                element.tagName ===
                "TEXTAREA"
                ||
                element.isContentEditable
            );


        if (
            typing
            ||
            !currentDeck
            ||
            !cards.length
        ) {

            return;

        }


        if (
            event.key ===
            "ArrowRight"
        ) {

            event.preventDefault();

            nextCard();

            return;

        }


        if (
            event.key ===
            "ArrowLeft"
        ) {

            event.preventDefault();

            previousCard();

        }

    }
);


// ============================================================
// PREPARE SEARCH
// ============================================================

async function prepareSearch() {

    if (
        searchReady
        ||
        searchLoading
    ) {

        return;

    }


    searchLoading =
        true;


    searchStatus.textContent =
        "Loading dictionary...";


    try {

        const [
            wordCards,
            phraseCards,
            phrasalVerbCards
        ] =
            await Promise.all(
                [

                    loadDeck(
                        "words"
                    ),

                    loadDeck(
                        "phrases"
                    ),

                    loadDeck(
                        "phrasalVerbs"
                    )

                ]
            );


        searchIndex = [

            ...wordCards.map(
                (
                    card,
                    index
                ) =>
                    createSearchItem(
                        card,
                        "words",
                        index
                    )
            ),

            ...phraseCards.map(
                (
                    card,
                    index
                ) =>
                    createSearchItem(
                        card,
                        "phrases",
                        index
                    )
            ),

            ...phrasalVerbCards.map(
                (
                    card,
                    index
                ) =>
                    createSearchItem(
                        card,
                        "phrasalVerbs",
                        index
                    )
            )

        ];


        searchReady =
            true;


        searchStatus.textContent =
            "";


    } catch (
        error
    ) {

        console.error(
            error
        );


        searchStatus.textContent =
            "Could not load search.";


    } finally {

        searchLoading =
            false;

    }

}


// ============================================================
// SEARCH ITEM
// ============================================================

function createSearchItem(
    card,
    deck,
    index
) {

    return {

        deck,

        index,

        senseId:
            card.sense_id
            ||
            null,

        word:
            card.word
            ||
            "",

        normalizedWord:
            normalizeSearch(
                card.word
                ||
                ""
            ),

        definition:
            card.definition
            ||
            "",

        partOfSpeech:
            card.part_of_speech
            ||
            ""

    };

}


// ============================================================
// SEARCH SCORE
// ============================================================

function getSearchScore(
    item,
    query
) {

    const word =
        item.normalizedWord;


    if (
        word ===
        query
    ) {

        return 0;

    }


    if (
        word.startsWith(
            query
        )
    ) {

        return 1;

    }


    const words =
        word.split(
            " "
        );


    if (
        words.some(
            part =>
                part ===
                query
        )
    ) {

        return 2;

    }


    if (
        words.some(
            part =>
                part.startsWith(
                    query
                )
        )
    ) {

        return 3;

    }


    if (
        word.includes(
            query
        )
    ) {

        return 4;

    }


    return Infinity;

}


// ============================================================
// SEARCH
// ============================================================

function searchCards(
    queryText
) {

    const query =
        normalizeSearch(
            queryText
        );


    if (
        !query
    ) {

        searchResults.innerHTML =
            "";


        searchResults
            .classList
            .remove(
                "visible"
            );


        searchStatus.textContent =
            "";


        return;

    }


    if (
        !searchReady
    ) {

        return;

    }


    const results =
        [];


    for (
        const item
        of searchIndex
    ) {

        const score =
            getSearchScore(
                item,
                query
            );


        if (
            score ===
            Infinity
        ) {

            continue;

        }


        results.push({
            item,
            score
        });


        if (
            results.length >=
            500
        ) {

            break;

        }

    }


    results.sort(
        (
            a,
            b
        ) =>
            a.score
            -
            b.score
            ||
            a.item.word.localeCompare(
                b.item.word,
                "en",
                {
                    sensitivity:
                        "base"
                }
            )
            ||
            a.item.index
            -
            b.item.index
    );


    renderSearchResults(
        results.slice(
            0,
            40
        ),
        query
    );

}


// ============================================================
// RENDER SEARCH RESULTS
// ============================================================

function renderSearchResults(
    results,
    query
) {

    if (
        !results.length
    ) {

        searchResults.innerHTML = `
            <div class="search-empty">
                No word or phrase found for
                "<strong>${
                    escapeHtml(
                        query
                    )
                }</strong>"
            </div>
        `;


        searchResults
            .classList
            .add(
                "visible"
            );


        searchStatus.textContent =
            "0 results";


        return;

    }


    searchStatus.textContent =
        `${results.length}${
            results.length ===
            40
                ? "+"
                : ""
        } result${
            results.length ===
            1
                ? ""
                : "s"
        }`;


    searchResults.innerHTML =
        results
            .map(
                (
                    result,
                    resultIndex
                ) => {

                    const item =
                        result.item;


                    const deckLabel =
                        item.deck ===
                        "words"
                            ? "Word"
                            : "Phrase";


                    return `
                        <button
                            class="search-result"
                            type="button"
                            data-result-index="${
                                resultIndex
                            }"
                        >

                            <span
                                class="search-result-word"
                            >
                                ${
                                    escapeHtml(
                                        item.word
                                    )
                                }
                            </span>

                            <span
                                class="search-result-meta"
                            >

                                <span
                                    class="search-result-type"
                                >
                                    ${deckLabel}
                                </span>

                                ${
                                    item.partOfSpeech
                                        ? `
                                            <span>
                                                ${
                                                    escapeHtml(
                                                        item.partOfSpeech
                                                    )
                                                }
                                            </span>
                                        `
                                        : ""
                                }

                            </span>

                            ${
                                item.definition
                                    ? `
                                        <span
                                            class="search-result-definition"
                                        >
                                            ${
                                                escapeHtml(
                                                    capitalizeFirstLetter(
                                                        item.definition
                                                    )
                                                )
                                            }
                                        </span>
                                    `
                                    : ""
                            }

                        </button>
                    `;

                }
            )
            .join(
                ""
            );


    searchResults
        .classList
        .add(
            "visible"
        );


    searchResults
        .querySelectorAll(
            ".search-result"
        )
        .forEach(
            (
                button,
                resultIndex
            ) => {

                button
                    .addEventListener(
                        "click",
                        () => {

                            const item =
                                results[
                                    resultIndex
                                ].item;


                            recordWordLookup(
                                item.word
                            );


                            openDeck(
                                item.deck,
                                {
                                    index:
                                        item.index,

                                    senseId:
                                        item.senseId
                                }
                            );

                        }
                    );

            }
        );

}


// ============================================================
// SEARCH INPUT
// ============================================================

searchInput?.addEventListener(
    "focus",
    async () => {

        await prepareSearch();


        if (
            searchInput.value.trim()
        ) {

            searchCards(
                searchInput.value
            );

        }

    }
);


searchInput?.addEventListener(
    "input",
    async () => {

        clearTimeout(
            searchTimer
        );


        await prepareSearch();


        searchTimer =
            setTimeout(
                () =>
                    searchCards(
                        searchInput.value
                    ),
                80
            );

    }
);


// ============================================================
// SEARCH ENTER
// ============================================================

searchInput?.addEventListener(
    "keydown",
    event => {

        if (
            event.key !==
            "Enter"
        ) {

            return;

        }


        const firstResult =
            searchResults
                .querySelector(
                    ".search-result"
                );


        if (
            firstResult
        ) {

            event.preventDefault();

            firstResult.click();

        }

    }
);


// ============================================================
// CLOSE SEARCH
// ============================================================

document.addEventListener(
    "click",
    event => {

        if (
            !searchContainer.contains(
                event.target
            )
        ) {

            searchResults
                .classList
                .remove(
                    "visible"
                );

        }

    }
);


// ============================================================
// HIDE SEARCH
// ============================================================

function hideSearch() {

    searchContainer.style.display =
        "none";


    searchResults
        .classList
        .remove(
            "visible"
        );

}


// ============================================================
// OFFLINE DOWNLOAD
// ============================================================

const OFFLINE_MEDIA_CACHE =
    "zwords-media-v1";

const OFFLINE_STATIC_CACHE =
    "zwords-static-vb8139e8b5a";

const OFFLINE_PROGRESS_KEY =
    "zwords_offline_packages_v1";

const OFFLINE_COMPLETE_MARKER =
    "./__zwords_offline_complete_v1__";

let offlineDownloadRunning =
    false;

// ============================================================
// OFFLINE CORE FILES
// ============================================================

const OFFLINE_CORE_FILES = [

    "./index.html",
    "./style.css",
    "./app.js",
    "./manifest.json",
    "./offline-manifest.json",
    "./libs/fflate.min.js",
    "./shared/word-status.js",

    "./data/parts/02_cards_words.parts.json",
    "./data/parts/02_cards_words.0.txt",
    "./data/parts/02_cards_words.1.txt",
    "./data/parts/02_cards_words.2.txt",
    "./data/parts/02_cards_words.3.txt",
    "./data/03_cards_phrases.json",
    "./data/04_cards_irregular_verbs.json",
    "./data/05_cards_phrasal_verbs.json",

    "./data/audio_map.json",
    "./data/irregular_forms_audio_map.json",
    "./data/definition_audio_map.json",
    "./data/example_audio_map.json",

    "./icons/icon-180.png",
    "./icons/icon-192.png",
    "./icons/icon-512.png"

];

// ============================================================
// OFFLINE PROGRESS
// ============================================================

function getOfflineCompletedPackages() {

    try {

        const saved =
            localStorage.getItem(
                OFFLINE_PROGRESS_KEY
            );


        if (
            !saved
        ) {

            return new Set();

        }


        const parsed =
            JSON.parse(
                saved
            );


        return new Set(
            Array.isArray(
                parsed
            )
                ? parsed
                : []
        );


    } catch (
        error
    ) {

        console.error(
            "Could not read offline progress:",
            error
        );


        return new Set();

    }

}


function saveOfflineCompletedPackages(
    completed
) {

    try {

        localStorage.setItem(
            OFFLINE_PROGRESS_KEY,
            JSON.stringify(
                [
                    ...completed
                ]
            )
        );


    } catch (
        error
    ) {

        console.error(
            "Could not save offline progress:",
            error
        );

    }

}


// ============================================================
// OFFLINE COMPLETE MARKER
// ============================================================

async function hasOfflineCompleteMarker() {

    try {

        const cache =
            await caches.open(
                OFFLINE_STATIC_CACHE
            );


        const marker =
            await cache.match(
                OFFLINE_COMPLETE_MARKER,
                {
                    ignoreSearch:
                        true
                }
            );


        return Boolean(
            marker
        );


    } catch (
        error
    ) {

        console.error(
            "Could not check offline marker:",
            error
        );


        return false;

    }

}


async function saveOfflineCompleteMarker() {

    const cache =
        await caches.open(
            OFFLINE_STATIC_CACHE
        );


    const markerData = {

        complete:
            true,

        installedAt:
            new Date()
                .toISOString(),

        mediaCache:
            OFFLINE_MEDIA_CACHE,

        staticCache:
            OFFLINE_STATIC_CACHE

    };


    await cache.put(
        OFFLINE_COMPLETE_MARKER,
        new Response(
            JSON.stringify(
                markerData
            ),
            {
                headers: {
                    "Content-Type":
                        "application/json"
                }
            }
        )
    );

}


// ============================================================
// REMOVE OFFLINE COMPLETE MARKER
// ============================================================

async function removeOfflineCompleteMarker() {

    try {

        const cache =
            await caches.open(
                OFFLINE_STATIC_CACHE
            );


        await cache.delete(
            OFFLINE_COMPLETE_MARKER,
            {
                ignoreSearch:
                    true
            }
        );


    } catch (
        error
    ) {

        console.error(
            "Could not remove offline marker:",
            error
        );

    }

}


// ============================================================
// CONTENT TYPE
// ============================================================

function getOfflineContentType(
    filename
) {

    const lower =
        filename.toLowerCase();


    if (
        lower.endsWith(
            ".webp"
        )
    ) {

        return "image/webp";

    }


    if (
        lower.endsWith(
            ".png"
        )
    ) {

        return "image/png";

    }


    if (
        lower.endsWith(
            ".jpg"
        )
        ||
        lower.endsWith(
            ".jpeg"
        )
    ) {

        return "image/jpeg";

    }


    if (
        lower.endsWith(
            ".mp3"
        )
    ) {

        return "audio/mpeg";

    }


    if (
        lower.endsWith(
            ".m4a"
        )
    ) {

        return "audio/mp4";

    }


    if (
        lower.endsWith(
            ".wav"
        )
    ) {

        return "audio/wav";

    }


    if (
        lower.endsWith(
            ".ogg"
        )
    ) {

        return "audio/ogg";

    }


    if (
        lower.endsWith(
            ".json"
        )
    ) {

        return "application/json";

    }


    return "application/octet-stream";

}


// ============================================================
// FORMAT SIZE
// ============================================================

function formatOfflineBytes(
    bytes
) {

    const gb =
        bytes
        /
        1024
        /
        1024
        /
        1024;


    if (
        gb >= 1
    ) {

        return `${gb.toFixed(2)} GB`;

    }


    return `${
        (
            bytes
            /
            1024
            /
            1024
        ).toFixed(1)
    } MB`;

}

// ============================================================
// INSTALL CORE FILES
// ============================================================

async function installOfflineCore(
    status
) {

    const cache =
        await caches.open(
            OFFLINE_STATIC_CACHE
        );


    for (
        let i = 0;
        i < OFFLINE_CORE_FILES.length;
        i++
    ) {

        const file =
            OFFLINE_CORE_FILES[
                i
            ];


        status.textContent =
            `Preparing app ${
                i + 1
            } / ${
                OFFLINE_CORE_FILES.length
            }`;


        // ====================================================
        // ALREADY CACHED
        // ====================================================

        const cached =
            await cache.match(
                file,
                {
                    ignoreSearch:
                        true
                }
            );


        if (
            cached
        ) {

            console.log(
                "Core file already cached:",
                file
            );

            continue;

        }


        // ====================================================
        // DOWNLOAD WITH RETRY
        // ====================================================

        let lastError =
            null;

        let installed =
            false;


        for (
            let attempt = 1;
            attempt <= 4;
            attempt++
        ) {

            try {

                status.textContent =
                    `Preparing app ${
                        i + 1
                    } / ${
                        OFFLINE_CORE_FILES.length
                    } • attempt ${attempt}`;


                const response =
                    await fetch(
                        file
                    );


                if (
                    !response.ok
                ) {

                    throw new Error(
                        `HTTP ${response.status}`
                    );

                }


                await cache.put(
                    file,
                    response.clone()
                );


                installed =
                    true;


                console.log(
                    "Core file installed:",
                    file
                );


                break;


            } catch (
                error
            ) {

                lastError =
                    error;


                console.warn(
                    `Core file ${file}, attempt ${attempt} failed:`,
                    error
                );


                if (
                    attempt < 4
                ) {

                    status.textContent =
                        `Retrying ${
                            file
                        } • attempt ${
                            attempt + 1
                        } / 4`;


                    await new Promise(
                        resolve =>
                            setTimeout(
                                resolve,
                                attempt * 2000
                            )
                    );

                }

            }

        }


        if (
            !installed
        ) {

            throw new Error(
                `Could not install core file: ${file} · ${
                    lastError?.message
                    ||
                    "Unknown error"
                }`
            );

        }

    }

}


// ============================================================
// DOWNLOAD ONE PACKAGE
// ============================================================

async function downloadOfflinePackage(
    pkg,
    onProgress
) {

    let lastError =
        null;


    for (
        let attempt = 1;
        attempt <= 4;
        attempt++
    ) {

        try {

            // Odd attempts: the usual address (unless it is known to be
            // blocked); even attempts: the identical copy on GitHub.
            const useBackup =
                (attempt % 2 === 0) !== mediaUseFallback();

            const response =
                await fetch(
                    useBackup
                        ? githubPackageUrl(pkg)
                        : pkg.url
                );


            if (
                !response.ok
            ) {

                throw new Error(
                    `HTTP ${response.status}`
                );

            }


            if (
                !response.body
            ) {

                throw new Error(
                    "Streaming unavailable"
                );

            }


            const reader =
                response.body
                    .getReader();


            const chunks =
                [];


            let received =
                0;


            while (
                true
            ) {

                const {
                    done,
                    value
                } =
                    await reader.read();


                if (
                    done
                ) {

                    break;

                }


                chunks.push(
                    value
                );


                received +=
                    value.byteLength;


                onProgress(
                    received
                );

            }


            return new Blob(
                chunks,
                {
                    type:
                        "application/zip"
                }
            );


        } catch (
            error
        ) {

            lastError =
                error;


            console.warn(
                `Package ${
                    pkg.id
                }, attempt ${
                    attempt
                } failed:`,
                error
            );


            if (
                attempt < 4
            ) {

                await new Promise(
                    resolve =>
                        setTimeout(
                            resolve,
                            attempt * 2000
                        )
                );

            }

        }

    }


    throw lastError;

}


// ============================================================
// INSTALL PACKAGE
// ============================================================

async function installOfflinePackage(
    zipBlob,
    pkg,
    status
) {

    const zipBuffer =
        await zipBlob
            .arrayBuffer();


    status.textContent =
        `Unpacking ${pkg.id}...`;


    const unzipped =
        fflate.unzipSync(
            new Uint8Array(
                zipBuffer
            )
        );


    const entries =
        Object.entries(
            unzipped
        );


    if (
        !entries.length
    ) {

        throw new Error(
            `Package ${pkg.id} is empty.`
        );

    }


    const cache =
        await caches.open(
            OFFLINE_MEDIA_CACHE
        );


    let installed =
        0;


    for (
        const [
            filename,
            fileData
        ]
        of entries
    ) {

        if (
            filename.endsWith(
                "/"
            )
        ) {

            continue;

        }


        const cleanFilename =
            filename.replace(
                /^\.?\//,
                ""
            );


        const fileUrl =
            new URL(
                cleanFilename,
                MEDIA_BASE_URL
            ).href;


        const response =
            new Response(
                fileData,
                {
                    headers: {
                        "Content-Type":
                            getOfflineContentType(
                                cleanFilename
                            )
                    }
                }
            );


        try {

            await cache.put(
                fileUrl,
                response
            );


        } catch (
            error
        ) {

            if (
                error?.name ===
                "QuotaExceededError"
            ) {

                throw new Error(
                    "Storage limit reached on this device."
                );

            }


            throw error;

        }


        installed++;


        if (
            installed % 100 === 0
            ||
            installed === entries.length
        ) {

            status.textContent =
                `Installing ${pkg.id}: ${
                    installed.toLocaleString(
                        "en-US"
                    )
                } / ${
                    entries.length.toLocaleString(
                        "en-US"
                    )
                }`;

        }

    }


    if (
        Number(
            pkg.fileCount
        ) > 0
        &&
        installed !==
        Number(
            pkg.fileCount
        )
    ) {

        throw new Error(
            `Package ${pkg.id} installed ${installed} files, expected ${pkg.fileCount}.`
        );

    }


    return installed;

}


// ============================================================
// INITIALIZE OFFLINE DOWNLOAD
// ============================================================

/**
 * The one-time download only works while the ZWords tab is on screen. In
 * another tab or app it pauses: unpacking packages is heavy and would slow
 * down whatever is being used (e.g. the radio's on-device captions).
 */
function waitWhileHidden(
    status
) {

    if (
        !document.hidden
    ) {

        return Promise.resolve();

    }

    const previous =
        status?.textContent;

    if (status) {
        status.textContent =
            "Paused while ZWords is not on screen. It continues when you come back.";
    }

    return new Promise(
        resolve => {

            const onChange = () => {

                if (
                    document.hidden
                ) {

                    return;

                }

                document.removeEventListener(
                    "visibilitychange",
                    onChange
                );

                if (status && previous) {
                    status.textContent =
                        previous;
                }

                resolve();

            };

            document.addEventListener(
                "visibilitychange",
                onChange
            );

        }
    );

}


/** Identical copy of an offline package in the repository's "media" branch. */
function githubPackageUrl(pkg) {

    return "https://raw.githubusercontent.com/AndrezaFerreira/zwords/media/packages/" +
        String(pkg.url).split("/").pop();

}


/** iPhone/iPad (Safari engine): the full 8 GB download makes it slow and hot. */
function isAppleMobile() {

    return /iPhone|iPad|iPod/.test(navigator.userAgent)
        || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

}


/**
 * On iPhone the one-time download is off, and what an earlier version
 * downloaded is removed once (≈300,000 files / 8 GB made Safari slow and the
 * phone hot). Images and audio then load one by one, when their card shows.
 * The vocabulary, books and progress live elsewhere and are not touched.
 */
async function freeAppleOfflineDownload() {

    let done = false;

    try {
        done = localStorage.getItem("zwords_offline_freed_v2") === "1";
    } catch (error) {
        done = false;
    }

    if (done) {
        return;
    }

    try {
        await caches.delete(OFFLINE_MEDIA_CACHE);
        await removeOfflineCompleteMarker();
        localStorage.removeItem(OFFLINE_PROGRESS_KEY);
        localStorage.removeItem("zwords_offline_done");
        localStorage.setItem("zwords_offline_freed_v2", "1");
    } catch (error) {
        console.warn("Could not free the offline download:", error);
    }

}


async function initializeOfflineTest() {

    // No full download on any device anymore: images and audio come one by
    // one (the next cards ahead of time), from whichever address works, and
    // only the last ~2,000 stay saved. Whatever an earlier version
    // downloaded (8 GB) is removed by itself, nobody has to do anything.
    if (
        true
    ) {

        const banner =
            document.getElementById(
                "autoDownload"
            );

        if (banner) {
            banner.hidden = true;
        }

        // Let the page show first, then free the space in the background.
        setTimeout(
            freeAppleOfflineDownload,
            1500
        );

        return;

    }

    const button =
        document.getElementById(
            "offlineTestButton"
        );


    const status =
        document.getElementById(
            "offlineTestStatus"
        );


    const progressBar =
        document.getElementById(
            "offlineTestProgressBar"
        );


    if (
        !button
        ||
        !status
        ||
        !progressBar
    ) {

        return;

    }


    // ========================================================
    // ALREADY FULLY INSTALLED
    // ========================================================

    const banner =
        document.getElementById(
            "autoDownload"
        );

    if (
        await hasOfflineCompleteMarker()
    ) {

        try {
            localStorage.setItem("zwords_offline_done", "1");
        } catch (error) {
            // ignore
        }

        if (banner) {
            banner.hidden = true;           // done once: never shown again
        }

        progressBar.style.width =
            "100%";


        status.textContent =
            "Offline installation complete";


        button.textContent =
            "Offline Content Installed";


        button.disabled =
            true;


        return;

    }


    // ========================================================
    // PARTIAL INSTALLATION
    // ========================================================

    const previousCompleted =
        getOfflineCompletedPackages();


    if (
        previousCompleted.size
    ) {

        status.textContent =
            `${
                previousCompleted.size
            } packages already installed. Tap to resume.`;

    }


    // ========================================================
    // DOWNLOAD BUTTON
    // ========================================================

    button.addEventListener(
        "click",
        async () => {

            if (
                offlineDownloadRunning
            ) {

                return;

            }


            offlineDownloadRunning =
                true;


            button.disabled =
                true;


            try {

                // ====================================================
                // PERSISTENT STORAGE
                // ====================================================

                if (
                    navigator.storage
                    ?.persist
                ) {

                    try {

                        const persisted =
                            await navigator.storage
                                .persist();


                        console.log(
                            "Persistent storage:",
                            persisted
                        );


                    } catch (
                        error
                    ) {

                        console.warn(
                            "Persistent storage unavailable:",
                            error
                        );

                    }

                }


                // ====================================================
                // INSTALLATION IS NOT COMPLETE YET
                // ====================================================

                await removeOfflineCompleteMarker();


                // ====================================================
                // CORE APP
                // ====================================================

                await waitWhileHidden(
                    status
                );

                status.textContent =
                    "Preparing ZWords for offline use...";


                await installOfflineCore(
                    status
                );


                // ====================================================
                // MANIFEST
                // ====================================================

                status.textContent =
                    "Loading offline package list...";


                const manifestResponse =
                    await fetch(
                        "offline-manifest.json"
                    );


                if (
                    !manifestResponse.ok
                ) {

                    throw new Error(
                        `Manifest HTTP ${
                            manifestResponse.status
                        }`
                    );

                }


                const manifest =
                    await manifestResponse
                        .json();


                const packages =
                    manifest.packages;


                if (
                    !Array.isArray(
                        packages
                    )
                    ||
                    !packages.length
                ) {

                    throw new Error(
                        "Offline manifest contains no packages."
                    );

                }


                const completed =
                    getOfflineCompletedPackages();


                // ====================================================
                // REMOVE INVALID OLD PACKAGE IDS
                // ====================================================

                const validPackageIds =
                    new Set(
                        packages.map(
                            pkg =>
                                pkg.id
                        )
                    );


                for (
                    const packageId
                    of [
                        ...completed
                    ]
                ) {

                    if (
                        !validPackageIds.has(
                            packageId
                        )
                    ) {

                        completed.delete(
                            packageId
                        );

                    }

                }


                saveOfflineCompletedPackages(
                    completed
                );


                // ====================================================
                // TOTAL SIZE
                // ====================================================

                const totalBytes =
                    packages.reduce(
                        (
                            sum,
                            pkg
                        ) =>
                            sum
                            +
                            Number(
                                pkg.sizeBytes
                                ||
                                0
                            ),
                        0
                    );


                let completedBytes =
                    packages.reduce(
                        (
                            sum,
                            pkg
                        ) =>
                            completed.has(
                                pkg.id
                            )
                                ? sum
                                    +
                                    Number(
                                        pkg.sizeBytes
                                        ||
                                        0
                                    )
                                : sum,
                        0
                    );


                let completedFiles =
                    packages.reduce(
                        (
                            sum,
                            pkg
                        ) =>
                            completed.has(
                                pkg.id
                            )
                                ? sum
                                    +
                                    Number(
                                        pkg.fileCount
                                        ||
                                        0
                                    )
                                : sum,
                        0
                    );


                // ====================================================
                // INITIAL PROGRESS
                // ====================================================

                if (
                    totalBytes > 0
                ) {

                    const initialPercent =
                        (
                            completedBytes
                            /
                            totalBytes
                        )
                        *
                        100;


                    progressBar.style.width =
                        `${
                            Math.min(
                                100,
                                initialPercent
                            ).toFixed(
                                2
                            )
                        }%`;

                }


                // ====================================================
                // PACKAGES
                //
                // Each package still gets its own internal retry (see
                // downloadOfflinePackage). On top of that, a package that
                // keeps failing does NOT stop the whole run anymore -- it
                // is set aside and the loop moves on to the next package,
                // so one bad/blocked package never blocks the other ~440.
                // Left-over packages are retried automatically in extra
                // rounds (with a pause between rounds) before finally
                // giving up and asking the user to tap again.
                // ====================================================

                async function downloadAndInstallPackage(pkg, index) {

                    await waitWhileHidden(
                        status
                    );

                    let currentBytes = 0;

                    status.textContent =
                        `Package ${index + 1} / ${packages.length}: ${pkg.id}`;

                    const zipBlob =
                        await downloadOfflinePackage(
                            pkg,
                            received => {

                                currentBytes = received;

                                const overallBytes =
                                    completedBytes + currentBytes;

                                const percent =
                                    totalBytes
                                        ? (overallBytes / totalBytes) * 100
                                        : 0;

                                progressBar.style.width =
                                    `${Math.min(100, percent).toFixed(2)}%`;

                                status.textContent =
                                    `${percent.toFixed(2)}% • ` +
                                    `${formatOfflineBytes(overallBytes)} / ` +
                                    `${formatOfflineBytes(totalBytes)} • ${pkg.id}`;

                            }
                        );

                    // INSTALL PACKAGE CONTENT

                    const installedFiles =
                        await installOfflinePackage(zipBlob, pkg, status);

                    // PACKAGE COMPLETE

                    completed.add(pkg.id);

                    saveOfflineCompletedPackages(completed);

                    completedBytes +=
                        Number(pkg.sizeBytes || zipBlob.size);

                    completedFiles += installedFiles;

                    const completedPercent =
                        totalBytes
                            ? (completedBytes / totalBytes) * 100
                            : 100;

                    progressBar.style.width =
                        `${Math.min(100, completedPercent).toFixed(2)}%`;

                    status.textContent =
                        `${completed.size} / ${packages.length} packages installed`;

                }


                let pendingPackages =
                    packages
                        .map((pkg, index) => ({ pkg, index }))
                        .filter(({ pkg }) => !completed.has(pkg.id));

                const MAX_AUTO_RETRY_ROUNDS = 6;

                const RETRY_ROUND_DELAY_MS = 15000;

                for (
                    let round = 1;
                    round <= MAX_AUTO_RETRY_ROUNDS && pendingPackages.length;
                    round++
                ) {

                    const stillFailing = [];

                    for (const { pkg, index } of pendingPackages) {

                        try {

                            await downloadAndInstallPackage(pkg, index);

                        } catch (error) {

                            console.warn(
                                `Package ${pkg.id} failed on round ${round}:`,
                                error
                            );

                            stillFailing.push({ pkg, index });

                        }

                    }

                    pendingPackages = stillFailing;

                    if (
                        pendingPackages.length
                        &&
                        round < MAX_AUTO_RETRY_ROUNDS
                    ) {

                        status.textContent =
                            `${pendingPackages.length} package(s) failed, ` +
                            `retrying automatically in ` +
                            `${RETRY_ROUND_DELAY_MS / 1000}s...`;

                        await new Promise(
                            resolve => setTimeout(resolve, RETRY_ROUND_DELAY_MS)
                        );

                    }

                }

                if (pendingPackages.length) {

                    throw new Error(
                        `${pendingPackages.length} package(s) still failing ` +
                        `after ${MAX_AUTO_RETRY_ROUNDS} automatic retry rounds.`
                    );

                }


                // ====================================================
                // VERIFY ALL PACKAGES COMPLETED
                // ====================================================

                if (
                    completed.size !==
                    packages.length
                ) {

                    throw new Error(
                        `Offline installation incomplete: ${completed.size} / ${packages.length} packages.`
                    );

                }


                // ====================================================
                // VERIFY EXPECTED MEDIA FILE COUNT
                // ====================================================

                const expectedMediaFiles =
                    packages.reduce(
                        (
                            sum,
                            pkg
                        ) =>
                            sum
                            +
                            Number(
                                pkg.fileCount
                                ||
                                0
                            ),
                        0
                    );


                if (
                    completedFiles !==
                    expectedMediaFiles
                ) {

                    throw new Error(
                        `Offline media count mismatch: ${completedFiles} installed, ${expectedMediaFiles} expected.`
                    );

                }


                // ====================================================
                // COMPLETE
                // ====================================================

                await saveOfflineCompleteMarker();

                try {
                    localStorage.setItem("zwords_offline_done", "1");
                } catch (error) {
                    // ignore
                }


                progressBar.style.width =
                    "100%";


                status.textContent =
                    `Done: ${
                        completedFiles.toLocaleString(
                            "en-US"
                        )
                    } images and audio saved on this phone.`;


                button.textContent =
                    "Offline Content Installed";


                button.disabled =
                    true;


                console.log(
                    "Offline installation complete:",
                    {
                        packages:
                            completed.size,

                        mediaFiles:
                            completedFiles,

                        totalBytes:
                            totalBytes,

                        mediaCache:
                            OFFLINE_MEDIA_CACHE,

                        staticCache:
                            OFFLINE_STATIC_CACHE
                    }
                );


            } catch (
                error
            ) {

                console.error(
                    "Offline installation failed:",
                    error
                );


                status.textContent =
                    "Download paused. It continues by itself in a moment.";


            } finally {

                offlineDownloadRunning =
                    false;


                if (
                    !await hasOfflineCompleteMarker()
                ) {

                    button.disabled =
                        false;

                    // Stopped (network, phone asleep…): continue by itself later.
                    setTimeout(
                        () => startAutoDownload(button, status),
                        2 * 60 * 1000
                    );

                } else if (banner) {

                    setTimeout(
                        () => { banner.hidden = true; },
                        5000
                    );

                }

            }

        }
    );


    // ========================================================
    // AUTOMATIC: starts by itself the first time, no tap needed
    // ========================================================

    if (banner) {
        banner.hidden = false;
    }

    setTimeout(
        () => startAutoDownload(button, status),
        2500
    );

}


/**
 * Starts (or resumes) the one-time download of every image and audio.
 * On mobile data it waits for Wi-Fi when the phone says so (Android),
 * so nobody's data plan is used up by surprise.
 */
function startAutoDownload(
    button,
    status
) {

    if (
        offlineDownloadRunning
        ||
        button.disabled
    ) {

        return;

    }

    if (
        document.hidden
    ) {

        document.addEventListener(
            "visibilitychange",
            () => startAutoDownload(button, status),
            { once: true }
        );

        return;

    }

    const connection =
        navigator.connection;

    if (
        connection
        &&
        (connection.type === "cellular" || connection.saveData)
    ) {

        status.textContent =
            "Waiting for Wi-Fi to download images and audio (8 GB)…";

        connection.addEventListener?.(
            "change",
            () => startAutoDownload(button, status),
            { once: true }
        );

        return;

    }

    button.click();

}


// ============================================================
// INITIALIZE OFFLINE DOWNLOAD
// ============================================================

if (
    document.readyState ===
    "loading"
) {

    document.addEventListener(
        "DOMContentLoaded",
        initializeOfflineTest
    );

} else {

    initializeOfflineTest();

}


// ============================================================
// FFLATE CHECK
// ============================================================

console.log(
    "fflate loaded:",
    typeof fflate !==
    "undefined"
);


// ============================================================
// HOME
// ============================================================

function goHome() {

    stopCurrentAudio();

    location.reload();

}