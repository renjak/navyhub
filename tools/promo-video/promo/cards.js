// Sharp element screenshots (DSF 2) of individual app cards with DEMO data, for the motion-design cut.
const { chromium } = require('playwright'); const { setup } = require('./demo'); const { nav, settle, SCENES } = require('./scenes');
const shots = [
  ['tank', 'tankpanel', '.dg-card', 'Fuel tank (HSD)'], ['darat', 'phst', '.dg-card', 'PERWIRA JAGA'], ['darat', 'check', '.dg-card', 'Ceklis harian'],
  ['laut', 'laut', '.dg-card', null], ['admin', 'admin', '.adm-card', null], ['crew', 'crew', '.dg-card', null], ['deck', 'deck', '#maint-3d', null],
];
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const kind of ['desk', 'mobile']) {
    const list = kind === 'desk' ? shots : [['fault', 'm-fault', '#maint-3d', null], ['darat', 'm-check', '.dg-card', 'Ceklis harian'], ['dash', 'm-dash', null, null]];
    for (const [scene, name, sel, text] of list) {
      const ctx = await b.newContext(kind === 'desk' ? { viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 } : { viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
      await setup(ctx); const p = await ctx.newPage(); await p.clock.install();
      await p.goto('http://localhost:3100/', { waitUntil: 'domcontentloaded', timeout: 120000 }); await p.waitForSelector('.dg-side', { timeout: 120000 }).catch(() => {});
      try { await SCENES[scene](p); } catch (e) { console.log('scene fail', name, e.message.split('\n')[0]); } await settle(p, 2000);
      try {
        if (!sel) { await p.screenshot({ path: `cards/${name}.png` }); console.log('ok', name); continue; }
        let loc = p.locator(sel); if (text) loc = loc.filter({ hasText: text }); loc = loc.last(); if (!text) loc = p.locator(sel).first();
        await loc.evaluate(e => e.scrollIntoView({ block: 'center' }), null, { timeout: 8000 }); await settle(p, 600); await loc.screenshot({ timeout: 15000, path: `cards/${name}.png` }); console.log('ok', name);
      } catch (e) { console.log('FAIL', name, e.message.split('\n')[0]); await p.screenshot({ path: `cards/${name}-full.png` }).catch(() => {}); }
      await ctx.close();
    }
  }
  await b.close();
})();
