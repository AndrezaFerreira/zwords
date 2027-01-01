/* "Qual forma completa?": a sentence with a gap and words of the same family as options. */
(() => {
    const DATA_VERSION = 29;
    const FAM_VERSION = 163;
    const EAR_VERSION = 467;
    const ROUND = 10, LIVES = 3, KEY = "zw_quiz";
    const $ = id => document.getElementById(id);
    const CLASS = { v: "verbo", s: "substantivo", a: "adjetivo", d: "advérbio" };
    const GROUP = { conj: "v", subst: "s", adj: "a", adv: "d" };
    const SHORT = { v: "verbo", s: "subst.", a: "adj.", d: "adv." };
    const GROUP_NAME = { v: "Verbo", s: "Substantivos", a: "Adjetivos", d: "Advérbios", p: "Prefixos" };
    const famByHead = {};
    /** The family's words by class, without translations (it must not give the answer away). */
    function paintFamily(head) {
        const box = $("qFamily"); box.replaceChildren();
        const f = famByHead[head];
        if (!f) return;
        const by = { v: [], s: [], a: [], d: [], p: [] };
        for (const [g, items] of f.g) { const c = g === "pref" ? "p" : GROUP[g]; if (c) for (const it of items) { const w = String(it[0]).split("|")[0]; if (!by[c].includes(w)) by[c].push(w); } }
        // the head word goes first in its own class, as on the word card
        if (by[f.pos] && !by[f.pos].includes(head)) by[f.pos].unshift(head);
        for (const c of "vsadp") {
            if (!by[c].length) continue;
            const d = document.createElement("div"); d.className = `g-${c}`;
            const b = document.createElement("b"); b.textContent = GROUP_NAME[c];
            d.append(b, ...by[c].map(w => { const s = document.createElement("span"); s.textContent = w; return s; }));
            box.append(d);
        }
    }
    const classesOf = {};  // every class a word has in the game's sentences, e.g. love: v, s

    let quiz = {}, order = [], info = {}, state, round = [], at = 0, lives = LIVES, results = [];

    const FAV_KEY = "zw_quiz_fav";
    let favs = (() => { try { return JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch (e) { return []; } })();
    const saveFavs = () => { try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch (e) { /* ignore */ } };
    const isFav = w => favs.includes(w);
    const base = k => String(k).split("|")[0];
    function paintStar() {
        const on = isFav(round[at]);
        $("qStar").setAttribute("aria-pressed", String(on));
        $("qStar").setAttribute("aria-label", on ? "Tirar dos favoritos" : "Favoritar a frase");
    }
    function toggleFav(w) {
        favs = isFav(w) ? favs.filter(x => x !== w) : [w, ...favs];
        saveFavs();
    }
    // Every sentence answered wrong at least once, newest first, kept until removed.
    const MISS_KEY = "zw_quiz_miss";
    let misses = (() => { try { return JSON.parse(localStorage.getItem(MISS_KEY)) || []; } catch (e) { return []; } })();
    const saveMisses = () => { try { localStorage.setItem(MISS_KEY, JSON.stringify(misses)); } catch (e) { /* ignore */ } };
    function addMiss(k) { misses = [k, ...misses.filter(x => x !== k)]; saveMisses(); }
    let lastView = "stage", listKind = "";
    function showFavs(kind = "fav") {
        if ($("favs").hidden) lastView = !$("end").hidden ? "end" : "stage";
        listKind = kind;
        const miss = kind === "miss";
        $("favsBtn").setAttribute("aria-pressed", String(!miss));
        $("missBtn").setAttribute("aria-pressed", String(miss));
        stopAll();
        $("stage").hidden = true; $("end").hidden = true; $("favs").hidden = false;
        $("favsTitle").textContent = miss ? "Frases que errei" : "Frases favoritas";
        const list = $("favsList"); list.replaceChildren();
        const items = (miss ? misses : favs).filter(w => quiz[w]);
        const many = `${items.length} ${items.length === 1 ? "frase" : "frases"} · toque para ouvir a palavra`;
        $("favsSub").textContent = items.length ? many : miss ? "As frases que você errar no jogo ficam guardadas aqui." : "Toque na estrela de uma frase para guardá-la aqui.";
        for (const k of items) {
            const w = base(k), [en, pt] = quiz[k];
            const row = document.createElement("div"); row.className = "q-fav";
            const box = document.createElement("div");
            const e = document.createElement("p"); e.className = "en";
            const m = en.match(new RegExp(`(^|[^\\w'-])(${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?![\\w'-])`, "i"));
            if (m) { const cut = m.index + m[1].length; const b = document.createElement("b"); b.textContent = m[2]; e.append(en.slice(0, cut), b, en.slice(cut + m[2].length)); } else e.textContent = en;
            const t = document.createElement("p"); t.className = "pt"; t.textContent = pt;
            box.append(e, t); box.addEventListener("click", () => say(w));
            const x = document.createElement("button"); x.type = "button";
            if (miss) {
                x.className = "x"; x.textContent = "✕"; x.setAttribute("aria-label", "Tirar da lista de erros");
                x.addEventListener("click", () => { misses = misses.filter(m => m !== k); saveMisses(); showFavs("miss"); });
            } else {
                x.textContent = "★"; x.setAttribute("aria-label", "Tirar dos favoritos");
                x.addEventListener("click", () => { toggleFav(k); showFavs(); });
            }
            row.append(box, x); list.append(row);
        }
    }

    const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || { pos: 0 }; } catch (e) { return { pos: 0 }; } };
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } };

    // ---- sound: the English word, cut from the word-list audio or its own clip (like Famílias) ----
    const parts = new Map(), blocks = new Map();
    let clip = new Audio(), token = 0, stopTimer = 0;
    const partData = new Map();  // parts already loaded: a tap can then pick the clip at once
    const part = p => { if (!parts.has(p)) parts.set(p, fetch(`ear/${String(p).padStart(3, "0")}.json?v=${EAR_VERSION}`).then(r => r.json()).then(d => { partData.set(p, d); return d; }).catch(() => null)); return parts.get(p); };
    const block = p => {
        if (!blocks.has(p)) { const a = new Audio(); a.preload = "auto"; a.src = `ear/${String(p).padStart(3, "0")}.m4a?v=${EAR_VERSION}`; blocks.set(p, a); }
        return blocks.get(p);
    };
    function stopAll() { token++; clearTimeout(stopTimer); clip.pause(); own.pause(); blocks.forEach(a => a.pause()); }
    function playClip(src) { clip = new Audio(src); clip.play().catch(() => {}); }
    // Word clips use one reused element: started once by a tap, iPhone then lets it play after
    // the short wait for the word's place in the list.
    const own = new Audio();
    const clipUrl = h => `ear_w/${h.slice(0, 2)}/${h}.aac`;
    function playOwn(src) { if (!own.src.endsWith(src)) own.src = src; own.muted = false; own.currentTime = 0; own.play().catch(() => {}); }
    async function say(word) {
        const ref = info[word]?.ref;
        stopAll();
        if (!ref) return;
        if (typeof ref === "string") {
            playClip(ref.startsWith("het:") ? `data/game/het/${ref.slice(4)}.aac?v=1` : `media/families/${encodeURIComponent(ref)}.aac?v=${FAM_VERSION}`);
            return;
        }
        const [p, i] = ref, my = token;
        const pd = partData.get(p);
        if (pd && pd.clips) {
            const ri = pd.words[i]?.[0] === word ? i : pd.words.findIndex(r => r[0] === word);
            if (ri >= 0 && pd.clips[ri]) { playOwn(clipUrl(pd.clips[ri])); return; }
        }
        const a = block(p);
        if (!own.dataset.unlocked && own.src) { own.dataset.unlocked = "1"; own.muted = true; own.play().then(() => { if (own.muted) own.pause(); }).catch(() => {}); }
        if (!a.dataset.unlocked) { a.dataset.unlocked = "1"; a.muted = true; a.play().catch(() => {}); }  // iPhone: start inside the tap, even if already downloaded ahead
        const data = await part(p);
        if (my !== token) return;
        let ri = data && data.words[i] && data.words[i][0] === word ? i : (data ? data.words.findIndex(r => r[0] === word) : -1);
        let row = ri >= 0 ? data.words[ri] : null;
        if (!row) { a.pause(); a.muted = false; playClip(`media/families/${encodeURIComponent(word)}.aac?v=${FAM_VERSION}`); return; }
        // The word's own small clip (ear_w/): a few KB, plays at once even on a slow connection.
        if (data.clips && data.clips[ri]) { a.pause(); a.muted = true; playOwn(clipUrl(data.clips[ri])); return; }
        const stopAt = row[3] / 1000 + 0.08;
        // The stop timer counts only while sound really comes out (see families.js): it starts
        // when playback starts, with the time left to the word's end, and pauses while waiting.
        a.onplaying = () => {
            if (my !== token) return;
            clearTimeout(stopTimer);
            stopTimer = setTimeout(() => { if (my === token) a.pause(); }, Math.max(80, (stopAt - a.currentTime) * 1000 + 60));
        };
        a.onwaiting = () => { if (my === token) clearTimeout(stopTimer); };
        a.ontimeupdate = () => { if (my === token && a.currentTime >= stopAt) a.pause(); };
        const go = () => {
            if (my !== token) return;
            a.pause(); a.muted = false; a.currentTime = row[2] / 1000;
            a.play().catch(() => {});
        };
        if (a.readyState >= 1) go(); else a.addEventListener("loadedmetadata", go, { once: true });
    }

    // Download ahead: when a sentence is shown, move its word's audio block (paused) to the word, so
    // the browser fetches that stretch while the player reads; the sound is then ready at once.
    async function prime(word) {
        const ref = info[word]?.ref;
        if (!Array.isArray(ref)) return;
        const [p, i] = ref;
        const data = await part(p);
        let ri = data && data.words[i] && data.words[i][0] === word ? i : (data ? data.words.findIndex(r => r[0] === word) : -1);
        let row = ri >= 0 ? data.words[ri] : null;
        if (row && data.clips && data.clips[ri]) {
            const u = clipUrl(data.clips[ri]);
            fetch(u).catch(() => {});
            if (!own.src) own.src = u;  // so the first tap can start it (iPhone)
            return;
        }
        if (!row) return;
        const a = block(p);
        if (!a.paused) return;
        const seek = () => { if (a.paused) a.currentTime = row[2] / 1000; };
        if (a.readyState >= 1) seek(); else { a.addEventListener("loadedmetadata", seek, { once: true }); if (a.networkState !== 2) a.load(); }
    }

    // ---- game ----
    const shuffle = list => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } return list; };

    function startRound() {
        if (state.pos >= order.length) state.pos = 0;
        round = order.slice(state.pos, state.pos + ROUND);
        at = 0; lives = LIVES; results = [];
        $("end").hidden = true; $("stage").hidden = false;
        show();
    }

    function paintTop() {
        $("hearts").textContent = "❤️".repeat(lives) + "🤍".repeat(LIVES - lives);
        $("where").textContent = `${(state.pos + 1).toLocaleString("pt-BR")} / ${order.length.toLocaleString("pt-BR")}`;
        $("round").textContent = `Frase ${Math.min(at + 1, round.length)} de ${round.length}`;
        $("bar").style.width = `${(at / round.length) * 100}%`;
    }

    // Every English word of the sentence can be tapped to hear it (data/game/sent_clips.json:
    // word -> its clip in ear_w/, or "f" for the family clip).
    let sentClips = null;
    const loadSentClips = () => sentClips || (sentClips = fetch(`data/game/sent_clips.json?v=${DATA_VERSION}`).then(r => r.json()).catch(() => ({})));
    const TOKEN = /[A-Za-zÀ-ÿ](?:[A-Za-zÀ-ÿ'’-]*[A-Za-zÀ-ÿ])?/g;
    function tapWords(text) {
        const out = []; let last = 0;
        for (const m of text.matchAll(TOKEN)) {
            if (m.index > last) out.push(text.slice(last, m.index));
            const s = document.createElement("span"); s.className = "w"; s.textContent = m[0];
            out.push(s); last = m.index + m[0].length;
        }
        if (last < text.length) out.push(text.slice(last));
        return out;
    }
    async function sayAny(raw, el) {
        const w = raw.replace(/’/g, "'").toLowerCase();
        stopAll();
        const my = token;
        if (!own.dataset.unlocked) { own.dataset.unlocked = "1"; own.muted = true; own.play().then(() => { if (own.muted) own.pause(); }).catch(() => {}); }  // iPhone: start inside the tap
        const map = await loadSentClips();
        if (my !== token) return;
        const h = map[w];
        if (el) { el.classList.add("on"); setTimeout(() => el.classList.remove("on"), 450); }
        if (h === "f") playClip(`media/families/${encodeURIComponent(w)}.aac?v=${FAM_VERSION}`);
        else if (h) playOwn(clipUrl(h));
        else if (info[w]) say(w);
    }
    $("qEn").addEventListener("click", e => { const s = e.target.closest(".w"); if (s) sayAny(s.textContent, s); });

    function show() {
        const key = round[at], word = base(key), q = quiz[key];
        const [en, pt, opts, hint, head, tcls] = q;
        $("qFam").textContent = `família ${head}`;
        paintFamily(head);
        const re = new RegExp(`(^|[^\\w'-])(${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?![\\w'-])`, "i");
        const m = en.match(re);
        const cut = m ? m.index + m[1].length : -1;
        const q1 = $("qEn"); q1.replaceChildren();
        const gap = document.createElement("span"); gap.className = "gap"; gap.textContent = "\u00a0";
        if (cut >= 0) q1.append(...tapWords(en.slice(0, cut)), gap, ...tapWords(en.slice(cut + m[2].length))); else q1.append(...tapWords(en));
        $("qPt").textContent = pt;
        $("qHintText").hidden = true; $("qHintText").textContent = hint; $("qHint").hidden = false;
        $("qNext").hidden = true;
        const box = $("qOpts"); box.replaceChildren();
        for (const w of shuffle([word, ...opts])) {
            const b = document.createElement("button");
            b.type = "button";
            // every option shows all the classes it has (love: verbo · subst.), so the label gives
            // nothing away; once answered, the right one shows its class in this sentence
            const own = classesOf[w] || [info[w]?.cls].filter(Boolean);
            const c = own[0] || "";
            // each class in its own colour (verbo green, subst. in the noun colour…)
            const label = own.length > 1 ? own.map(x => `<i class="k-${x}">${SHORT[x]}</i>`).join(" · ") : (CLASS[c] ? `<i class="k-${c}">${CLASS[c]}</i>` : "");
            b.className = "q-opt" + (c ? ` c-${c}` : "");
            b.innerHTML = `<span></span>${label ? `<small>${label}</small>` : ""}`;
            b.firstChild.textContent = w;
            b.addEventListener("click", () => answer(b, w, word, gap, key));
            box.append(b);
        }
        paintTop();
        paintStar();
        prime(word);
    }

    function answer(btn, w, word, gap, key) {
        const buttons = [...$("qOpts").children];
        if (w === word) {
            btn.classList.add("ok");
            const tc = quiz[key]?.[5];
            if (tc && CLASS[tc]) { const sm = btn.querySelector("small"); if (sm) sm.innerHTML = `<i class="k-${tc}">${CLASS[tc]}</i>`; btn.className = btn.className.replace(/\bc-\w\b/, `c-${tc}`); }
            buttons.forEach(b => { b.disabled = true; });
            gap.textContent = word; gap.classList.add("ok");
            gap.onclick = () => say(word);
            say(word);
            const first = !results.some(r => r[0] === key);
            if (first) results.push([key, !btn.dataset.missed && !buttons.some(b => b.classList.contains("bad"))]);
            $("qHintText").hidden = false; $("qHint").hidden = true;
            $("qNext").hidden = false;
        } else {
            btn.classList.add("bad"); btn.disabled = true;
            lives = Math.max(0, lives - 1);
            addMiss(key);
            if (!results.some(r => r[0] === key)) { results.push([key, false]); round.push(key); }
            paintTop();
            if (lives === 0) setTimeout(() => finish(false), 700);
        }
    }

    function next() {
        at++;
        if (at >= round.length) finish(true); else show();
    }

    function finish(passed) {
        $("stage").hidden = true; $("end").hidden = false;
        const right = results.filter(r => r[1]).length, total = results.length;
        $("bar").style.width = "100%";
        if (passed) {
            state.pos += ROUND; save();
            $("endBig").textContent = right === total ? "Perfeito! 🎉" : "Rodada concluída!";
            $("endSub").textContent = `${right} de ${total} certas de primeira`;
            $("endNext").textContent = "Próxima rodada";
        } else {
            $("endBig").textContent = "Acabaram as vidas";
            $("endSub").textContent = "Vamos repetir esta rodada.";
            $("endNext").textContent = "Tentar de novo";
        }
        const list = $("endList"); list.replaceChildren();
        for (const [k, ok] of results) {
            const w = base(k), p = document.createElement("p");
            if (!ok) p.className = "miss";
            const b = document.createElement("b"); b.textContent = w;
            p.append(ok ? "✓ " : "✗ ", b, ` · ${quiz[k][1]}`);
            p.addEventListener("click", () => say(w));
            list.append(p);
        }
        $("round").textContent = "";
    }

    $("qStar").addEventListener("click", () => { toggleFav(round[at]); paintStar(); });
    // Each icon opens its list; tapping the open one again goes back to the game.
    const openList = kind => { if (!$("favs").hidden && listKind === kind) $("favsBack").click(); else showFavs(kind); };
    $("favsBtn").addEventListener("click", () => openList("fav"));
    $("missBtn").addEventListener("click", () => openList("miss"));
    $("favsBack").addEventListener("click", () => {
        $("favs").hidden = true; $(lastView).hidden = false; listKind = "";
        $("favsBtn").setAttribute("aria-pressed", "false"); $("missBtn").setAttribute("aria-pressed", "false");
        if (lastView === "stage") paintStar();
    });
    $("qHint").addEventListener("click", () => { $("qHintText").hidden = false; $("qHint").hidden = true; });
    $("qNext").addEventListener("click", next);
    $("endNext").addEventListener("click", startRound);
    $("reset").addEventListener("click", () => {
        if (!confirm("Recomeçar o jogo do começo? O progresso será apagado.")) return;
        state = { pos: 0 }; save(); startRound();
    });

    Promise.all([
        fetch(`data/game/fam_quiz.json?v=${DATA_VERSION}`).then(r => r.json()),
        fetch(`data/families.json?v=${FAM_VERSION}`).then(r => r.json()),
        fetch(`data/game/pos.json?v=${DATA_VERSION}`).then(r => r.json()).catch(() => ({}))
    ]).then(([q, fams, pos]) => {
        quiz = q;
        for (const [k, v] of Object.entries(q)) {
            const w = base(k), c = v[5];
            if (!c) continue;
            const list = classesOf[w] || (classesOf[w] = []);
            if (!list.includes(c)) (k === w ? list.unshift(c) : list.push(c));
        }
        const seen = new Set();
        for (const f of fams) {
            const head = String(f.h).split("|")[0];
            famByHead[head] = f;
            const words = [[head, f.pos, f.a], ...f.g.flatMap(([g, items]) => items.map(it => [String(it[0]).split("|")[0], g === "pref" ? (pos[String(it[0]).split("|")[0]] || "") : GROUP[g], it[2]]))];
            for (const [w, cls, ref] of words) {
                if (!info[w]) info[w] = { cls: ["v", "s", "a", "d"].includes(cls) ? cls : "", ref };
                if (quiz[w] && quiz[w][4] === head && !seen.has(w)) { seen.add(w); order.push(w); for (const c of "vsad") if (quiz[`${w}|${c}`]) order.push(`${w}|${c}`); }
            }
        }
        state = load();
        startRound();
        setTimeout(loadSentClips, 1500);
    });
})();
