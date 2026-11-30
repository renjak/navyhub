const { chromium } = require('playwright'); const { setup } = require('./demo'); const { SCENES } = require('./scenes');
(async () => {
  const which = (process.env.SC || Object.keys(SCENES).join(',')).split(','), kind = process.env.KIND || 'desk';
  for (const name of which) {
    const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const ctx = await b.newContext(kind === 'desk' ? { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 } : { viewport: { width: 540, height: 960 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await setup(ctx); const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.clock.install(); await p.goto('http://localhost:3100/', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await p.waitForSelector('.dg-side', { timeout: 120000 }).catch(() => {});
    await SCENES[name](p); await p.screenshot({ path: `out/pv-${kind}-${name}.jpg`, type: 'jpeg', quality: 80 });
    console.log(name, kind, errs.slice(0, 2).join(' | ')); await b.close();
  }
})();
