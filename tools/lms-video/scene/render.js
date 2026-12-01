// Render scene.html deterministically (from tools/promo-video/promo2/render.js).
// Usage: node render.js stills 3,20,45            -> still-<s>.jpg
//        node render.js video FROM TO out.mp4     -> frames via Playwright, encoded with ffmpeg (FPS env, default 60)
const { chromium } = require("/opt/node-tools/node_modules/playwright");
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
(async () => {
  const [mode, a, b, out] = process.argv.slice(2);
  const OUT = process.env.OUT_DIR || ".";
  const br = await chromium.launch({ args: ["--disable-web-security", "--allow-file-access-from-files"] });
  const p = await br.newPage({ viewport: { width: 1920, height: 1080 } });
  p.on("console", m => m.type() === "error" && console.log("console", m.text())); p.on("pageerror", e => console.log("pageerror", e.message));
  await p.goto("file://" + path.resolve(__dirname, "scene.html")); await p.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  await p.evaluate(() => document.fonts.ready);
  const draw = async (ms) => p.evaluate(async (ms) => { window.__draw(ms); await Promise.all([...document.images].filter(im => im.getAttribute("src")).map(im => im.decode().catch(() => {}))); }, ms);
  if (mode === "stills") {
    for (const s of a.split(",")) { await draw(Number(s) * 1000); await p.screenshot({ path: path.join(OUT, `still-${s}.jpg`), quality: 88, type: "jpeg" }); }
  } else {
    const FPS = Number(process.env.FPS || 60), dir = path.join(OUT, "frames");
    // RESUME=1 keeps the frames already on disk (the scene is a pure function of time, so a frame never changes): only the
    // contiguous good prefix is reused, minus its last 3 frames (a kill can cut the newest JPEG in half)
    const resume = !!process.env.RESUME;
    if (!resume) fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const n0 = Math.round(Number(a) * FPS), n1 = Math.round(Number(b) * FPS);
    let good = 0;
    if (resume) { const ok = (k) => { try { return fs.statSync(path.join(dir, `${String(k).padStart(5, "0")}.jpg`)).size > 2000; } catch { return false; } }; while (good < n1 - n0 && ok(good)) good++; console.log("resume: reusing", Math.max(0, good - 3), "of", n1 - n0, "frames"); }
    for (let i = n0; i < n1; i++) {
      if (resume && i - n0 < good - 3) continue;
      await draw(i * 1000 / FPS);
      await p.screenshot({ path: path.join(dir, `${String(i - n0).padStart(5, "0")}.jpg`), quality: 92, type: "jpeg" });
      if ((i - n0) % 300 === 0) console.log("frame", i - n0, "/", n1 - n0);
    }
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(dir, "%05d.jpg"), "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out]);
    console.log("wrote", out, n1 - n0, "frames");
  }
  await br.close();
})();
