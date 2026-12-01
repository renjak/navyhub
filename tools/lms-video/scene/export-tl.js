// Export sound-effect cue times from the built timeline (scene.html) -> sfx.json for vo/mix.py.
// Usage: node export-tl.js OUT.json
const { chromium } = require("/opt/node-tools/node_modules/playwright");
const path = require("path"), fs = require("fs");
(async () => {
  const br = await chromium.launch({ args: ["--allow-file-access-from-files"] }); const p = await br.newPage({ viewport: { width: 1920, height: 1080 } });
  p.on("pageerror", e => console.log("pageerror", e.message));
  await p.goto("file://" + path.resolve(__dirname, "scene.html")); await p.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  const cues = await p.evaluate(() => {
    const TL = window.TL, r = (x) => Math.round(x * 1000) / 1000;
    const scroll = TL.shots.filter((s, i) => i > 0 && s.fx === "scroll").map(s => s.t + (s.dur || 0.7) / 2);
    const whoosh = [...TL.shots.filter((s, i) => i > 0 && (s.fx === "wipe" || s.fx === "blur")).map(s => s.t + (s.dur || 0.7) / 2),
                    ...TL.device.filter(d => d.on).map(d => d.t + (d.dur || 1) / 2), ...TL.chapters.map(c => c.t)];
    const click = [...TL.cursor.filter(c => c.click).map(c => c.t + (c.dur || 0.8)), ...TL.ptaps.map(x => x.t)];
    const chime = [TL.intro ? TL.intro.t0 + 1.3 : null, TL.outro ? TL.outro.t0 + 0.2 : null].filter(x => x !== null);
    const uniq = (a) => [...new Set(a.map(r))].sort((x, y) => x - y).filter((x, i, arr) => i === 0 || x - arr[i - 1] > 0.35);
    const pop = TL.callouts.map(c => c.t0);
    return { whoosh: uniq(whoosh), scroll: uniq(scroll), click: uniq(click), pop: uniq(pop), chime: chime.map(r), end: TL.end, missing: window.__missing || [] };
  });
  fs.writeFileSync(process.argv[2], JSON.stringify(cues, null, 1)); console.log(cues.whoosh.length, "whoosh,", cues.scroll.length, "scroll,", cues.click.length, "click,", cues.pop.length, "pop, end", cues.end, cues.missing.length ? "MISSING: " + cues.missing.join(" | ") : "");
  await br.close();
})();
