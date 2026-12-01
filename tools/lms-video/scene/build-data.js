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
const LEAD = { intro: 3.2, tujuan: 0.5, masuk: 1.0, dasbor: 1.2, logbook: 1.2, teknis: 1.2, stock: 1.2, personnel: 1.0, archive: 1.2, pengumuman: 1.0, rangkuman: 1.2, penutup: 1.0 };
const TAIL = { intro: 0.6, tujuan: 0.9, masuk: 1.0, dasbor: 1.0, logbook: 1.0, teknis: 1.0, stock: 1.0, personnel: 1.0, archive: 1.0, pengumuman: 1.2, rangkuman: 1.0, penutup: 5.5 };
const est = (txt) => txt.split(/\s+/).length / 2.2; // fallback before TTS exists
let total = 0; for (const sc of script.scenes) total += LEAD[sc.id] + (durations[sc.id] ?? est(sc.text)) + TAIL[sc.id];
const extra = Math.max(0, TARGET - total) / script.scenes.length;
const plan = []; let t = 0;
for (const sc of script.scenes) {
  const vo = durations[sc.id] ?? est(sc.text), start = t, voStart = t + LEAD[sc.id], end = voStart + vo + TAIL[sc.id] + extra;
  plan.push({ id: sc.id, chapter: sc.chapter, start: +start.toFixed(3), voStart: +voStart.toFixed(3), vo: +vo.toFixed(3), end: +end.toFixed(3), text: sc.text });
  t = end;
}
fs.writeFileSync(path.join(voDir, "plan.json"), JSON.stringify(plan, null, 1));
fs.writeFileSync(path.join(__dirname, "data.js"), "window.DATA = " + JSON.stringify({ shots, durations, script, shipFrames, plan }) + ";\n");
console.log("plan:", plan.map(p => `${p.id} ${p.start}-${p.end}`).join(" | "), "total", t.toFixed(1));
console.log("data.js:", Object.keys(shots).length, "shots,", Object.keys(durations).length, "narration clips,", shipFrames, "ship frames");
