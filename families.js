// ZWords Famílias: one card per word family (lexical map).
// Front in English, back in Portuguese, every word in the same place on both sides.
// Progress (where you are, "Sei" / "Estudar") stays on this page only.
(() => {
    "use strict";

    const DATA_VERSION = 71;
    const EAR_VERSION = 375;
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
        filter: $("filterBtn"), hint: $("hint")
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

    function face(fam, side) {
        const pt = side === "back";
        const head = `<div class="head">
            <span class="head-word pos-${fam.pos}" data-w="-1">${escapeHtml(pt ? fam.pt : fam.h)}</span>
            ${pt && fam.s ? `<span class="head-sub">${escapeHtml(fam.s)}</span>` : ""}
        </div>`;
        let n = 0;
        const groups = fam.g.map(([g, words]) => `
            <div class="group g-${g}">
                <h3>${GROUP_NAMES[g]}</h3>
                ${words.map(w => `<button type="button" class="word" data-w="${n++}">${escapeHtml(pt ? w[1] : w[0])}</button>`).join("")}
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
    const blocks = new Map();
    let clip = new Audio();
    let playingEl = null;
    let token = 0;
    let stopTimer = 0;
    const done = () => { if (playingEl) playingEl.classList.remove("playing"); playingEl = null; };

    function part(p) {
        if (!parts.has(p)) parts.set(p, fetch(`ear/${String(p).padStart(3, "0")}.json?v=${EAR_VERSION}`).then(r => r.json()).catch(() => null));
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
        blocks.forEach(a => a.pause());
        done();
    }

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
        a.onplaying = () => {
            if (my !== token) return;
            clearTimeout(stopTimer);
            stopTimer = setTimeout(() => a.pause(), Math.max(300, endMs - startMs + 120));
        };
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
            if (ref.startsWith("het:")) playClip(`data/game/het/${ref.slice(4)}.m4a?v=1`);
            else playClip(`media/families/${encodeURIComponent(ref)}.mp3?v=${DATA_VERSION}`);
            return;
        }
        const [p, i] = ref;
        const my = token;
        // The block is started inside the tap (iPhone); the word's place is checked right after.
        const a = block(p);
        if (a.readyState === 0) { a.muted = true; a.play().catch(() => {}); }
        const data = await part(p);
        if (my !== token) return;
        let row = data && data.words[i];
        if (!row || row[0] !== word) row = data && data.words.find(r => r[0] === word);
        if (!row) { a.pause(); a.muted = false; playClip(`media/families/${encodeURIComponent(word)}.mp3?v=${DATA_VERSION}`); return; }
        playSegment(p, row[2], row[3]);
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

    fetch(`data/families.json?v=${DATA_VERSION}`)
        .then(r => r.json())
        .then(list => { families = list; render(); })
        .catch(() => { els.front.innerHTML = `<p class="empty">Não consegui carregar as famílias. Verifique a internet e tente de novo.</p>`; });
})();
