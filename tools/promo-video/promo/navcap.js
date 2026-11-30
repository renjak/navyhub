// (1) 3D ship + telemetry while the app's DEMO navigation simulation runs (heading = "DEMO gyro", changes over time)
// (2) full phone screens of the fault report: typed form, then after "Report".
const { chromium } = require('playwright'); const fs = require('fs'); const { setup } = require('./demo'); const { settle, SCENES } = require('./scenes');
const GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
(async () => {
  const b = await chromium.launch({ args: GL });
  if (!process.env.SKIP_NAV) {
    const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 }); await setup(ctx);
    const p = await ctx.newPage(); await p.clock.install(); await p.goto('http://localhost:3100/', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await p.waitForSelector('.dg-side', { timeout: 120000 }); await SCENES.tele(p); await settle(p, 1500);
    const el = p.locator('.dg-3d').first(); await el.evaluate(e => e.scrollIntoView({ block: 'center' }));
    await p.locator('.dg-card', { hasText: 'Telemetry' }).last().screenshot({ path: 'cards/tele-sim.png' });
    const dir = 'frames/navsim'; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const N = Number(process.env.N || 90);
    for (let i = 0; i < N; i++) { await p.clock.fastForward(400); await el.screenshot({ path: `${dir}/${String(i).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 90 }); if (i % 15 === 0) console.log('nav frame', i); }
    await ctx.close();
  }
  const m = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }); await setup(m);
  const q = await m.newPage(); await q.clock.install(); await q.goto('http://localhost:3100/', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await q.waitForSelector('.dg-side, .dg-main', { timeout: 120000 }); await q.addStyleTag({ content: 'nextjs-portal{display:none!important}' }); await settle(q, 2500); await SCENES.fault(q);
  const s = q.locator('#maint-3d select').first(); await s.selectOption('m2').catch(() => {}); await settle(q, 800);
  const ta = q.locator('#maint-3d textarea').first(); await ta.click().catch(() => {}); await q.keyboard.type('Getaran tidak normal pada RPM tinggi').catch(() => {});
  await ta.evaluate(e => e.blur()); await q.evaluate(() => { const r = document.querySelector('#maint-3d'); if (r) window.scrollTo(0, r.getBoundingClientRect().top + window.scrollY - 70); }); await settle(q, 800);
  await q.screenshot({ path: 'cards/phone-fault-1.png' });
  await q.locator('#maint-3d button', { hasText: 'Report ·' }).first().click().catch(e => console.log('no report btn', e.message)); await settle(q, 1500);
  await q.evaluate(() => window.scrollBy(0, 260)); await settle(q, 600); await q.screenshot({ path: 'cards/phone-fault-2.png' });
  await b.close(); console.log('done');
})();
