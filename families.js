// ZWords Famílias: one card per word family (lexical map).
// Front in English, back in Portuguese, every word in the same place on both sides.
// Progress (where you are, "Sei" / "Estudar") stays on this page only.
(() => {
    "use strict";

    const DATA_VERSION = 1;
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
        return state.onlyStudy ? families.filter(f => state.marks[f.head] === "study") : families;
    }

    function face(fam, side) {
        const pt = side === "back";
        const head = `<div class="head">
            <span class="head-word pos-${fam.pos}" data-audio="${escapeHtml(fam.audio)}">${escapeHtml(pt ? fam.pt : fam.head)}</span>
            <span class="head-side">${pt ? "português" : "inglês"}</span>
        </div>`;
        const groups = fam.groups.map(group => `
            <div class="group g-${group.g}">
                <h3>${GROUP_NAMES[group.g]}</h3>
                ${group.words.map(w => `<button type="button" class="word" data-audio="${escapeHtml(w.audio)}">${escapeHtml(pt ? w.pt : w.en)}</button>`).join("")}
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
        const known = families.filter(f => state.marks[f.head] === "know").length;
        els.count.textContent = `${state.index + 1} de ${list.length}` + (known ? ` · ${known} que você sabe` : "");
        els.prev.disabled = state.index === 0;
        els.next.disabled = state.index >= list.length - 1;
        els.study.disabled = els.know.disabled = false;
        els.study.classList.toggle("on", state.marks[fam.head] === "study");
        els.know.classList.toggle("on", state.marks[fam.head] === "know");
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
        state.marks[fam.head] = state.marks[fam.head] === kind ? undefined : kind;
        if (!state.marks[fam.head]) delete state.marks[fam.head];
        if (kind === "know" && state.marks[fam.head] === "know" && !els.next.disabled) {
            render();
            setTimeout(() => go(1), 250);
            return;
        }
        render();
    }

    // Sound: the English word, same voice as the rest of the app.
    const audio = new Audio();
    let playingEl = null;
    function play(slug, el) {
        if (playingEl) playingEl.classList.remove("playing");
        playingEl = el;
        el.classList.add("playing");
        audio.src = `media/families/${encodeURIComponent(slug)}.mp3?v=${DATA_VERSION}`;
        audio.play().catch(done);
    }
    const done = () => { if (playingEl) playingEl.classList.remove("playing"); playingEl = null; };
    audio.addEventListener("ended", done);
    audio.addEventListener("error", done);

    els.card.addEventListener("click", event => {
        const target = event.target.closest("[data-audio]");
        if (target) { play(target.dataset.audio, target); return; }
        els.card.classList.toggle("flipped");
        els.hint.hidden = true;
    });
    els.card.addEventListener("keydown", event => {
        if (event.key === " " || event.key === "Enter") { event.preventDefault(); els.card.classList.toggle("flipped"); }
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
