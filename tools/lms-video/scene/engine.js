/* ALNAV DMS LMS video — drawing engine. Everything is a pure function of time t (seconds): window.__draw(ms).
   timeline.js fills the tracks (TL) with absolute-time keys; this file only interpolates and paints. */
"use strict";
const $ = (id) => document.getElementById(id);
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const prog = (t, a, d) => (d <= 0 ? (t >= a ? 1 : 0) : clamp((t - a) / d));
const E = {
  io: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  out: (t) => 1 - Math.pow(1 - t, 3),
  outExpo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  back: (t) => { const c1 = 1.25, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
  sine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
};
const SCREEN = { w: 1440, h: 900 };
const DEV = { left: 960 - 744, top: 540 - 484, sx: 24, sy: 44 }; // device box on the canvas (before the float transform)

/* ---------- tracks (filled by timeline.js) ---------- */
const TL = {
  end: 150,
  device: [],    // {t, on, dur, from:'below'|'zoom'|'left'}          device visibility
  shots: [],     // {t, shot, fx:'fade'|'blur'|'wipe'|'cut', dur}
  cam: [],       // {t, box:[x,y,w,h]|null, dur, max}                 camera framing on the shot
  spot: [],      // {t, box|null, dur}
  cursor: [],    // {t, at:[x,y]|null, dur, click}
  ship: [],      // {t0, t1, box:[x,y,w,h]}                            3D frame sequence over the hero card
  callouts: [],  // {t0, t1, title, text, step, box, side}
  chapters: [],  // {t, n, title}
  phone: [],     // {t, on, dur, x, y, rot}
  pshots: [],    // {t, shot, dur}
  ptaps: [],     // {t, at:[x,y]}
  side: [],      // {t0, t1, x, y, rows:[{t, icon, title, text, chips}]}
  intro: null,   // {t0, t1}
  home: null,    // {t0, t1, x, y}
  outro: null,   // {t0}
  sheen: [],     // {t, dur}
};
window.TL = TL;

/* ---------- helpers ---------- */
function lastKey(arr, t) { let k = null, i = -1; for (let j = 0; j < arr.length; j++) if (arr[j].t <= t) { k = arr[j]; i = j; } return [k, i]; }
function boxCam(box, max = 2.0) {
  if (!box) return { z: 1, cx: SCREEN.w / 2, cy: SCREEN.h / 2 };
  const [x, y, w, h] = box, pad = 70;
  let z = Math.min(SCREEN.w / (w + 2 * pad), SCREEN.h / (h + 2 * pad));
  z = clamp(z, 1, max);
  let cx = x + w / 2, cy = y + h / 2;
  const hw = SCREEN.w / 2 / z, hh = SCREEN.h / 2 / z;
  cx = clamp(cx, hw, SCREEN.w - hw); cy = clamp(cy, hh, SCREEN.h - hh);
  return { z, cx, cy };
}
function camAt(t) {
  // interpolate between successive camera keys; each key eases from the previous key's resolved framing
  let prev = boxCam(null), cur = prev;
  for (const k of TL.cam) {
    if (k.t > t) break;
    const target = boxCam(k.box, k.max || 2.0), p = E.io(prog(t, k.t, k.dur || 1.1));
    const from = cur;
    cur = { z: Math.exp(lerp(Math.log(from.z), Math.log(target.z), p)), cx: lerp(from.cx, target.cx, p), cy: lerp(from.cy, target.cy, p) };
    if (p < 1) break;
    prev = cur;
  }
  // gentle continuous push-in so no frame is static
  const drift = 1 + 0.012 * Math.sin(t * 0.35) + 0.006 * Math.sin(t * 0.9 + 1);
  return { z: cur.z * drift, cx: cur.cx + 6 * Math.sin(t * 0.5), cy: cur.cy + 4 * Math.cos(t * 0.43) };
}
function camTransform(c) { return `translate(${SCREEN.w / 2 - c.cx * c.z}px,${SCREEN.h / 2 - c.cy * c.z}px) scale(${c.z})`; }
function toScreen(c, x, y) { return [SCREEN.w / 2 + (x - c.cx) * c.z, SCREEN.h / 2 + (y - c.cy) * c.z]; }
const SRC = (shot) => (window.DATA.shots[shot] ? "shots/" + window.DATA.shots[shot].file : "");

/* ---------- static builders ---------- */
function buildMark(el, layers = 18) {
  const navy = "49,363 274,129 372,130 146,363", red = "191,357 398,130 348,357";
  let html = "";
  for (let i = 0; i < layers; i++) {
    const z = (i - (layers - 1) / 2) * 1.6, front = i === layers - 1 || i === 0;
    html += `<div class="ly" style="transform:translateZ(${z}px)"><svg viewBox="40 120 370 252"><polygon points="${navy}" fill="${front ? "#16335f" : "#0a1a33"}"/><polygon points="${red}" fill="${front ? "#e3302b" : "#8f2019"}"/></svg></div>`;
  }
  el.innerHTML = html;
}
let grainFrames = [];
function buildGrain() {
  // zero-mean grain: every pixel is black or white with a small random alpha
  let s = 12345; const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let f = 0; f < 6; f++) {
    const cv = document.createElement("canvas"); cv.width = 960; cv.height = 540;
    const ctx = cv.getContext("2d"), img = ctx.createImageData(cv.width, cv.height);
    for (let i = 0; i < img.data.length; i += 4) { const v = rnd() < 0.5 ? 0 : 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = rnd() * (v ? 13 : 20); }
    ctx.putImageData(img, 0, 0); $("grain").appendChild(cv); grainFrames.push(cv);
  }
}
function buildBar() {
  const names = ["Masuk", "Dasbor", "Logbook", "Kondisi Teknis", "Stock", "Personnel", "Archive", "Pengumuman"];
  $("bar").innerHTML = names.map((n, i) => `<div class="c" id="bar${i}"><div class="f"></div><span>${i + 1} · ${n}</span></div>`).join("");
}
let particles = [];
let RING = null;                      // set by paintIntro / paintOutro for the frame being drawn
function buildParticles() {
  let s = 99; const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const box = $("particles");
  for (let i = 0; i < 90; i++) {
    const d = document.createElement("div"); d.className = "particle"; box.appendChild(d);
    const a = rnd() * Math.PI * 2, r = 600 + rnd() * 700;
    particles.push({ el: d, x0: 960 + Math.cos(a) * r, y0: 520 + Math.sin(a) * r * 0.6, x1: 860 + rnd() * 200, y1: 450 + rnd() * 140, d: rnd() * 0.5 });
  }
}
function buildHome() {
  const g = $("homeGrid"); const tints = ["#3e6db8", "#7a5ac8", "#2f9e8f", "#d08a2f", "#c2464b", "#4f8fd6", "#5a6b86", "#8a9bb8", "#3aa76d", "#b85a9a", "#6d7f9f", "#2f6f9e", "#9e7b2f", "#4a5873", "#56709b"];
  let html = "";
  for (let i = 0; i < 16; i++) {
    if (i === 9) html += `<div><div class="app alnav" id="homeIcon" style="background-image:url(app-icon.png)"></div><div class="lbl">ALNAV DMS</div></div>`;
    else html += `<div><div class="app" style="background:${tints[i % tints.length]}"></div><div class="lbl">&nbsp;</div></div>`;
  }
  g.innerHTML = html;
}

/* ---------- per-frame painters ---------- */
function paintBg(t) {
  $("g1").style.transform = `translate(${-400 + 160 * Math.sin(t * 0.11)}px,${-350 + 90 * Math.cos(t * 0.09)}px)`;
  $("g2").style.transform = `translate(${900 + 140 * Math.cos(t * 0.08)}px,${-320 + 80 * Math.sin(t * 0.12)}px)`;
  $("g3").style.transform = `translate(${1050 + 120 * Math.sin(t * 0.07 + 1)}px,${360 + 90 * Math.cos(t * 0.1)}px)`;
  const gi = Math.floor(t * 24) % grainFrames.length;
  for (let i = 0; i < grainFrames.length; i++) grainFrames[i].style.display = i === gi ? "block" : "none";
}
function deviceState(t) {
  const [k, i] = lastKey(TL.device, t);
  if (!k) return { o: 0, s: 0.9, y: 80, blur: 10 };
  const prevOn = i > 0 ? TL.device[i - 1].on : false, p = E.io(prog(t, k.t, k.dur || 1));
  const on = lerp(prevOn ? 1 : 0, k.on ? 1 : 0, p);
  const from = k.from || "below";
  const off = from === "zoom" ? { s: 0.6, y: 0 } : from === "left" ? { s: 0.9, y: 0, x: -400 } : { s: 0.88, y: 90 };
  // optional resting size/offset (k.s, k.dx): the device glides between them while it stays on (e.g. recap layout)
  const pv = i > 0 ? TL.device[i - 1] : null;
  const ps = pv && pv.on ? (pv.s || 1) : (k.s || 1), pdx = pv && pv.on ? (pv.dx || 0) : (k.dx || 0);
  const ss = lerp(ps, k.on ? (k.s || 1) : ps, p), dx = lerp(pdx, k.on ? (k.dx || 0) : pdx, p);
  return { o: on, s: lerp(off.s, 1, on) * ss, y: lerp(off.y, 0, on), x: lerp(off.x || 0, 0, on) + dx, blur: (1 - on) * 14 };
}
function paintDevice(t) {
  const d = deviceState(t), dev = $("device"), sh = $("devShadow");
  dev.style.opacity = d.o.toFixed(3);
  dev.style.display = d.o < 0.002 ? "none" : "block";
  sh.style.display = d.o < 0.002 ? "none" : "block";
  if (d.o < 0.002) return null;
  sh.style.opacity = (d.o * d.o).toFixed(3);
  sh.style.transform = `translate(${d.x}px,${d.y + 46 + 6 * Math.sin(t * 0.33)}px) scale(${(0.955 * d.s).toFixed(4)})`;
  const ry = 3.2 * Math.sin(t * 0.21), rx = 1.6 * Math.sin(t * 0.17 + 0.7), fy = 6 * Math.sin(t * 0.33);
  const S = 0.955 * d.s;
  dev.style.transform = `translate(${d.x}px,${d.y + fy}px) scale(${S}) rotateY(${ry}deg) rotateX(${rx}deg)`;
  dev.style.filter = d.blur > 0.05 ? `blur(${d.blur.toFixed(2)}px)` : "none";
  // shots
  const [k, i] = lastKey(TL.shots, t);
  const A = $("shotA"), B = $("shotB"), SS = $("shotS");
  SS.style.opacity = 0;
  if (!k) { A.style.opacity = 0; B.style.opacity = 0; return S; }
  const prev = i > 0 ? TL.shots[i - 1] : null, p = prog(t, k.t, k.dur || 0.7), e = E.io(p);
  setSrc(B, SRC(k.shot)); setSrc(A, prev ? SRC(prev.shot) : "");
  A.style.clipPath = "none"; B.style.clipPath = "none";
  if (!prev || p >= 1 || k.fx === "cut") { A.style.opacity = 0; B.style.opacity = 1; B.style.filter = "none"; B.style.transform = "none"; }
  else if (k.fx === "wipe") {
    A.style.opacity = 1; A.style.filter = "none"; A.style.transform = "none";
    B.style.opacity = 1; B.style.filter = "none"; B.style.transform = "none";
    const S2 = 320, X = lerp(-S2, SCREEN.w + 40, e);
    B.style.clipPath = `polygon(0 0, ${X + S2}px 0, ${X}px 100%, 0 100%)`;
  } else if (k.fx === "scroll") {
    // Both shots are the same page at different scroll positions: the content column slides by the real scroll
    // distance while the sticky sidebar (x < 272) stays where it is. Longer distances read as a fast scroll.
    const sa = window.DATA.shots[prev.shot], sb = window.DATA.shots[k.shot];
    let dy = k.dy !== undefined ? k.dy : ((sb && sb.scrollY) || 0) - ((sa && sa.scrollY) || 0);
    dy = clamp(dy, -(SCREEN.h - 24), SCREEN.h - 24);
    const clip = "inset(0px 0px 0px 272px)", bl = Math.sin(Math.PI * p) * Math.min(3, Math.abs(dy) / 200);
    const f = bl > 0.05 ? `blur(${bl.toFixed(2)}px)` : "none";
    setSrc(SS, SRC(k.shot)); SS.style.opacity = 1;
    A.style.opacity = 1; A.style.clipPath = clip; A.style.filter = f; A.style.transform = `translateY(${(-dy * e).toFixed(2)}px)`;
    B.style.opacity = 1; B.style.clipPath = clip; B.style.filter = f; B.style.transform = `translateY(${(dy * (1 - e)).toFixed(2)}px)`;
  } else if (k.fx === "fade") {
    A.style.opacity = 1; A.style.filter = "none"; A.style.transform = "none";
    B.style.opacity = e.toFixed(3); B.style.filter = "none"; B.style.transform = "none";
  } else { // blur
    A.style.opacity = (1 - e).toFixed(3); A.style.filter = `blur(${(e * 10).toFixed(2)}px)`; A.style.transform = `scale(${1 + 0.03 * e})`;
    B.style.opacity = e.toFixed(3); B.style.filter = `blur(${((1 - e) * 10).toFixed(2)}px)`; B.style.transform = `scale(${1.03 - 0.03 * e})`;
  }
  return S;
}
function setSrc(img, src) { if (img.getAttribute("src") !== src) { if (src) img.setAttribute("src", src); else img.removeAttribute("src"); } }

function paintCamera(t) {
  const c = camAt(t);
  $("cam").style.transform = camTransform(c);
  // ship frame sequence
  const ship = $("ship"), sk = TL.ship.find((s) => t >= s.t0 && t < s.t1);
  if (sk && window.DATA.shipFrames) {
    const n = window.DATA.shipFrames, f = Math.floor((t - sk.t0) * 30) % n;
    setSrc(ship, `shots/ship/${String(f).padStart(5, "0")}.jpg`);
    const [x, y, w, h] = sk.box; Object.assign(ship.style, { left: x + "px", top: y + "px", width: w + "px", height: h + "px", display: "block" });
    ship.style.opacity = Math.min(prog(t, sk.t0, 0.4), 1 - prog(t, sk.t1 - 0.4, 0.4)).toFixed(3);
  } else ship.style.display = "none";
  // spotlight
  const spot = $("spot"); const [sk2, si] = lastKey(TL.spot, t);
  let box = null, op = 0;
  if (sk2) {
    const p = E.io(prog(t, sk2.t, sk2.dur || 0.6)), prevBox = si > 0 ? TL.spot[si - 1].box : null;
    if (sk2.box && prevBox) { box = sk2.box.map((v, j) => lerp(prevBox[j], v, p)); op = 1; }
    else if (sk2.box) { box = sk2.box; op = p; }
    else if (prevBox) { box = prevBox; op = 1 - p; }
  }
  const dim = $("dim");
  if (box && op > 0.002) {
    const [x0, y0] = toScreen(c, box[0] - 8, box[1] - 8), [x1, y1] = toScreen(c, box[0] + box[2] + 8, box[1] + box[3] + 8);
    Object.assign(spot.style, { display: "block", left: x0 + "px", top: y0 + "px", width: x1 - x0 + "px", height: y1 - y0 + "px", opacity: op.toFixed(3) });
    spot.style.boxShadow = `0 0 ${18 + 8 * Math.sin(t * 4)}px rgba(227,48,43,.45)`;
    const r = Math.min(14, (x1 - x0) / 2, (y1 - y0) / 2), n = (v) => v.toFixed(1);
    dim.style.display = "block"; dim.style.opacity = (0.5 * op).toFixed(3);
    dim.style.clipPath = `path(evenodd, "M0 0H${SCREEN.w}V${SCREEN.h}H0Z M${n(x0 + r)} ${n(y0)}H${n(x1 - r)}A${r} ${r} 0 0 1 ${n(x1)} ${n(y0 + r)}V${n(y1 - r)}A${r} ${r} 0 0 1 ${n(x1 - r)} ${n(y1)}H${n(x0 + r)}A${r} ${r} 0 0 1 ${n(x0)} ${n(y1 - r)}V${n(y0 + r)}A${r} ${r} 0 0 1 ${n(x0 + r)} ${n(y0)}Z")`;
  } else { spot.style.display = "none"; dim.style.display = "none"; }
  // cursor
  const cur = $("cursor"); const [ck, ci] = lastKey(TL.cursor, t);
  if (ck && ck.at) {
    const pk = ci > 0 ? TL.cursor[ci - 1] : null, p = E.io(prog(t, ck.t, ck.dur || 0.8));
    const from = pk && pk.at ? pk.at : [ck.at[0] + 220, ck.at[1] + 160];
    // curved path: control point offset perpendicular to the move
    const mx = (from[0] + ck.at[0]) / 2 - (ck.at[1] - from[1]) * 0.18, my = (from[1] + ck.at[1]) / 2 + (ck.at[0] - from[0]) * 0.18;
    const x = (1 - p) * (1 - p) * from[0] + 2 * (1 - p) * p * mx + p * p * ck.at[0], y = (1 - p) * (1 - p) * from[1] + 2 * (1 - p) * p * my + p * p * ck.at[1];
    const [sx, sy] = toScreen(c, x, y);
    const press = ck.click ? 1 - 0.12 * Math.sin(Math.PI * prog(t, ck.t + (ck.dur || 0.8), 0.22)) : 1;
    Object.assign(cur.style, { display: "block", left: sx + "px", top: sy + "px", transform: `scale(${press})`, opacity: (pk && pk.at ? 1 : prog(t, ck.t, 0.3)).toFixed(3) });
  } else cur.style.display = "none";
  // click ripples
  let html = "";
  for (const k of TL.cursor) {
    if (!k.click || !k.at) continue;
    const tc = k.t + (k.dur || 0.8), p = prog(t, tc, 0.6);
    if (t < tc || p >= 1) continue;
    const [sx, sy] = toScreen(c, k.at[0], k.at[1]), r = 8 + 46 * E.out(p);
    html += `<div class="ripple" style="left:${sx - r}px;top:${sy - r}px;width:${2 * r}px;height:${2 * r}px;opacity:${(1 - p).toFixed(3)}"></div>`;
  }
  $("ripples").innerHTML = html;
  // glass sheen during transitions
  const sh = $("sheen"), s0 = TL.sheen.find((s) => t >= s.t && t < s.t + s.dur);
  if (s0) { sh.style.display = "block"; sh.style.left = lerp(-400, SCREEN.w + 200, E.io(prog(t, s0.t, s0.dur))) + "px"; } else sh.style.display = "none";
  return c;
}
function canvasPoint(S, c, x, y) {
  // approximate canvas coordinates of a shot point (ignores the small 3D float)
  const [sx, sy] = toScreen(c, x, y);
  return [960 + (DEV.left + DEV.sx + sx - 960) * S, 540 + (DEV.top + DEV.sy + sy - 540) * S];
}
function paintCallouts(t, S, c) {
  let html = "";
  for (const k of TL.callouts) {
    if (t < k.t0 || t > k.t1) continue;
    const pin = E.back(prog(t, k.t0, 0.55)), pout = E.io(prog(t, k.t1 - 0.4, 0.4)), o = Math.min(prog(t, k.t0, 0.35), 1 - pout);
    let x = k.x, y = k.y;
    if (k.box && S && c) {
      const [bx0, by0] = canvasPoint(S, c, k.box[0], k.box[1]), [bx1, by1] = canvasPoint(S, c, k.box[0] + k.box[2], k.box[1] + k.box[3]);
      const side = k.side || (bx1 + 480 < 1880 ? "right" : bx0 - 480 > 40 ? "left" : "below");
      if (side === "right") { x = bx1 + 28; y = by0; }
      else if (side === "left") { x = bx0 - 28 - 470; y = by0; }
      else if (side === "above") { x = bx0; y = by0 - 150; }
      else { x = bx0; y = by1 + 24; }
      x = clamp(x, 40, 1920 - 510); y = clamp(y, 110, 1080 - 230);
    }
    const dx = (1 - pin) * 26;
    html += `<div class="callout" style="left:${x}px;top:${y}px;opacity:${o.toFixed(3)};transform-origin:0 0;transform:translate(${dx}px,${(1 - pin) * 14 - pout * 10}px) scale(${((0.96 + 0.04 * pin) * (k.scale || 1)).toFixed(4)})"><div>${k.step ? `<span class="step">${k.step}</span>` : ""}<b>${k.title}</b>${k.text ? `<span>${k.text}</span>` : ""}</div></div>`;
  }
  $("callouts").innerHTML = html;
}
function paintChapter(t) {
  const [k] = lastKey(TL.chapters, t), chap = $("chap");
  if (!k || !k.title) { chap.style.opacity = 0; return; }
  const p = E.outExpo(prog(t, k.t, 0.9));
  const endK = TL.chapters.find((x) => x.t > k.t), out = endK ? E.io(prog(t, endK.t - 0.35, 0.35)) : 0;
  $("chapN").textContent = String(k.n).padStart(2, "0"); $("chapN").style.display = k.n ? "" : "none"; $("chapT").textContent = k.title;
  chap.style.opacity = (Math.min(p, 1 - out)).toFixed(3);
  chap.style.transform = `translateX(${(1 - p) * -40}px) scale(${1 + (1 - p) * 0.25})`;
  // progress bar
  for (let i = 0; i < 8; i++) {
    const ch = TL.chapters.filter((x) => x.n === i + 1)[0], nxt = TL.chapters.find((x) => ch && x.t > ch.t);
    const el = $("bar" + i); if (!el) continue;
    const f = ch ? (nxt ? prog(t, ch.t, nxt.t - ch.t) : prog(t, ch.t, 8)) : 0;
    el.querySelector(".f").style.width = (f * 100).toFixed(2) + "%";
    el.classList.toggle("on", ch && t >= ch.t && (!nxt || t < nxt.t));
  }
  const barOn = TL.chapters.length && t >= TL.chapters[0].t - 0.5 && (!TL.outro || t < TL.outro.t0 + 0.6);
  $("bar").style.opacity = (barOn ? Math.min(prog(t, TL.chapters[0].t - 0.5, 0.6), TL.outro ? 1 - prog(t, TL.outro.t0, 0.6) : 1) : 0).toFixed(3);
}
function paintPhone(t) {
  const ph = $("phone"), [k, i] = lastKey(TL.phone, t);
  if (!k) { ph.style.display = "none"; return; }
  const prev = i > 0 ? TL.phone[i - 1] : { on: false, x: k.x, y: k.y + 120, rot: k.rot }, p = E.io(prog(t, k.t, k.dur || 1));
  const on = lerp(prev.on ? 1 : 0, k.on ? 1 : 0, p);
  if (on < 0.002) { ph.style.display = "none"; return; }
  const x = lerp(prev.x, k.x, p), y = lerp(prev.y + (prev.on ? 0 : 120), k.y, p), rot = lerp(prev.rot || 0, k.rot || 0, p);
  ph.style.display = "block"; ph.style.opacity = on.toFixed(3);
  ph.style.left = x + "px"; ph.style.top = y + 8 * Math.sin(t * 0.6) + "px";
  ph.style.transform = `rotateY(${rot + 4 * Math.sin(t * 0.25)}deg) rotateZ(${0.8 * Math.sin(t * 0.3)}deg) scale(${0.92 + 0.08 * on})`;
  const [sk, si] = lastKey(TL.pshots, t), A = $("pA"), B = $("pB");
  if (sk) {
    const pp = E.io(prog(t, sk.t, sk.dur || 0.4)), pv = si > 0 ? TL.pshots[si - 1] : null;
    setSrc(B, SRC(sk.shot)); setSrc(A, pv ? SRC(pv.shot) : "");
    A.style.opacity = pv && pp < 1 ? 1 : 0; B.style.opacity = pv ? pp.toFixed(3) : 1;
  }
  let html = "";
  for (const tp of TL.ptaps) {
    const q = prog(t, tp.t, 0.6); if (t < tp.t || q >= 1) continue;
    const r = 6 + 34 * E.out(q);
    html += `<div class="ripple" style="left:${tp.at[0] - r}px;top:${tp.at[1] - r}px;width:${2 * r}px;height:${2 * r}px;opacity:${(1 - q).toFixed(3)};border-color:rgba(227,48,43,.95)"></div>`;
    if (q < 0.5) html += `<div class="ripple" style="left:${tp.at[0] - 14}px;top:${tp.at[1] - 14}px;width:28px;height:28px;background:rgba(255,255,255,${(0.35 * (1 - 2 * q)).toFixed(3)});border:none"></div>`;
  }
  $("pRipples").innerHTML = html;
}
function paintSide(t) {
  const sd = $("side"), k = TL.side.find((s) => t >= s.t0 - 0.1 && t <= s.t1 + 0.6);
  if (!k) { sd.style.display = "none"; return; }
  sd.style.display = "block"; sd.style.left = k.x + "px"; sd.style.top = k.y + "px";
  const out = E.io(prog(t, k.t1, 0.5)); sd.style.opacity = (1 - out).toFixed(3); sd.style.transform = `translateX(${out * 40}px)`;
  const hp = E.out(prog(t, k.t0, 0.6));
  sd.innerHTML = (k.head ? `<div class="kicker" style="margin-bottom:30px;opacity:${hp.toFixed(3)};transform:translateY(${(1 - hp) * 16}px)">${k.head}</div>` : "") + k.rows.map((r) => {
    const p = E.out(prog(t, r.t, 0.7)), o = prog(t, r.t, 0.45);
    return `<div class="row" style="opacity:${o.toFixed(3)};transform:translateY(${(1 - p) * 26}px)"><i>${r.icon}</i><div><b>${r.title}</b>${r.text ? `<span>${r.text}</span>` : ""}${r.chips ? `<div class="chips">${r.chips.map((c, j) => `<em style="opacity:${prog(t, r.t + 0.35 + j * 0.15, 0.35).toFixed(3)}">${c}</em>`).join("")}</div>` : ""}</div></div>`;
  }).join("");
}
/* sonar rings under the ALNAV mark on the title and end cards: three expanding ripples, a ticked bezel and a red arc that
   turn slowly. Everything is a function of t, so the cards never hold still while the narration plays. */
function paintRings(t, c) {
  const svg = $("rings");
  if (!c || c.a <= 0.004) { svg.style.display = "none"; return; }
  svg.style.display = "block";
  const rp = svg.querySelectorAll(".rp"), P = 3.6, ry = 0.24;
  rp.forEach((el, k) => {
    const ph = (((t - c.t0) / P + k / 3) % 1 + 1) % 1, r = 170 + 520 * E.out(ph);
    el.setAttribute("cx", c.cx); el.setAttribute("cy", c.cy); el.setAttribute("rx", r.toFixed(1)); el.setAttribute("ry", (r * ry).toFixed(1));
    el.setAttribute("stroke", "rgb(159,192,255)"); el.setAttribute("stroke-width", "1.6");
    el.setAttribute("stroke-opacity", (0.42 * Math.pow(1 - ph, 1.6) * c.a).toFixed(3));
  });
  const set = (id, rx, w, col, op, dash, rot) => {
    const el = $(id); el.setAttribute("cx", c.cx); el.setAttribute("cy", c.cy); el.setAttribute("rx", rx); el.setAttribute("ry", (rx * ry).toFixed(1));
    el.setAttribute("stroke", col); el.setAttribute("stroke-width", w); el.setAttribute("stroke-opacity", (op * c.a).toFixed(3));
    el.setAttribute("stroke-dasharray", dash); el.setAttribute("stroke-dashoffset", (rot * (t - c.t0)).toFixed(1));
  };
  set("bz1", 330, 3, "rgb(190,210,240)", 0.34, "2 15", 22);
  set("bz2", 392, 2.4, "rgb(227,48,43)", 0.62, "150 560", -52);
}
function paintIntro(t) {
  const it = TL.intro, mark = $("introMark"), bt = $("bigtitle");
  if (!it || t > it.t1 + 0.1) { mark.style.display = "none"; bt.style.display = "none"; for (const p of particles) p.el.style.display = "none"; return; }
  const a = prog(t, it.t0, it.t1 - it.t0), out = E.io(prog(t, it.t1 - 0.9, 0.9));
  // particles converge into the mark
  for (const p of particles) {
    const q = E.io(clamp((t - it.t0 - p.d) / 1.6));
    p.el.style.display = q >= 1 || t < it.t0 ? "none" : "block";
    p.el.style.left = lerp(p.x0, p.x1, q) + "px"; p.el.style.top = lerp(p.y0, p.y1, q) + "px"; p.el.style.opacity = (Math.sin(Math.PI * q) * 0.9).toFixed(3);
  }
  const m = E.back(prog(t, it.t0 + 1.2, 1.0));
  mark.style.display = "block"; mark.style.left = 960 - 185 + "px"; mark.style.top = 300 - 126 + "px";
  // camera pushes through the mark at the end (zoom-through into the next scene)
  const push = (1 + out * 7) * (1 + 0.035 * clamp((t - it.t0) / (it.t1 - it.t0)));
  RING = { cx: 960, cy: 345, t0: it.t0 + 1.0, a: Math.min(prog(t, it.t0 + 1.0, 1.2), 1 - out) };
  mark.style.opacity = (Math.min(prog(t, it.t0 + 1.1, 0.5), 1 - prog(t, it.t1 - 0.35, 0.35))).toFixed(3);
  mark.style.transform = `scale(${(0.5 + 0.5 * m) * push}) rotateX(-12deg) rotateY(${-35 + 35 * E.out(prog(t, it.t0 + 1.2, 2.2)) + 8 * Math.sin(t * 0.8)}deg)`;
  bt.style.display = "flex";
  $("btN").textContent = "MODUL PELATIHAN"; $("btH").textContent = "ALNAV DMS"; $("btK").textContent = "KRI ALAMANG-644";
  const tIn = E.out(prog(t, it.t0 + 2.0, 0.9));
  bt.style.opacity = (Math.min(tIn, 1 - out)).toFixed(3);
  bt.style.transform = `translateY(${190 + (1 - tIn) * 40}px) scale(${(1 + out * 0.4) * (1 + 0.03 * clamp((t - it.t0) / (it.t1 - it.t0)))})`;
  bt.style.filter = out > 0.01 ? `blur(${(out * 12).toFixed(2)}px)` : "none";
}
function paintHome(t) {
  const h = TL.home, hp = $("homePhone");
  if (!h || t < h.t0 - 0.1 || t > h.t1 + 0.8) { hp.style.display = "none"; return; }
  const on = E.io(prog(t, h.t0, 0.9)) * (1 - E.io(prog(t, h.t1, 0.7)));
  hp.style.display = "block"; hp.style.opacity = on.toFixed(3); hp.style.left = h.x + "px"; hp.style.top = h.y + 6 * Math.sin(t * 0.6) + "px";
  hp.style.transform = `rotateY(${-8 + 4 * Math.sin(t * 0.3)}deg) scale(${0.9 + 0.1 * on})`;
  const ic = $("homeIcon"), pop = E.back(prog(t, h.t0 + 1.2, 0.6));
  if (ic) ic.style.transform = `scale(${t < h.t0 + 1.2 ? 0 : pop})`;
  const toast = $("homeToast"), tp = E.out(prog(t, h.t0 + 2.0, 0.6));
  toast.style.opacity = tp.toFixed(3); toast.style.transform = `translateY(${(1 - tp) * 40}px)`;
}
function paintOutro(t) {
  const o = TL.outro, ec = $("endcard");
  if (!o || t < o.t0) { ec.style.display = "none"; return; }
  ec.style.display = "flex";
  ec.style.transform = `scale(${(1 + 0.04 * clamp((t - o.t0) / Math.max(1, TL.end - o.t0))).toFixed(4)})`;
  RING = { cx: 960, cy: 405, t0: o.t0 + 0.2, a: prog(t, o.t0 + 0.2, 1.4) };
  const m = E.back(prog(t, o.t0, 1.0)), mk = $("endMark");
  mk.style.position = "absolute"; mk.style.left = 960 - 185 + "px"; mk.style.top = 230 + "px";
  mk.style.opacity = prog(t, o.t0, 0.5).toFixed(3);
  mk.style.transform = `scale(${0.6 + 0.4 * m}) rotateX(-10deg) rotateY(${-25 + 25 * E.out(prog(t, o.t0, 2.0)) + 6 * Math.sin(t * 0.7)}deg)`;
  const name = "ALNAV DMS", n = Math.floor(clamp((t - o.t0 - 0.7) / 0.07, 0, name.length));
  $("endName").textContent = name.slice(0, n) + (n < name.length && Math.floor(t * 3) % 2 ? "▍" : "");
  const f = (el, d) => { const q = E.out(prog(t, o.t0 + d, 0.7)); $(el).style.opacity = q.toFixed(3); $(el).style.transform = `translateY(${(1 - q) * 18}px)`; };
  f("endSub", 1.5); f("endTag", 2.1); f("endHelp", 2.7);
}

window.__draw = function (ms) {
  const t = ms / 1000;
  RING = null;
  paintBg(t);
  paintIntro(t);
  const S = paintDevice(t);
  const c = S ? paintCamera(t) : null;
  paintPhone(t);
  paintSide(t);
  paintHome(t);
  paintChapter(t);
  paintCallouts(t, S, c);
  paintOutro(t);
  paintRings(t, RING);
};
window.addEventListener("load", () => {
  buildMark($("introMark")); buildMark($("endMark")); buildGrain(); buildBar(); buildParticles(); buildHome();
  if (window.buildTimeline) window.buildTimeline();
  window.__draw(0);
  window.__ready = true;
});
