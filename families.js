// ZWords Famílias: one card per word family (lexical map).
// Front in English, back in Portuguese, every word in the same place on both sides.
// Progress (where you are, "Sei" / "Estudar") stays on this page only.
(() => {
    "use strict";

    const DATA_VERSION = 160;
    const EAR_VERSION = 464;
    const STORE_KEY = "zwords-families-v1";
    const GROUP_NAMES = {
        conj: "Verbo",
        subst: "Substantivos",
        adj: "Adjetivos",
        adv: "Advérbios",
        pref: "Prefixos"
    };
    const $ = id => document.getElementById(id);
    const els = {
        card: $("card"), front: $("front"), back: $("back"), count: $("countLabel"),
        prev: $("prevBtn"), next: $("nextBtn"), study: $("studyBtn"), know: $("knowBtn"),
        filter: $("filterBtn"), hint: $("hint"),
        searchBtn: $("searchBtn"), search: $("search"), searchInput: $("searchInput"),
        searchResults: $("searchResults"), searchClose: $("searchClose")
    };

    let families = [];
    let state = { index: 0, marks: {}, onlyStudy: false };
    try { state = Object.assign(state, JSON.parse(localStorage.getItem(STORE_KEY) || "{}")); } catch (error) { /* ignore */ }
    const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (error) { /* ignore */ } };

    const escapeHtml = text => String(text).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    /** The families shown: all, or only those marked "Estudar". */
    function visible() {
        return state.onlyStudy ? families.filter(f => state.marks[f.h] === "study") : families;
    }

    /** "fez (criar, preparar) · feito" -> the context smaller and grey, like the word list. */
    function withCtx(text) {
        return String(text).split(" · ").map(part => {
            const m = part.match(/^(.*?)\s*(\([^)]*\))$/);
            return m ? `${escapeHtml(m[1])} <span class="ctx">${escapeHtml(m[2])}</span>` : escapeHtml(part);
        }).join(" · ");
    }

    function face(fam, side) {
        const pt = side === "back";
        const head = `<div class="head">
            <span class="head-word pos-${fam.pos}" data-w="-1">${pt ? withCtx(fam.pt) : escapeHtml(fam.h)}</span>
            ${pt && fam.s ? `<span class="head-sub">${withCtx(fam.s)}</span>` : ""}
        </div>`;
        let n = 0;
        const groups = fam.g.map(([g, words]) => `
            <div class="group g-${g}">
                <h3>${GROUP_NAMES[g]}</h3>
                ${words.map(w => `<button type="button" class="word" data-w="${n++}">${pt ? withCtx(w[1]) : escapeHtml(w[0])}</button>`).join("")}
            </div>`).join("");
        return head + `<div class="groups">${groups}</div>`;
    }

    function render(direction = "") {
        const list = visible();
        els.card.classList.remove("flipped");
        if (!list.length) {
            els.front.innerHTML = `<p class="empty">Nenhuma família marcada para estudar.<br>Toque no marcador lá em cima para ver todas.</p>`;
            els.back.innerHTML = "";
            els.count.textContent = "0 famílias";
            [els.prev, els.next, els.study, els.know].forEach(b => { b.disabled = true; });
            return;
        }
        state.index = Math.max(0, Math.min(state.index, list.length - 1));
        const fam = list[state.index];
        els.front.innerHTML = face(fam, "front");
        els.back.innerHTML = face(fam, "back");
        prime(fam);
        const known = families.filter(f => state.marks[f.h] === "know").length;
        els.count.textContent = `${state.index + 1} de ${list.length}` + (known ? ` · ${known} que você sabe` : "");
        els.prev.disabled = state.index === 0;
        els.next.disabled = state.index >= list.length - 1;
        els.study.disabled = els.know.disabled = false;
        els.study.classList.toggle("on", state.marks[fam.h] === "study");
        els.know.classList.toggle("on", state.marks[fam.h] === "know");
        els.filter.setAttribute("aria-pressed", String(state.onlyStudy));
        if (direction) {
            els.card.classList.remove("slide-left", "slide-right");
            void els.card.offsetWidth;
            els.card.classList.add(direction === "next" ? "slide-left" : "slide-right");
        }
        save();
    }

    function go(step) {
        const list = visible();
        const next = state.index + step;
        if (next < 0 || next >= list.length) return;
        state.index = next;
        render(step > 0 ? "next" : "prev");
    }

    function mark(kind) {
        const fam = visible()[state.index];
        if (!fam) return;
        state.marks[fam.h] = state.marks[fam.h] === kind ? undefined : kind;
        if (!state.marks[fam.h]) delete state.marks[fam.h];
        if (kind === "know" && state.marks[fam.h] === "know" && !els.next.disabled) {
            render();
            setTimeout(() => go(1), 250);
            return;
        }
        render();
    }

    // Sound: the English word, same voice as the rest of the app.
    // Words of the word list are cut from its audio blocks (like the game); the others have a clip.
    const parts = new Map();
    const partData = new Map();  // parts already loaded: a tap can then pick the clip at once
    const blocks = new Map();
    let clip = new Audio();
    let playingEl = null;
    let token = 0;
    let stopTimer = 0;
    const done = () => { if (playingEl) playingEl.classList.remove("playing"); playingEl = null; };

    function part(p) {
        if (!parts.has(p)) parts.set(p, fetch(`ear/${String(p).padStart(3, "0")}.json?v=${EAR_VERSION}`).then(r => r.json()).then(d => { partData.set(p, d); return d; }).catch(() => null));
        return parts.get(p);
    }
    function block(p) {
        if (!blocks.has(p)) {
            const a = new Audio();
            a.preload = "auto";
            a.src = `ear/${String(p).padStart(3, "0")}.m4a?v=${EAR_VERSION}`;
            a.addEventListener("pause", () => { if (a === current) done(); });
            blocks.set(p, a);
        }
        return blocks.get(p);
    }
    let current = null;

    function stopAll() {
        token++;
        clearTimeout(stopTimer);
        clip.pause();
        own.pause();
        blocks.forEach(a => a.pause());
        done();
    }

    // Word clips (ear_w/: a few KB each) use one reused element: started once by a tap, iPhone then
    // lets it play after the short wait for the word's place in the list.
    const own = new Audio();
    own.addEventListener("ended", () => { if (current === own) done(); });
    const clipUrl = h => `ear_w/${h.slice(0, 2)}/${h}.aac`;
    function clipNow(data, i, word) {
        if (!data || !data.clips) return null;
        const ri = data.words[i]?.[0] === word ? i : data.words.findIndex(r => r[0] === word);
        return ri >= 0 && data.clips[ri] ? clipUrl(data.clips[ri]) : null;
    }
    function playOwn(src) { current = own; if (!own.src.endsWith(src)) own.src = src; own.muted = false; own.currentTime = 0; own.play().catch(done); }

    function playClip(src) {
        clip = new Audio(src);
        clip.addEventListener("ended", done);
        clip.addEventListener("error", done);
        clip.play().catch(done);
    }

    function playSegment(p, startMs, endMs) {
        const a = block(p);
        current = a;
        const my = ++token;
        const stopAt = endMs / 1000 + 0.08;
        // The stop timer counts only while sound really comes out: it starts when playback starts
        // (after any download or seek) with the time left to the word's end, and stops if playback
        // has to wait for data, so a slow connection no longer cuts the word.
        a.onplaying = () => {
            if (my !== token) return;
            clearTimeout(stopTimer);
            stopTimer = setTimeout(() => { if (my === token) a.pause(); }, Math.max(80, (stopAt - a.currentTime) * 1000 + 60));
        };
        a.onwaiting = () => { if (my === token) clearTimeout(stopTimer); };
        a.ontimeupdate = () => { if (my === token && a.currentTime >= stopAt) a.pause(); };
        const go = () => {
            if (my !== token) return;
            a.pause();
            a.muted = false;
            a.currentTime = startMs / 1000;
            a.play().catch(done);
        };
        if (a.readyState >= 1) go();
        else {
            // iPhone only lets sound play from the tap itself: start silently, then jump to the word.
            a.addEventListener("loadedmetadata", go, { once: true });
            a.muted = true;
            a.play().catch(() => {});
            if (a.readyState === 0 && a.networkState !== 2) a.load();
        }
    }

    async function playWord(word, ref, el) {
        stopAll();
        playingEl = el;
        el.classList.add("playing");
        if (typeof ref === "string") {
            if (ref.startsWith("het:")) playClip(`data/game/het/${ref.slice(4)}.aac?v=1`);
            else playClip(`media/families/${encodeURIComponent(ref)}.aac?v=${DATA_VERSION}`);
            return;
        }
        const [p, i] = ref;
        const my = token;
        const ready = clipNow(partData.get(p), i, word);
        if (ready) { playOwn(ready); return; }
        // The block is started inside the tap (iPhone); the word's place is checked right after.
        const a = block(p);
        if (!own.dataset.unlocked && own.src) { own.dataset.unlocked = "1"; own.muted = true; own.play().then(() => { if (own.muted) own.pause(); }).catch(() => {}); }
        if (!a.dataset.unlocked) { a.dataset.unlocked = "1"; a.muted = true; a.play().catch(() => {}); }  // iPhone: start inside the tap, even if already downloaded ahead
        const data = await part(p);
        if (my !== token) return;
        const ri = data && data.words[i] && data.words[i][0] === word ? i : (data ? data.words.findIndex(r => r[0] === word) : -1);
        const row = ri >= 0 ? data.words[ri] : null;
        if (!row) { a.pause(); a.muted = false; playClip(`media/families/${encodeURIComponent(word)}.aac?v=${DATA_VERSION}`); return; }
        if (data.clips && data.clips[ri]) { a.pause(); a.muted = true; playOwn(clipUrl(data.clips[ri])); return; }
        playSegment(p, row[2], row[3]);
    }

    // Download ahead: when a family is shown, move each of its audio blocks (paused) to the place of
    // its first word, so the browser fetches that stretch before the word is tapped.
    function prime(fam) {
        const seen = new Set();
        const refs = [[fam.h, fam.a], ...fam.g.flatMap(([, words]) => words.map(w => [w[0], w[2]]))];
        for (const [word, ref] of refs) {
            if (!Array.isArray(ref) || seen.has(ref.join(":"))) continue;
            seen.add(ref.join(":"));
            const [p, i] = ref;
            part(p).then(data => {
                const w0 = String(word).split("|")[0];
                const ri = data ? (data.words[i]?.[0] === w0 ? i : data.words.findIndex(r => r[0] === w0)) : -1;
                const row = ri >= 0 ? data.words[ri] : null;
                if (row && data.clips && data.clips[ri]) {
                    const u = clipUrl(data.clips[ri]);
                    fetch(u).catch(() => {});
                    if (!own.src) own.src = u;  // so the first tap can start it (iPhone)
                    return;
                }
                if (!row) return;
                const a = block(p);
                if (!a.paused || a === current) return;
                const seek = () => { if (a.paused && a !== current) a.currentTime = row[2] / 1000; };
                if (a.readyState >= 1) seek(); else { a.addEventListener("loadedmetadata", seek, { once: true }); if (a.networkState !== 2) a.load(); }
            });
        }
    }

    els.card.addEventListener("click", event => {
        const target = event.target.closest("[data-w]");
        if (target && !els.card.classList.contains("flipped")) {
            const fam = visible()[state.index];
            const n = Number(target.dataset.w);
            if (n < 0) playWord(fam.h, fam.a, target);
            else {
                const w = fam.g.flatMap(([, words]) => words)[n];
                if (w) playWord(w[0], w[2], target);
            }
            return;
        }
        els.card.classList.toggle("flipped");
        els.hint.hidden = true;
    });
    els.card.addEventListener("keydown", event => {
        if (event.key === " " || event.key === "Enter") { event.preventDefault(); els.card.classList.toggle("flipped"); }
    });
    // Tap the counter to jump to a family by its number, like the word list on Ouvir.
    els.count.addEventListener("click", () => {
        const list = visible();
        if (!list.length) return;
        const n = Number(prompt(`Ir para a família número (1 a ${list.length.toLocaleString("pt-BR")}):`, String(state.index + 1)));
        if (!n || n < 1) return;
        const target = Math.min(Math.round(n), list.length) - 1;
        if (target === state.index) return;
        const dir = target > state.index ? "next" : "prev";
        state.index = target;
        render(dir);
    });
    els.prev.addEventListener("click", () => go(-1));
    els.next.addEventListener("click", () => go(1));
    els.study.addEventListener("click", () => mark("study"));
    els.know.addEventListener("click", () => mark("know"));
    els.filter.addEventListener("click", () => {
        state.onlyStudy = !state.onlyStudy;
        state.index = 0;
        render();
    });
    addEventListener("keydown", event => {
        if (!els.search.hidden) return;
        if (event.key === "ArrowRight") go(1);
        if (event.key === "ArrowLeft") go(-1);
    });

    // Swipe left / right to change family.
    let touch = null;
    els.card.addEventListener("touchstart", event => {
        const t = event.touches[0];
        touch = { x: t.clientX, y: t.clientY };
    }, { passive: true });
    els.card.addEventListener("touchend", event => {
        if (!touch) return;
        const t = event.changedTouches[0];
        const dx = t.clientX - touch.x;
        const dy = t.clientY - touch.y;
        touch = null;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            event.preventDefault();
            go(dx < 0 ? 1 : -1);
        }
    });

    // Search a word (English or Portuguese) and open its family.
    const fold = t => String(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s*\([^)]*\)/g, "").trim();
    let index = null;
    function buildIndex() {
        index = [];
        families.forEach((fam, fi) => {
            index.push({ en: fam.h, pt: fam.pt, fi, w: -1 });
            if (fam.s) index.push({ en: fam.h, pt: fam.s, fi, w: -1 });
            let n = 0;
            fam.g.forEach(([, words]) => words.forEach(w => index.push({ en: w[0], pt: w[1], fi, w: n++ })));
        });
        index.forEach(e => { e.fen = fold(e.en); e.fpt = fold(e.pt); });
    }
    function search(q) {
        const f = fold(q);
        if (!f) return [];
        const scored = [];
        for (const e of index) {
            let s = -1;
            if (e.fen === f) s = 0; else if (e.fpt === f) s = 1;
            else if (e.fen.startsWith(f)) s = 2; else if (e.fpt.split(/[ ·,]+/).some(x => x.startsWith(f))) s = 3;
            else if (f.length > 2 && (e.fen.includes(f) || e.fpt.includes(f))) s = 4;
            if (s >= 0) scored.push([s, e.w < 0 ? 0 : 1, e.en.length, e]);
        }
        scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
        const seen = new Set(); const out = [];
        for (const [, , , e] of scored) {
            const k = e.en + "|" + e.fi;
            if (seen.has(k)) continue;
            seen.add(k); out.push(e);
            if (out.length >= 40) break;
        }
        return out;
    }
    function showResults() {
        const q = els.searchInput.value;
        const res = search(q);
        els.searchResults.innerHTML = !q.trim() ? ""
            : res.length ? res.map((e, i) => {
                const fam = families[e.fi];
                return `<li><button type="button" data-r="${i}">
                    <span class="r-word">${escapeHtml(e.en)} <span class="r-pt">· ${escapeHtml(e.pt)}</span></span>
                    <span class="r-fam">${e.w < 0 ? "título da família" : `família ${escapeHtml(fam.h)} (${escapeHtml(fam.pt)})`}</span>
                </button></li>`;
            }).join("")
            : `<li class="r-empty">Nenhuma família tem essa palavra.</li>`;
        els.searchResults._res = res;
    }
    function openSearch() {
        if (!families.length) return;
        if (!index) buildIndex();
        els.search.hidden = false;
        els.searchInput.value = "";
        showResults();
        setTimeout(() => els.searchInput.focus(), 30);
    }
    function closeSearch() { els.search.hidden = true; els.searchInput.blur(); }
    function openFamily(e) {
        const fam = families[e.fi];
        if (state.onlyStudy && state.marks[fam.h] !== "study") state.onlyStudy = false;
        const list = visible();
        const target = list.indexOf(fam);
        const dir = target > state.index ? "next" : target < state.index ? "prev" : "";
        state.index = target;
        closeSearch();
        render(dir);
        const el = els.front.querySelector(`[data-w="${e.w}"]`);
        if (el) el.classList.add("found");
    }
    els.searchBtn.addEventListener("click", openSearch);
    els.searchClose.addEventListener("click", closeSearch);
    els.search.addEventListener("click", event => { if (event.target === els.search) closeSearch(); });
    els.searchInput.addEventListener("input", showResults);
    els.searchInput.addEventListener("keydown", event => {
        if (event.key === "Escape") closeSearch();
        if (event.key === "Enter" && els.searchResults._res?.length) openFamily(els.searchResults._res[0]);
    });
    els.searchResults.addEventListener("click", event => {
        const b = event.target.closest("[data-r]");
        if (b) openFamily(els.searchResults._res[Number(b.dataset.r)]);
    });

    fetch(`data/families.json?v=${DATA_VERSION}`)
        .then(r => r.json())
        .then(list => {
            families = list; render();
            // families.html?w=word (from the Ouvir word card): open that word's family.
            const w = new URLSearchParams(location.search).get("w");
            if (w) {
                buildIndex();
                const f = fold(w);
                const hit = index.find(e => e.fen === f && e.w < 0) || index.find(e => e.fen === f);
                if (hit) openFamily(hit);
                history.replaceState(null, "", location.pathname);
            }
        })
        .catch(() => { els.front.innerHTML = `<p class="empty">Não consegui carregar as famílias. Verifique a internet e tente de novo.</p>`; });
})();
