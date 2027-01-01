/* ============================================================
   ZWORDS JOGO
   Pares inglês ↔ português em peças empilhadas. Toque numa peça
   livre para levá-la à bandeja; a palavra e a tradução dela somem
   juntas. Cada fase usa as próximas palavras da lista do treino
   de ouvido, então nenhuma palavra se repete entre as fases.
   ============================================================ */

(() => {
    "use strict";
    /** The word and its regular forms in a sentence: make → make, makes, making. */
    function wordFormsRegex(word) {
        const escR = t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const w = String(word).toLowerCase();
        const forms = new Set([w, w + "s", w + "es", w + "ing", w + "ed", w + "d", w + "'s"]);
        if (/e$/.test(w)) forms.add(w.slice(0, -1) + "ing");
        if (/[^aeiou]y$/.test(w)) { forms.add(w.slice(0, -1) + "ies"); forms.add(w.slice(0, -1) + "ied"); }
        if (/[^aeiou][aeiou][bdgklmnprt]$/.test(w)) { forms.add(w + w.slice(-1) + "ing"); forms.add(w + w.slice(-1) + "ed"); }
        if (/ie$/.test(w)) forms.add(w.slice(0, -2) + "ying");
        const alt = [...forms].sort((a, b) => b.length - a.length).map(escR).join("|");
        return new RegExp(`(?<![A-Za-z'])(${alt})(?![A-Za-z])`, "i");
    }


    // Same value as EAR_VERSION in listen.js: bump both together.
    const EAR_VERSION = 466;
    const STORE_KEY = "zwords-game-v1";
    const RESET_ID = "2026-12-22";
    const SOUND_KEY = "zwords-game-sound";
    const TRAY_SIZE = 5;
    const POWERS = 3;
    const MAX_PT = 34;
    // Other meanings that are completely different (watch → relógio) come back as their own pair.
    const SENSES_VERSION = 301;
    const NEW_SENSES_VERSION = 241; // data/game/new_senses.json: bump when meanings are added to words
    const PT_VOICE_VERSION = 247; // data/game/pt: Portuguese voice of each card, said after the English one on a match
    const ADDED_VERSION = 6; // data/game/added.json: bump when words are added to the list
    const SENSE_GAP = 4; // levels between one meaning and the next
    // Meanings that only exist inside an expression: the English tile shows the expression.
    const PHRASES = {
        "course|claro": "of course",
        "couple|alguns": "a couple of",
        "couple|alguns (a couple of)": "a couple of",
        "afraid|infelizmente": "I'm afraid",
        "load|um monte": "loads of",
        "welcome|de nada": "you're welcome",
        "about|prestes a": "about to",
        "either|também não": "I don't either",
        "used|costumava": "used to",
        "head|ir para": "head to"
    };
    // Words the player marks to study come back every few levels until removed.
    const STUDY_EVERY = 3;
    const STUDY_MAX = 3; // per level

    const $ = id => document.getElementById(id);
    const boardEl = $("board");
    const trayEl = $("tray");
    const fxEl = $("fx");

    // ---------- saved progress ----------
    function loadState() {
        try {
            const s = JSON.parse(localStorage.getItem(STORE_KEY));
            // One-time reset for everyone after the word list was reordered (22/12); the study list is kept.
            if (s && s.reset !== RESET_ID) return { cursor: 0, level: 1, learned: 0, queue: [], study: s.study || [], reset: RESET_ID };
            if (s && Number.isInteger(s.cursor) && Number.isInteger(s.level)) return s;
        } catch (error) { /* ignore */ }
        return { cursor: 0, level: 1, learned: 0, queue: [], study: [], reset: RESET_ID };
    }

    function saveState() {
        try { localStorage.setItem(STORE_KEY, JSON.stringify(saved)); } catch (error) { /* ignore */ }
    }

    let saved = loadState();
    saveState();
    let soundOn = true;
    try { soundOn = localStorage.getItem(SOUND_KEY) !== "off"; } catch (error) { /* ignore */ }

    // ---------- word list (the same list as the ear training) ----------
    let index = null;
    const parts = new Map();

    async function loadIndex() {
        if (!index) index = await fetch(`ear/index.json?v=${EAR_VERSION}`).then(r => r.json());
        return index;
    }

    const partData = new Map();  // parts already loaded, to find a word's clip inside the tap

    async function loadPart(p) {
        if (!parts.has(p)) {
            const name = String(p).padStart(3, "0");
            parts.set(p, fetch(`ear/${name}.json?v=${EAR_VERSION}`).then(r => r.json()).then(d => { partData.set(p, d); return d; }));
        }
        return parts.get(p);
    }

    async function wordAt(g) {
        const idx = await loadIndex();
        const p = Math.floor(g / idx.per) + 1;
        if (p > idx.parts) return null;
        const row = (await loadPart(p)).words[g - (p - 1) * idx.per];
        return row ? row[0] : null;
    }

    /** The saved position follows the word where the player stopped, so a reordered or shorter list skips nothing. */
    async function syncCursor() {
        if (!saved.cursorWord) { saved.cursorWord = await wordAt(saved.cursor); return; }
        if (await wordAt(saved.cursor) === saved.cursorWord) return;
        const idx = await loadIndex();
        const here = Math.floor(saved.cursor / idx.per) + 1;
        const order = [here, here - 1, here + 1, here - 2, here + 2];
        for (let p = 1; p <= idx.parts; p++) if (!order.includes(p)) order.push(p);
        for (const p of order) {
            if (p < 1 || p > idx.parts) continue;
            const i = (await loadPart(p)).words.findIndex(r => r[0] === saved.cursorWord);
            if (i >= 0) { saved.cursor = (p - 1) * idx.per + i; saveState(); return; }
        }
    }

    /** First Portuguese sense of a screen line, without notes in parentheses. */
    function firstSense(display) {
        const head = String(display || "").split(" · ")[0];
        // Context in parentheses stays when it fits ("ligar (telefonar)"); pronunciation never does ("usar (juːz)").
        // Context in parentheses always stays; pronunciation notes never do.
        return head.replace(/\s*\([^)]*[ˈːəɪʊʌæɒɜθðŋʃʒɔɑ][^)]*\)/g, "").replace(/\s+/g, " ").trim();
    }

    function playable(row) {
        const [en, display] = row;
        if (!en || !display) return null;
        if (/^(passado|particípio|plural) de /.test(display)) return null;
        const pt = firstSense(display);
        if (!pt || pt.length > MAX_PT) return null;
        if (pt.toLowerCase() === en.toLowerCase()) return null;
        return pt;
    }

    /**
     * The next `count` playable pairs starting at global word `from`.
     * Returns the pairs and the global index right after the last one used.
     */
    async function nextWords(from, count, seenEn = new Set(), seenPt = new Set()) {
        const idx = await loadIndex();
        const per = idx.per;
        const total = idx.all || idx.total;
        const out = [];
        let g = from;
        while (out.length < count && g < total) {
            const p = Math.floor(g / per) + 1;
            const data = await loadPart(p);
            const row = data.words[g - (p - 1) * per];
            g++;
            if (!row) continue;
            const pt = playable(row);
            if (!pt) continue;
            const enKey = row[0].toLowerCase();
            const ptKey = pt.toLowerCase();
            if (seenEn.has(enKey) || seenPt.has(ptKey)) continue;
            seenEn.add(enKey);
            seenPt.add(ptKey);
            out.push(decorate({ en: row[0], pt, part: p, start: row[2], end: row[3], g: g - 1, ipa: row[4] }, row[1], true));
        }
        return { words: out, next: g };
    }

    // ---------- part of speech and meaning number ----------
    const POS_VERSION = 304;
    const POS_NAMES = { v: "verbo", s: "substantivo", a: "adjetivo", d: "advérbio", o: "outra" };
    let posData = null;

    async function loadPos() {
        if (!posData) {
            try {
                posData = await fetch(`data/game/pos.json?v=${POS_VERSION}`).then(r => r.json());
            } catch (error) {
                posData = {};
            }
        }
        return posData;
    }

    /** Adds the part of speech and the number of the meaning (1 = most common) to a pair. */
    function decorate(w, display, first) {
        const list = String(display || "").split(" · ").map(x => x.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase());
        const i = list.indexOf(w.pt.replace(/\s*\([^)]*\)/g, "").trim().toLowerCase());
        w.num = i >= 0 ? i + 1 : 1;
        // Words with two pronunciations keep the one of this meaning: "ao vivo (laɪv)".
        const item = String(display || "").split(" · ")[i >= 0 ? i : 0] || "";
        const own = item.match(/\(([^)]*[ˈːəɪʊʌæɒɜθðŋʃʒɔɑ][^)]*)\)/);
        // Two pronunciations: remember which one this meaning uses, to play only that one.
        if (w.ipa && w.ipa.includes(" · ")) {
            const k = own ? w.ipa.split(" · ").indexOf(own[1]) : 0;
            w.het = (k >= 0 ? k : 0) + 1;
        }
        if (own) w.ipa = own[1];
        else if (w.ipa && w.ipa.includes(" · ")) w.ipa = w.ipa.split(" · ")[0];
        w.pos = (posData && (first ? posData[w.en] : posData[`${w.en}|${w.pt}`] || posData[`${w.en}|${w.orig || w.pt}`])) || "s";
        if (!first && !posData[`${w.en}|${w.orig || w.pt}`] && w.num === 1) w.pos = posData[w.en] || "s";
        return w;
    }

    // ---------- other meanings of a word ----------
    let senses = null;

    async function loadSenses() {
        if (!senses) {
            try {
                senses = await fetch(`data/game/senses.json?v=${SENSES_VERSION}`).then(r => r.json());
            } catch (error) {
                senses = {};
            }
        }
        return senses;
    }

    /** Text for a meaning tile: keeps the hint in parentheses when it fits. */
    function senseText(pt) {
        return pt.length > MAX_PT ? pt.replace(/\s*\([^)]*\)/g, "").trim() : pt;
    }

    function scheduleSenses(en, fromLevel) {
        const s = senses && senses[en];
        if (!s) return;
        s[1].forEach((pt, k) => {
            const key = `${en}|${k}`;
            if (saved.queue.some(q => q.key === key)) return;
            saved.queue.push({ key, en, pt: senseText(pt), orig: pt, g: s[0], due: fromLevel + SENSE_GAP * (k + 1) });
        });
    }

    /** Players from before this feature: their past words get their other meanings spread out. */
    async function ensureQueue() {
        await loadSenses();
        if (Array.isArray(saved.queue)) return;
        saved.queue = [];
        const old = Object.entries(senses).filter(([, v]) => v[0] < saved.cursor).sort((a, b) => a[1][0] - b[1][0]);
        old.forEach(([en], i) => scheduleSenses(en, saved.level - SENSE_GAP + 1 + Math.floor(i / 2)));
        saveState();
    }

    async function rowAt(g) {
        const idx = await loadIndex();
        const p = Math.floor(g / idx.per) + 1;
        const data = await loadPart(p);
        return { row: data.words[g - (p - 1) * idx.per], part: p };
    }

    /** Where a word is in the list now (the list can grow): the saved position if it still holds the word, else a search. */
    async function findWord(en, hint) {
        const idx = await loadIndex();
        if (Number.isInteger(hint) && await wordAt(hint) === en) return hint;
        const s = senses && senses[en];
        if (s && await wordAt(s[0]) === en) return s[0];
        const here = Number.isInteger(hint) ? Math.floor(hint / idx.per) + 1 : 1;
        const order = [here, here + 1, here - 1];
        for (let p = 1; p <= idx.parts; p++) if (!order.includes(p)) order.push(p);
        for (const p of order) {
            if (p < 1 || p > idx.parts) continue;
            const i = (await loadPart(p)).words.findIndex(r => r[0] === en);
            if (i >= 0) return (p - 1) * idx.per + i;
        }
        return -1;
    }

    /**
     * Words added to the list after the player had already passed their place
     * go into the queue, so nobody misses a new word.
     */
    async function ensureAdded() {
        let added;
        try {
            added = await fetch(`data/game/added.json?v=${ADDED_VERSION}`).then(r => r.json());
        } catch (error) {
            return;
        }
        const items = (added && added.items) || [];
        const last = Number.isInteger(saved.added) ? saved.added : 0;
        let k = 0;
        for (const [en, id] of items) {
            if (id <= last) continue;
            const g = await findWord(en);
            if (g >= 0 && g < saved.cursor && !saved.queue.some(q => q.key === `${en}|new`)) {
                const { row } = await rowAt(g);
                const pt = row && playable(row);
                if (pt) saved.queue.push({ key: `${en}|new`, en, pt, orig: pt, g, due: saved.level + Math.floor(k++ / 2) });
            }
        }
        if (items.length) saved.added = Math.max(last, ...items.map(i => i[1]));
        saveState();
    }

    /**
     * Meanings added to a word after the player had already passed it
     * go into the queue too, so nobody misses a new meaning.
     */
    async function ensureNewSenses() {
        let list;
        try {
            list = await fetch(`data/game/new_senses.json?v=${NEW_SENSES_VERSION}`).then(r => r.json());
        } catch (error) {
            return;
        }
        const items = (list && list.items) || [];
        const last = Number.isInteger(saved.newSenses) ? saved.newSenses : 0;
        const bare = t => String(t).replace(/\s*\([^)]*\)/g, "").trim().toLowerCase();
        let j = 0;
        for (const [en, label, id] of items) {
            if (id <= last) continue;
            const s = senses && senses[en];
            if (!s) continue;
            const k = s[1].findIndex(pt => bare(pt) === bare(label));
            if (k < 0) continue;
            const key = `${en}|${k}`;
            if (saved.queue.some(q => q.key === key)) continue;
            const g = await findWord(en, s[0]);
            if (g < 0 || g >= saved.cursor) continue; // not reached yet: it comes with the word
            const pt = s[1][k];
            saved.queue.push({ key, en, pt: senseText(pt), orig: pt, g, due: saved.level + Math.floor(j++ / 2) });
        }
        if (items.length) saved.newSenses = Math.max(last, ...items.map(i => i[2]));
        saveState();
    }

    /** Meanings due by this level, at most a third of the pairs, never two of the same word. */
    async function dueSenses(count, seenEn, seenPt) {
        const out = [];
        const due = saved.queue.filter(q => q.due <= saved.level).sort((a, b) => a.due - b.due);
        for (const q of due) {
            if (out.length >= count) break;
            const enKey = q.en.toLowerCase();
            const ptKey = q.pt.toLowerCase();
            if (seenEn.has(enKey) || seenPt.has(ptKey)) continue;
            let { row, part } = await rowAt(q.g);
            if (!row || row[0] !== q.en) {
                // The list grew since this was scheduled: find the word where it is now.
                const g = await findWord(q.en, q.g);
                if (g < 0) continue;
                q.g = g;
                ({ row, part } = await rowAt(g));
            }
            seenEn.add(enKey);
            seenPt.add(ptKey);
            // Meanings can be corrected after they were scheduled: use the current text.
            const now = (senses[q.en] || [0, []])[1][Number(q.key.split("|").pop())];
            if (now && now !== q.orig) { q.orig = now; q.pt = senseText(now); }
            const orig = q.orig || now || q.pt;
            const label = PHRASES[`${q.en}|${orig}`];
            out.push(decorate({ en: q.en, pt: label ? q.pt.replace(/\s*\([^)]*\)/g, "") : q.pt, orig, label, part, start: row[2], end: row[3], g: q.g, extra: q.key, ipa: label ? "" : row[4] }, row[1], false));
        }
        return out;
    }

    // ---------- example sentences (the same as the word list) ----------
    let examples = null;

    function loadExamples() {
        if (!examples) examples = fetch("data/listen/examples.json?v=350").then(r => r.json()).catch(() => ({}));
        return examples;
    }

    const bare = t => String(t || "").replace(/\s*\([^)]*\)/g, "").trim().toLowerCase();

    /** The example for the meaning shown on the tile, or the first one. */
    function exampleFor(all, w) {
        const list = all[w.en] || all[w.en.toLowerCase()];
        if (!list || !list.length) return null;
        return list.find(e => bare(e[0]) === bare(w.pt)) || (w.extra || w.study ? null : list[0]);
    }

    /** The English example of the pair just made, with the word in bold, and a mark to study the word. */
    let sentenceWord = null;

    function paintMark() {
        const mark = $("sentenceMark");
        const on = Boolean(sentenceWord && isStudying(sentenceWord));
        mark.setAttribute("aria-pressed", String(on));
        mark.setAttribute("aria-label", on ? "Tirar dos estudos" : "Estudar esta palavra");
    }

    function clearSentence() {
        sentenceWord = null;
        $("sentenceText").textContent = "";
        $("sentenceMark").disabled = true;
        paintMark();
    }

    async function showSentence(w) {
        const el = $("sentence");
        const text = $("sentenceText");
        sentenceWord = w;
        $("sentenceMark").disabled = false;
        paintMark();
        const all = await loadExamples();
        if (sentenceWord !== w) return;
        const e = exampleFor(all, w) || exampleFor(all, { ...w, en: `${w.en}|past` });
        if (!e) { text.textContent = ""; return; }
        const esc = t => t.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
        const word = w.en.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        text.innerHTML = esc(e[1]).replace(wordFormsRegex(w.en), "<b>$1</b>");
        el.classList.remove("show"); void el.offsetWidth; el.classList.add("show");
    }

    // ---------- words to study ----------
    function studyKey(w) {
        return `${w.en.toLowerCase()}|${w.pt.toLowerCase()}`;
    }

    function isStudying(w) {
        return (saved.study || []).some(s => s.key === studyKey(w));
    }

    function setStudy(w, on) {
        saved.study = (saved.study || []).filter(s => s.key !== studyKey(w));
        if (on) saved.study.push({ key: studyKey(w), en: w.en, pt: w.pt, g: w.g, due: saved.level + STUDY_EVERY - 1 });
        saveState();
        renderStudyCount();
    }

    /** The word's row; the list can move a little when words are added, so look nearby too. */
    async function findRow(en, g) {
        const idx = await loadIndex();
        const total = idx.all || idx.total;
        const first = await rowAt(g);
        if (first.row && first.row[0] === en) return first;
        const p = Math.floor(g / idx.per) + 1;
        for (const q of [p, p - 1, p + 1, p - 2, p + 2]) {
            if (q < 1 || (q - 1) * idx.per >= total) continue;
            const data = await loadPart(q);
            const i = data.words.findIndex(r => r[0] === en && !/^(passado|particípio|plural) de /.test(r[1]));
            if (i >= 0) return { row: data.words[i], part: q };
        }
        return { row: null, part: p };
    }

    /**
     * Saved study words keep the translation they had when they were saved.
     * When a translation is changed later ("aval" → "autorização"), bring them up to date.
     */
    let studyRefreshed = false;
    async function refreshStudy() {
        if (studyRefreshed || !(saved.study || []).length) return;
        studyRefreshed = true;
        let changed = false;
        for (const s of saved.study) {
            const { row } = await findRow(s.en, s.g);
            if (!row) continue;
            const items = String(row[1] || "").split(" · ");
            if (items.some(x => bare(x) === bare(s.pt))) continue;
            s.pt = firstSense(row[1]);
            s.key = `${s.en.toLowerCase()}|${s.pt.toLowerCase()}`;
            changed = true;
        }
        if (changed) { saveState(); renderStudyCount(); }
    }

    async function dueStudy(count, seenEn, seenPt) {
        await refreshStudy();
        const out = [];
        const due = (saved.study || []).filter(s => s.due <= saved.level).sort((a, b) => a.due - b.due);
        for (const s of due) {
            if (out.length >= count) break;
            const enKey = s.en.toLowerCase();
            const ptKey = s.pt.toLowerCase();
            if (seenEn.has(enKey) || seenPt.has(ptKey)) continue;
            const { row, part } = await findRow(s.en, s.g);
            if (!row) continue;
            seenEn.add(enKey);
            seenPt.add(ptKey);
            const w = decorate({ en: s.en, pt: s.pt, part, start: row[2], end: row[3], g: s.g, study: s.key, ipa: row[4] }, row[1], false);
            if (w.num === 1) w.pos = posData[s.en] || w.pos;
            out.push(w);
        }
        return out;
    }

    // ---------- sound effects (made on the fly, no files) ----------
    let ctx = null;

    function audioCtx() {
        if (!ctx) {
            const C = window.AudioContext || window.webkitAudioContext;
            if (C) ctx = new C();
        }
        if (ctx && ctx.state === "suspended") ctx.resume();
        return ctx;
    }

    function tone(freq, start, dur, type = "sine", gain = 0.18, slideTo = null) {
        const c = audioCtx();
        if (!c || !soundOn) return;
        const t = c.currentTime + start;
        const osc = c.createOscillator();
        const g = c.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, t);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(g).connect(c.destination);
        osc.start(t);
        osc.stop(t + dur + 0.02);
    }

    const sfx = {
        tap() { tone(520, 0, 0.08, "triangle", 0.16, 760); },
        match() { tone(880, 0, 0.14, "sine", 0.2); tone(1320, 0.09, 0.22, "sine", 0.18); },
        blocked() { tone(180, 0, 0.12, "square", 0.05); },
        undo() { tone(700, 0, 0.1, "triangle", 0.14, 420); },
        shuffle() { [0, 0.05, 0.1, 0.15].forEach((s, i) => tone(400 + i * 120, s, 0.08, "triangle", 0.1)); },
        hint() { tone(990, 0, 0.12, "sine", 0.14); tone(990, 0.16, 0.12, "sine", 0.14); },
        lose() { tone(330, 0, 0.3, "sawtooth", 0.09, 110); tone(220, 0.25, 0.45, "sawtooth", 0.08, 80); },
        win() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.11, 0.3, "triangle", 0.17)); }
    };

    // ---------- the English voice (cut from the ear training audio) ----------
    const voices = new Map();
    let voiceTimer = 0;
    let voiceToken = 0;

    // One audio element for English clips and one for Portuguese ones: reused, so once a tap has
    // started them, iPhone lets them play again (the Portuguese one plays after a short delay).
    const enClip = new Audio(), ptClip = new Audio();
    const clipUrl = h => `ear_w/${h.slice(0, 2)}/${h}.aac`;
    function wordClip(word) {
        const d = partData.get(word.part);
        if (!d || !d.clips) return null;
        const i = d.words.findIndex(r => r[0] === word.en && r[2] === word.start);
        return i >= 0 && d.clips[i] ? clipUrl(d.clips[i]) : null;
    }
    function playOwn(a, src) {
        if (!a.src.endsWith(src)) a.src = src;
        a.muted = false;
        a.currentTime = 0;
        a.play().catch(() => {});
    }
    // Download ahead: the clips of the cards on the board, so a tap plays them at once.
    const warmed = new Set();
    function warmClips(words) {
        for (const w of words || []) {
            const u = w && !w.het && wordClip(w);
            if (u && !warmed.has(u)) { warmed.add(u); fetch(u).catch(() => {}); }
            const hit = w && ptIndex && ptIndex[ptKey(w)];
            const pu = hit && hit[3] ? `data/game/ptw/${hit[3].slice(0, 2)}/${hit[3]}.aac` : null;
            if (pu && !warmed.has(pu)) { warmed.add(pu); fetch(pu).catch(() => {}); }
        }
    }

    function voiceFor(part) {
        if (!voices.has(part)) {
            const a = new Audio();
            a.preload = "auto";
            a.src = `ear/${String(part).padStart(3, "0")}.m4a?v=${EAR_VERSION}`;
            voices.set(part, a);
        }
        return voices.get(part);
    }

    function sayEnglish(word) {
        // An expression (of course) has no recording of its own: say nothing rather than half of it.
        if (!soundOn || !word || word.label) return;
        voices.forEach(a => a.pause());
        enClip.pause(); ptClip.pause();
        ptToken++;
        clearTimeout(ptTimer);
        ptVoices.forEach(a => a.pause());
        clearTimeout(voiceTimer);
        if (word.het) {
            // The word list says both pronunciations in a row: play only this meaning's one.
            const key = `het/${word.en}_${word.het}`;
            if (!voices.has(key)) {
                const h = new Audio(`data/game/${key}.aac?v=1`);
                h.preload = "auto";
                voices.set(key, h);
            }
            const h = voices.get(key);
            h.currentTime = 0;
            h.play().catch(() => {});
            return;
        }
        if (!Number.isFinite(word.start)) return;
        // Each word has its own small clip (ear_w/): a few KB, so it plays at once even on a slow
        // connection. The long block below is only a fallback for parts without clips.
        const clip = wordClip(word);
        if (clip) { playOwn(enClip, clip); return; }
        const a = voiceFor(word.part);
        const token = ++voiceToken;
        const stopAt = word.end / 1000 + 0.08;
        // Stop at the end of the word, counted from when the sound really starts
        // (a seek far into the block can take longer than the word itself).
        a.onplaying = () => {
            if (token !== voiceToken) return;
            clearTimeout(voiceTimer);
            voiceTimer = setTimeout(() => a.pause(), Math.max(300, word.end - word.start + 120));
        };
        a.ontimeupdate = () => { if (token === voiceToken && a.currentTime >= stopAt) a.pause(); };
        const go = () => {
            if (token !== voiceToken) return;
            a.pause();
            a.muted = false;
            a.currentTime = word.start / 1000;
            a.play().catch(() => {});
        };
        if (a.readyState >= 1) go();
        else {
            // iPhone only lets sound play from the tap itself: start the block silently
            // now, then jump to the word as soon as the block's length is known.
            a.addEventListener("loadedmetadata", go, { once: true });
            a.muted = true;
            a.play().catch(() => {});
            if (a.readyState === 0 && a.networkState !== 2) a.load();
        }
    }

    // ---------- the Portuguese voice of a card (data/game/pt), said right after the English ----------
    let ptIndex = null;
    const ptVoices = new Map();
    let ptTimer = 0;
    let ptToken = 0;
    fetch(`data/game/pt/index.json?v=${PT_VOICE_VERSION}`).then(r => r.json()).then(d => { ptIndex = d; }).catch(() => { ptIndex = {}; });

    function ptKey(word) {
        return String(word.pt || "").replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
    }

    function ptVoiceFor(block) {
        if (!ptVoices.has(block)) {
            const a = new Audio();
            a.preload = "auto";
            a.src = `data/game/pt/${String(block).padStart(3, "0")}.m4a?v=${PT_VOICE_VERSION}`;
            ptVoices.set(block, a);
        }
        return ptVoices.get(block);
    }

    // English first, then the Portuguese of this card. The Portuguese block is started
    // silently inside the tap, because iPhone only lets sound start from a tap.
    function sayPair(word) {
        sayEnglish(word);
        if (!soundOn || !word || !ptIndex) return;
        const hit = ptIndex[ptKey(word)];
        if (!hit) return;
        const [block, start, end, own] = hit;
        const enMs0 = Number.isFinite(word.start) && !word.het ? word.end - word.start : 900;
        if (own) {
            // Its own small clip: started silently inside the tap (iPhone), played after the English.
            const token = ++ptToken;
            clearTimeout(ptTimer);
            const src = `data/game/ptw/${own.slice(0, 2)}/${own}.aac`;
            if (!ptClip.src.endsWith(src)) ptClip.src = src;
            ptClip.muted = true;
            ptClip.play().then(() => { if (token === ptToken && ptClip.muted) ptClip.pause(); }).catch(() => {});
            ptTimer = setTimeout(() => { if (token === ptToken) playOwn(ptClip, src); }, Math.max(500, enMs0 + 450));
            return;
        }
        const a = ptVoiceFor(block);
        const token = ++ptToken;
        clearTimeout(ptTimer);
        if (a.paused && a.readyState < 1) {
            a.muted = true;
            a.play().then(() => { if (token === ptToken) a.pause(); }).catch(() => {});
        }
        const enMs = Number.isFinite(word.start) && !word.het ? word.end - word.start : 900;
        ptTimer = setTimeout(() => {
            if (token !== ptToken) return;
            const go = () => {
                if (token !== ptToken) return;
                a.pause();
                a.muted = false;
                a.currentTime = start / 1000;
                a.ontimeupdate = () => { if (token === ptToken && a.currentTime >= end / 1000 + 0.05) a.pause(); };
                a.play().catch(() => {});
                setTimeout(() => { if (token === ptToken) a.pause(); }, end - start + 400);
            };
            if (a.readyState >= 1) go();
            else a.addEventListener("loadedmetadata", go, { once: true });
        }, Math.max(500, enMs + 450));
    }

    // ---------- level state ----------
    let level = null; // { words, next, tiles, tray, history, powers, done }
    let busy = false;

    function pairsFor(n) {
        return Math.min(5 + n, 16);
    }

    function shuffleArray(a) {
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
    }

    /**
     * Tile positions in tile units. Layer 0 is a full grid; the upper layers
     * sit half a tile over it, like a pyramid. Picks the grid (3 or 4 columns)
     * whose base holds about 60% of the tiles.
     */
    function makeLayout(n) {
        // Always 3 columns, so tiles keep the same (readable) size in every phase.
        const cols = 3;
        let rows = 2;
        while (rows < 12 && cols * rows + (cols - 1) * (rows - 1) + (cols - 2) * (rows - 2) < n) rows++;
        while (rows > 2 && cols * rows > n) rows--;
        const grid0 = [];
        for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) grid0.push({ x, y, z: 0 });
        const grid1 = [];
        for (let y = 0; y < rows - 1; y++) for (let x = 0; x < cols - 1; x++) grid1.push({ x: x + 0.5, y: y + 0.5, z: 1 });
        const grid2 = [];
        for (let y = 0; y < rows - 2; y++) for (let x = 0; x < cols - 2; x++) grid2.push({ x: x + 1, y: y + 1, z: 2 });
        const c0 = Math.min(grid0.length, n);
        let c1 = Math.min(grid1.length, n - c0);
        const c2 = Math.min(grid2.length, n - c0 - c1);
        // a few tiles on the third layer make it more fun once it can have them
        let move = n >= 18 ? Math.min(c1 - c2, Math.round(n * 0.1), grid2.length - c2) : 0;
        move = Math.max(0, move);
        c1 -= move;
        // keep the upper tiles central: the middle of the board first
        const mid = (cols - 1) / 2;
        const midY = (rows - 1) / 2;
        const central = list => shuffleArray(list)
            .map(c => ({ c, d: Math.abs(c.x - mid) + Math.abs(c.y - midY) + Math.random() * 1.2 }))
            .sort((p, q) => p.d - q.d)
            .map(p => p.c);
        const picked = [
            ...grid0.slice(0, c0),
            ...central(grid1).slice(0, c1),
            ...central(grid2).slice(0, c2 + move)
        ];
        return { cols, rows, cells: picked };
    }

    function covers(a, b) {
        // does `a` cover `b`?
        return a.z > b.z && Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1;
    }

    /**
     * An order in which the cells can be taken one by one, always from the
     * top. Giving each pair two consecutive cells of this order makes the
     * level always solvable.
     */
    function removalOrder(cells) {
        const left = cells.slice();
        const order = [];
        while (left.length) {
            const free = left.filter(c => !left.some(o => o !== c && covers(o, c)));
            const pick = free[Math.floor(Math.random() * free.length)];
            order.push(pick);
            left.splice(left.indexOf(pick), 1);
        }
        return order;
    }

    function dealCards(cells, cards, firstCards = []) {
        // cards: list of [cardA, cardB] pairs; firstCards: single cards that must come out first
        const order = removalOrder(cells);
        let i = 0;
        for (const card of firstCards) {
            Object.assign(card, order[i++]);
        }
        for (const pair of shuffleArray(cards.slice())) {
            const two = shuffleArray(pair.slice());
            Object.assign(two[0], order[i++]);
            Object.assign(two[1], order[i++]);
        }
    }

    async function startLevel(retry = false) {
        clearSentence();
        busy = true;
        $("loading").hidden = false;
        boardEl.replaceChildren();
        hideOverlay();
        let words;
        let next;
        if (retry && level) {
            words = level.words;
            next = level.next;
        } else {
            await loadPos();
            await syncCursor();
            await ensureQueue();
            await ensureAdded();
            await ensureNewSenses();
            const n = pairsFor(saved.level);
            const seenEn = new Set();
            const seenPt = new Set();
            const study = await dueStudy(Math.min(STUDY_MAX, Math.floor(n / 3)), seenEn, seenPt);
            const extra = await dueSenses(Math.floor(n / 3), seenEn, seenPt);
            const got = await nextWords(saved.cursor, n - study.length - extra.length, seenEn, seenPt);
            words = got.words.concat(extra, study);
            next = got.next;
        }
        if (!words.length) {
            $("loading").hidden = true;
            showOverlay("🏆", "Você terminou a lista!", "Não há mais palavras novas para jogar.", [], [
                ["Começar de novo", () => { saved = { cursor: 0, level: 1, learned: 0, queue: [], study: saved.study || [], reset: RESET_ID }; saveState(); startLevel(); }]
            ]);
            busy = false;
            return;
        }
        const tiles = [];
        const pairs = [];
        words.forEach((w, i) => {
            const en = { id: `e${i}`, pair: i, lang: "en", text: w.label || w.en, word: w };
            const pt = { id: `p${i}`, pair: i, lang: "pt", text: w.pt, word: w };
            tiles.push(en, pt);
            pairs.push([en, pt]);
        });
        const layout = makeLayout(tiles.length);
        dealCards(layout.cells, pairs);
        level = {
            words,
            next,
            tiles,
            rows: layout.rows,
            cols: layout.cols,
            tray: [],
            history: [],
            powers: { shuffle: POWERS, hint: POWERS, undo: POWERS },
            done: 0
        };
        // warm up the voice for this level
        new Set(words.map(w => w.part)).forEach(voiceFor);
        $("loading").hidden = true;
        renderAll();
        busy = false;
    }

    // ---------- drawing ----------
    let unit = { w: 80, h: 58 };

    function measure() {
        const wrap = boardEl.parentElement;
        const width = Math.min(wrap.clientWidth, 528);
        let w = Math.floor((width - 6) / 3);
        // The whole board must fit in the screen: shrink the tiles when there are many rows.
        const cs = getComputedStyle(wrap);
        const height = wrap.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
        const rows = level ? level.rows : 0;
        if (rows && height > 0) w = Math.min(w, Math.floor((height - 12) / rows / 0.56));
        const h = Math.round(w * 0.56);
        unit = { w, h };
    }

    function onBoard() {
        return level.tiles.filter(t => !t.inTray && !t.gone);
    }

    function isFree(t, board = onBoard()) {
        return !board.some(o => o !== t && covers(o, t));
    }

    // Every tile uses the same small size, so no word looks more important than another.
    function fontSize(text, w) {
        return Math.max(11, Math.min(14, Math.round(w * 0.11)));
    }

    function tileEl(t, w, h) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = `tile ${t.lang} pos-${t.word.pos || "s"}`;
        el.dataset.id = t.id;
        el.style.width = `${w}px`;
        el.style.height = `${h}px`;
        el.style.fontSize = `${fontSize(t.text, w)}px`;
        const flag = document.createElement("span");
        flag.className = "flag";
        flag.textContent = t.lang === "en" ? "EN" : "PT";
        el.append(flag, document.createTextNode(t.text));
        if (t.word.num) {
            const num = document.createElement("span");
            num.className = "num";
            num.textContent = String(t.word.num);
            el.append(num);
        }
        el.setAttribute("aria-label", `${t.lang === "en" ? "Inglês" : "Português"}: ${t.text}, ${POS_NAMES[t.word.pos] || "substantivo"}, sentido ${t.word.num || 1}`);
        return el;
    }

    function renderBoard() {
        measure();
        const gap = 4;
        const w = unit.w - gap;
        const h = unit.h - gap;
        const lift = 5;
        boardEl.style.width = `${unit.w * level.cols}px`;
        boardEl.style.height = `${unit.h * level.rows + 12}px`;
        const board = onBoard();
        const els = board
            .slice()
            .sort((a, b) => a.z - b.z || a.y - b.y || a.x - b.x)
            .map(t => {
                const el = tileEl(t, w, h);
                el.style.left = `${t.x * unit.w + gap / 2}px`;
                el.style.top = `${t.y * unit.h + 8 - t.z * lift}px`;
                el.style.zIndex = String(t.z * 100 + Math.round(t.y * 10));
                const free = isFree(t, board);
                el.classList.add(free ? "free" : "blocked");
                if (!free) el.setAttribute("aria-disabled", "true");
                return el;
            });
        boardEl.replaceChildren(...els);
    }

    function renderTray() {
        const slots = [];
        for (let i = 0; i < TRAY_SIZE; i++) {
            const slot = document.createElement("div");
            slot.className = "slot";
            const t = level.tray[i];
            if (t) {
                slot.classList.add("filled");
                const el = tileEl(t, 10, 10);
                el.style.width = "";
                el.style.height = "";
                el.style.fontSize = "8px";
                el.tabIndex = -1;
                slot.append(el);
            }
            slots.push(slot);
        }
        trayEl.replaceChildren(...slots);
        trayEl.classList.toggle("danger", level.tray.length >= TRAY_SIZE - 1);
        const full = level.tray.length >= TRAY_SIZE - 1;
        $("trayHint").hidden = !full;
        $("legend").hidden = full;
    }

    function renderHud() {
        $("levelLabel").textContent = `Fase ${saved.level}`;
        $("wordsLabel").textContent = `${saved.learned.toLocaleString("pt-BR")} ${saved.learned === 1 ? "palavra aprendida" : "palavras aprendidas"}`;
        const total = level.words.length;
        $("progressBar").style.width = `${total ? (100 * level.done) / total : 0}%`;
        for (const k of ["shuffle", "hint", "undo"]) {
            $(`${k}Count`).textContent = String(level.powers[k]);
            $(`${k}Btn`).disabled = level.powers[k] <= 0;
        }
        $("undoBtn").disabled = level.powers.undo <= 0 || !level.history.length;
    }

    function renderAll() {
        renderBoard();
        if (level) warmClips(level.words);
        renderTray();
        renderHud();
    }

    // ---------- effects ----------
    const COLORS = ["#6d45e0", "#ff9f1c", "#1f9d55", "#e5484d", "#2bb3ff", "#ffd23f"];

    function sparks(x, y, count = 14) {
        for (let i = 0; i < count; i++) {
            const s = document.createElement("span");
            s.className = "spark";
            const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
            const d = 30 + Math.random() * 40;
            s.style.left = `${x}px`;
            s.style.top = `${y}px`;
            s.style.background = COLORS[i % COLORS.length];
            s.style.setProperty("--dx", `${Math.cos(a) * d}px`);
            s.style.setProperty("--dy", `${Math.sin(a) * d}px`);
            fxEl.append(s);
            setTimeout(() => s.remove(), 700);
        }
    }

    function confetti() {
        const n = 70;
        for (let i = 0; i < n; i++) {
            const c = document.createElement("span");
            c.className = "confetti";
            c.style.left = `${Math.random() * 100}%`;
            c.style.background = COLORS[i % COLORS.length];
            c.style.animationDuration = `${1.6 + Math.random() * 1.6}s`;
            c.style.animationDelay = `${Math.random() * 0.5}s`;
            c.style.setProperty("--drift", `${(Math.random() - 0.5) * 120}px`);
            c.style.setProperty("--spin", `${(Math.random() - 0.5) * 900}deg`);
            fxEl.append(c);
            setTimeout(() => c.remove(), 3800);
        }
    }

    let toastTimer = 0;
    function toast(text) {
        const el = $("toast");
        el.textContent = text;
        el.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
    }

    // ---------- playing ----------
    function slotRect(i) {
        const slot = trayEl.children[i];
        return slot ? slot.getBoundingClientRect() : null;
    }

    function fly(fromEl, toRect) {
        return new Promise(resolve => {
            const r = fromEl.getBoundingClientRect();
            const clone = fromEl.cloneNode(true);
            clone.classList.remove("free", "hint");
            clone.classList.add("flyer");
            clone.style.left = `${r.left}px`;
            clone.style.top = `${r.top}px`;
            clone.style.width = `${r.width}px`;
            clone.style.height = `${r.height}px`;
            clone.style.zIndex = "50";
            document.body.append(clone);
            fromEl.style.visibility = "hidden";
            requestAnimationFrame(() => {
                const sx = toRect.width / r.width;
                const sy = toRect.height / r.height;
                clone.style.transformOrigin = "0 0";
                clone.style.transform = `translate(${toRect.left - r.left}px, ${toRect.top - r.top}px) scale(${sx}, ${sy})`;
            });
            setTimeout(() => { clone.remove(); resolve(); }, 280);
        });
    }

    async function pick(t) {
        if (busy || !level) return;
        if (!isFree(t)) {
            sfx.blocked();
            return;
        }
        busy = true;
        audioCtx();
        const partnerAt = level.tray.findIndex(o => o.pair === t.pair);
        const willMatch = partnerAt >= 0;
        if (willMatch) {
            sfx.match();
            sayPair(t.word);
            showSentence(t.word);
        } else {
            sfx.tap();
        }
        const target = slotRect(level.tray.length);
        const el = boardEl.querySelector(`[data-id="${t.id}"]`);
        if (el && target) await fly(el, target);
        t.inTray = true;
        level.tray.push(t);
        level.history.push(t);
        renderBoard();
        renderTray();

        if (willMatch) {
            const a = trayEl.children[partnerAt].querySelector(".tile");
            const b = trayEl.children[level.tray.length - 1].querySelector(".tile");
            [a, b].forEach(x => x && x.classList.add("pop"));
            const r = trayEl.children[level.tray.length - 1].getBoundingClientRect();
            const r2 = trayEl.children[partnerAt].getBoundingClientRect();
            sparks((r.left + r.right) / 2, (r.top + r.bottom) / 2);
            sparks((r2.left + r2.right) / 2, (r2.top + r2.bottom) / 2, 10);
            await new Promise(res => setTimeout(res, 380));
            const partner = level.tray[partnerAt];
            partner.gone = true;
            t.gone = true;
            level.tray = level.tray.filter(o => !o.gone);
            level.history = level.history.filter(o => !o.gone);
            level.done++;
            renderTray();
            renderHud();
            if (level.done === level.words.length) {
                busy = false;
                levelWon();
                return;
            }
        } else if (level.tray.length >= TRAY_SIZE) {
            renderHud();
            busy = false;
            levelLost();
            return;
        }
        renderHud();
        busy = false;
    }

    function undo() {
        if (busy || !level || level.powers.undo <= 0) return;
        const t = level.history.pop();
        if (!t) {
            toast("Nada para desfazer");
            return;
        }
        t.inTray = false;
        level.tray = level.tray.filter(o => o !== t);
        level.powers.undo--;
        sfx.undo();
        hideOverlay();
        renderAll();
    }

    function shuffleBoard() {
        if (busy || !level || level.powers.shuffle <= 0) return;
        const board = onBoard();
        if (board.length < 2) return;
        const cells = board.map(t => ({ x: t.x, y: t.y, z: t.z }));
        // partners of the tray tiles come out first, then whole pairs
        const first = board.filter(t => level.tray.some(o => o.pair === t.pair));
        const pairs = [];
        const seen = new Set();
        for (const t of board) {
            if (first.includes(t) || seen.has(t.pair)) continue;
            seen.add(t.pair);
            pairs.push(board.filter(o => o.pair === t.pair));
        }
        dealCards(cells, pairs, shuffleArray(first.slice()));
        level.powers.shuffle--;
        sfx.shuffle();
        boardEl.animate?.([{ transform: "scale(0.96)", opacity: 0.6 }, { transform: "none", opacity: 1 }], { duration: 260 });
        renderAll();
    }

    function hint() {
        if (busy || !level || level.powers.hint <= 0) return;
        const board = onBoard();
        const free = board.filter(t => isFree(t, board));
        let show = free.filter(t => level.tray.some(o => o.pair === t.pair)).slice(0, 1);
        if (!show.length) {
            for (const t of free) {
                const mate = free.find(o => o !== t && o.pair === t.pair);
                if (mate) { show = [t, mate]; break; }
            }
        }
        if (!show.length) {
            toast("Nenhum par livre agora. Tente embaralhar.");
            return;
        }
        level.powers.hint--;
        sfx.hint();
        renderHud();
        for (const t of show) {
            const el = boardEl.querySelector(`[data-id="${t.id}"]`);
            if (el) {
                el.classList.remove("hint");
                void el.offsetWidth;
                el.classList.add("hint");
            }
        }
    }

    // ---------- end of a level ----------
    let overlayArgs = null;

    function hideOverlay() {
        $("overlay").hidden = true;
        overlayArgs = null;
    }

    function showOverlay(emoji, title, text, list, actions, studyToggle = false) {
        overlayArgs = [emoji, title, text, list, actions, studyToggle];
        $("overlayEmoji").textContent = emoji;
        $("overlayTitle").textContent = title;
        $("overlayText").textContent = text;
        const ul = $("learnedList");
        ul.replaceChildren(...list.map(w => {
            const li = document.createElement("li");
            const b = document.createElement("button");
            b.type = "button";
            b.textContent = w.label || w.en;
            if (w.ipa) {
                const ipa = document.createElement("small");
                ipa.className = "ipa";
                ipa.textContent = String(w.ipa).startsWith("/") ? w.ipa : `/${w.ipa}/`;
                b.append(ipa);
            }
            b.addEventListener("click", async () => {
                if (Number.isFinite(w.start) || !Number.isInteger(w.g)) return sayEnglish(w);
                const { row, part } = await findRow(w.en, w.g);
                if (!row) return;
                await loadPos();
                sayEnglish(decorate({ en: w.en, pt: w.pt, part, start: row[2], end: row[3], ipa: row[4] }, row[1], false));
            });
            const s = document.createElement("span");
            s.textContent = w.pt;
            if (w.num) {
                const n = document.createElement("i");
                n.className = `num pos-${w.pos || "s"}`;
                n.textContent = String(w.num);
                n.title = `Sentido ${w.num}`;
                s.append(" ", n);
            }
            li.append(b, s);
            loadExamples().then(all => {
                const e = exampleFor(all, w);
                if (!e) return;
                const p = document.createElement("p");
                p.className = "example";
                const en = document.createElement("span");
                en.className = "ex-en";
                en.textContent = e[1];
                const pt = document.createElement("span");
                pt.className = "ex-pt";
                pt.textContent = e[2];
                p.append(en, pt);
                li.append(p);
            });
            if (studyToggle) {
                const t = document.createElement("button");
                t.type = "button";
                t.className = "study-toggle";
                const paint = () => {
                    const on = isStudying(w);
                    t.setAttribute("aria-pressed", String(on));
                    t.textContent = on ? "★ Estudando" : "☆ Estudar";
                };
                paint();
                t.addEventListener("click", () => { setStudy(w, !isStudying(w)); paint(); });
                li.append(t);
            }
            return li;
        }));
        ul.hidden = !list.length;
        const closeAction = actions.find(([label]) => label === "Fechar" || label === "Cancelar");
        const x = $("overlayClose");
        x.hidden = !closeAction;
        x.onclick = closeAction ? closeAction[1] : null;
        const box = $("overlayActions");
        box.replaceChildren(...actions.map(([label, fn, ghost]) => {
            const b = document.createElement("button");
            b.type = "button";
            b.className = ghost ? "btn ghost" : "btn";
            b.textContent = label;
            b.addEventListener("click", fn);
            return b;
        }));
        $("overlay").hidden = false;
    }

    function levelWon() {
        sfx.win();
        confetti();
        loadExamples();
        const words = level.words;
        const fresh = words.filter(w => !w.extra && !w.study);
        const studied = new Set(words.filter(w => w.study).map(w => w.study));
        (saved.study || []).forEach(s => { if (studied.has(s.key)) s.due = saved.level + STUDY_EVERY; });
        const done = new Set(words.filter(w => w.extra).map(w => w.extra));
        saved.queue = (saved.queue || []).filter(q => !done.has(q.key));
        fresh.forEach(w => scheduleSenses(w.en, saved.level));
        // A new word played from the queue also brings its other meanings later.
        words.filter(w => w.extra && w.extra.endsWith("|new")).forEach(w => scheduleSenses(w.en, saved.level));
        saved.cursor = level.next;
        saved.cursorWord = null;
        wordAt(saved.cursor).then(w => { if (w) { saved.cursorWord = w; saveState(); } });
        saved.learned += fresh.length;
        saved.level += 1;
        saveState();
        renderHud();
        setTimeout(() => {
            showOverlay("🎉", `Fase ${saved.level - 1} concluída!`,
                `Você juntou ${words.length} pares. Toque numa palavra para ouvir, ou em ☆ para estudar: ela volta a cada ${STUDY_EVERY} fases.`,
                words,
                [[`Ir para a fase ${saved.level}`, () => startLevel()]], true);
        }, 500);
    }

    function levelLost() {
        sfx.lose();
        trayEl.querySelectorAll(".slot").forEach(s => s.classList.add("warn"));
        const actions = [["Tentar de novo", () => startLevel(true)]];
        if (level.powers.undo > 0 && level.history.length) {
            actions.unshift([`Desfazer a última (${level.powers.undo})`, () => undo(), true]);
        }
        setTimeout(() => {
            showOverlay("😮", "A bandeja encheu!",
                "Junte cada palavra em inglês com a tradução antes que a bandeja encha.",
                [], actions);
        }, 450);
    }

    // ---------- events ----------
    // ---------- drag a tile to see what is under it ----------
    // Hold a tile, or slide it: it follows the finger (tinted green) so the tiles under it show.
    // Letting go puts it back and does not pick it; a quick tap still picks.
    const PEEK_DELAY = 250;
    const PEEK_MOVE = 8;
    let peek = null; // { id, el, sx, sy, x, y, timer, on }

    function startPeek() {
        if (!peek || peek.on || !peek.el) return;
        peek.on = true;
        peek.el.classList.add("dragging");
        movePeek();
    }

    function movePeek() {
        if (!peek || !peek.on) return;
        peek.el.style.transform = `translate(${peek.x - peek.sx}px, ${peek.y - peek.sy}px) scale(1.04)`;
    }

    function endPeek() {
        if (!peek) return;
        clearTimeout(peek.timer);
        const el = peek.el;
        if (peek.on && el) {
            el.classList.remove("dragging");
            el.classList.add("returning");
            el.style.transform = "";
            setTimeout(() => el.classList.remove("returning"), 220);
        }
        peek = null;
    }

    let skipClick = false;

    boardEl.addEventListener("pointerdown", event => {
        if (!level || event.button > 0) return;
        endPeek();
        const el = event.target.closest(".tile");
        if (!el) return;
        peek = { id: event.pointerId, el, x: event.clientX, y: event.clientY, sx: event.clientX, sy: event.clientY, on: false };
        peek.timer = setTimeout(startPeek, PEEK_DELAY);
    });

    window.addEventListener("pointermove", event => {
        if (!peek || event.pointerId !== peek.id) return;
        peek.x = event.clientX;
        peek.y = event.clientY;
        if (!peek.on && Math.hypot(peek.x - peek.sx, peek.y - peek.sy) > PEEK_MOVE) startPeek();
        else movePeek();
    });

    const stopPeek = event => {
        if (!peek || (event.pointerId !== undefined && event.pointerId !== peek.id)) return;
        if (peek.on) {
            skipClick = true;
            setTimeout(() => { skipClick = false; }, 400);
        }
        endPeek();
    };
    window.addEventListener("pointerup", stopPeek);
    window.addEventListener("pointercancel", stopPeek);
    boardEl.addEventListener("contextmenu", event => event.preventDefault());

    boardEl.addEventListener("click", event => {
        if (skipClick) {
            skipClick = false;
            return;
        }
        const el = event.target.closest(".tile");
        if (!el || !level) return;
        const t = level.tiles.find(o => o.id === el.dataset.id);
        if (t) pick(t);
    });

    trayEl.addEventListener("click", event => {
        const el = event.target.closest(".tile");
        if (!el || !level) return;
        const t = level.tiles.find(o => o.id === el.dataset.id);
        if (t && t.lang === "en") sayEnglish(t.word);
    });

    $("sentenceMark").addEventListener("click", () => {
        if (!sentenceWord) return;
        setStudy(sentenceWord, !isStudying(sentenceWord));
        paintMark();
    });
    $("undoBtn").addEventListener("click", undo);
    $("shuffleBtn").addEventListener("click", shuffleBoard);
    $("hintBtn").addEventListener("click", hint);

    function renderStudyCount() {
        const n = (saved.study || []).length;
        $("studyCount").textContent = String(n);
        $("studyCount").hidden = !n;
    }

    async function openStudy() {
        const back = overlayArgs;
        await refreshStudy();
        const list = (saved.study || []).slice().sort((a, b) => a.en.localeCompare(b.en));
        const close = () => (back ? showOverlay(...back) : hideOverlay());
        showOverlay("📚", "Palavras para estudar",
            list.length
                ? `Elas voltam a cada ${STUDY_EVERY} fases. Toque em ★ para tirar uma da lista.`
                : "Nenhuma ainda. No fim de cada fase, toque em ☆ ao lado de uma palavra para estudá-la.",
            list, [["Fechar", close]], true);
    }

    /** Every pair already won: the new words up to the saved cursor, each followed by its meanings already played. */
    async function learnedWords() {
        await loadPos();
        await loadSenses();
        const { words } = await nextWords(0, saved.learned || 0);
        const mine = words.filter(w => w.g < saved.cursor);
        const waiting = new Set((saved.queue || []).map(q => q.key));
        const out = [];
        for (const w of mine.reverse()) {
            out.push(w);
            const s = senses[w.en];
            if (!s) continue;
            for (let k = 0; k < s[1].length; k++) {
                const key = `${w.en}|${k}`;
                if (waiting.has(key)) continue;
                const orig = s[1][k];
                const label = PHRASES[`${w.en}|${orig}`];
                const pt = label ? senseText(orig).replace(/\s*\([^)]*\)/g, "") : senseText(orig);
                const { row, part } = await rowAt(s[0]);
                if (!row || row[0] !== w.en) continue;
                out.push(decorate({ en: w.en, pt, orig, label, part, start: row[2], end: row[3], g: s[0], extra: key, ipa: label ? "" : row[4] }, row[1], false));
            }
        }
        return out;
    }

    async function openLearned() {
        const back = overlayArgs;
        const close = () => (back ? showOverlay(...back) : hideOverlay());
        await refreshStudy();
        const list = await learnedWords();
        showOverlay("✅", "Palavras aprendidas",
            list.length
                ? `${list.length} pares, do mais novo para o mais antigo. Toque em ☆ para estudar uma de novo: ela volta a cada ${STUDY_EVERY} fases.`
                : "Nenhuma ainda. Termine uma fase para ver as palavras aqui.",
            list, [["Fechar", close], ["Resetar o jogo", confirmReset, true]], true);
    }

    function confirmReset() {
        const back = overlayArgs;
        const close = () => (back ? showOverlay(...back) : hideOverlay());
        showOverlay("⚠️", "Resetar o jogo?",
            "Isso apaga tudo: a fase atual, as palavras aprendidas e a lista para estudar. Não tem como desfazer.",
            [], [
                ["Cancelar", close, true],
                ["Sim, resetar tudo", () => {
                    saved = { cursor: 0, level: 1, learned: 0, queue: [], study: [], reset: RESET_ID };
                    saveState();
                    renderStudyCount();
                    hideOverlay();
                    startLevel();
                    toast("Jogo resetado");
                }]
            ]);
    }

    $("learnedBtn").addEventListener("click", openLearned);
    $("studyBtn").addEventListener("click", openStudy);
    renderStudyCount();

    const soundBtn = $("soundToggle");
    function paintSound() {
        soundBtn.setAttribute("aria-pressed", String(soundOn));
        soundBtn.setAttribute("aria-label", soundOn ? "Som ligado" : "Som desligado");
    }
    soundBtn.addEventListener("click", () => {
        soundOn = !soundOn;
        try { localStorage.setItem(SOUND_KEY, soundOn ? "on" : "off"); } catch (error) { /* ignore */ }
        paintSound();
        if (soundOn) sfx.tap();
        else { voices.forEach(a => a.pause()); ptVoices.forEach(a => a.pause()); enClip.pause(); ptClip.pause(); }
    });
    paintSound();

    let resizeTimer = 0;
    window.addEventListener("resize", () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => { if (level) renderBoard(); }, 120);
    });

    startLevel().catch(() => {
        $("loading").textContent = "Não consegui carregar as palavras. Verifique a internet e tente de novo.";
    });
})();
