// On-device recognition for the Pronúncia page, for browsers without the
// phone's own (Edge / Chrome on iPhone). Whisper Base (English) via
// Transformers.js: unlike the Ouvir model it also hears a single word.
// The model (~77 MB, in models/ of this site) is downloaded once and kept by the browser.

const TRANSFORMERS = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.1";
const MODEL = "onnx-community/whisper-base.en";

let asr = null;
let loading = null;

async function load() {
    if (asr) return asr;
    if (!loading) {
        loading = (async () => {
            const local = new URL("libs/transformers/", self.location.href).href;
            let lib;
            try {
                lib = await import(local + "transformers.min.js");
                lib.env.backends.onnx.wasm.wasmPaths = local;
            } catch (error) {
                lib = await import(TRANSFORMERS);
            }
            const { pipeline, env } = lib;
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
            return asr;
        })().catch(error => {
            loading = null;
            throw error;
        });
    }
    return loading;
}

self.onmessage = async event => {
    const { type, id, pcm } = event.data || {};
    try {
        if (type === "load") {
            await load();
            postMessage({ type: "ready" });
            return;
        }
        if (type === "transcribe") {
            const model = await load();
            const result = await model(pcm, { max_new_tokens: 24 });
            let text = String(result?.text || "").replace(/\s+/g, " ").trim();
            // Whisper's words for "no speech": not something you said.
            if (/^[\[(].*[\])]$/.test(text)) text = "";
            postMessage({ type: "text", id, text });
        }
    } catch (error) {
        postMessage({ type: "error", id, message: String(error?.message || error) });
    }
};
