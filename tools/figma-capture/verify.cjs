// Render the combined frozen HTML offline (all network blocked) and screenshot each screen frame.
const { chromium } = require("/opt/node-tools/node_modules/playwright");
const path = require("path");
const OUT = process.argv[2] || path.join(__dirname, "out");
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 } });
  const ext = [];
  await ctx.route(/^https?:/, r => { ext.push(r.request().url()); r.abort(); });
  const p = await ctx.newPage();
  await p.goto("file://" + path.join(OUT, "alnav-dasbor.html"));
  await p.waitForTimeout(1500);
  const ids = ["desktop", "ipad-l", "ipad-p", "phone"];
  const els = await p.$$(".alnav-figma-screen");
  for (let i = 0; i < els.length; i++) await els[i].screenshot({ path: path.join(OUT, `frozen-${ids[i]}.png`) });
  const fontsOk = await p.evaluate(() => [...document.fonts].filter(f => f.status === "loaded").map(f => f.family).filter((v, i, a) => a.indexOf(v) === i));
  console.log("screens", els.length, "external requests", ext.length, ext.slice(0, 3), "fonts loaded", fontsOk);
  await b.close();
})();
