// Scene setup helpers shared by preview and capture.
const nav = async (p, label) => { await p.evaluate(l => { const b = [...document.querySelectorAll('.dg-nav button')].find(x => x.textContent.trim().includes(l)); b && b.click(); }, label); };
const settle = async (p, ms = 2500) => { await p.clock.runFor(ms); await p.waitForTimeout(400); };
const SCENES = {
  dash: async p => { await settle(p, 3000); },
  tele: async p => { await settle(p, 2500); const run = p.getByRole('button', { name: 'Run', exact: true }); if (await run.count()) await run.first().click(); await settle(p, 3000); },
  deck: async p => { await nav(p, 'Maintenance'); await settle(p, 3000); await p.evaluate(() => document.getElementById('maint-3d')?.scrollIntoView({ block: 'start' })); await settle(p, 1500);
    const tab = p.locator('#maint-3d button', { hasText: /Deck|deck/ }); if (await tab.count()) { await tab.first().click(); await settle(p, 2000); } },
  fault: async p => { await nav(p, 'Maintenance'); await settle(p, 3000); await p.evaluate(() => document.getElementById('maint-3d')?.scrollIntoView({ block: 'start' })); await settle(p, 1500); },
  tank: async p => { await nav(p, 'Stock'); await settle(p, 3500); },
  crew: async p => { await nav(p, 'Personnel'); await settle(p, 2500); },
  laut: async p => { await nav(p, 'PHST Logbook'); await settle(p, 2000); await p.locator('.dg-log-mode button', { hasText: 'Jaga Laut' }).click(); await settle(p, 2000); },
  darat: async p => { await nav(p, 'PHST Logbook'); await settle(p, 3000); },
  admin: async p => { await nav(p, 'Administration'); await settle(p, 2500); },
};
module.exports = { nav, settle, SCENES };
