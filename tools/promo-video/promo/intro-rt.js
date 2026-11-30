// Real-time recording of the app opening (loader -> globe -> dashboard) with DEMO data. CSS animations need wall-clock time.
const { chromium } = require('playwright'); const fs = require('fs'); const { setup } = require('./demo');
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  // warm the dev server so the recorded load is not stuck compiling
  { const c = await b.newContext(); await setup(c); const p = await c.newPage(); await p.goto('http://localhost:3100/', { waitUntil: 'networkidle', timeout: 180000 }).catch(() => {}); await p.waitForTimeout(3000); await c.close(); }
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, recordVideo: { dir: 'rec', size: { width: 1920, height: 1080 } } }); await setup(ctx);
  await ctx.addInitScript(() => sessionStorage.removeItem('alnav-intro-seen'));
  const p = await ctx.newPage(); const t0 = Date.now(); await p.goto('http://localhost:3100/', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(15000); const v = p.video(); await ctx.close(); fs.copyFileSync(await v.path(), 'clips/app-intro-rt.webm'); await b.close(); console.log('done', Date.now() - t0);
})();
