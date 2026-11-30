// Frame-accurate 24 fps screen captures of the real app with DEMO data (Playwright fake clock).
const { chromium } = require('playwright'); const fs = require('fs'); const { execFileSync } = require('child_process');
const { setup } = require('./demo'); const { nav, settle, SCENES } = require('./scenes');
const FPS = Number(process.env.FPS || 24), DT = 1000 / FPS;
const SEC60 = { dash: 8.5, s3d: 4.5, deck: 4.5, tele: 7.5, fault: 7.5, tank: 6.5, darat: 4, laut: 3, crew: 3, admin: 4 };
const ease = t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
async function canvasBox(p, sel) { const c = p.locator(sel + ' canvas').first(); if (!(await c.count())) return null; return await c.boundingBox(); }
// slow orbit: hold the mouse on the 3D canvas and move it a little each frame
function orbit(sel, px) { let box = null, x = 0; return { start: async p => { box = await canvasBox(p, sel); if (!box) return; x = box.x + box.width * 0.5; await p.mouse.move(x, box.y + box.height * 0.55); await p.mouse.down(); },
  frame: async p => { if (!box) return; x += px; await p.mouse.move(x, box.y + box.height * 0.55); }, end: async p => { if (box) await p.mouse.up(); } }; }
const CLIPS = {
  dash: { scene: 'dash', sec: 9.5, run: async (p, i, n, kind) => { const y = ease(i / n) * (kind === 'desk' ? 260 : 900); await p.evaluate(v => window.scrollTo(0, v), y); } },
  s3d: { scene: 'dash', sec: 5, orbit: ['.dg-3d', 1.6] },
  deck: { scene: 'deck', sec: 5, orbit: ['#maint-3d', 1.6] },
  tele: { scene: 'tele', sec: 8.5 },
  fault: { scene: 'fault', sec: 8.5, run: async (p, i, n) => {
      const txt = 'Getaran tidak normal pada RPM tinggi';
      if (i === 6) { const s = p.locator('#maint-3d select').first(); if (await s.count()) await s.selectOption('m2').catch(() => {}); }
      if (i === 24) await p.locator('#maint-3d textarea').first().click().catch(() => {});
      if (i >= 30 && i < 30 + txt.length * 2 && i % 2 === 0) await p.keyboard.type(txt[(i - 30) / 2]).catch(() => {});
      if (i === 30 + txt.length * 2 + 8) await p.locator('#maint-3d button', { hasText: 'Report ·' }).first().click().catch(() => {});
    } },
  tank: { scene: 'tank', sec: 7.5, orbit: ['.dg-3d-section', 1.2], run: async (p, i) => {
      if (i === 60) await p.locator('input[placeholder*="ounding" i], label:has-text("Sounding") input').first().click().catch(() => {});
      const v = '13250'; if (i >= 66 && i < 66 + v.length * 3 && (i - 66) % 3 === 0) await p.keyboard.type(v[(i - 66) / 3]).catch(() => {});
    } },
  crew: { scene: 'crew', sec: 4, run: async (p, i, n) => { await p.evaluate(v => window.scrollTo(0, v), ease(i / n) * 420); } },
  laut: { scene: 'laut', sec: 4 },
  darat: { scene: 'darat', sec: 7.5, run: async (p, i) => { if (i === 70) await p.locator('.dg-check').nth(4).getByRole('button', { name: 'Terlaksana' }).click().catch(() => {}); if (i > 20 && i < 70) await p.evaluate(k => window.scrollTo(0, k), (i - 20) * 9); } },
  admin: { scene: 'admin', sec: 6, run: async (p, i) => { if (i === 40) await p.locator('.adm-card', { hasText: 'Perwira Operasi' }).getByRole('button', { name: 'Manage access' }).click().catch(() => {}); } },
};
(async () => {
  const kinds = (process.env.KINDS || 'desk,mobile').split(','), only = process.env.CLIPS ? process.env.CLIPS.split(',') : Object.keys(CLIPS);
  for (const kind of kinds) for (const name of only) {
    const c = CLIPS[name], dir = `frames/${kind}-${name}`; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const ctx = await b.newContext(kind === 'desk' ? { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 } : { viewport: { width: 540, height: 960 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await setup(ctx); const p = await ctx.newPage();
    await p.clock.install(); await p.goto('http://localhost:3100/', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await p.waitForSelector('.dg-side', { timeout: 120000 }).catch(() => {});
    await SCENES[c.scene](p); await settle(p, 1500);
    const o = c.orbit ? orbit(c.orbit[0], c.orbit[1] * (kind === 'desk' ? 1 : 0.5)) : null; if (o) await o.start(p);
    const sec = process.env.CUT === '60' ? (SEC60[name] || c.sec) : c.sec; const n = Math.round(sec * FPS), t0 = Date.now();
    for (let i = 0; i < n; i++) {
      if (c.run) { const k = FPS / 24; for (let j = Math.ceil(i / k); j < Math.ceil((i + 1) / k); j++) await c.run(p, j, Math.round((n - 1) / k), kind); } if (o) await o.frame(p);
      // one jump per output frame: timers/rAF fire once, so the 3D renders once per frame
      await p.clock.fastForward(DT);
      await p.screenshot({ path: `${dir}/${String(i).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 92 });
    }
    if (o) await o.end(p); await b.close();
    const out = `clips/${kind}-${name}.mp4`;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', `${dir}/%05d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '17', '-preset', 'medium', out]);
    console.log(kind, name, n, 'frames', Math.round((Date.now() - t0) / 1000) + 's', out);
  }
})();
