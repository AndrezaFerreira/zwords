// ZWords translator (Cloudflare Worker) — English → Brazilian Portuguese.
//
//   POST /translate {texts: [...]}          sentence translations (Llama 3.3 70B)
//   POST /meaning   {sentence, phrase}      how the word/expression is translated IN that sentence
//   GET  /media/<path>                      ZWords images/audio (backup when the r2.dev address is blocked)
//
// Uses only Cloudflare Workers AI (binding named AI). Every answer is cached
// for 30 days, so each sentence costs once.

const ALLOWED_ORIGINS = [
    "https://andrezaferreira.github.io",
    "http://localhost:8765"
];
const MAX_TEXTS = 20;
const MAX_CHARS = 1200;
const CACHE_SECONDS = 30 * 24 * 60 * 60;
const CACHE_VERSION = "v5";

const MAIN_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const BACKUP_CHAT_MODEL = "@cf/meta/llama-3.1-8b-instruct-fp8";
const BACKUP_TRANSLATION_MODEL = "@cf/meta/m2m100-1.2b";

const SENTENCE_PROMPT = "You translate English into natural Brazilian Portuguese (pt-BR), never European Portuguese "
    + "(say trem, ônibus, celular, você; never comboio, autocarro, telemóvel, tu). "
    + "Reply with the translation only: no quotes, no notes, no explanations. "
    + "Keep names as they are. Translate idioms, collocations and phrasal verbs by their meaning, not word by word "
    + "(for example 'a warm spell' is 'um período de calor', 'dig into' is 'investigar').";

const MEANING_PROMPT = "You are an English to Brazilian Portuguese dictionary for language learners. "
    + "You get an English sentence and a word or expression taken from it. "
    + "Give how that word or expression is translated into Brazilian Portuguese with the meaning it has IN THIS SENTENCE. "
    + "Reply in this exact format and nothing else. FIRST line:\n"
    + "classe | tradução 1 | tradução 2 | tradução 3\n"
    + "classe is one of: verbo, substantivo, adjetivo, advérbio, phrasal verb, expressão, preposição, conjunção, pronome. "
    + "Translation 1 is the best one for this sentence; 2 and 3 are close synonyms with the same meaning (optional). "
    + "Each translation has at most 4 words, in lowercase, ALWAYS in the dictionary form: infinitive for verbs and phrasal verbs "
    + "(parar de, not parou de; exercer, not exerce), masculine singular for adjectives and nouns.\n"
    + "Then ALWAYS add a SECOND line with the chunk: the 2 to 5 words of THIS sentence that go together with the word "
    + "and give it its meaning here (the word plus the object, complement, preposition, adverb, noun or verb it is tied to), "
    + "copied EXACTLY as they appear in the sentence (same tense and endings), and their natural Brazilian Portuguese "
    + "translation as used in this sentence, in this exact format:\n"
    + "chunk | the words exactly as in the sentence | tradução em português\n"
    + "Examples: chunk | regarding guns | sobre armas; chunk | made a decision | tomou uma decisão; "
    + "chunk | felt like crying | teve vontade de chorar; chunk | heavy rain | chuva forte; "
    + "chunk | gave up smoking | parou de fumar; chunk | was asked to decide | foi solicitado a decidir.";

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

async function cacheKey(kind, text) {
    const bytes = new TextEncoder().encode(`${CACHE_VERSION}:${kind}:${text}`);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
    return new Request("https://zwords-translate.cache/" + hex);
}

async function fromCache(kind, text) {
    if (typeof caches === "undefined") return null;
    const hit = await caches.default.match(await cacheKey(kind, text));
    return hit ? hit.text() : null;
}

async function toCache(kind, text, value) {
    if (typeof caches === "undefined") return;
    await caches.default.put(await cacheKey(kind, text), new Response(value, {
        headers: { "Cache-Control": `public, max-age=${CACHE_SECONDS}` }
    }));
}

async function chat(env, model, system, user, maxTokens) {
    const result = await env.AI.run(model, {
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        max_tokens: maxTokens,
        temperature: 0.1
    });
    return String(result?.response || "").trim();
}

function cleanSentence(out) {
    const first = out.split("\n").map(line => line.trim()).find(Boolean) || "";
    const unquote = text => text.replace(/^["“'«]+|["”'»]+$/g, "").trim();
    return unquote(unquote(first).replace(/^(tradução|translation)\s*:\s*/i, ""));
}

async function translateSentence(env, text) {
    let out = "";
    for (const model of [MAIN_MODEL, BACKUP_CHAT_MODEL]) {
        try {
            out = cleanSentence(await chat(env, model, SENTENCE_PROMPT, text, Math.min(800, 60 + text.length)));
        } catch (error) {
            out = "";
        }
        if (out) break;
    }
    if (!out) {
        try {
            const result = await env.AI.run(BACKUP_TRANSLATION_MODEL, { text, source_lang: "english", target_lang: "portuguese" });
            out = String(result?.translated_text || "").trim();
        } catch (error) {
            out = "";
        }
    }
    return out || null;
}

const POS = new Set(["verbo", "substantivo", "adjetivo", "advérbio", "phrasal verb", "expressão",
    "preposição", "conjunção", "pronome"]);

function parseCollocation(out) {
    const line = out.split("\n").map(l => l.trim()).find(l => /^\**(chunk|collocation)\**\s*\|/i.test(l));
    if (!line) return null;
    const parts = line.split("|").map(p => p.trim().replace(/^["“'*\s]+|["”'*.\s]+$/g, ""));
    const phrase = (parts[1] || "").toLowerCase();
    const translation = (parts[2] || "").toLowerCase();
    if (!phrase || !translation || phrase.split(/\s+/).length < 2 || phrase.split(/\s+/).length > 6) return null;
    return { phrase, translation };
}

function parseMeaning(out) {
    let line = out.split("\n").map(l => l.trim()).find(l => l.includes("|") && !/^\**(chunk|collocation)/i.test(l)) || "";
    const head = line.split("|")[0];
    if (head.includes(":")) line = line.slice(head.lastIndexOf(":") + 1);      // "Answer: verbo | …"
    const parts = line.split("|").map(p => p.trim().replace(/^["“'*\d.)\s-]+|["”'*.\s]+$/g, "")).filter(Boolean);
    if (!parts.length) return null;
    let pos = "";
    if (POS.has(parts[0].toLowerCase())) pos = parts.shift().toLowerCase();
    const meanings = [...new Set(parts.map(p => p.toLowerCase()))]
        .filter(p => p && p.split(/\s+/).length <= 5)
        .slice(0, 3);
    if (!meanings.length) return null;
    const collocation = parseCollocation(out);
    return collocation ? { pos, meanings, collocation } : { pos, meanings };
}

async function meaningOf(env, sentence, phrase) {
    const user = `Sentence: ${sentence}\nWord or expression: ${phrase}`;
    for (const model of [MAIN_MODEL, BACKUP_CHAT_MODEL]) {
        try {
            const parsed = parseMeaning(await chat(env, model, MEANING_PROMPT, user, 120));
            if (parsed) return parsed;
        } catch (error) { /* next model */ }
    }
    return null;
}

// Backup address for the ZWords images and audio: some phones/networks block
// *.r2.dev. Uses the R2 bucket directly when bound as MEDIA, otherwise r2.dev.
const MEDIA_ORIGIN = "https://pub-278133aaa2ee4e8c96dc7c89f8a6ef6e.r2.dev/";
const MEDIA_PATH = /^\/media\/([\w-]+\/[\w.\-/]+\.(?:webp|jpe?g|png|gif|mp3|m4a|ogg|wav))$/i;
const MEDIA_TYPES = { webp: "image/webp", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif",
    mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg", wav: "audio/wav" };

async function media(env, ctx, path) {
    const match = path.match(MEDIA_PATH);
    if (!match || match[1].includes("..")) return new Response("not found", { status: 404 });
    const key = match[1];
    const headers = {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": `public, max-age=${CACHE_SECONDS}, immutable`
    };
    const cacheId = new Request("https://zwords-media.cache/" + key);
    if (typeof caches !== "undefined") {
        const hit = await caches.default.match(cacheId);
        if (hit) return hit;
    }
    let body = null;
    let type = MEDIA_TYPES[key.split(".").pop().toLowerCase()] || "application/octet-stream";
    if (env.MEDIA) {
        const object = await env.MEDIA.get(key);
        if (!object) return new Response("not found", { status: 404, headers });
        body = object.body;
        type = object.httpMetadata?.contentType || type;
    } else {
        let upstream;
        try {
            upstream = await fetch(MEDIA_ORIGIN + key);
        } catch (error) {
            return new Response("", { status: 502, headers });
        }
        if (!upstream.ok) return new Response("", { status: upstream.status, headers });
        body = upstream.body;
        type = upstream.headers.get("content-type") || type;
    }
    const response = new Response(body, { headers: { ...headers, "Content-Type": type } });
    if (typeof caches !== "undefined") ctx.waitUntil(caches.default.put(cacheId, response.clone()));
    return response;
}

async function readBody(request) {
    try {
        return JSON.parse(await request.text());
    } catch (error) {
        return null;
    }
}

async function pool(items, limit, task) {
    const out = new Array(items.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const i = next++;
            out[i] = await task(items[i]);
        }
    });
    await Promise.all(workers);
    return out;
}

/**
 * Answers /translate, /meaning and /health. `path` lets the site Worker
 * (tools/site-worker) serve the same API under /api/... on the site itself.
 */
export async function handleApi(request, env, ctx, path) {
        const origin = request.headers.get("Origin") || "";
        const url = new URL(request.url);
        url.pathname = path || url.pathname;

        if (request.method === "OPTIONS") return new Response(null, { headers: cors(origin) });

        if (url.pathname === "/" || url.pathname === "/health") {
            return json({ ok: true, ai: Boolean(env.AI), media: true, version: CACHE_VERSION }, 200, origin);
        }
        if (url.pathname.startsWith("/media/") && request.method === "GET") return media(env, ctx, url.pathname);
        if (!env.AI) return json({ error: "Workers AI binding (AI) missing" }, 500, origin);

        if (url.pathname === "/translate") {
            let texts = [];
            if (request.method === "GET") {
                texts = [url.searchParams.get("q") || ""];
            } else if (request.method === "POST") {
                const body = await readBody(request);
                if (!body) return json({ error: "bad body" }, 400, origin);
                texts = Array.isArray(body.texts) ? body.texts : [body.q];
            } else {
                return json({ error: "method" }, 405, origin);
            }
            texts = texts.slice(0, MAX_TEXTS).map(t => String(t || "").trim().slice(0, MAX_CHARS));
            if (!texts.some(Boolean)) return json({ error: "empty" }, 400, origin);

            const results = await pool(texts, 6, async text => {
                if (!text) return null;
                const cached = await fromCache("s", text);
                if (cached) return cached;
                const translation = await translateSentence(env, text);
                if (translation) ctx.waitUntil(toCache("s", text, translation));
                return translation;
            });
            return json({ translations: results }, 200, origin);
        }

        if (url.pathname === "/meaning") {
            const body = request.method === "POST" ? await readBody(request) : {
                sentence: url.searchParams.get("sentence"),
                phrase: url.searchParams.get("phrase")
            };
            const sentence = String(body?.sentence || "").trim().slice(0, MAX_CHARS);
            const phrase = String(body?.phrase || "").trim().slice(0, 80);
            if (!sentence || !phrase) return json({ error: "sentence and phrase required" }, 400, origin);
            const key = `${sentence}\u0000${phrase}`;
            const cached = await fromCache("m", key);
            if (cached) return json(JSON.parse(cached), 200, origin);
            const meaning = await meaningOf(env, sentence, phrase);
            if (!meaning) return json({ pos: "", meanings: [] }, 200, origin);
            ctx.waitUntil(toCache("m", key, JSON.stringify(meaning)));
            return json(meaning, 200, origin);
        }

        return json({ error: "not found" }, 404, origin);
}

export default {
    fetch: (request, env, ctx) => handleApi(request, env, ctx)
};
