// Capture the ALNAV DMS web-demo dashboard at several viewports and freeze each render into a self-contained
// HTML "screen" (computed styles inlined, fonts embedded, images/canvas as data URIs) for Figma's html_to_figma.
// Usage: node capture.cjs [outDir]   (app must run on $BASE, default http://127.0.0.1:3730). See README.md.
const { chromium } = require("/opt/node-tools/node_modules/playwright");
const fs = require("fs"), path = require("path");
const OUT = process.argv[2] || path.join(__dirname, "out");
fs.mkdirSync(OUT, { recursive: true });
const FONT_CSS = require("./fonts.cjs").build();
// Optional: a /api/weather response saved from production (real BMKG data) so the Cuaca card is filled offline.
const WEATHER_FILE = process.env.WEATHER_JSON || path.join(__dirname, "weather.json");
const WEATHER = fs.existsSync(WEATHER_FILE) ? fs.readFileSync(WEATHER_FILE, "utf8") : null;
const BASE = process.env.BASE || "http://127.0.0.1:3730";
const SCREENS = [
  { id: "desktop", name: "Dasbor — Desktop 1440", w: 1440, h: 900 },
  { id: "ipad-l", name: "Dasbor — iPad mendatar 1180", w: 1180, h: 820 },
  { id: "ipad-p", name: "Dasbor — iPad tegak 820", w: 820, h: 1180 },
  { id: "phone", name: "Dasbor — HP 390", w: 390, h: 844 },
];

// Runs in the page: returns the frozen HTML string of <body> as one screen root.
function freezePage({ name, canvasData }) {
  const INHERITED = new Set(["color", "font-family", "font-size", "font-style", "font-weight", "font-stretch", "font-variant",
    "font-variant-caps", "font-variant-ligatures", "font-variant-numeric", "font-variant-east-asian", "font-variant-alternates",
    "font-variant-position", "font-feature-settings", "font-variation-settings", "font-kerning", "font-optical-sizing",
    "font-size-adjust", "font-synthesis-weight", "font-synthesis-style", "font-synthesis-small-caps", "font-palette",
    "line-height", "letter-spacing", "word-spacing", "text-align", "text-align-last", "text-indent", "text-transform",
    "white-space-collapse", "text-wrap-mode", "text-wrap-style", "white-space", "visibility", "direction", "list-style-type",
    "list-style-position", "list-style-image", "border-collapse", "border-spacing", "caption-side", "empty-cells", "quotes",
    "text-shadow", "-webkit-text-fill-color", "-webkit-text-stroke-color", "-webkit-text-stroke-width", "text-rendering",
    "writing-mode", "tab-size", "hyphens", "word-break", "overflow-wrap", "line-break", "text-underline-position",
    "text-underline-offset", "text-decoration-skip-ink", "text-emphasis-color", "text-emphasis-style", "text-emphasis-position",
    "text-orientation", "text-combine-upright", "-webkit-font-smoothing", "fill", "fill-opacity", "fill-rule", "stroke",
    "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray",
    "stroke-dashoffset", "paint-order", "color-interpolation", "color-rendering", "shape-rendering", "image-rendering",
    "marker-start", "marker-mid", "marker-end", "clip-rule", "dominant-baseline", "text-anchor", "color-scheme",
    "accent-color", "orphans", "widows", "-webkit-line-clamp-inherit", "font-language-override", "math-depth", "math-style",
    "ruby-position", "text-size-adjust", "-webkit-text-security", "-webkit-rtl-ordering", "-webkit-locale", "-webkit-hyphenate-character"]);
  const DROP = /^(--|animation|transition|will-change|view-transition|container|content-visibility|contain-intrinsic|cursor$|pointer-events|user-select|-webkit-user|touch-action|scroll-|overscroll|caret|interpolate-size|anchor|position-anchor|position-try|position-visibility|timeline|scroll-timeline|view-timeline|speak|app-region|-webkit-tap|inline-size|block-size|min-inline-size|max-inline-size|min-block-size|max-block-size|margin-block|margin-inline|padding-block|padding-inline|inset-block|inset-inline|border-block|border-inline|border-start|border-end|overflow-anchor|outline-offset|field-sizing|reading-|dynamic-range|-webkit-user-drag|-webkit-user-modify|-webkit-rtl|-webkit-locale|-webkit-print|print-color|zoom$|ime-mode|resize$)/;
  const iframe = document.createElement("iframe");
  iframe.style.cssText = "position:absolute;left:-9999px;top:0;width:800px;height:600px;border:0";
  document.documentElement.appendChild(iframe);
  const idoc = iframe.contentDocument;
  idoc.open(); idoc.write("<!doctype html><html><head></head><body></body></html>"); idoc.close();
  const defaults = new Map();
  const SVGNS = "http://www.w3.org/2000/svg";
  function defaultFor(el, pseudo) {
    const ns = el.namespaceURI === SVGNS ? "svg" : "html";
    const key = ns + ":" + (pseudo ? "span" : el.localName);
    if (defaults.has(key)) return defaults.get(key);
    let d;
    if (ns === "svg") {
      const s = idoc.createElementNS(SVGNS, "svg"); idoc.body.appendChild(s);
      d = el.localName === "svg" ? s : s.appendChild(idoc.createElementNS(SVGNS, el.localName));
    } else { d = idoc.body.appendChild(idoc.createElement(pseudo ? "span" : el.localName)); }
    const cs = iframe.contentWindow.getComputedStyle(d), obj = {};
    for (let i = 0; i < cs.length; i++) obj[cs[i]] = cs.getPropertyValue(cs[i]);
    defaults.set(key, obj);
    return obj;
  }
  let _bodyDef = null;
  function bodyDef() {
    if (_bodyDef) return _bodyDef;
    const cs = iframe.contentWindow.getComputedStyle(idoc.body), obj = {};
    for (let i = 0; i < cs.length; i++) obj[cs[i]] = cs.getPropertyValue(cs[i]);
    return (_bodyDef = obj);
  }
  const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const escAttr = s => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  function styleOf(cs, parentCS, def, isRoot) {
    const parts = [];
    for (let i = 0; i < cs.length; i++) {
      const p = cs[i];
      if (DROP.test(p)) continue;
      let v = cs.getPropertyValue(p);
      if (INHERITED.has(p)) {
        // Skip only when inherited unchanged AND the browser's default stylesheet does not set it for this tag
        // (button/input/h1/strong/a/small… set font/color themselves, so inheritance would not reproduce it).
        const uaSets = def[p] !== bodyDef()[p];
        if (!isRoot && !uaSets && parentCS && parentCS.getPropertyValue(p) === v) continue;
      } else if (def[p] === v) continue;
      if (p === "background-attachment") v = v.replace(/fixed/g, "scroll");
      if (p === "position" && v === "fixed") v = "absolute";
      parts.push(p + ":" + v);
    }
    return parts.join(";");
  }
  const imgCache = new Map();
  let canvasIdx = 0;
  const SKIP = new Set(["script", "style", "link", "noscript", "template", "iframe", "meta", "title", "head", "base"]);
  function pseudo(el, which, parentCS) {
    const ps = getComputedStyle(el, which);
    const content = ps.getPropertyValue("content");
    if (!content || content === "none" || content === "normal" || ps.display === "none") return "";
    let text = "";
    const m = content.match(/^"(.*)"$/s);
    if (m) text = m[1].replace(/\\"/g, '"').replace(/\\([0-9a-fA-F]{1,6}) ?/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
    else if (/^(url|counter|attr|open-quote|close-quote)/.test(content)) return "";
    const st = styleOf(ps, parentCS, defaultFor(el, true), false);
    return `<span data-pseudo="${which.slice(2)}" style="${escAttr(st)}">${esc(text)}</span>`;
  }
  function freezeSvg(el, parentCS) {
    const clone = el.cloneNode(true);
    const src = [el, ...el.querySelectorAll("*")], dst = [clone, ...clone.querySelectorAll("*")];
    src.forEach((s, i) => {
      const cs = getComputedStyle(s);
      const pCS = i === 0 ? parentCS : getComputedStyle(s.parentElement);
      const st = styleOf(cs, pCS, defaultFor(s, false), false);
      if (st) dst[i].setAttribute("style", st); else dst[i].removeAttribute("style");
      dst[i].removeAttribute("class");
    });
    return clone.outerHTML;
  }
  async function dataUrl(src) {
    if (!src) return "";
    if (src.startsWith("data:")) return src;
    if (imgCache.has(src)) return imgCache.get(src);
    const blob = await (await fetch(src)).blob();
    const url = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
    imgCache.set(src, url);
    return url;
  }
  async function freezeEl(el, parentCS, isRoot) {
    const tag = el.localName;
    if (SKIP.has(tag) || el === iframe) return "";
    const cs = getComputedStyle(el);
    if (cs.display === "none") return "";
    if (el.namespaceURI === SVGNS) return freezeSvg(el, parentCS);
    let st = styleOf(cs, parentCS, defaultFor(el, false), isRoot);
    // Text that renders on ONE line in the browser must stay on one line in Figma (its text metrics differ by a pixel
    // or two, which otherwise wraps labels such as "063°" or "Lihat arsip" inside their fixed-width boxes).
    if (!isRoot && cs.textWrapMode !== "nowrap" && [...el.childNodes].some(n => n.nodeType === 3 && n.data.trim())) {
      const rg = document.createRange(); rg.selectNodeContents(el);
      const rs = [...rg.getClientRects()].filter(r => r.width > 0 && r.height > 0);
      if (rs.length && Math.max(...rs.map(r => r.top)) < Math.min(...rs.map(r => r.bottom)) - 1) st += ";white-space:nowrap";
    }
    const attrs = [];
    const keep = ["aria-label", "title", "type", "placeholder", "colspan", "rowspan", "lang", "dir", "role"];
    for (const a of keep) if (el.hasAttribute(a)) attrs.push(`${a}="${escAttr(el.getAttribute(a))}"`);
    if (el.className && typeof el.className === "string") attrs.push(`data-class="${escAttr(el.className.trim().split(/\s+/).slice(0, 4).join(" "))}"`);
    if (tag === "canvas") {
      const d = canvasData[canvasIdx++];
      return `<img alt="Model 3D KRI ALAMANG-644" src="${d}" style="${escAttr(st)}">`;
    }
    if (tag === "img") {
      const d = await dataUrl(el.currentSrc || el.src);
      return `<img alt="${escAttr(el.alt || "")}" src="${d}" ${attrs.join(" ")} style="${escAttr(st)}">`;
    }
    if (tag === "input") {
      const v = el.type === "checkbox" || el.type === "radio" ? (el.checked ? " checked" : "") : ` value="${escAttr(el.value)}"`;
      return `<input ${attrs.join(" ")}${v} style="${escAttr(st)}">`;
    }
    let inner = pseudo(el, "::before", cs);
    if (tag === "textarea") inner += esc(el.value);
    else if (tag === "select") inner += [...el.options].map(o => `<option${o.selected ? " selected" : ""}>${esc(o.text)}</option>`).join("");
    else for (const n of el.childNodes) {
      if (n.nodeType === 3) inner += esc(n.data);
      else if (n.nodeType === 1) inner += await freezeEl(n, cs, false);
    }
    inner += pseudo(el, "::after", cs);
    let outTag = isRoot ? "div" : (["html", "body", "main", "header", "footer", "nav", "aside", "section", "article"].includes(tag) ? "div" : tag);
    if (isRoot) {
      const H = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
      const W = document.documentElement.clientWidth;
      const htmlBg = getComputedStyle(document.documentElement).backgroundColor;
      st += `;width:${W}px;height:${H}px;min-height:0;position:relative;overflow:hidden;flex:none;margin:0`;
      if (!/background-color/.test(st)) st += `;background-color:${htmlBg}`;
      return `<div class="alnav-figma-screen" data-name="${escAttr(name)}" id="${escAttr(name)}" style="${escAttr(st)}">${inner}</div>`;
    }
    return `<${outTag} ${attrs.join(" ")} style="${escAttr(st)}">${inner}</${outTag}>`;
  }
  return freezeEl(document.body, null, true).then(html => { iframe.remove(); return html; });
}

(async () => {
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const frozen = [];
  for (const s of SCREENS) {
    const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, serviceWorkers: "block", reducedMotion: "reduce", timezoneId: "Asia/Jakarta" });
    await ctx.addInitScript(() => { try { sessionStorage.setItem("alnav-intro-seen", "1"); } catch {} });
    await ctx.route(/fonts\.googleapis\.com/, r => r.fulfill({ status: 200, contentType: "text/css", body: FONT_CSS }));
    if (WEATHER) await ctx.route(/\/api\/weather/, r => r.fulfill({ status: 200, contentType: "application/json", body: WEATHER }));
    const p = await ctx.newPage();
    const errs = []; p.on("pageerror", e => errs.push(e.message));
    await p.goto(BASE + "/?demo=local", { waitUntil: "domcontentloaded" });
    await p.waitForSelector("text=Status Kesiapan Kapal", { timeout: 30000 });
    await p.waitForTimeout(9000);
    // Pause the simulation clock effects: stop timers from changing values between screenshot and freeze.
    await p.evaluate(() => { window.scrollTo(0, 0); });
    await p.screenshot({ path: path.join(OUT, `live-${s.id}.png`), fullPage: true });
    // Canvas renders (WebGL): element screenshots, then back to top.
    const canvasData = [];
    for (const c of await p.$$("canvas")) {
      const vis = await c.evaluate(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).display !== "none"; });
      if (!vis) { canvasData.push(""); continue; }
      const buf = await c.screenshot({ type: "png" });
      canvasData.push("data:image/png;base64," + buf.toString("base64"));
    }
    await p.evaluate(() => window.scrollTo(0, 0));
    await p.waitForTimeout(300);
    const html = await p.evaluate(freezePage, { name: s.name, canvasData });
    fs.writeFileSync(path.join(OUT, `screen-${s.id}.html`), html);
    console.log(s.id, "frozen", (html.length / 1024).toFixed(0) + " KB", "canvases", canvasData.length, "errors", errs.slice(0, 3));
    frozen.push(html);
    await ctx.close();
  }
  const doc = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>ALNAV DMS — Dasbor 2.1.7</title><style>${FONT_CSS}
*{box-sizing:border-box}html,body{margin:0;padding:0}body{background:#0b0d12;padding:40px;display:flex;flex-direction:column;align-items:flex-start;gap:120px}</style></head><body>${frozen.join("\n")}</body></html>`;
  fs.writeFileSync(path.join(OUT, "alnav-dasbor.html"), doc);
  console.log("combined", (doc.length / 1048576).toFixed(2) + " MB");
  await browser.close();
})();
