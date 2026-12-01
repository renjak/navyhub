// Writes scene/data.js from the captured shots (shots.json), narration durations and the script.
// Usage: node build-data.js SHOTS_DIR VO_DIR   (shots dir is symlinked to scene/shots)
const fs = require("fs"), path = require("path");
const [shotsDir, voDir] = process.argv.slice(2);
const shots = JSON.parse(fs.readFileSync(path.join(shotsDir, "shots.json"), "utf8"));
const durations = fs.existsSync(path.join(voDir, "durations.json")) ? JSON.parse(fs.readFileSync(path.join(voDir, "durations.json"), "utf8")) : {};
const script = JSON.parse(fs.readFileSync(path.join(__dirname, "../vo/script.json"), "utf8"));
const shipDir = path.join(shotsDir, "ship");
const shipFrames = fs.existsSync(shipDir) ? fs.readdirSync(shipDir).filter(f => f.endsWith(".jpg")).length : 0;
const link = path.join(__dirname, "shots");
try { fs.unlinkSync(link); } catch {}
fs.symlinkSync(path.resolve(shotsDir), link);
/* Schedule: scene start = previous end; narration starts after a lead and the scene ends after a tail. Tails are
   stretched evenly so the whole video lasts at least TARGET seconds when the narration is shorter. */
const TARGET = Number(process.env.TARGET || 125); // minimum length (owner: "di atas 2 menit, boleh lebih lama")
const LEAD = { intro: 3.0, tujuan: 0.5, masuk: 0.9, dasbor: 1.1, logbook: 1.1, teknis: 1.1, stock: 1.1, personnel: 1.0, archive: 1.1, pengumuman: 1.0, rangkuman: 1.2, penutup: 0.9 };
const TAIL = { intro: 0.5, tujuan: 0.8, masuk: 0.9, dasbor: 0.8, logbook: 0.8, teknis: 0.8, stock: 0.8, personnel: 0.8, archive: 0.8, pengumuman: 1.0, rangkuman: 0.9, penutup: 4.6 };
const est = (txt) => txt.split(/\s+/).length / 2.2; // fallback before TTS exists
let total = 0; for (const sc of script.scenes) total += LEAD[sc.id] + (durations[sc.id] ?? est(sc.text)) + TAIL[sc.id];
const extra = Math.max(0, TARGET - total) / script.scenes.length;
// character->time map and sentence times from vo/align.py (pause alignment); linear fallback before the narration exists
const alignPath = path.join(voDir, "align.json");
const align = fs.existsSync(alignPath) ? JSON.parse(fs.readFileSync(alignPath, "utf8")) : {};
const linear = (text, vo) => {
  const step = 2, cmap = []; for (let c = 0; c <= text.length; c += step) cmap.push(+(vo * c / text.length).toFixed(3));
  const sents = []; let a = 0; const re = /[.!?:](?=\s|$)/g; let m;
  while ((m = re.exec(text))) { const b = m.index + 1; sents.push({ a, b, t0: +(vo * a / text.length).toFixed(3), t1: +(vo * b / text.length).toFixed(3) }); a = b; while (text[a] === " ") a++; }
  if (a < text.length) sents.push({ a, b: text.length, t0: +(vo * a / text.length).toFixed(3), t1: vo });
  return { step, cmap, sents };
};
const plan = []; let t = 0;
for (const sc of script.scenes) {
  const vo = durations[sc.id] ?? est(sc.text), start = t, voStart = t + LEAD[sc.id], end = voStart + vo + TAIL[sc.id] + extra;
  const al = align[sc.id] && durations[sc.id] !== undefined ? align[sc.id] : linear(sc.text, vo);
  plan.push({ id: sc.id, chapter: sc.chapter, start: +start.toFixed(3), voStart: +voStart.toFixed(3), vo: +vo.toFixed(3), end: +end.toFixed(3), text: sc.text,
    step: al.step, cmap: al.cmap, sents: al.sents, aligned: !!(align[sc.id] && durations[sc.id] !== undefined) });
  t = end;
}
fs.writeFileSync(path.join(voDir, "plan.json"), JSON.stringify(plan, null, 1));
fs.writeFileSync(process.env.DATA_OUT || path.join(__dirname, "data.js"), "window.DATA = " + JSON.stringify({ shots, durations, script, shipFrames, plan }) + ";\n");
console.log("plan:", plan.map(p => `${p.id} ${p.start}-${p.end}`).join(" | "), "total", t.toFixed(1));
console.log("data.js:", Object.keys(shots).length, "shots,", Object.keys(durations).length, "narration clips,", plan.filter(p => p.aligned).length, "aligned scenes,", shipFrames, "ship frames");
