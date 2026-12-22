// Past rows show exactly what the audio says: "passado de go · foi", "passado de have · teve · tomou (refeição)".
// Usage: node tools/past_display.js <repo>   (updates ear/*.json, ear_pt/*.json and writes tools/past_display.tsv)
const fs = require("fs"); const repo = process.argv[2] || ".";
const s = fs.readFileSync(repo + "/listen.js", "utf8");
eval(s.slice(s.indexOf("    const PT_PRETERITE"), s.indexOf("    /** The target")) + ";global.c=conjugatePast;global.E=EN_PAST_PT");
const past = JSON.parse(fs.readFileSync(repo + "/data/listen/speak_past.json")); const kind = {};
for (const r of past.regular) kind[r[2]] = kind[r[2]] || "past";
for (const r of past.irregular) kind[r[2]] = kind[r[2]] || r[5];
const two = Object.fromEntries(fs.readFileSync(repo + "/tools/pt_say_two.tsv", "utf8").trim().split("\n").map(l => l.split("\t")));
const het = f => fs.readFileSync(repo + "/tools/" + f, "utf8").split("\n").filter(l => l && !l.startsWith("#")).map(l => l.split("\t"));
const HB = Object.fromEntries(het("heteronyms.tsv").map(r => [r[0], r[3] + ", " + r[6]]));
const HS = {}; for (const r of het("heteronyms_split.tsv")) HS[r[0] + "|" + r[1]] = r[4];
const bare = t => t.replace(/\s*\([^)]*\)/g, "").trim();
const out = {}; let changed = 0;
for (const dir of ["ear", "ear_pt"]) {
  for (const f of fs.readdirSync(repo + "/" + dir).filter(f => /^\d+\.json$/.test(f)).sort()) {
    const p = repo + "/" + dir + "/" + f; const d = JSON.parse(fs.readFileSync(p)); let dirty = false;
    for (const row of d.words) {
      const [w, pt] = row;
      if (!pt.startsWith("passado de ")) continue;
      const [head, ...items] = pt.split(" · "); const pp = kind[w] === "pp";
      let say = (E[w] || items.map(v => c(bare(v), pp) || bare(v)))[0];
      if (two[w] && E[w]) say = two[w];
      if (two[w + "|past"]) say = two[w + "|past"];
      if (HB[w]) say = HB[w]; else if (HS[w + "|past"]) say = HS[w + "|past"];
      say = bare(say || "");
      if (!say) continue;
      // Keep the context of a meaning: "tomar (refeição)" → "tomou (refeição)".
      const ctx = {};
      for (const v of items) { const m = v.match(/\(([^)]*)\)/); const b = bare(v); const k = c(b, pp) || b; if (m && !/[ˈːəɪʊʌæɒɜθðŋʃʒɔɑ]/.test(m[1])) ctx[k] = m[0]; }
      const shown = say.split(", ").map(x => ctx[x] ? `${x} ${ctx[x]}` : x);
      const next = [head, ...shown].join(" · ");
      out[w] = shown.join(" · ");
      if (next !== pt) { row[1] = next; dirty = true; if (dir === "ear") changed++; }
    }
    if (dirty) fs.writeFileSync(p, JSON.stringify(d));
  }
}
fs.writeFileSync(repo + "/data/listen/past_pt.json", JSON.stringify(out));
fs.writeFileSync(repo + "/tools/past_display.tsv", Object.entries(out).map(([w, t]) => w + "\t" + t).join("\n") + "\n");
console.log("past rows changed", changed);
