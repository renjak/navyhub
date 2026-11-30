// Capture the real app opening: 3D logo loader -> globe intro -> dashboard arrival (DEMO data), 24 fps fake clock.
const { chromium } = require('playwright'); const fs = require('fs'); const { execFileSync } = require('child_process'); const { setup } = require('./demo');
(async () => {
  const FPS = 24, DT = 1000 / FPS, N = Number(process.env.N || 180), dir = 'frames/intro';
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 }); await setup(ctx);
  await ctx.addInitScript(() => sessionStorage.removeItem('alnav-intro-seen'));
  const p = await ctx.newPage(); await p.clock.install({ time: new Date('2026-11-27T00:30:00Z') }); await p.clock.pauseAt(new Date('2026-11-27T00:30:01Z'));
  await p.goto('http://localhost:3100/', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.waitForSelector('.alnav-loader, .dg-intro, .dg-side', { timeout: 120000 }); await p.waitForTimeout(1500);
  for (let i = 0; i < N; i++) { await p.clock.fastForward(DT); await p.screenshot({ path: `${dir}/${String(i).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 92 }); }
  await b.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', `${dir}/%05d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', 'clips/app-intro.mp4']); console.log('wrote clips/app-intro.mp4', N);
})();
