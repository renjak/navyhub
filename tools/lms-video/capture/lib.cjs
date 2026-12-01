// Shared helpers for the LMS tutorial captures (ALNAV DMS offline web demo, fictional data only).
const { chromium } = require("/opt/node-tools/node_modules/playwright");
const path = require("path"), fs = require("fs");
const mask = require("./mask.cjs");

const BASE = process.env.BASE || "http://127.0.0.1:3730";
const GL = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--lang=id-ID"];
const FIXED = new Date("2026-12-01T09:20:00+07:00");
const WEATHER = fs.readFileSync(path.join(__dirname, "weather.json"), "utf8");
const KOMANDAN = "Rudi Sulistiyanto";
const EXTRA_CSS = "nextjs-portal{display:none!important}";

// Indonesian browser locale (date inputs render dd/mm/yyyy like on the crew's devices); --lang alone is not enough headless.
const launch = () => chromium.launch({ args: GL, env: { ...process.env, LANG: "id_ID.UTF-8", LANGUAGE: "id" } });

/** Desktop (or custom) context with the LMS masks, fixed weather and blocked service workers. */
async function newCtx(browser, opts = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, reducedMotion: "reduce",
    timezoneId: "Asia/Jakarta", locale: "id-ID", serviceWorkers: "block", ...opts,
  });
  await ctx.addInitScript(mask);
  await ctx.addInitScript((css) => {
    const add = () => { if (document.head && !document.getElementById("lms-extra")) { const s = document.createElement("style"); s.id = "lms-extra"; s.textContent = css; document.head.appendChild(s); } };
    new MutationObserver(add).observe(document, { subtree: true, childList: true }); document.addEventListener("DOMContentLoaded", add);
  }, EXTRA_CSS);
  await ctx.route(/\/api\/weather/, r => r.fulfill({ status: 200, contentType: "application/json", body: WEATHER }));
  return ctx;
}

/** Waits for fonts, images and a few animation frames. */
async function settle(page, ms = 600) {
  await page.waitForTimeout(ms);
  await page.evaluate(async () => {
    try { await document.fonts.ready; } catch {}
    const imgs = [...document.images].filter(i => !i.complete);
    await Promise.race([Promise.all(imgs.map(i => new Promise(r => { i.onload = i.onerror = r; }))), new Promise(r => setTimeout(r, 4000))]);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  await page.waitForTimeout(150);
}

/** Viewport-relative CSS-px box [x,y,w,h] of a locator (first match), or null. */
async function box(loc) {
  try {
    const l = loc.first(); if (!(await l.count())) return null;
    const b = await l.boundingBox(); if (!b) return null;
    return [b.x, b.y, b.width, b.height].map(v => Math.round(v * 10) / 10);
  } catch { return null; }
}

/** Scroll so that the element's top sits at `top` CSS px from the viewport top. Returns window.scrollY. */
async function scrollTo(page, loc, top = 24) {
  await loc.first().evaluate((e, top) => { const y = e.getBoundingClientRect().top + window.scrollY - top; window.scrollTo(0, Math.max(0, y)); }, top);
  await page.waitForTimeout(250);
  return page.evaluate(() => Math.round(window.scrollY));
}

/** Privacy/cleanliness checks before every screenshot. Throws on a violation. */
async function verify(page, id) {
  const r = await page.evaluate((K) => {
    const out = [];
    const visible = (el) => { if (!el) return false; const s = getComputedStyle(el); if (s.display === "none" || s.visibility === "hidden") return false; const rc = el.getBoundingClientRect(); return rc.width > 0 && rc.height > 0 && el.closest(".lms-hide") === null; };
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const t = n.nodeValue || "", el = n.parentElement;
      if (!el || !visible(el) || el.closest("script,style,noscript")) continue;
      if (t.includes(K) && !el.closest(".lms-blur")) out.push("unblurred komandan: " + t.slice(0, 80));
      if (/KABUZEN/.test(t)) out.push("KABUZEN: " + t.slice(0, 80));
      if (/Administration/.test(t)) out.push("Administration: " + t.slice(0, 80));
      if (/\bdemo\b/i.test(t) && /Demo offline|Data demo|DEMO/.test(t)) out.push("demo text: " + t.slice(0, 80));
      if (/-demo\.|tersimpan sementara di browser|Unggahan pengunjung/.test(t)) out.push("demo-only text: " + t.slice(0, 80));
      if (/^\s*Contoh\b/.test(t)) out.push("Contoh text: " + t.slice(0, 60));
    }
    // input values too
    document.querySelectorAll("input,textarea,select").forEach(i => { const v = i.value || ""; if (visible(i) && (v.includes(K) || /KABUZEN/.test(v))) out.push("field value: " + v.slice(0, 60)); });
    if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1) out.push("horizontal overflow " + document.documentElement.scrollWidth);
    return out;
  }, KOMANDAN);
  if (r.length) throw new Error(`[${id}] verify failed:\n  ` + r.join("\n  "));
}

/** Open the offline demo and wait for the dashboard. */
async function openDemo(page, { fixed = true } = {}) {
  if (fixed) await page.clock.setFixedTime(FIXED);
  await page.goto(BASE + "/?demo=local", { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForSelector("text=Status Kesiapan Kapal", { timeout: 60000 });
  await settle(page, 3000);
}

/** Click a side-menu item by its visible name. */
async function nav(page, name) {
  await page.locator(".dg-side").getByRole("button", { name: new RegExp("^\\s*" + name) }).first().click();
  await settle(page, 2500);
}

module.exports = { launch, newCtx, settle, box, scrollTo, verify, openDemo, nav, BASE, FIXED, KOMANDAN };
