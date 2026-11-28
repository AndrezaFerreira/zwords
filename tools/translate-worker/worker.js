// ZWords translator (Cloudflare Worker).
//
// English → Portuguese for the ZWords "Ouvir" page when the phone's own
// free Google requests are blocked. Order:
//   1. Google's free endpoint, called from Cloudflare (a different address
//      than the phone, so the phone's block does not apply);
//   2. Cloudflare Workers AI (m2m100), which needs no other account.
// Every translation is cached for 30 days, so each sentence costs once.
//
// Needs one binding: Workers AI, named AI (Settings › Bindings).

const ALLOWED_ORIGINS = [
    "https://andrezaferreira.github.io",
    "http://localhost:8765"
];
const MAX_TEXTS = 20;
const MAX_CHARS = 1200;
const CACHE_SECONDS = 30 * 24 * 60 * 60;
const AI_MODEL = "@cf/meta/m2m100-1.2b";

function cors(origin) {
    return {
        "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Vary": "Origin"
    };
}

function json(data, status, origin) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { "Content-Type": "application/json; charset=utf-8", ...cors(origin) }
    });
}

async function cacheKey(text) {
    const bytes = new TextEncoder().encode("en>pt:" + text);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
    return new Request("https://zwords-translate.cache/" + hex);
}

async function fromCache(text) {
    if (typeof caches === "undefined") return null;
    const hit = await caches.default.match(await cacheKey(text));
    return hit ? hit.text() : null;
}

async function toCache(text, translation) {
    if (typeof caches === "undefined") return;
    await caches.default.put(await cacheKey(text), new Response(translation, {
        headers: { "Cache-Control": `public, max-age=${CACHE_SECONDS}` }
    }));
}

let googleBlockedUntil = 0;

async function google(text) {
    if (Date.now() < googleBlockedUntil) return null;
    const url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=pt&dt=t&q="
        + encodeURIComponent(text);
    try {
        const response = await fetch(url, { redirect: "manual" });
        if (response.status !== 200) {
            googleBlockedUntil = Date.now() + 10 * 60 * 1000;   // "unusual traffic": rest a while
            return null;
        }
        const data = await response.json();
        const out = (data?.[0] || []).map(part => part?.[0] || "").join("").trim();
        return out || null;
    } catch (error) {
        return null;
    }
}

async function ai(env, text) {
    if (!env.AI) return null;
    try {
        const result = await env.AI.run(AI_MODEL, {
            text,
            source_lang: "english",
            target_lang: "portuguese"
        });
        return result?.translated_text?.trim() || null;
    } catch (error) {
        return null;
    }
}

async function translateOne(env, text, ctx) {
    const clean = String(text || "").trim().slice(0, MAX_CHARS);
    if (!clean) return { translation: null, source: null };
    const cached = await fromCache(clean);
    if (cached) return { translation: cached, source: "cache" };
    let translation = await google(clean);
    let source = "google";
    if (!translation) {
        translation = await ai(env, clean);
        source = "ai";
    }
    if (translation) ctx.waitUntil(toCache(clean, translation));
    return { translation, source: translation ? source : null };
}

export default {
    async fetch(request, env, ctx) {
        const origin = request.headers.get("Origin") || "";
        const url = new URL(request.url);

        if (request.method === "OPTIONS") return new Response(null, { headers: cors(origin) });

        if (url.pathname === "/" || url.pathname === "/health") {
            return json({ ok: true, ai: Boolean(env.AI) }, 200, origin);
        }

        if (url.pathname !== "/translate") return json({ error: "not found" }, 404, origin);

        let texts = [];
        if (request.method === "GET") {
            texts = [url.searchParams.get("q") || ""];
        } else if (request.method === "POST") {
            try {
                const body = JSON.parse(await request.text());
                texts = Array.isArray(body.texts) ? body.texts : [body.q];
            } catch (error) {
                return json({ error: "bad body" }, 400, origin);
            }
        } else {
            return json({ error: "method" }, 405, origin);
        }

        texts = texts.slice(0, MAX_TEXTS).map(t => String(t || ""));
        if (!texts.some(t => t.trim())) return json({ error: "empty" }, 400, origin);

        const results = [];
        for (const text of texts) results.push(await translateOne(env, text, ctx));
        return json({
            translations: results.map(r => r.translation),
            sources: results.map(r => r.source)
        }, 200, origin);
    }
};
