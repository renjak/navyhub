// Storyboard review: one still per callout (shortly after it appeared) plus a few fixed moments.
// Usage: node review.js OUT_DIR [extra,times,...]   -> OUT_DIR/r-<n>-<t>.jpg + list.json
const { chromium } = require("/opt/node-tools/node_modules/playwright");
const fs = require("fs"), path = require("path");
(async () => {
  const OUT = process.argv[2]; fs.mkdirSync(OUT, { recursive: true });
  const extra = (process.argv[3] || "").split(",").filter(Boolean).map(Number);
  const br = await chromium.launch({ args: ["--disable-web-security", "--allow-file-access-from-files"] });
  const p = await br.newPage({ viewport: { width: 1920, height: 1080 } });
  p.on("console", m => m.type() === "error" && console.log("console", m.text())); p.on("pageerror", e => console.log("pageerror", e.message));
  await p.goto("file://" + path.resolve(__dirname, "scene.html")); await p.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  await p.evaluate(() => document.fonts.ready);
  const info = await p.evaluate(() => ({ callouts: window.TL.callouts.map(c => ({ t0: c.t0, t1: c.t1, title: c.title })), plan: window.DATA.plan.map(q => ({ id: q.id, start: q.start, voStart: q.voStart, end: q.end })), end: window.TL.end, missing: window.__missing }));
  if (info.missing && info.missing.length) console.log("MISSING:", info.missing.join(" | "));
  const times = [];
  for (const c of info.callouts) times.push({ t: Math.min(c.t0 + 0.75, (c.t0 + c.t1) / 2 + 0.2), label: c.title });
  for (const q of info.plan) { times.push({ t: q.start + 0.35, label: "↦ " + q.id + " (masuk adegan)" }); times.push({ t: q.end - 0.3, label: q.id + " (akhir)" }); }
  for (const t of extra) times.push({ t, label: "t=" + t });
  times.sort((a, b) => a.t - b.t);
  const draw = async (ms) => p.evaluate(async (ms) => { window.__draw(ms); await Promise.all([...document.images].filter(im => im.getAttribute("src")).map(im => im.decode().catch(() => {}))); }, ms);
  let n = 0;
  for (const x of times) { await draw(x.t * 1000); x.file = `r-${String(n++).padStart(3, "0")}.jpg`; await p.screenshot({ path: path.join(OUT, x.file), quality: 70, type: "jpeg" }); }
  fs.writeFileSync(path.join(OUT, "list.json"), JSON.stringify({ times, plan: info.plan }, null, 1));
  console.log("stills:", times.length);
  await br.close();
})();
