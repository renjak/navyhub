// Probe: screenshot each module of the local offline demo with the LMS masks, to plan the shots.
const { chromium } = require("/opt/node-tools/node_modules/playwright");
const path = require("path"), fs = require("fs");
const mask = require("./mask.cjs");
const BASE = process.env.BASE || "http://127.0.0.1:3730";
const OUT = process.argv[2]; fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block", timezoneId: "Asia/Jakarta", reducedMotion: "reduce" });
  await ctx.addInitScript(mask);
  await ctx.route(/\/api\/weather/, r => r.fulfill({ status: 200, contentType: "application/json", body: fs.readFileSync(path.join(__dirname, "weather.json"), "utf8") }));
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", e => errs.push(e.message));
  await p.goto(BASE + "/?demo=local", { waitUntil: "domcontentloaded" });
  await p.waitForSelector("text=Status Kesiapan Kapal", { timeout: 40000 }); await p.waitForTimeout(6000);
  await p.screenshot({ path: path.join(OUT, "01-dashboard.png"), fullPage: true });
  const go = async (name, file, extra) => {
    await p.getByRole("button", { name: new RegExp("^" + name) }).first().click(); await p.waitForTimeout(3500);
    if (extra) await extra(); await p.screenshot({ path: path.join(OUT, file), fullPage: true });
  };
  await go("Logbook", "02-logbook.png");
  await go("Kondisi Teknis", "03-kondisi.png");
  await go("Stock", "04-stock.png");
  await go("Personnel", "05-personnel.png");
  await go("Archive", "06-archive.png");
  console.log("errors:", errs.join(" | ") || "none");
  await b.close();
})();
