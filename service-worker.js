// ============================================================
// ZWORDS SERVICE WORKER
// ============================================================

const STATIC_CACHE =
    "zwords-static-v20261128-listen687";

// v2: a small cache of the last ~2,000 files used. The old v1 (the full
// 8 GB download, ~300,000 files) is deleted on activate for everyone: it made
// phones slow and hot.
const MEDIA_CACHE =
    "zwords-media-v2";

// Word clips (ear_w/, data/game/ptw/): named by their content, so they never go stale and are
// kept across app updates.
const CLIP_CACHE =
    "zwords-clips-v1";

// Must match MEDIA_BASE_URL in app.js exactly -- images/audio are
// hosted on R2 (cross-origin), not this same origin.
const MEDIA_BASE_URL =
    "https://pub-278133aaa2ee4e8c96dc7c89f8a6ef6e.r2.dev/";


// ============================================================
// INSTALL
// ============================================================

self.addEventListener(
    "install",
    event => {

        event.waitUntil(
            self.skipWaiting()
        );

    }
);


// ============================================================
// ACTIVATE
// ============================================================

self.addEventListener(
    "activate",
    event => {

        event.waitUntil(
            (async () => {

                const validCaches = [
                    STATIC_CACHE,
                    MEDIA_CACHE,
                    CLIP_CACHE,
                    // app.js OFFLINE_STATIC_CACHE: holds the "everything
                    // downloaded" marker -- never wiped by an app update.
                    "zwords-static-vb8139e8b5a"
                ];


                const cacheNames =
                    await caches.keys();


                await Promise.all(
                    cacheNames.map(
                        cacheName => {

                            if (
                                cacheName.startsWith(
                                    "zwords-"
                                )
                                &&
                                !validCaches.includes(
                                    cacheName
                                )
                            ) {

                                return caches.delete(
                                    cacheName
                                );

                            }


                            return Promise.resolve();

                        }
                    )
                );


                await self.clients.claim();

            })()
        );

    }
);


// ============================================================
// FETCH
// ============================================================

self.addEventListener(
    "fetch",
    event => {

        if (
            event.request.method
            !==
            "GET"
        ) {
            return;
        }


        const requestURL =
            new URL(
                event.request.url
            );


        // ====================================================
        // R2-HOSTED MEDIA (IMAGES + AUDIO)
        // Cache first. Checked before the same-origin bailout
        // below because R2 is a different origin from this app.
        // Zip packages live under the same R2 bucket but are
        // never cached here -- only unzipped/cached via the
        // bulk offline-install flow in app.js.
        // ====================================================

        // Backup address of the same media (when *.r2.dev is blocked).
        if (
            requestURL.href.startsWith(
                "https://zwords-translate.zwords-api.workers.dev/media/"
            )
            ||
            (
                requestURL.origin === self.location.origin
                &&
                requestURL.pathname.startsWith("/api/media/")
            )
        ) {

            event.respondWith(
                mediaRequest(
                    event.request
                )
            );

            return;
        }


        if (
            requestURL.href.startsWith(
                MEDIA_BASE_URL
            )
            &&
            !requestURL.pathname.includes(
                "/packages/"
            )
        ) {

            event.respondWith(
                mediaRequest(
                    event.request
                )
            );

            return;
        }


        if (
            requestURL.origin
            !==
            self.location.origin
        ) {
            return;
        }


        // Word clips (ear_w/): named by their content, so each URL is cached once and
        // then plays offline and at once.
        // (also the two-pronunciation clips, data/game/het/, which are versioned by ?v=)
        if (requestURL.pathname.includes("/ear_w/") || requestURL.pathname.includes("/data/game/ptw/") || requestURL.pathname.includes("/data/game/het/")) {
            event.respondWith(clipRequest(event.request));
            return;
        }


        // Palavras (ear training): long audio blocks streamed with Range
        // requests -- straight from the network, never cached here.
        if (
            requestURL.pathname.includes("/ear/") ||
            requestURL.pathname.includes("/ear_pt/") ||
            requestURL.pathname.includes("/media/families/")
        ) {
            return;
        }


        const pathname =
            requestURL.pathname;


        // ====================================================
        // JSON DATA
        // Cache first with ignoreSearch
        // ====================================================

        // ====================================================
        // "OUVIR" DICTIONARY: versioned URLs (?v=), cached per
        // exact URL so a new version is always downloaded.
        // ====================================================

        if (
            pathname.includes(
                "/data/listen/"
            )
            ||
            pathname.includes(
                "/data/game/"
            )
        ) {

            event.respondWith(
                versionedRequest(
                    event.request
                )
            );

            return;
        }


        if (
            pathname.includes(
                "/data/"
            )
            &&
            pathname.endsWith(
                ".json"
            )
        ) {

            event.respondWith(
                staticRequest(
                    event.request
                )
            );

            return;
        }


        // ====================================================
        // APP CODE (ZWords + Ouvir): network first, so fixes reach phones
        // right away; the cached copy is only an offline fallback.
        // ====================================================

        if (
            /\/(listen\.(js|css|webmanifest)|speak\.(js|css)|game\.(js|css)|families\.(js|css)|quiz\.(js|css)|speak-worker\.js|app\.js|asr-worker\.js|style\.css|shared\/[^/]+\.js)$/.test(
                pathname
            )
            ||
            pathname.endsWith(
                "/data/listen/phrasal.json"
            )
        ) {

            event.respondWith(
                networkFirstRequest(
                    event.request
                )
            );

            return;
        }


        // Speech model files: Transformers.js keeps its own copy, don't duplicate.
        if (
            pathname.includes(
                "/models/"
            )
            ||
            pathname.includes(
                "/libs/transformers/"
            )
            ||
            // Tesseract keeps the OCR language file in its own cache.
            pathname.includes(
                "/libs/tesseract/lang/"
            )
        ) {
            return;
        }


        // ====================================================
        // PAGE NAVIGATION
        // ====================================================

        if (
            event.request.mode
            ===
            "navigate"
        ) {

            event.respondWith(
                navigationRequest(
                    event.request
                )
            );

            return;
        }


        // ====================================================
        // STATIC FILES
        // ====================================================

        event.respondWith(
            staticRequest(
                event.request
            )
        );

    }
);


// ============================================================
// MEDIA REQUEST
// ============================================================

// ------------------------------------------------------------
// Media: phone copy → usual address → backup address → the file
// read straight out of its package on GitHub (HTTP Range), which
// works even where *.r2.dev and *.workers.dev are blocked.
// ------------------------------------------------------------

const MEDIA_BACKUP_URL =
    "https://zwords-translate.zwords-api.workers.dev/media/";

const MEDIA_MAX_FILES = 2000;

let primaryDownUntil = 0;
let backupDownUntil = 0;
let mediaIndexPromise = null;
let mediaPuts = 0;
const centralDirectories = new Map();

const MEDIA_TYPES = {
    webp: "image/webp", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
    gif: "image/gif", mp3: "audio/aac", m4a: "audio/mp4", ogg: "audio/ogg", wav: "audio/wav"
};


/** "images/x.webp" for any of the addresses a media file can be asked by. */
function mediaPathOf(url) {

    if (url.href.startsWith(MEDIA_BASE_URL)) return url.pathname.replace(/^\//, "");
    if (url.href.startsWith(MEDIA_BACKUP_URL)) return url.pathname.slice("/media/".length);
    if (url.origin === self.location.origin && url.pathname.startsWith("/api/media/")) {
        return url.pathname.slice("/api/media/".length);
    }
    return null;

}


async function fetchWithin(url, ms, init = {}) {

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);

    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }

}


function mediaIndex() {

    if (!mediaIndexPromise) {
        mediaIndexPromise = fetch(new URL("data/media-index.json?v=28", self.location.href))
            .then(response => {
                if (!response.ok) throw new Error("media index " + response.status);
                return response.json();
            })
            .catch(error => {
                mediaIndexPromise = null;
                throw error;
            });
    }

    return mediaIndexPromise;

}


/** name → { offset, size, nameLength } of one package, read once with a Range request. */
function centralDirectory(row, base) {

    const [file, , , offset, size] = row;

    if (!centralDirectories.has(file)) {
        centralDirectories.set(file, (async () => {
            const response = await fetchWithin(base + file, 20000, {
                headers: { Range: `bytes=${offset}-${offset + size - 1}` }
            });
            if (response.status !== 206 && !response.ok) throw new Error("directory " + response.status);
            const bytes = new Uint8Array(await response.arrayBuffer());
            const view = new DataView(bytes.buffer);
            const decoder = new TextDecoder();
            const entries = new Map();
            let p = 0;
            while (p + 46 <= bytes.length && view.getUint32(p, true) === 0x02014b50) {
                const compressed = view.getUint32(p + 20, true);
                const nameLength = view.getUint16(p + 28, true);
                const extraLength = view.getUint16(p + 30, true);
                const commentLength = view.getUint16(p + 32, true);
                const local = view.getUint32(p + 42, true);
                const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLength));
                entries.set(name, { offset: local, size: compressed, nameLength });
                p += 46 + nameLength + extraLength + commentLength;
            }
            return entries;
        })().catch(error => {
            centralDirectories.delete(file);
            throw error;
        }));
    }

    return centralDirectories.get(file);

}


/** One image/audio read out of its package on GitHub (files are stored, not compressed). */
async function mediaFromGitHub(path) {

    const index = await mediaIndex();
    const wanted = path.toLowerCase();
    const rows = index.packages;
    let low = 0;
    let high = rows.length - 1;
    let found = null;

    while (low <= high) {
        const mid = (low + high) >> 1;
        if (rows[mid][1].toLowerCase() <= wanted) {
            found = rows[mid];
            low = mid + 1;
        } else {
            high = mid - 1;
        }
    }

    if (!found || wanted > found[2].toLowerCase()) return null;

    const entry = (await centralDirectory(found, index.base)).get(path);
    if (!entry) return null;

    // Local header (30 bytes + name + extra) followed by the file itself.
    const end = entry.offset + 30 + entry.nameLength + 1024 + entry.size;
    const response = await fetchWithin(index.base + found[0], 20000, {
        headers: { Range: `bytes=${entry.offset}-${end}` }
    });
    if (response.status !== 206 && !response.ok) return null;

    const bytes = new Uint8Array(await response.arrayBuffer());
    const view = new DataView(bytes.buffer);
    if (view.getUint32(0, true) !== 0x04034b50) return null;

    const start = 30 + view.getUint16(26, true) + view.getUint16(28, true);
    if (start + entry.size > bytes.length) return null;

    const type = MEDIA_TYPES[path.split(".").pop().toLowerCase()] || "application/octet-stream";

    return new Response(bytes.slice(start, start + entry.size), {
        headers: { "Content-Type": type }
    });

}


/** Keeps the phone light: only the last MEDIA_MAX_FILES files stay saved. */
async function trimMediaCache(cache) {

    const keys = await cache.keys();

    if (keys.length > MEDIA_MAX_FILES) {
        for (const key of keys.slice(0, keys.length - MEDIA_MAX_FILES)) {
            await cache.delete(key);
        }
    }

}


async function mediaRequest(
    request
) {

    const url =
        new URL(request.url);

    const path =
        mediaPathOf(url);

    if (!path) {
        return fetch(request);
    }

    // One key per file, whatever address it was asked by.
    const key =
        MEDIA_BASE_URL + path;

    const cache =
        await caches.open(
            MEDIA_CACHE
        );

    const cached =
        await cache.match(
            key
        );

    if (cached) {
        return cached;
    }

    const store = async response => {
        await cache.put(key, response.clone());
        if (++mediaPuts % 25 === 0) {
            trimMediaCache(cache).catch(() => {});
        }
        return response;
    };

    // 1. Usual address.
    if (Date.now() >= primaryDownUntil) {
        try {
            const response = await fetchWithin(key, 6000, { mode: "cors", credentials: "omit" });
            if (response.ok) return store(response);
            if (response.status === 404) return response;
        } catch (error) {
            primaryDownUntil = Date.now() + 10 * 60 * 1000;     // blocked here: skip it for a while
        }
    }

    // 2. Backup address (our Worker).
    if (Date.now() >= backupDownUntil) {
        try {
            const response = await fetchWithin(MEDIA_BACKUP_URL + path, 6000, { mode: "cors", credentials: "omit" });
            if (response.ok) return store(response);
        } catch (error) {
            backupDownUntil = Date.now() + 10 * 60 * 1000;
        }
    }

    // 3. Straight out of its package on GitHub.
    try {
        const response = await mediaFromGitHub(path);
        if (response) return store(response);
    } catch (error) {
        // fall through
    }

    return new Response(
        "",
        {
            status: 504,
            statusText: "Media unavailable"
        }
    );

}


// ============================================================
// STATIC + DATA REQUEST
// ============================================================

async function staticRequest(
    request
) {

    const cache =
        await caches.open(
            STATIC_CACHE
        );


    const cached =
        await cache.match(
            request,
            {
                ignoreSearch:
                    true
            }
        );


    if (
        cached
    ) {
        return cached;
    }


    try {

        const response =
            await fetch(
                request
            );


        if (
            response
            &&
            response.ok
        ) {

            await cache.put(
                request,
                response.clone()
            );

        }


        return response;


    } catch (
        error
    ) {

        return new Response(
            "",
            {
                status:
                    504,

                statusText:
                    "Offline resource unavailable"
            }
        );

    }

}


// ============================================================
// VERSIONED (Ouvir dictionary): cache first, exact URL
// ============================================================

async function versionedRequest(
    request
) {

    const cache =
        await caches.open(
            STATIC_CACHE
        );

    const cached =
        await cache.match(
            request
        );

    if (
        cached
    ) {
        return cached;
    }

    try {

        const response =
            await fetch(
                request,
                { cache: "no-cache" }
            );

        if (
            response
            &&
            response.ok
        ) {
            await cache.put(
                request,
                response.clone()
            );
        }

        return response;

    } catch (
        error
    ) {

        return new Response(
            "",
            {
                status:
                    504,
                statusText:
                    "Offline resource unavailable"
            }
        );

    }

}


// ============================================================
// NETWORK FIRST (Ouvir page code)
// ============================================================

async function networkFirstRequest(
    request
) {

    const cache =
        await caches.open(
            STATIC_CACHE
        );

    try {

        const response =
            await fetch(
                request,
                { cache: "no-cache" }
            );

        if (
            response
            &&
            response.ok
        ) {
            await cache.put(
                request,
                response.clone()
            );
        }

        return response;

    } catch (
        error
    ) {

        const cached =
            await cache.match(
                request,
                {
                    ignoreSearch:
                        true
                }
            );

        return cached || new Response(
            "",
            {
                status:
                    504,
                statusText:
                    "Offline resource unavailable"
            }
        );

    }

}


// ============================================================
// NAVIGATION
// ============================================================

async function navigationRequest(
    request
) {

    const cache =
        await caches.open(
            STATIC_CACHE
        );

    // The "Ouvir" page is its own document: never store it as index.html.
    const pageKey =
        (() => {
            const page = new URL(request.url).pathname.split("/").pop();
            return ["listen.html", "speak.html", "game.html", "families.html", "quiz.html"].includes(page)
                ? "./" + page
                : "./index.html";
        })();


    try {

        const response =
            await fetch(
                request
            );


        if (
            response
            &&
            response.ok
        ) {

            await cache.put(
                pageKey,
                response.clone()
            );

        }


        return response;


    } catch (
        error
    ) {

        const cachedPage =
            await cache.match(
                pageKey,
                {
                    ignoreSearch:
                        true
                }
            )
            ||
            await cache.match(
                "./",
                {
                    ignoreSearch:
                        true
                }
            );


        if (
            cachedPage
        ) {
            return cachedPage;
        }


        return new Response(
            "ZWords is unavailable offline.",
            {
                status:
                    503,

                headers: {
                    "Content-Type":
                        "text/plain; charset=utf-8"
                }
            }
        );

    }

}

// A word clip: from the clip cache, else from the network (then kept).
// iPhone asks for audio in byte ranges and only plays a 206 answer, so ranges are cut here.
async function clipRequest(request) {
    const cache = await caches.open(CLIP_CACHE);
    const url = request.url;
    let response = await cache.match(url);
    if (!response) {
        try {
            const fresh = await fetch(url);
            if (!fresh || fresh.status !== 200) return fresh;
            await cache.put(url, fresh.clone());
            response = fresh;
        } catch (error) {
            return new Response("", { status: 504, statusText: "Offline resource unavailable" });
        }
    }
    const range = request.headers.get("range");
    if (!range) return response;
    const bytes = await response.arrayBuffer();
    const m = /bytes=(\d*)-(\d*)/.exec(range) || [];
    const size = bytes.byteLength;
    let start = m[1] ? Number(m[1]) : 0;
    let end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (!m[1] && m[2]) { start = Math.max(0, size - Number(m[2])); end = size - 1; }
    if (start >= size || start > end) return new Response("", { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    return new Response(bytes.slice(start, end + 1), {
        status: 206,
        headers: {
            "Content-Type": response.headers.get("Content-Type") || "audio/aac",
            "Content-Range": `bytes ${start}-${end}/${size}`,
            "Content-Length": String(end - start + 1),
            "Accept-Ranges": "bytes"
        }
    });
}
