// ZWords site on Cloudflare: serves the files of this repository and the
// translator under /api (same address, so Cloudflare Access protects both).
import { handleApi } from "../translate-worker/worker.js";

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        if (url.pathname.startsWith("/api/")) {
            return handleApi(request, env, ctx, url.pathname.slice(4));   // /api/translate → /translate
        }
        return env.ASSETS.fetch(request);
    }
};
