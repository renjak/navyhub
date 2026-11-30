const { chromium } = require('playwright'); const fs = require('fs'); const { execFileSync } = require('child_process');
const LOGO = 'file:///home/user/navyhub/src/public/branding/alnav-dms-logo.jpg';
const base = 'file://' + __dirname + '/mg/mg.html';
const TITLES = { dash: ['Pusat kendali dalam satu layar', 'Dashboard ALNAV DMS'], s3d: ['Kapal digital 3D', 'Status setiap sistem, langsung pada kapal'], tele: ['Posisi & arah lintasan', 'GPS · real time'],
  fault: ['Lapor kerusakan di titiknya', 'Langsung masuk antrean pemeliharaan'], tank: ['BBM & air tawar terukur', 'Sounding tercatat dengan riwayat'], log: ['Logbook & jaga tertata', 'Jaga Darat · Jaga Laut · dari HP'], acc: ['Personel & akses per peran', 'Admin mengatur siapa boleh apa'] };
(async () => {
  const b = await chromium.launch(); const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  for (const [ori, vw, vh] of [['h', 1920, 1080], ['v', 1080, 1920]]) {
    const ctx = await b.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
    for (const [scene, sec] of [['open', 4], ['access', 4], ['end', 5]]) {
      if (only && !only.includes(scene)) continue;
      const p = await ctx.newPage();
      await p.goto(`${base}?scene=${scene}&logo=${encodeURIComponent(LOGO)}`); await p.waitForFunction(() => window.__ready, null, { timeout: 30000 });
      const dir = `frames/mg-${ori}-${scene}`; fs.mkdirSync(dir, { recursive: true });
      const n = sec * 24;
      for (let i = 0; i < n; i++) { await p.evaluate(t => window.__draw(t), i * 1000 / 24); await p.screenshot({ path: `${dir}/${String(i).padStart(5, '0')}.png` }); }
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '24', '-i', `${dir}/%05d.png`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', `clips/mg-${ori}-${scene}.mp4`]);
      console.log(ori, scene, n); await p.close();
    }
    if (!only) {
      const p = await ctx.newPage();
      for (const [k, [t, s]] of Object.entries(TITLES)) { await p.goto(`${base}?scene=lt&t=${encodeURIComponent(t)}&s=${encodeURIComponent(s)}`); await p.waitForFunction(() => window.__ready); await p.screenshot({ path: `mg/lt-${ori}-${k}.png`, omitBackground: true }); }
      await p.goto(`${base}?scene=sim`); await p.waitForFunction(() => window.__ready); await p.screenshot({ path: `mg/sim-${ori}.png`, omitBackground: true });
      await p.close(); console.log(ori, 'overlays done');
    }
    await ctx.close();
  }
  await b.close();
})();
