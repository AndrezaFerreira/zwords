/* ============================================================
   ZWORDS PRONÚNCIA
   Say a word; the device's speech recognition writes what it heard; the sounds (IPA)
   of what it heard are compared with the sounds of the word, and the sound that came
   out wrong is shown in red with a tip in Portuguese.
   ============================================================ */

(() => {
    "use strict";

    const DATA_VERSION = "406";
    const MEDIA_BASE_URL = "https://pub-278133aaa2ee4e8c96dc7c89f8a6ef6e.r2.dev/";
    const MEDIA_FALLBACK_URL = "https://zwords-translate.zwords-api.workers.dev/media/";
    const LEVEL_SIZE = 10;

    const $ = id => document.getElementById(id);
    const els = {
        home: $("home"), practice: $("practice"), summary: $("summary"),
        searchForm: $("searchForm"), searchInput: $("searchInput"),
        continueLevel: $("continueLevel"), continueTitle: $("continueTitle"), continueWords: $("continueWords"),
        levels: $("levels"), moreLevels: $("moreLevels"), sounds: $("sounds"), mine: $("mine"), review: $("review"),
        setTitle: $("setTitle"), progressBar: $("progressBar"), setCount: $("setCount"), closePractice: $("closePractice"),
        cardWord: $("cardWord"), cardIpa: $("cardIpa"), cardPt: $("cardPt"), cardHint: $("cardHint"), cardSame: $("cardSame"), saveWord: $("saveWord"), saveLabel: $("saveLabel"), attempt: $("attempt"), past: $("past"),
        playNormal: $("playNormal"), playSlow: $("playSlow"),
        result: $("result"), score: $("score"), scoreValue: $("scoreValue"),
        verdict: $("verdict"), heard: $("heard"), tip: $("tip"), notice: $("notice"),
        mic: $("micButton"), micLabel: $("micLabel"),
        prevWord: $("prevWord"), nextWord: $("nextWord"),
        summaryValue: $("summaryValue"), summaryScore: $("summaryScore"), summaryTitle: $("summaryTitle"),
        summaryList: $("summaryList"), retryHard: $("retryHard"), summaryNext: $("summaryNext"), summaryHome: $("summaryHome")
    };

    const store = {
        get(key, fallback) {
            try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch (error) { return fallback; }
        },
        set(key, value) {
            try { localStorage.setItem(key, JSON.stringify(value)); } catch (error) { /* ignore */ }
        }
    };

    let accent = store.get("zws_accent", "us");
    const best = store.get("zws_best", {});              // word → best score (0–100)
    const tries = store.get("zws_tries", {});            // word → how many times it was said (all time)
    const review = store.get("zws_review", {});          // words not right at the first try: word → { misses, at }
    const FIRST_TRY_OK = 85;


    // ============================================================
    // WORDS (data/listen/speak.json: [word, ipa, audio number, short translation], most used first)
    // ============================================================

    let words = [];
    const byWord = new Map();

    // Past forms (data/listen/speak_past.json, tools/build_speak_past.py).
    const PAST_VERSION = "346";
    const byKey = new Map();                              // "read·both" → the past "read" card
    const keyOf = entry => entry.key || entry.word.toLowerCase();
    let pastIrregular = [];
    let pastRegular = [];

    async function loadWords() {
        const [data, past, pastPt] = await Promise.all([
            fetch(`data/listen/speak.json?v=${DATA_VERSION}`).then(response => response.json()),
            fetch(`data/listen/speak_past.json?v=${PAST_VERSION}`).then(response => response.json()).catch(() => ({ irregular: [], regular: [] })),
            fetch("data/listen/past_pt.json?v=300").then(response => response.json()).catch(() => ({}))
        ]);
        words = data.words.map(([word, ipa, audio, pt], rank) => ({ word, ipa, audio, pt, rank }));
        for (const entry of words) {
            const key = entry.word.toLowerCase();
            if (!byWord.has(key)) byWord.set(key, entry);
        }
        const of = (base, pt) => pt ? `${base} (${pt.split(" · ")[0]})` : base;
        const KIND = { past: "passado de", pp: "particípio de", both: "passado e particípio de" };
        // A form spelled like the verb (put, read) is its own card: "read·past" keeps its own score.
        // Same text as the list and the audio: "passado de go · foi".
        const said = (word, base, pt) => pastPt[word] ? `${base} · ${pastPt[word]}` : of(base, pt);
        pastIrregular = past.irregular.map(([base, pt, word, ipa, audioPath, kind, same]) =>
            ({ word, ipa, audioPath, base, kind, pt: `${KIND[kind]} ${said(word, base, pt)}`, key: same ? `${word}·${kind}` : undefined }));
        pastRegular = past.regular.map(([base, pt, word, ipa, ending]) =>
            ({ word, ipa, base, ending, pt: `passado de ${said(word, base, pt)}` }));
        // Past forms can be searched for, and are understood when heard.
        for (const entry of [...pastIrregular, ...pastRegular]) {
            if (entry.key) byKey.set(entry.key, entry);
            else if (!byWord.has(entry.word)) byWord.set(entry.word, entry);
        }
    }

    /** Words to practise: plain words only (no hyphens or spaces). */
    const practisable = () => words.filter(entry => /^[a-z][a-z']*$/i.test(entry.word) && entry.word.length > 1 || /^[ai]$/i.test(entry.word));


    // ============================================================
    // SOUNDS (IPA) — British data, American derived from it
    // ============================================================

    const MULTI = ["tʃ", "dʒ", "eɪ", "aɪ", "ɔɪ", "aʊ", "əʊ", "oʊ", "ɪə", "eə", "ʊə", "iː", "uː", "ɑː", "ɔː", "ɜː"];
    const VOWELS = new Set(["i", "iː", "ɪ", "e", "æ", "ʌ", "ɑː", "ɑ", "ɒ", "ɔː", "ɔ", "ʊ", "u", "uː", "ɜː", "ɜ", "ə",
        "eɪ", "aɪ", "ɔɪ", "aʊ", "əʊ", "oʊ", "ɪə", "eə", "ʊə"]);

    function clean(ipa) {
        return String(ipa || "").split(/[,;]/)[0]
            .replace(/[\/\[\]]/g, "")
            .replace(/ʤ/g, "dʒ").replace(/ʧ/g, "tʃ").replace(/[ɹʁ]/g, "r").replace(/ɚ/g, "ər").replace(/ɫ/g, "l")
            .replace(/ʳ/g, "(r)").replace(/ᵊ/g, "ə").replace(/ɛ/g, "e").replace(/ɡ/g, "g").replace(/[̩̃͡·.]/g, "")
            .trim();
    }

    /** American pronunciation from the British one (the main differences). */
    function american(ipa, word) {
        let s = clean(ipa);
        const spelledR = /r/i.test(word || "");
        s = s.replace(/ɪə\(r\)/g, "ɪr").replace(/eə\(r\)/g, "er").replace(/ʊə\(r\)/g, "ʊr")
            .replace(/\(r\)/g, "r")
            .replace(/əʊ/g, "oʊ")
            // British long a before s/f/th/n+consonant is American æ (dance, ask, half, path, after)...
            .replace(/ɑː(?=[sfθ]|n[tsdʃ]|mp)/g, "æ")
            // ...but not the short British o, done after it: lost /lɑːst/ ≠ last /læst/, want ≠ "wænt".
            .replace(/ɒ/g, "ɑː")
            .replace(/([tdnθszl])juː/g, "$1uː");                        // new, tune, duke
        if (spelledR) s = s.replace(/ɜː(?!r)/g, "ɜːr").replace(/ɪə(?!r)/g, "ɪr").replace(/eə(?!r)/g, "er");
        // "car /kɑː/", "more /mɔː/", "water /wɔːtə/": the written r is said in American English.
        if (spelledR && !/r/.test(s.replace(/[ˈˌ]/g, ""))) s = s.replace(/(ɑː|ɔː|ə|ɜː)(?!.*(ɑː|ɔː|ə|ɜː))/, "$1r");
        return s;
    }

    function british(ipa) {
        return clean(ipa).replace(/\(r\)/g, "");
    }

    const forAccent = entry => accent === "us" ? american(entry.ipa, entry.word) : british(entry.ipa);

    /** Splits IPA into sounds; stress marks stay with the next sound (for display). */
    function phonemes(ipa) {
        const out = [];
        let stress = "";
        for (let i = 0; i < ipa.length;) {
            const ch = ipa[i];
            if (ch === "ˈ" || ch === "ˌ") { stress = ch; i++; continue; }
            if (ch === " " || ch === "-" || ch === "(" || ch === ")") { i++; continue; }
            const multi = MULTI.find(m => ipa.startsWith(m, i));
            const symbol = multi || (ipa[i + 1] === "ː" ? ch + "ː" : ch);
            out.push({ symbol, stress });
            stress = "";
            i += symbol.length;
        }
        return out;
    }

    /** How different two sounds are (0 = same, 0.5 = close, 1 = different). */
    const CLOSE = [["iː", "ɪ"], ["i", "ɪ"], ["i", "iː"], ["uː", "ʊ"], ["u", "uː"], ["u", "ʊ"], ["ɑː", "æ"], ["ɑː", "ʌ"], ["æ", "e"],
        ["ɔː", "ɒ"], ["ɑː", "ɒ"], ["ə", "ʌ"], ["ə", "ɪ"], ["ɜː", "ə"], ["oʊ", "əʊ"], ["ɔː", "oʊ"], ["s", "z"], ["t", "d"],
        ["θ", "f"], ["ð", "v"], ["e", "eɪ"], ["ɑː", "ɑ"]];
    function cost(a, b) {
        if (a === b) return 0;
        const base = x => x.replace("ː", "");
        if (base(a) === base(b)) return 0.4;
        return CLOSE.some(([x, y]) => (x === a && y === b) || (x === b && y === a)) ? 0.6 : 1;
    }

    /** Lines up the word's sounds with the heard ones: each sound of the word gets ok / close / wrong / missing. */
    function align(target, heard) {
        const n = target.length, m = heard.length;
        const d = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
        for (let i = 1; i <= n; i++) d[i][0] = i;
        for (let j = 1; j <= m; j++) d[0][j] = j * 0.8;
        for (let i = 1; i <= n; i++) {
            for (let j = 1; j <= m; j++) {
                d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 0.8, d[i - 1][j - 1] + cost(target[i - 1], heard[j - 1]));
            }
        }
        const marks = new Array(n).fill("ok");
        const pairs = new Array(n).fill(null);
        let i = n, j = m;
        while (i > 0 || j > 0) {
            if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + cost(target[i - 1], heard[j - 1])) {
                const c = cost(target[i - 1], heard[j - 1]);
                marks[i - 1] = c === 0 ? "ok" : c < 1 ? "close" : "wrong";
                pairs[i - 1] = heard[j - 1];
                i--; j--;
            } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
                marks[i - 1] = "missing";
                i--;
            } else {
                j--;
            }
        }
        const total = d[n][m];
        return { marks, pairs, score: Math.max(0, Math.round(100 - 100 * total / Math.max(1, n))) };
    }


    // ============================================================
    // TIPS (for Brazilians)
    // ============================================================

    const TIPS = {
        "θ": "Ponta da língua entre os dentes e sopre o ar, sem voz. Não é “s”, “f” nem “t”.",
        "ð": "Ponta da língua entre os dentes, com voz (a garganta vibra). Não é “d” nem “z”.",
        "ɪ": "“i” curto e relaxado, quase um “ê” fechado. Mais curto que o “i” de “bee”.",
        "iː": "“i” longo, com os lábios esticados como num sorriso.",
        "i": "“i” leve no fim da palavra, como em “happy”.",
        "æ": "Boca bem aberta, entre “é” e “á” (como se fosse dizer “é” abrindo o queixo).",
        "ʌ": "“a” curto e fechado, como o “a” de “cama”.",
        "ɑː": "“a” longo e aberto, lá no fundo da boca.",
        "ɑ": "“a” aberto, no fundo da boca.",
        "ɒ": "“ó” curto, com a boca bem aberta.",
        "ɔː": "“ó” longo, com os lábios arredondados.",
        "ʊ": "“u” curto e relaxado, com os lábios só um pouco arredondados.",
        "uː": "“u” longo, com os lábios bem arredondados.",
        "u": "“u” leve.",
        "ɜː": "Vogal do meio da boca: língua relaxada, lábios neutros (como “ê” sem sorrir).",
        "ə": "Som neutro e fraco (schwa): boca relaxada, quase não se ouve. Não pronuncie como “a” cheio.",
        "e": "“é” curto.",
        "eɪ": "“ei”: comece no “e” e deslize para o “i”.",
        "aɪ": "“ai”.",
        "ɔɪ": "“ói”.",
        "aʊ": "“au”.",
        "oʊ": "“ou”: comece no “o” e feche os lábios para o “u”.",
        "əʊ": "“êu”: comece num som neutro e feche os lábios para o “u”.",
        "ɪə": "“ia” curto, como em “here” (britânico).",
        "eə": "“éa” curto, como em “there” (britânico).",
        "ʊə": "“ua” curto.",
        "h": "Um sopro de ar, leve, sem raspar a garganta. Não deixe mudo e não faça o “r” carioca.",
        "r": "Enrole a ponta da língua para trás, sem tocar no céu da boca. Não é o “r” de “rato” nem de “caro”.",
        "ŋ": "Som nasal no fundo da boca (como em “manga”), sem soltar o “g” no fim.",
        "w": "Lábios em bico, como um “u” bem rápido.",
        "j": "Como o “i” de “iate”.",
        "l": "Língua tocando atrás dos dentes de cima. No fim da palavra, não vira “u” (“feel” não é “fiu”).",
        "s": "“s” sem voz, como em “sapo”.",
        "z": "“z” com voz (vibra), como em “zebra”.",
        "ʃ": "Como o “ch” de “chave”.",
        "ʒ": "Como o “j” de “já”.",
        "tʃ": "Como o “tch” de “tchau”.",
        "dʒ": "Como o “dj” de “dia” (pronúncia carioca).",
        "v": "Dentes de cima encostados no lábio de baixo, com voz.",
        "f": "Dentes de cima no lábio de baixo, sem voz.",
        "t": "“t” seco, sem virar “tchi” e sem acrescentar um “i” no fim.",
        "d": "“d” seco, sem virar “dji” e sem acrescentar um “i” no fim.",
        "k": "“k” seco, sem um “i” no fim.",
        "g": "“g” seco, sem um “i” no fim (“big” não é “bigui”).",
        "p": "“p” com um sopro de ar no começo da palavra; sem “i” no fim.",
        "b": "“b” seco, sem um “i” no fim.",
        "m": "Feche os lábios no “m”, inclusive no fim da palavra.",
        "n": "Língua atrás dos dentes de cima; no fim, não engula o som."
    };

    const tipFor = symbol => TIPS[symbol] || TIPS[symbol.replace("ː", "")] || "";

    const SOUND_SETS = [
        { symbol: "θ", title: "TH sem voz", example: "think" },
        { symbol: "ð", title: "TH com voz", example: "this" },
        { symbol: "h", title: "H aspirado", example: "house" },
        { symbol: "r", title: "R inglês", example: "right" },
        { symbol: "ɪ", title: "I curto", example: "sit" },
        { symbol: "iː", title: "I longo", example: "see" },
        { symbol: "æ", title: "A aberto", example: "cat" },
        { symbol: "ʌ", title: "A curto", example: "cup" },
        { symbol: "ʊ", title: "U curto", example: "book" },
        { symbol: "ŋ", title: "NG final", example: "sing" },
        { symbol: "ɜː", title: "Vogal do “bird”", example: "work" },
        { symbol: "ə", title: "Schwa", example: "about" }
    ];


    // ============================================================
    // LISTENING TO THE WORD (ZWords recordings; synthetic voice for the British accent)
    // ============================================================

    let player = null;

    function synthetic(text, rate) {
        if (!("speechSynthesis" in window)) return;
        speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        const lang = accent === "us" ? "en-US" : "en-GB";
        utterance.lang = lang;
        utterance.rate = rate;
        const voice = speechSynthesis.getVoices().find(v => v.lang.replace("_", "-") === lang);
        if (voice) utterance.voice = voice;
        speechSynthesis.speak(utterance);
    }

    function play(entry, slow) {
        if (!entry) return;
        if (accent === "uk" || !(entry.audio || entry.audioPath)) { synthetic(entry.word, slow ? 0.45 : 0.9); return; }
        player?.pause();
        const path = entry.audioPath ? `audio/${entry.audioPath}` : `audio/${entry.audio}.mp3`;
        player = new Audio(MEDIA_BASE_URL + path);
        player.preservesPitch = true;
        player.playbackRate = slow ? 0.6 : 1;
        player.addEventListener("error", () => {
            if (player.src.startsWith(MEDIA_FALLBACK_URL)) { synthetic(entry.word, slow ? 0.45 : 0.9); return; }
            player.src = MEDIA_FALLBACK_URL + path;
            player.playbackRate = slow ? 0.6 : 1;
            player.play().catch(() => {});
        }, { once: false });
        player.play().catch(() => synthetic(entry.word, slow ? 0.45 : 0.9));
    }


    // ============================================================
    // HEARING YOU (the device's speech recognition)
    // ============================================================

    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    let recognizer = null;
    let listening = false;

    function setListening(on) {
        listening = on;
        // A new try: the last result fades, so a same result is still seen as new.
        if (on) els.result.classList.add("stale");
        els.mic.classList.toggle("on", on);
        els.micLabel.textContent = on ? "Ouvindo… fale agora" : "Toque e fale a palavra";
    }

    // Edge, Chrome and Firefox on iPhone (and browsers without it) cannot use
    // the phone's recognition: there the voice is recorded and transcribed
    // inside the page by the same on-device model as the Ouvir page.
    let useLocal = !Recognition || /EdgiOS|CriOS|FxiOS|OPiOS|GSA\//.test(navigator.userAgent);

    const Local = (() => {
        const RATE = 16000;
        let worker = null;
        let ready = null;
        let seq = 0;
        const jobs = new Map();
        let recording = null;

        function load() {
            if (!worker) {
                const mine = worker = new Worker("speak-worker.js?v=14", { type: "module" });
                mine.onmessage = event => {
                    const data = event.data || {};
                    if (data.type === "progress" && data.total > 1048576 && !els.practice.hidden) {
                        const mb = n => (n / 1048576).toFixed(0);
                        showNotice(`Baixando o reconhecedor de voz: ${mb(data.loaded)} de ${mb(data.total)} MB (só na primeira vez)…`);
                    } else if (data.type === "text" || data.type === "error") {
                        const job = jobs.get(data.id);
                        jobs.delete(data.id);
                        if (job) data.type === "text" ? job.resolve(data.text) : job.reject(new Error(data.message));
                    }
                };
                ready = new Promise((resolve, reject) => {
                    mine.addEventListener("message", event => {
                        if (event.data?.type === "ready") resolve();
                        if (event.data?.type === "error" && event.data.id === undefined) reject(new Error(event.data.message));
                    });
                    mine.addEventListener("error", event => reject(new Error(event.message || "worker")));
                });
                ready.then(() => { if (/Baixando o reconhecedor/.test(els.notice.textContent)) showNotice(""); },
                    () => { if (worker === mine) { mine.terminate(); worker = null; } });
                mine.postMessage({ type: "load" });
            }
            return ready;
        }

        async function transcribe(pcm) {
            await load();
            const id = ++seq;
            const mine = worker;
            return new Promise((resolve, reject) => {
                const timer = setTimeout(() => { jobs.delete(id); reject(new Error("timeout")); }, 40000);
                jobs.set(id, {
                    resolve: text => { clearTimeout(timer); resolve(text); },
                    reject: error => { clearTimeout(timer); reject(error); }
                });
                mine.postMessage({ type: "transcribe", id, pcm, seconds: pcm.length / RATE }, [pcm.buffer]);
            });
        }

        /** Records until a short silence after speech (or 5 s). Resolves with 16 kHz mono audio. */
        let lastDiag = "";

        async function record() {
            // Made during the tap: iPhone only starts sound from a touch.
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const resumed = ctx.resume().catch(() => {});
            let stream;
            try {
                stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
            } catch (error) {
                ctx.close().catch(() => {});
                throw error;
            }
            await resumed;
            // Turning the microphone on can pause the sound on iPhone: start it again.
            ctx.onstatechange = () => { if (ctx.state !== "running" && ctx.state !== "closed") ctx.resume().catch(() => {}); };
            if (ctx.state !== "running") await ctx.resume().catch(() => {});
            const source = ctx.createMediaStreamSource(stream);
            const node = ctx.createScriptProcessor(2048, 1, 1);
            const chunks = [];
            const levels = [];
            const times = [];
            const started = performance.now();
            let floor = Infinity;
            let voiced = false;
            let lastVoice = 0;
            return new Promise(resolve => {
                let done = false;
                const finish = () => {
                    if (done) return;
                    done = true;
                    clearTimeout(limit);
                    recording = null;
                    try { node.disconnect(); source.disconnect(); } catch (error) { /* ignore */ }
                    stream.getTracks().forEach(track => track.stop());
                    const rate = ctx.sampleRate;
                    const state = ctx.state;
                    ctx.close().catch(() => {});
                    const peak = levels.length ? Math.max(...levels) : 0;
                    lastDiag = `diag: pico ${peak.toFixed(4)} · ruído ${(isFinite(floor) ? floor : 0).toFixed(4)} · ${levels.length} blocos · ${rate} Hz · ${state} · v6`;
                    // Even without a clear voice, a little sound is sent: the recognizer decides.
                    resolve(levels.length && (voiced || peak > 0.0015) ? shape(chunks, levels, rate) : null);
                };
                // Ends after 5 s even if the sound never arrives.
                const limit = setTimeout(finish, 5500);
                node.onaudioprocess = event => {
                    const data = event.inputBuffer.getChannelData(0);
                    let sum = 0;
                    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
                    const rms = Math.sqrt(sum / data.length);
                    chunks.push(new Float32Array(data));
                    levels.push(rms);
                    const now = performance.now();
                    times.push(now);
                    // The room's noise is the quietest moment so far, so speaking right at the
                    // tap still counts as voice (looked at again once the quiet comes).
                    if (rms > 0) floor = Math.min(floor, rms);
                    if (now - started < 300) return;
                    const threshold = Math.max(0.004, Math.min(0.03, (isFinite(floor) ? floor : 0) * 4));
                    for (let i = levels.length - 1; i >= 0; i--) {
                        if (levels[i] > threshold) { voiced = true; lastVoice = times[i]; break; }
                    }
                    if ((voiced && now - lastVoice > 800) || now - started > 5000) finish();
                };
                source.connect(node);
                node.connect(ctx.destination);
                recording = { stop: finish };
            });
        }

        /** Keeps the spoken part (plus a margin), resampled to 16 kHz, at least 1 s long. */
        function shape(chunks, levels, rate) {
            const peak = Math.max(...levels);
            const loud = levels.map(level => level > peak * 0.15);
            let first = loud.indexOf(true);
            let last = loud.lastIndexOf(true);
            const margin = Math.ceil(0.15 * rate / chunks[0].length);
            first = Math.max(0, first - margin);
            last = Math.min(chunks.length - 1, last + margin);
            const parts = chunks.slice(first, last + 1);
            const total = parts.reduce((n, part) => n + part.length, 0);
            const input = new Float32Array(total);
            let at = 0;
            parts.forEach(part => { input.set(part, at); at += part.length; });
            const length = Math.floor(total * RATE / rate);
            const out = new Float32Array(length);
            const step = rate / RATE;
            for (let i = 0; i < length; i++) {
                const from = Math.floor(i * step);
                const to = Math.min(total, Math.max(from + 1, Math.floor((i + 1) * step)));
                let sum = 0;
                for (let j = from; j < to; j++) sum += input[j];
                out[i] = from < total ? sum / (to - from) : 0;
            }
            // Same loudness every time.
            const max = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
            if (max > 0) { const gain = Math.min(20, 0.5 / max); for (let i = 0; i < length; i++) out[i] *= gain; }
            return out;
        }

        /** Whisper hears a lone word better with quiet around it (and differently with more or less). */
        function pad(core, before, after, gain = 1) {
            const out = new Float32Array(Math.round((before + after) * RATE) + core.length);
            const at = Math.round(before * RATE);
            for (let i = 0; i < core.length; i++) out[at + i] = core[i] * gain;
            return out;
        }

        return { load, transcribe, record, pad, diag: () => lastDiag, stop: () => recording?.stop(), get recording() { return !!recording; } };
    })();

    async function listenLocal() {
        if (Local.recording) { Local.stop(); return; }
        if (listening) return;                       // still analysing
        if (!navigator.mediaDevices?.getUserMedia) {
            showNotice("Este navegador não deixa usar o microfone. Atualize o iPhone ou use o Safari.");
            return;
        }
        player?.pause();
        if ("speechSynthesis" in window) speechSynthesis.cancel();
        if (!/Baixando o reconhecedor/.test(els.notice.textContent)) showNotice("");
        const entry = current();
        Local.load().catch(() => {});
        let pcm;
        try {
            setListening(true);
            pcm = await Local.record();
        } catch (error) {
            setListening(false);
            showNotice("Permita o microfone: toque no ícone à esquerda do endereço (ou em Ajustes do navegador) → Microfone → Permitir, e tente de novo.");
            return;
        }
        if (!pcm) { setListening(false); judge(entry, []); showNotice("Não chegou som do microfone. Fale mais perto do celular. " + Local.diag()); return; }
        els.mic.classList.remove("on");
        els.micLabel.textContent = "Analisando…";
        // One listen; a second one (other quiet around the word) only when the first
        // understood nothing: each takes a few seconds on a phone.
        const goal = entry.word.toLowerCase();
        const key = text => words_(text).join(" ");
        // Whisper's "Thank you." on unclear audio is not an answer (unless that is the word).
        const filler = text => /^(thank you|thanks|thanks for watching|you|bye)$/.test(key(text)) && !key(text).includes(goal);
        const texts = [];
        try {
            for (const [before, after] of [[1, 1.5], [0.5, 1]]) {
                const text = await Local.transcribe(Local.pad(pcm, before, after));
                texts.push(text);
                if (key(text) && !filler(text)) break;
            }
        } catch (error) {
            setListening(false);
            showNotice("O reconhecedor de voz não carregou. Verifique a internet e tente de novo.");
            return;
        }
        setListening(false);
        if (current() !== entry) return;
        const answers = texts.filter(text => key(text) && !filler(text));
        const count = text => answers.filter(other => key(other) === key(text)).length;
        const ranked = [...new Map(answers.map(text => [key(text), text])).values()].sort((a, b) => count(b) - count(a));
        judge(entry, ranked.map(text => ({ text, confidence: 0 })));
        if (!ranked.length) showNotice("Ouvi som, mas não entendi a palavra. Fale um pouco mais alto e claro. " + Local.diag() + " · " + texts.map(t => `“${t}”`).join(" "));
    }

    function listen() {
        if (useLocal) { listenLocal(); return; }
        if (listening) { recognizer?.stop(); return; }
        player?.pause();
        if ("speechSynthesis" in window) speechSynthesis.cancel();
        showNotice("");
        const entry = current();
        const r = new Recognition();
        recognizer = r;
        r.lang = accent === "us" ? "en-US" : "en-GB";
        r.continuous = false;
        r.interimResults = true;
        r.maxAlternatives = 5;
        let finalResult = null;
        let lastInterim = "";
        const timer = setTimeout(() => { try { r.stop(); } catch (error) { /* ignore */ } }, 6000);
        r.onresult = event => {
            for (let i = event.resultIndex; i < event.results.length; i++) {
                const result = event.results[i];
                if (result.isFinal) finalResult = [...result].map(a => ({ text: a.transcript, confidence: a.confidence }));
                else lastInterim = result[0]?.transcript || lastInterim;
            }
            // The word was said: no need to wait for the silence.
            if (finalResult) { try { r.stop(); } catch (error) { /* ignore */ } }
        };
        r.onerror = event => {
            if (event.error === "not-allowed" || event.error === "service-not-allowed") {
                // Edge, Chrome and Firefox on iPhone cannot use speech recognition at all.
                if (event.error === "service-not-allowed") {
                    // The phone's recognition is off or unavailable: use the page's own.
                    useLocal = true;
                    Local.load().catch(() => {});
                    showNotice("Vou usar o reconhecedor do ZWords. Toque no microfone de novo.");
                } else {
                    showNotice("Permita o microfone e o Reconhecimento de Fala para este site e tente de novo.");
                }
                // Some browsers never send "end" after this error: free the button.
                if (recognizer === r) { recognizer = null; clearTimeout(timer); setListening(false); }
            } else if (event.error === "network") {
                showNotice("Sem conexão: o reconhecimento de fala precisa de internet.");
            }
        };
        r.onend = () => {
            clearTimeout(timer);
            if (recognizer !== r) return;
            recognizer = null;
            setListening(false);
            const alternatives = finalResult || (lastInterim ? [{ text: lastInterim, confidence: 0 }] : []);
            judge(entry, alternatives);
        };
        try {
            r.start();
            setListening(true);
        } catch (error) {
            setListening(false);
        }
    }


    // ============================================================
    // JUDGING
    // ============================================================

    const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
    const TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
    /** 3 → "three", 42 → "forty two", 1000 → "one thousand" (recognizers write numbers as digits). */
    function spell(n) {
        if (n < 20) return ONES[n];
        if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : "");
        if (n < 1000) return ONES[Math.floor(n / 100)] + " hundred" + (n % 100 ? " " + spell(n % 100) : "");
        if (n < 1000000) return spell(Math.floor(n / 1000)) + " thousand" + (n % 1000 ? " " + spell(n % 1000) : "");
        return String(n);
    }
    const ORDINAL = { 1: "first", 2: "second", 3: "third", 5: "fifth", 8: "eighth", 9: "ninth", 12: "twelfth" };
    const words_ = text => String(text || "").toLowerCase()
        .replace(/(\d+)(st|nd|rd|th)\b/g, (m, d) => ORDINAL[+d] || spell(+d).replace(/y$/, "ie") + "th")
        .replace(/\d+/g, d => d.length <= 6 ? spell(+d) : d)
        .replace(/%/g, " percent").replace(/&/g, " and ")
        .replace(/[^a-z' -]/g, " ").split(/[\s-]+/).filter(Boolean);

    /** The sounds of what was heard (each heard word looked up; unknown words: none). */
    // A letter on its own ("D") is how the recognizer writes a sound it heard alone.
    const LETTERS = { b: "biː", c: "siː", d: "diː", e: "iː", f: "ef", g: "dʒiː", h: "eɪtʃ", j: "dʒeɪ", k: "keɪ",
        l: "el", m: "em", n: "en", o: "əʊ", p: "piː", q: "kjuː", r: "ɑː(r)", s: "es", t: "tiː", u: "juː",
        v: "viː", x: "eks", y: "waɪ", z: "zed" };

    function heardSounds(text) {
        const list = words_(text);
        const sounds = [];
        let unknown = false;
        for (const w of list) {
            const entry = (LETTERS[w] && { word: w, ipa: w === "z" && accent === "us" ? "ziː" : LETTERS[w] })
                || byWord.get(w) || byWord.get(w.replace(/'s$/, ""));
            if (!entry) { unknown = true; continue; }
            sounds.push(...phonemes(forAccent(entry)).map(p => p.symbol));
        }
        return { sounds, unknown, list };
    }

    function judge(entry, alternatives) {
        if (!entry) return;
        const target = phonemes(forAccent(entry)).map(p => p.symbol);
        if (!alternatives.length || !alternatives[0].text.trim()) {
            showResult(entry, { score: 0, marks: target.map(() => "none"), verdict: "Não ouvi nada. Toque no microfone e fale a palavra.", heard: "" });
            return;
        }
        const top = alternatives[0];
        const topWords = words_(top.text);
        const said = topWords.join(" ");
        const goal = entry.word.toLowerCase();

        let outcome;
        if (said === goal || (topWords.length > 1 && topWords.includes(goal) && topWords.length <= 2)) {
            // Heard exactly the word (some phones also say how sure they are).
            const sure = top.confidence > 0 ? top.confidence : 1;
            const score = sure >= 0.75 ? 100 : Math.round(80 + 20 * sure);
            outcome = { score, marks: target.map(() => "ok"), verdict: score >= 95 ? "Perfeito! 🎉" : "Muito bom! Só faltou um pouco de clareza.", heard: "" };
        } else {
            const heard = heardSounds(top.text);
            let result;
            if (heard.sounds.length) {
                result = align(target, heard.sounds);
            } else {
                result = { score: 0, marks: target.map(() => "wrong"), pairs: [] };
            }
            // Same sounds, other spelling ("two" for "too", "there" for "their"): that's right.
            if (result.score >= 99) {
                outcome = { score: 100, marks: target.map(() => "ok"), verdict: "Perfeito! 🎉", heard: "" };
            } else {
                const almost = alternatives.slice(1).some(a => words_(a.text).join(" ") === goal);
                let score = Math.min(result.score, 92);
                if (almost) score = Math.max(score, 70);
                // A wrong or missing sound is never green; a close one is at most "almost".
                if (result.marks.some(m => m === "wrong" || m === "missing")) score = Math.min(score, 80);
                else if (result.marks.includes("close")) score = Math.min(score, 84);
                const ed = edTip(entry, said, heard.sounds, target);
                if (ed) score = Math.min(score, 60);
                const firstBad = result.marks.findIndex(m => m === "wrong" || m === "missing" || m === "close");
                const sound = firstBad >= 0 ? target[firstBad] : null;
                outcome = {
                    score,
                    marks: result.marks,
                    verdict: score >= 80 ? "Quase lá!" : score >= 50 ? "Está chegando perto." : "Vamos tentar de novo.",
                    heard: `Soou como “${said || top.text.trim()}”.` + (sound ? ` Foque no som /${sound}/.` : ""),
                    tip: sound ? tipFor(sound) : ""
                };
                if (ed) outcome.tip = ed;
            }
        }
        if ((best[keyOf(entry)] ?? -1) < outcome.score) {
            best[keyOf(entry)] = outcome.score;
            store.set("zws_best", best);
        }
        session.scores[session.index] = Math.max(session.scores[session.index] ?? 0, outcome.score);
        count(entry, outcome.score);
        showResult(entry, outcome);
    }

    // ============================================================
    // SAME SOUND, OTHER SPELLING (two / too / to) — per accent:
    // "more" and "maw" only sound the same in British English.
    // ============================================================

    const NOT_WORDS = new Set(["cum", "luv", "tho", "owt", "youse", "iff", "lite", "nite", "thru", "cos", "coz", "wot", "ya", "yer", "em"]);
    const sameSound = {};

    const soundKey = entry => phonemes(forAccent(entry)).map(p => p.symbol).join("");

    function homophones(entry) {
        if (!sameSound[accent]) {
            const map = new Map();
            const seen = new Set();
            const all = [...words, ...pastIrregular, ...pastRegular];
            all.forEach((other, i) => {
                const name = other.word;
                // Plain words (no names, abbreviations like "govt" or slang spellings).
                if (!/^[a-z][a-z']*$/.test(name) || !/[aeiouy]/.test(name) || NOT_WORDS.has(name) || seen.has(keyOf(other))) return;
                seen.add(keyOf(other));
                const key = soundKey(other);
                if (!map.has(key)) map.set(key, []);
                map.get(key).push({ entry: other, order: other.rank ?? 40000 + i });
            });
            sameSound[accent] = map;
        }
        const name = entry.word.toLowerCase();
        const seenNames = new Set();
        return (sameSound[accent].get(soundKey(entry)) || [])
            .filter(item => item.entry.word !== name && !seenNames.has(item.entry.word) && seenNames.add(item.entry.word))
            .sort((a, b) => a.order - b.order)
            .slice(0, 3)
            .map(item => item.entry);
    }

    function paintSame(entry) {
        const list = homophones(entry);
        els.cardSame.hidden = !list.length;
        els.cardSame.textContent = list.length
            ? "🔁 Mesmo som que " + list.map(other => other.pt ? `${other.word} (${other.pt.split(" · ")[0]})` : other.word).join(" · ")
            : "";
    }

    /** Regular past: the two mistakes Brazilians make with -ed. */
    function edTip(entry, said, heardList, target) {
        if (!entry.ending) return "";
        if (said === entry.base) return `Faltou o final: o -ed aqui soa /${entry.ending}/. Termine a palavra com ele.`;
        const tail = heardList.slice(-2);
        if (entry.ending !== "ɪd" && heardList.length === target.length + 1 && /^[ɪəie]$/.test(tail[0]) && /^[td]$/.test(tail[1])) {
            return `Sem vogal no -ed: aqui é só /${entry.ending}/ colado no fim (“${entry.word}” tem uma sílaba a menos do que parece).`;
        }
        return "";
    }

    const ED_HINT = {
        t: "-ed com som de /t/, sem vogal",
        d: "-ed com som de /d/, sem vogal",
        "ɪd": "-ed com som de /ɪd/: uma sílaba a mais (o verbo termina em t ou d)"
    };

    /** Counts the try; a word not right at its first try in a practice goes to "Para revisar",
        and leaves it once it is right at the first try. */
    function count(entry, score) {
        const goal = keyOf(entry);
        const i = session.list.indexOf(entry);
        if (i < 0) return;
        const first = !session.attempts[i];
        session.attempts[i] = (session.attempts[i] || 0) + 1;
        tries[goal] = (tries[goal] || 0) + 1;
        store.set("zws_tries", tries);
        if (!first) return;
        if (score < FIRST_TRY_OK) review[goal] = { misses: (review[goal]?.misses || 0) + 1, at: Date.now() };
        else delete review[goal];
        store.set("zws_review", review);
    }

    function showResult(entry, outcome) {
        els.result.hidden = false;
        els.result.classList.remove("stale");
        // Restart the pop-in, even for the same result.
        els.result.classList.remove("pop");
        void els.result.offsetWidth;
        els.result.classList.add("pop");
        const i = session.list.indexOf(entry);
        const n = i >= 0 ? session.attempts[i] || 0 : 0;
        els.attempt.textContent = n > 1 ? `${n}ª tentativa` : "";
        els.attempt.hidden = n < 2;
        els.scoreValue.textContent = String(outcome.score);
        const hue = outcome.score >= 85 ? "var(--good)" : outcome.score >= 55 ? "var(--mid)" : "var(--bad)";
        els.score.style.setProperty("--pct", outcome.score);
        els.score.style.setProperty("--ring", hue);
        els.verdict.textContent = outcome.verdict;
        els.heard.textContent = outcome.heard || "";
        els.heard.hidden = !outcome.heard;
        els.tip.textContent = outcome.tip ? "💡 " + outcome.tip : "";
        els.tip.hidden = !outcome.tip;
        renderIpa(entry, outcome.marks);
        els.nextWord.classList.toggle("ready", outcome.score >= 80);
    }


    // ============================================================
    // PRACTICE SESSION
    // ============================================================

    const session = { title: "", list: [], index: 0, scores: [], attempts: [], level: null };
    const current = () => session.list[session.index];

    function renderIpa(entry, marks) {
        const parts = phonemes(forAccent(entry));
        els.cardIpa.innerHTML = "/" + parts.map((p, i) =>
            `${p.stress ? `<span class="stress">${p.stress}</span>` : ""}<span class="ph ${marks ? marks[i] || "" : ""}">${p.symbol}</span>`
        ).join("") + "/";
    }

    function showWord() {
        const entry = current();
        if (!entry) return;
        els.cardWord.textContent = entry.word;
        els.cardPt.textContent = entry.pt || "";
        els.cardPt.hidden = !entry.pt;
        els.cardHint.textContent = entry.ending ? ED_HINT[entry.ending] : "";
        els.cardHint.hidden = !entry.ending;
        paintSame(entry);
        paintSave(entry);
        renderIpa(entry, null);
        els.result.hidden = true;
        els.nextWord.classList.remove("ready");
        els.setCount.textContent = `${session.index + 1} / ${session.list.length}`;
        els.progressBar.style.width = `${100 * (session.index + 1) / session.list.length}%`;
        els.prevWord.disabled = session.index === 0;
        els.nextWord.textContent = session.index + 1 < session.list.length ? "Próxima →" : "Ver resultado";
        showNotice("");
        play(entry, false);
    }

    function start(title, list, level = null, extra = {}) {
        if (!list.length) return;
        if (useLocal) Local.load().catch(() => {});     // the model downloads while the first word is read
        Object.assign(session, { title, list, index: 0, scores: [], attempts: [], level, next: extra.next || null });
        if (extra.resume) {
            // A level left in the middle: the scores already won count, and it goes on
            // from the first word not said yet.
            session.scores = list.map(entry => best[keyOf(entry)]);
            const first = list.findIndex(entry => best[keyOf(entry)] === undefined);
            session.index = first > 0 ? first : 0;
        }
        els.setTitle.textContent = title;
        show("practice");
        showWord();
    }

    function finish() {
        recognizer?.abort?.();
        const scores = session.list.map((_, i) => session.scores[i] ?? 0);
        const average = Math.round(scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length));
        els.summaryValue.textContent = String(average);
        els.summaryScore.style.setProperty("--pct", average);
        els.summaryScore.style.setProperty("--ring", average >= 85 ? "var(--good)" : average >= 55 ? "var(--mid)" : "var(--bad)");
        els.summaryTitle.textContent = average >= 90 ? "Excelente! 🎉" : average >= 70 ? "Muito bem!" : "Continue treinando!";
        els.summaryList.innerHTML = session.list.map((entry, i) =>
            `<li><span>${entry.word}${session.attempts[i] > 1 ? `<small class="tries">${session.attempts[i]} tentativas</small>` : ""}</span>` +
            `<b class="${scores[i] >= 85 ? "good" : scores[i] >= 55 ? "mid" : "bad"}">${session.scores[i] !== undefined ? scores[i] + "%" : "—"}</b></li>`).join("");
        const hard = session.list.filter((_, i) => scores[i] < 85);
        els.retryHard.hidden = !hard.length;
        els.retryHard.onclick = () => start(session.title + " · revisão", hard, null);
        const next = session.next;
        els.summaryNext.hidden = session.level === null && !next;
        els.summaryNext.textContent = next ? "Próxima parte" : "Próximo nível";
        els.summaryNext.onclick = () => next ? next() : startLevel(session.level + 1);
        show("summary");
        renderHome();
    }

    function show(name) {
        els.home.hidden = name !== "home";
        els.practice.hidden = name !== "practice";
        els.summary.hidden = name !== "summary";
        window.scrollTo(0, 0);
    }

    function showNotice(message) {
        els.notice.textContent = message || "";
        els.notice.hidden = !message;
    }


    // ============================================================
    // HOME
    // ============================================================

    let levelList = [];
    let shownLevels = 12;

    function levelWords(level) {
        return levelList.slice(level * LEVEL_SIZE, (level + 1) * LEVEL_SIZE);
    }

    function levelScore(level) {
        const list = levelWords(level);
        const done = list.filter(entry => best[keyOf(entry)] !== undefined);
        if (!done.length) return null;
        return Math.round(list.reduce((sum, entry) => sum + (best[keyOf(entry)] ?? 0), 0) / list.length);
    }

    // "Continuar" goes on to the first level (or part) with a word never said: one already
    // done, even with a low score, stays orange and its hard words wait in "Para revisar".
    const untried = list => list.some(entry => best[keyOf(entry)] === undefined);

    function nextLevel() {
        for (let level = 0; level * LEVEL_SIZE < levelList.length; level++) {
            if (untried(levelWords(level))) return level;
        }
        return 0;
    }

    function startLevel(level) {
        start(`Nível ${level + 1}`, levelWords(level), level, { resume: true });
    }

    function renderHome() {
        if (!levelList.length) return;
        const next = nextLevel();
        els.continueTitle.textContent = `Nível ${next + 1}`;
        els.continueWords.textContent = levelWords(next).map(entry => entry.word).join(" · ");
        els.continueLevel.onclick = () => startLevel(next);

        const count = Math.max(shownLevels, next + 3);
        els.levels.innerHTML = "";
        for (let level = 0; level < count && level * LEVEL_SIZE < levelList.length; level++) {
            const score = levelScore(level);
            const button = document.createElement("button");
            button.type = "button";
            button.className = "level" + (score === null ? "" : score >= 80 ? " done" : " started");
            button.innerHTML = `<strong>${level + 1}</strong><span>${score === null ? "" : score + "%"}</span>`;
            button.setAttribute("aria-label", `Nível ${level + 1}`);
            button.addEventListener("click", () => startLevel(level));
            els.levels.append(button);
        }

        renderReview();
        renderPast();

        els.sounds.innerHTML = "";
        for (const set of SOUND_SETS) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "sound";
            button.innerHTML = `<span class="sound-symbol">/${set.symbol}/</span><span class="sound-name">${set.title}</span><span class="sound-example">${set.example}</span>`;
            button.addEventListener("click", () => {
                const list = levelList.filter(entry => phonemes(forAccent(entry)).some(p => p.symbol === set.symbol)).slice(0, 30);
                // A different mix each time: 10 of the 30 most used words with this sound.
                const pick = list.sort(() => Math.random() - 0.5).slice(0, LEVEL_SIZE);
                start(`Som /${set.symbol}/ · ${set.title}`, pick);
            });
            els.sounds.append(button);
        }
    }

    /** Irregular forms in parts of 10 (most used verbs first); -ed in its three sounds. */
    const pastPart = part => pastIrregular.slice(part * LEVEL_SIZE, (part + 1) * LEVEL_SIZE);

    function partScore(list) {
        if (!list.some(entry => best[keyOf(entry)] !== undefined)) return null;
        return Math.round(list.reduce((sum, entry) => sum + (best[keyOf(entry)] ?? 0), 0) / list.length);
    }

    function nextPart(all) {
        for (let part = 0; part * LEVEL_SIZE < all.length; part++) {
            if (untried(all.slice(part * LEVEL_SIZE, (part + 1) * LEVEL_SIZE))) return part;
        }
        return 0;
    }

    function startEd(ending, part) {
        const all = pastRegular.filter(entry => entry.ending === ending);
        start(`-ed /${ending}/ · parte ${part + 1}`, all.slice(part * LEVEL_SIZE, (part + 1) * LEVEL_SIZE), null,
            { resume: true, next: (part + 1) * LEVEL_SIZE < all.length ? () => startEd(ending, part + 1) : null });
    }

    function nextPastPart() {
        const parts = Math.ceil(pastIrregular.length / LEVEL_SIZE);
        for (let part = 0; part < parts; part++) {
            if (untried(pastPart(part))) return part;
        }
        return 0;
    }

    function startIrregular(part) {
        start(`Irregulares · parte ${part + 1}`, pastPart(part), null,
            { resume: true, next: (part + 1) * LEVEL_SIZE < pastIrregular.length ? () => startIrregular(part + 1) : null });
    }

    function renderPast() {
        els.past.innerHTML = "";
        if (!pastIrregular.length) return;
        const card = (symbol, name, example, onClick) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "sound";
            button.innerHTML = `<span class="sound-symbol">${symbol}</span><span class="sound-name">${name}</span><span class="sound-example">${example}</span>`;
            button.addEventListener("click", onClick);
            els.past.append(button);
        };
        const parts = Math.ceil(pastIrregular.length / LEVEL_SIZE);
        const part = nextPastPart();
        card("went", "Irregulares", `parte ${part + 1} de ${parts}`, () => startIrregular(part));
        for (const ending of ["t", "d", "ɪd"]) {
            // Every regular verb, most used first, in parts of 10 (the next one not done yet).
            const all = pastRegular.filter(entry => entry.ending === ending);
            const total = Math.ceil(all.length / LEVEL_SIZE);
            const at = nextPart(all);
            card(`/${ending}/`, `Final -ed`, `parte ${at + 1} de ${total}`, () => startEd(ending, at));
        }
    }

    /** Words not right at the first try, from every level: the most missed first, 10 at a time. */
    function renderReview() {
        const list = Object.keys(review).map(key => byKey.get(key) || byWord.get(key)).filter(Boolean)
            .sort((a, b) => (review[keyOf(b)].misses - review[keyOf(a)].misses)
                || (review[keyOf(a)].at - review[keyOf(b)].at));
        els.review.innerHTML = "";
        if (!list.length) {
            els.review.innerHTML = `<p class="muted">As palavras que você não acertar de primeira aparecem aqui, de todos os níveis juntos. Saem quando você acertar de primeira.</p>`;
            return;
        }
        const button = document.createElement("button");
        button.type = "button";
        button.className = "continue mine-button review-button";
        button.innerHTML = `<span class="continue-kicker">${list.length} ${list.length === 1 ? "palavra" : "palavras"} para revisar</span>` +
            `<span class="continue-words">${list.slice(0, 8).map(entry => entry.word).join(" · ")}</span>`;
        button.addEventListener("click", () => {
            const pick = list.slice(0, LEVEL_SIZE).sort(() => Math.random() - 0.5);
            start("Revisão", pick);
        });
        els.review.append(button);
    }

    async function renderMine() {
        const saved = await savedWords();
        const list = saved.map(word => byWord.get(word)).filter(Boolean);
        els.mine.innerHTML = "";
        if (!list.length) {
            els.mine.innerHTML = `<p class="muted">As palavras que você salva no Ouvir, Vídeo, Rádio e Livros aparecem aqui para treinar.</p>`;
            return;
        }
        const button = document.createElement("button");
        button.type = "button";
        button.className = "continue mine-button";
        button.innerHTML = `<span class="continue-kicker">${list.length} palavras salvas</span><strong>Treinar minhas palavras</strong>` +
            `<span class="continue-words">${list.slice(0, 8).map(entry => entry.word).join(" · ")}</span>`;
        button.addEventListener("click", () => {
            // The ones with the lowest score first, 10 at a time.
            const order = [...list].sort((a, b) => (best[keyOf(a)] ?? -1) - (best[keyOf(b)] ?? -1));
            start("Minhas palavras", order.slice(0, LEVEL_SIZE));
        });
        els.mine.append(button);
    }

    // ============================================================
    // SAVE TO LEARN: the word goes to the Ouvir library ("Minhas palavras") and
    // becomes "Learning" in ZWords, like a word tapped in Ouvir.
    // ============================================================

    function vocabStore(mode, fn) {
        return new Promise(resolve => {
            try {
                const request = indexedDB.open("zwords_listen_db", 1);
                request.onupgradeneeded = () => request.result.createObjectStore("vocab", { keyPath: "key" });
                request.onerror = () => resolve(null);
                request.onsuccess = () => {
                    try {
                        const tx = request.result.transaction("vocab", mode);
                        const result = fn(tx.objectStore("vocab"));
                        tx.oncomplete = () => resolve(result?.result ?? true);
                        tx.onerror = () => resolve(null);
                    } catch (error) { resolve(null); }
                };
            } catch (error) {
                resolve(null);
            }
        });
    }

    const saveKey = entry => (entry.base || entry.word).toLowerCase();

    async function paintSave(entry) {
        els.saveLabel.classList.remove("show");
        const record = await vocabStore("readonly", store => store.get(saveKey(entry)));
        if (current() !== entry) return;
        const saved = Boolean(record && record.key);
        els.saveWord.setAttribute("aria-pressed", String(saved));
        els.saveWord.setAttribute("aria-label", saved ? "Salva para aprender (toque para tirar)" : "Salvar para aprender");
    }

    async function toggleSave() {
        const entry = current();
        if (!entry) return;
        const key = saveKey(entry);
        const saved = els.saveWord.getAttribute("aria-pressed") === "true";
        const S = window.ZWordsSharedStatus;
        const now = new Date().toISOString();
        if (saved) {
            await vocabStore("readwrite", store => store.delete(key));
            try {
                // Undo the "Learning" set from here or Ouvir (never what ZWords itself set).
                const record = S && (await S.loadAllWordStatus()).find(r => r.word === S.normalizeSharedWord(key));
                if (record && record.explicitStatus === "learning" && record.updatedFrom === "ouvir") {
                    delete record.explicitStatus;
                    record.updatedAt = now;
                    record.updatedFrom = "ouvir-removed";
                    await S.putWordStatusRecord(record);
                }
            } catch (error) { /* ignore */ }
        } else {
            const gloss = (entry.pt || "").split(" · ")[0];
            await vocabStore("readwrite", store => store.put({
                key, headword: key, createdAt: now, updatedAt: now, box: 0, due: Date.now(),
                contexts: [{ form: entry.word, sentence: entry.word, translation: entry.pt || "", gloss, definition: "", pos: "", tap: 0, at: now, from: "pronuncia" }]
            }));
            try {
                if (S) {
                    const word = S.normalizeSharedWord(key);
                    const record = (await S.loadAllWordStatus()).find(r => r.word === word) || { word };
                    if (record.explicitStatus !== "known" && record.explicitStatus !== "learning") {
                        record.explicitStatus = "learning";
                        record.updatedAt = now;
                        record.updatedFrom = "ouvir";
                        await S.putWordStatusRecord(record);
                    }
                }
            } catch (error) { /* ignore */ }
        }
        els.saveWord.setAttribute("aria-pressed", String(!saved));
        els.saveLabel.textContent = saved ? "Removida" : "Salva";
        els.saveLabel.classList.add("show");
        clearTimeout(toggleSave.timer);
        toggleSave.timer = setTimeout(() => els.saveLabel.classList.remove("show"), 1500);
        renderMine();
    }

    /** Words saved in the Ouvir library (same site, IndexedDB "zwords_listen_db"). */
    function savedWords() {
        return new Promise(resolve => {
            try {
                const request = indexedDB.open("zwords_listen_db", 1);
                request.onupgradeneeded = () => request.result.createObjectStore("vocab", { keyPath: "key" });
                request.onerror = () => resolve([]);
                request.onsuccess = () => {
                    try {
                        const all = request.result.transaction("vocab", "readonly").objectStore("vocab").getAll();
                        all.onsuccess = () => resolve((all.result || [])
                            .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))
                            .map(record => String(record.key || record.headword || "").toLowerCase()));
                        all.onerror = () => resolve([]);
                    } catch (error) { resolve([]); }
                };
            } catch (error) {
                resolve([]);
            }
        });
    }


    // ============================================================
    // EVENTS
    // ============================================================

    function paintAccent() {
        document.querySelectorAll(".accent").forEach(button => button.setAttribute("aria-checked", String(button.dataset.accent === accent)));
    }

    document.querySelectorAll(".accent").forEach(button => button.addEventListener("click", () => {
        accent = button.dataset.accent;
        store.set("zws_accent", accent);
        paintAccent();
        if (!els.practice.hidden && current()) { renderIpa(current(), null); paintSame(current()); els.result.hidden = true; }
    }));

    els.mic.addEventListener("click", listen);
    els.saveWord.addEventListener("click", toggleSave);
    els.playNormal.addEventListener("click", () => play(current(), false));
    els.playSlow.addEventListener("click", () => play(current(), true));
    els.nextWord.addEventListener("click", () => {
        recognizer?.abort?.();
        if (session.index + 1 < session.list.length) { session.index++; showWord(); } else finish();
    });
    els.prevWord.addEventListener("click", () => {
        recognizer?.abort?.();
        if (session.index > 0) { session.index--; showWord(); }
    });
    els.closePractice.addEventListener("click", () => { recognizer?.abort?.(); renderHome(); show("home"); });
    els.summaryHome.addEventListener("click", () => show("home"));
    els.moreLevels.addEventListener("click", () => { shownLevels += 24; renderHome(); });
    els.searchForm.addEventListener("submit", event => {
        event.preventDefault();
        const typed = els.searchInput.value.trim().toLowerCase();
        if (!typed) return;
        const entry = byWord.get(typed);
        if (!entry) { els.searchInput.value = ""; els.searchInput.placeholder = `“${typed}” não está no dicionário`; return; }
        els.searchInput.value = "";
        els.searchInput.blur();
        start(entry.word, [entry]);
    });

    if ("speechSynthesis" in window) speechSynthesis.getVoices();
    paintAccent();

    loadWords().then(() => {
        levelList = practisable();
        renderHome();
        renderMine();
    }).catch(() => {
        els.continueTitle.textContent = "Sem conexão";
        els.continueWords.textContent = "Não consegui carregar as palavras. Tente de novo.";
    });

    window.__zwordsSpeak = { homophones, review, tries, Local, setLocal: on => { useLocal = on; }, american, british, phonemes, align, judge: (word, alternatives) => judge(byWord.get(word), alternatives), byWord, session };
})();
