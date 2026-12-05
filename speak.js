/* ============================================================
   ZWORDS PRONÚNCIA
   Say a word; the device's speech recognition writes what it heard; the sounds (IPA)
   of what it heard are compared with the sounds of the word, and the sound that came
   out wrong is shown in red with a tip in Portuguese.
   ============================================================ */

(() => {
    "use strict";

    const DATA_VERSION = "1";
    const MEDIA_BASE_URL = "https://pub-278133aaa2ee4e8c96dc7c89f8a6ef6e.r2.dev/";
    const MEDIA_FALLBACK_URL = "https://zwords-translate.zwords-api.workers.dev/media/";
    const LEVEL_SIZE = 10;

    const $ = id => document.getElementById(id);
    const els = {
        home: $("home"), practice: $("practice"), summary: $("summary"),
        searchForm: $("searchForm"), searchInput: $("searchInput"),
        continueLevel: $("continueLevel"), continueTitle: $("continueTitle"), continueWords: $("continueWords"),
        levels: $("levels"), moreLevels: $("moreLevels"), sounds: $("sounds"), mine: $("mine"),
        setTitle: $("setTitle"), progressBar: $("progressBar"), setCount: $("setCount"), closePractice: $("closePractice"),
        cardWord: $("cardWord"), cardIpa: $("cardIpa"), cardPt: $("cardPt"),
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


    // ============================================================
    // WORDS (data/listen/speak.json: [word, ipa, audio number, short translation], most used first)
    // ============================================================

    let words = [];
    const byWord = new Map();

    async function loadWords() {
        const response = await fetch(`data/listen/speak.json?v=${DATA_VERSION}`);
        const data = await response.json();
        words = data.words.map(([word, ipa, audio, pt], rank) => ({ word, ipa, audio, pt, rank }));
        for (const entry of words) {
            const key = entry.word.toLowerCase();
            if (!byWord.has(key)) byWord.set(key, entry);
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
            .replace(/ɒ/g, "ɑː")
            .replace(/ɑː(?=[sfθ]|n[tsdʃ]|mp)/g, "æ")                    // dance, ask, half, path, after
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
        if (accent === "uk" || !entry.audio) { synthetic(entry.word, slow ? 0.45 : 0.9); return; }
        player?.pause();
        const path = `audio/${entry.audio}.mp3`;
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
        els.mic.classList.toggle("on", on);
        els.micLabel.textContent = on ? "Ouvindo… fale agora" : "Toque e fale a palavra";
    }

    function listen() {
        if (!Recognition) {
            showNotice("Este navegador não tem reconhecimento de fala. Use o Safari (iPhone) ou o Chrome.");
            return;
        }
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
                const otherIosBrowser = /EdgiOS|CriOS|FxiOS|OPiOS/.test(navigator.userAgent);
                showNotice(otherIosBrowser
                    ? "No iPhone, o reconhecimento de fala só funciona no Safari. Abra esta página no Safari."
                    : "Permita o microfone e o Reconhecimento de Fala para este site e tente de novo.");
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

    const words_ = text => String(text || "").toLowerCase().replace(/[^a-z' -]/g, " ").split(/[\s-]+/).filter(Boolean);

    /** The sounds of what was heard (each heard word looked up; unknown words: none). */
    function heardSounds(text) {
        const list = words_(text);
        const sounds = [];
        let unknown = false;
        for (const w of list) {
            const entry = byWord.get(w) || byWord.get(w.replace(/'s$/, ""));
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
                const firstBad = result.marks.findIndex(m => m === "wrong" || m === "missing" || m === "close");
                const sound = firstBad >= 0 ? target[firstBad] : null;
                outcome = {
                    score,
                    marks: result.marks,
                    verdict: score >= 80 ? "Quase lá!" : score >= 50 ? "Está chegando perto." : "Vamos tentar de novo.",
                    heard: `Soou como “${top.text.trim()}”.` + (sound ? ` Foque no som /${sound}/.` : ""),
                    tip: sound ? tipFor(sound) : ""
                };
            }
        }
        if ((best[goal] ?? -1) < outcome.score) {
            best[goal] = outcome.score;
            store.set("zws_best", best);
        }
        session.scores[session.index] = Math.max(session.scores[session.index] ?? 0, outcome.score);
        showResult(entry, outcome);
    }

    function showResult(entry, outcome) {
        els.result.hidden = false;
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

    const session = { title: "", list: [], index: 0, scores: [], level: null };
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

    function start(title, list, level = null) {
        if (!list.length) return;
        Object.assign(session, { title, list, index: 0, scores: [], level });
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
            `<li><span>${entry.word}</span><b class="${scores[i] >= 85 ? "good" : scores[i] >= 55 ? "mid" : "bad"}">${scores[i]}%</b></li>`).join("");
        const hard = session.list.filter((_, i) => scores[i] < 85);
        els.retryHard.hidden = !hard.length;
        els.retryHard.onclick = () => start(session.title + " · revisão", hard, null);
        els.summaryNext.hidden = session.level === null;
        els.summaryNext.onclick = () => startLevel(session.level + 1);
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
        const done = list.filter(entry => best[entry.word.toLowerCase()] !== undefined);
        if (!done.length) return null;
        return Math.round(list.reduce((sum, entry) => sum + (best[entry.word.toLowerCase()] ?? 0), 0) / list.length);
    }

    function nextLevel() {
        for (let level = 0; level * LEVEL_SIZE < levelList.length; level++) {
            const score = levelScore(level);
            if (score === null || score < 80) return level;
        }
        return 0;
    }

    function startLevel(level) {
        start(`Nível ${level + 1}`, levelWords(level), level);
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
            const order = [...list].sort((a, b) => (best[a.word.toLowerCase()] ?? -1) - (best[b.word.toLowerCase()] ?? -1));
            start("Minhas palavras", order.slice(0, LEVEL_SIZE));
        });
        els.mine.append(button);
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
        if (!els.practice.hidden && current()) { renderIpa(current(), null); els.result.hidden = true; }
    }));

    els.mic.addEventListener("click", listen);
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

    window.__zwordsSpeak = { american, british, phonemes, align, judge: (word, alternatives) => judge(byWord.get(word), alternatives), byWord, session };
})();
