// Render scene.html deterministically. Usage: node render.js stills 2,6,12,16,21 | node render.js video FROM TO out.mp4
const { chromium } = require('playwright'); const fs = require('fs'); const { execFileSync } = require('child_process'); const path = require('path');
(async () => {
  const [mode, a, b, out] = process.argv.slice(2);
  const br = await chromium.launch(); const p = await br.newPage({ viewport: { width: 1920, height: 1080 } });
  p.on('console', m => m.type() === 'error' && console.log('console', m.text())); p.on('pageerror', e => console.log('pageerror', e.message));
  await p.goto('file://' + path.resolve(process.env.SCENE || 'scene.html')); await p.waitForFunction(() => window.__ready, null, { timeout: 30000 });
  if (mode === 'stills') { for (const s of a.split(',')) { await p.evaluate(async ms => { window.__draw(ms); await Promise.all([...document.images].map(im => im.decode().catch(() => {}))); }, Number(s) * 1000); await p.screenshot({ path: `still-${s}.jpg`, quality: 85, type: 'jpeg' }); } }
  else { const FPS = Number(process.env.FPS || 24), dir = 'frames'; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
    const n0 = Math.round(Number(a) * FPS), n1 = Math.round(Number(b) * FPS);
    for (let i = n0; i < n1; i++) { await p.evaluate(async ms => { window.__draw(ms); await Promise.all([...document.images].filter(im => im.style.visibility !== 'hidden').map(im => im.decode().catch(() => {}))); }, i * 1000 / FPS); await p.screenshot({ path: `${dir}/${String(i - n0).padStart(5, '0')}.jpg`, quality: 93, type: 'jpeg' }); }
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', `${dir}/%05d.jpg`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]); console.log('wrote', out, n1 - n0, 'frames'); }
  await br.close();
})();
