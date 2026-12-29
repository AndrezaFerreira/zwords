/* "Qual forma completa?": a sentence with a gap and words of the same family as options. */
(() => {
    const DATA_VERSION = 3;
    const FAM_VERSION = 137;
    const EAR_VERSION = 441;
    const ROUND = 10, LIVES = 3, KEY = "zw_quiz";
    const $ = id => document.getElementById(id);
    const CLASS = { v: "verbo", s: "substantivo", a: "adjetivo", d: "advérbio" };
    const GROUP = { conj: "v", subst: "s", adj: "a", adv: "d" };

    let quiz = {}, order = [], info = {}, state, round = [], at = 0, lives = LIVES, results = [];

    const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || { pos: 0 }; } catch (e) { return { pos: 0 }; } };
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } };

    // ---- sound: the English word, cut from the word-list audio or its own clip (like Famílias) ----
    const parts = new Map(), blocks = new Map();
    let clip = new Audio(), token = 0, stopTimer = 0;
    const part = p => { if (!parts.has(p)) parts.set(p, fetch(`ear/${String(p).padStart(3, "0")}.json?v=${EAR_VERSION}`).then(r => r.json()).catch(() => null)); return parts.get(p); };
    const block = p => {
        if (!blocks.has(p)) { const a = new Audio(); a.preload = "auto"; a.src = `ear/${String(p).padStart(3, "0")}.m4a?v=${EAR_VERSION}`; blocks.set(p, a); }
        return blocks.get(p);
    };
    function stopAll() { token++; clearTimeout(stopTimer); clip.pause(); blocks.forEach(a => a.pause()); }
    function playClip(src) { clip = new Audio(src); clip.play().catch(() => {}); }
    async function say(word) {
        const ref = info[word]?.ref;
        stopAll();
        if (!ref) return;
        if (typeof ref === "string") {
            playClip(ref.startsWith("het:") ? `data/game/het/${ref.slice(4)}.m4a?v=1` : `media/families/${encodeURIComponent(ref)}.mp3?v=${FAM_VERSION}`);
            return;
        }
        const [p, i] = ref, my = token, a = block(p);
        if (a.readyState === 0) { a.muted = true; a.play().catch(() => {}); }
        const data = await part(p);
        if (my !== token) return;
        let row = data && data.words[i];
        if (!row || row[0] !== word) row = data && data.words.find(r => r[0] === word);
        if (!row) { a.pause(); a.muted = false; playClip(`media/families/${encodeURIComponent(word)}.mp3?v=${FAM_VERSION}`); return; }
        const go = () => {
            if (my !== token) return;
            a.pause(); a.muted = false; a.currentTime = row[2] / 1000;
            a.play().catch(() => {});
            clearTimeout(stopTimer);
            stopTimer = setTimeout(() => a.pause(), row[3] - row[2] + 200);
        };
        if (a.readyState >= 1) go(); else a.addEventListener("loadedmetadata", go, { once: true });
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

    function show() {
        const word = round[at], q = quiz[word];
        const [en, pt, opts, hint, head] = q;
        $("qFam").textContent = `família ${head}`;
        const re = new RegExp(`(^|[^\\w'-])(${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?![\\w'-])`, "i");
        const m = en.match(re);
        const cut = m ? m.index + m[1].length : -1;
        const q1 = $("qEn"); q1.replaceChildren();
        const gap = document.createElement("span"); gap.className = "gap"; gap.textContent = "\u00a0";
        if (cut >= 0) q1.append(en.slice(0, cut), gap, en.slice(cut + m[2].length)); else q1.append(en);
        $("qPt").textContent = pt;
        $("qHintText").hidden = true; $("qHintText").textContent = hint; $("qHint").hidden = false;
        $("qNext").hidden = true;
        const box = $("qOpts"); box.replaceChildren();
        for (const w of shuffle([word, ...opts])) {
            const b = document.createElement("button");
            b.type = "button";
            const c = info[w]?.cls;
            b.className = "q-opt" + (c ? ` c-${c}` : "");
            b.innerHTML = `<span></span>${c && CLASS[c] ? `<small>${CLASS[c]}</small>` : ""}`;
            b.firstChild.textContent = w;
            b.addEventListener("click", () => answer(b, w, word, gap));
            box.append(b);
        }
        paintTop();
    }

    function answer(btn, w, word, gap) {
        const buttons = [...$("qOpts").children];
        if (w === word) {
            btn.classList.add("ok");
            buttons.forEach(b => { b.disabled = true; });
            gap.textContent = word; gap.classList.add("ok");
            gap.onclick = () => say(word);
            say(word);
            const first = !results.some(r => r[0] === word);
            if (first) results.push([word, !btn.dataset.missed && !buttons.some(b => b.classList.contains("bad"))]);
            $("qHintText").hidden = false; $("qHint").hidden = true;
            $("qNext").hidden = false;
        } else {
            btn.classList.add("bad"); btn.disabled = true;
            lives = Math.max(0, lives - 1);
            if (!results.some(r => r[0] === word)) { results.push([word, false]); round.push(word); }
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
        for (const [w, ok] of results) {
            const p = document.createElement("p");
            if (!ok) p.className = "miss";
            const b = document.createElement("b"); b.textContent = w;
            p.append(ok ? "✓ " : "✗ ", b, ` · ${quiz[w][1]}`);
            p.addEventListener("click", () => say(w));
            list.append(p);
        }
        $("round").textContent = "";
    }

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
        const seen = new Set();
        for (const f of fams) {
            const head = String(f.h).split("|")[0];
            const words = [[head, f.pos, f.a], ...f.g.flatMap(([g, items]) => items.map(it => [String(it[0]).split("|")[0], g === "pref" ? (pos[String(it[0]).split("|")[0]] || "") : GROUP[g], it[2]]))];
            for (const [w, cls, ref] of words) {
                if (!info[w]) info[w] = { cls: ["v", "s", "a", "d"].includes(cls) ? cls : "", ref };
                if (quiz[w] && quiz[w][4] === head && !seen.has(w)) { seen.add(w); order.push(w); }
            }
        }
        state = load();
        startRound();
    });
})();
