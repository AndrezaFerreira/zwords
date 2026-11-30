// On-device speech recognition for the Radio tab (no server, no credits).
// Moonshine Tiny (English) via Transformers.js, running inside the browser.
// The model (~32 MB, in models/ of this site) is downloaded once and kept by the browser.

const TRANSFORMERS = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.1";
const MODEL = "onnx-community/moonshine-tiny-ONNX";

let asr = null;
let loading = null;

async function load() {
    if (asr) return asr;
    if (!loading) {
        loading = (async () => {
            // Library and engine served from this site (libs/transformers/); jsDelivr only as a fallback.
            const local = new URL("libs/transformers/", self.location.href).href;
            let lib;
            try {
                lib = await import(local + "transformers.min.js");
                lib.env.backends.onnx.wasm.wasmPaths = local;
            } catch (error) {
                lib = await import(TRANSFORMERS);
            }
            const { pipeline, env } = lib;
            // The model files live in this site (models/…), so captions do not
            // depend on Hugging Face (which rate-limits); it is only a fallback.
            env.allowLocalModels = true;
            env.localModelPath = new URL("models/", self.location.href).href;
            env.allowRemoteModels = true;
            const progress = info => {
                if (info.status === "progress" && info.total) {
                    postMessage({ type: "progress", file: info.file, loaded: info.loaded, total: info.total });
                }
            };
            asr = await pipeline("automatic-speech-recognition", MODEL, {
                device: "wasm",
                dtype: "q8",
                progress_callback: progress
            });
            // Warm up on one second of silence: the first real line then comes fast.
            try { await asr(new Float32Array(16000), { max_new_tokens: 4 }); } catch (error) { /* ignore */ }
            return asr;
        })().catch(error => {
            loading = null;
            throw error;
        });
    }
    return loading;
}

/** Moonshine sometimes loops ("de Comte de Comte de…"): cut repeated phrases. */
function clean(text) {
    let out = String(text || "").replace(/\s+/g, " ").trim();
    for (let n = 1; n <= 4; n++) {
        const re = new RegExp(`((?:\\b[\\w'’-]+\\b[\\s,]*){${n}})(?:\\1){2,}`, "gi");
        out = out.replace(re, "$1");
    }
    return out.trim();
}

self.onmessage = async event => {
    const { type, id, pcm, seconds } = event.data || {};
    try {
        if (type === "load") {
            await load();
            postMessage({ type: "ready" });
            return;
        }
        if (type === "transcribe") {
            const model = await load();
            const started = performance.now();
            // ~6 tokens per second of speech: a stuck model cannot run on (and heat the phone).
            const result = await model(pcm, { max_new_tokens: Math.ceil(seconds * 6.5) + 4 });
            let text = clean(result?.text);
            // English radio: other scripts (e.g. Chinese) are hallucinations.
            if (/[^\u0000-\u024f\u2010-\u2027\u00a0-\u00ff]/.test(text)) text = "";
            // More than ~5 words per second is a hallucination, not speech.
            if (text.split(" ").length > Math.max(6, seconds * 5)) text = "";
            postMessage({ type: "text", id, text, ms: Math.round(performance.now() - started) });
        }
    } catch (error) {
        postMessage({ type: "error", id, message: String(error?.message || error) });
    }
};
