// ============================================================
// ZWORDS SERVICE WORKER
// ============================================================

const STATIC_CACHE =
    "zwords-static-v20261128-listen63";

const MEDIA_CACHE =
    "zwords-media-v1";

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
            /\/(listen\.(js|css|webmanifest)|app\.js|asr-worker\.js|style\.css|shared\/[^/]+\.js)$/.test(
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

async function mediaRequest(
    request
) {

    const cache =
        await caches.open(
            MEDIA_CACHE
        );


    // The backup address (when *.r2.dev is blocked) serves the same files:
    // look for them under the usual address too (offline download, earlier visits).
    const url =
        new URL(request.url);

    const backupPath =
        url.href.startsWith("https://zwords-translate.zwords-api.workers.dev/media/")
            ? url.pathname.slice("/media/".length)
            : (url.origin === self.location.origin && url.pathname.startsWith("/api/media/"))
                ? url.pathname.slice("/api/media/".length)
                : null;

    // Exact lookups only: with ~300,000 saved files, `ignoreSearch` makes the
    // phone scan them one by one (seconds per image on older phones).
    const plainUrl =
        url.origin + url.pathname;

    const cached =
        await cache.match(
            plainUrl
        )
        ||
        (backupPath
            ? await cache.match(MEDIA_BASE_URL + backupPath)
            : null);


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
                plainUrl,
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
                    "Offline media unavailable"
            }
        );

    }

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
        new URL(request.url).pathname.endsWith("/listen.html")
            ? "./listen.html"
            : "./index.html";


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