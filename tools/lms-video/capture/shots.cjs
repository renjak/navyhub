// LMS tutorial shots (ALNAV DMS 2.1.9, offline web demo ?demo=local, fictional data only).
// Produces viewport screenshots <id>.png + shots.json (scrollY, viewport, boxes in viewport CSS px) and the SHIP frame
// sequence (ship/00000.jpg …). Masks: mask.cjs (+ verify() in lib.cjs before every screenshot).
// Usage: node shots.cjs [OUT_DIR]   env ONLY=D,L,K,R,S,P,A,N,M,SHIP (groups) to re-run a subset (shots.json is merged).
const path = require("path"), fs = require("fs");
const L = require("./lib.cjs");
const { settle, box, verify, scrollTo } = L;

const OUT = process.argv[2] || "/tmp/claude-0/-home-user-navyhub/3197bf34-08fe-5662-9611-07d7d0dd0317/scratchpad/lms/shots";
fs.mkdirSync(OUT, { recursive: true });
const JSON_PATH = path.join(OUT, "shots.json");
const DB = fs.existsSync(JSON_PATH) ? JSON.parse(fs.readFileSync(JSON_PATH, "utf8")) : {};
const save = () => fs.writeFileSync(JSON_PATH, JSON.stringify(DB, null, 2));
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(",").map(s => s.trim())) : null;
const want = g => !ONLY || ONLY.has(g);
const FRAMES = Number(process.env.FRAMES || 150);

/** Capture the viewport as <id>.png and record its boxes. `boxes`: name -> Locator | [x,y,w,h] | null. */
async function shot(page, id, boxes = {}, extra = {}) {
  await page.mouse.move(2, page.viewportSize().height - 2);
  await settle(page, 500);
  await verify(page, id);
  const scrollY = await page.evaluate(() => Math.round(window.scrollY));
  const b = {}, clipped = [], offscreen = [];
  const vp = page.viewportSize();
  for (const [k, v] of Object.entries(boxes)) {
    const r = Array.isArray(v) ? v : v ? await box(v) : null;
    if (!r) { console.warn(`  [${id}] box "${k}" not found`); continue; }
    const [x, y, w, h] = r;
    if (y + h <= 0 || y >= vp.height || x + w <= 0 || x >= vp.width) { offscreen.push(k); continue; }   // not in this shot
    if (y < 0 || x < 0 || y + h > vp.height || x + w > vp.width) clipped.push(k);
    b[k] = r;
  }
  await page.screenshot({ path: path.join(OUT, id + ".png") });
  DB[id] = { file: id + ".png", scrollY, viewport: [vp.width, vp.height], boxes: b, ...(clipped.length ? { clipped } : {}), ...extra };
  save();
  console.log(`${id}: scrollY=${scrollY} boxes=${Object.keys(b).length}` + (clipped.length ? ` clipped=${clipped}` : "") + (offscreen.length ? ` offscreen=${offscreen}` : ""));
}

/** Box of the first match that lies inside the viewport (for repeated controls), else null. */
async function inView(page, loc) {
  const vp = page.viewportSize(), n = await loc.count();
  for (let i = 0; i < n; i++) { const r = await box(loc.nth(i)); if (r && r[1] >= 0 && r[1] + r[3] <= vp.height) return r; }
  return null;
}

const well = (scope, label) => scope.locator(".dg-well").filter({ has: scope.page().locator(`span:text-is("${label}")`) });

async function desktop(browser) {
  const ctx = await L.newCtx(browser);
  const page = await ctx.newPage();
  page.on("pageerror", e => console.warn("pageerror:", e.message));
  await L.openDemo(page);
  const side = page.locator(".dg-side");

  /* ---------------- Dashboard ---------------- */
  if (want("D") || want("N")) {
    await page.waitForSelector(".dg-dash-ship canvas", { timeout: 30000 }).catch(() => {});
    await page.getByText("U (utara)").first().waitFor({ timeout: 30000 }).catch(() => console.warn("north marker not visible"));
    await settle(page, 1500);
  }
  if (want("D")) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(page, "D1", {
      status: page.locator(".dg-dash-status"), board: page.locator(".dg-dash-cmd"), clock: page.locator(".dg-dash-clock"),
      hero: page.locator(".dg-dash-ship"), sidebar: side, greeting: page.locator(".dg-titlebar h1"),
    });
    await scrollTo(page, page.locator(".dg-dash-env"), 24);
    const nav = page.locator(".dg-dash-nav"), wx = page.locator(".dg-dash-wx");
    await shot(page, "D2", {
      nav, nav_pos: well(nav, "Posisi"), nav_heading: well(nav, "Haluan"), nav_sog: well(nav, "Cepat · SOG"), nav_depth: well(nav, "Kedalaman"),
      weather: wx, weather_vis: well(wx, "Jarak pandang"), hydro: page.locator(".dg-dash-hydro"),
      sim_switch: page.locator('[role="switch"][aria-labelledby="dg-sim-switch-l"]'), sim_row: page.locator(".dg-navctl-row").filter({ has: page.locator("#dg-sim-switch-l") }),
      map_btn: page.locator(".dg-dash-mapbtn"),
    });
    await scrollTo(page, page.locator(".dg-dash-info"), 24);
    await shot(page, "D3", {
      info_all: page.locator(".dg-dash-info"), notices: page.locator('article[aria-labelledby="dg-dash-news-h"]'),
      phst_card: page.locator('article[aria-labelledby="dg-dash-phst-h"]'), night_card: page.locator('article[aria-labelledby="dg-dash-night-h"]'),
      special_order: page.locator(".dg-dash-item.is-khusus"), all_notices_link: page.getByRole("button", { name: "Semua pengumuman" }),
    });
  }

  /* ---------------- Pengumuman (create from the dashboard) ---------------- */
  if (want("N")) {
    await scrollTo(page, page.locator(".dg-dash-info"), 24);
    await page.getByRole("button", { name: "Semua pengumuman" }).click();
    await page.locator(".dg-ops-notices-card").waitFor();
    await settle(page, 800);
    const card = page.locator(".dg-ops-notices-card");
    await scrollTo(page, card, 140);
    await shot(page, "N0", { notices_card: card, create_btn: page.getByRole("button", { name: "Buat pengumuman" }), list: card.locator(".dg-ops-notices") },
      { note: "Expanded 'Semua pengumuman' list on the dashboard; 'Buat pengumuman' opens the N1 dialog." });
    await page.getByRole("button", { name: "Buat pengumuman" }).click();
    const dlg = page.locator('[role="dialog"]').last();
    await dlg.waitFor();
    const title = dlg.locator("input").first(), body = dlg.locator("textarea").first();
    await title.click(); await page.keyboard.type("Pengisian air tawar sore ini", { delay: 5 });
    await body.click(); await page.keyboard.type("Pengisian dari darat pukul 15.00 WIB. Bintara Jaga menyiapkan selang dan mencatat sounding.", { delay: 2 });
    const dcard = dlg.locator("> *").first();
    await shot(page, "N1", { dialog: dcard, field_title: title, field_body: body, save_btn: dlg.getByRole("button", { name: "Terbitkan" }), cancel_btn: dlg.getByRole("button", { name: "Batal" }) });
    await dlg.getByRole("button", { name: "Terbitkan" }).click();
    await page.locator('[role="dialog"]').waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
    await card.getByText("Pengisian air tawar sore ini").first().waitFor({ timeout: 15000 });
    await settle(page, 800);
    await scrollTo(page, card, 140);
    await shot(page, "N2b", { notices_card: card, status_msg: card.locator(".dg-notice"), new_notice: card.locator(".dg-ops-notice").filter({ hasText: "Pengisian air tawar sore ini" }) },
      { note: "Right after Terbitkan: the expanded Pengumuman list (Penting items stay first)." });
    // close the list -> dashboard reloads its Informasi / Berita card (newest first)
    await page.getByRole("button", { name: "Tutup daftar pengumuman" }).click();
    const news = page.locator('article[aria-labelledby="dg-dash-news-h"]');
    await news.getByText("Pengisian air tawar sore ini").first().waitFor({ timeout: 15000 });
    await scrollTo(page, page.locator(".dg-dash-info"), 24);
    await shot(page, "N2", { notices: news, new_notice: news.locator("li").filter({ hasText: "Pengisian air tawar sore ini" }), info_all: page.locator(".dg-dash-info") });
  }

  /* ---------------- Logbook ---------------- */
  if (want("L")) {
    await L.nav(page, "Logbook");
    await page.locator(".dg-darat-head").waitFor();
    await page.locator(".dg-check").first().waitFor();
    await settle(page, 800);
    const head = page.locator(".dg-darat-head");
    // first row that is not yet marked (neither button pressed)
    const rows = page.locator("li.dg-check");
    const n = await rows.count(); let idx = -1;
    for (let i = 0; i < n; i++) {
      const pressed = await rows.nth(i).locator(".dg-check-actions button[aria-pressed=true]").count();
      if (!pressed) { idx = i; break; }
    }
    if (idx < 0) throw new Error("no unmarked checklist row");
    const row = rows.nth(idx), rowTime = (await row.locator("time, .dg-check-time, b").first().textContent() || "").trim();
    const ok = row.getByRole("button", { name: "Terlaksana", exact: true });
    // fit head card top .. Terlaksana button of that row
    const geo = await page.evaluate(([h, r]) => { const H = document.querySelector(h).getBoundingClientRect().top + scrollY; const R = r.getBoundingClientRect(); return { H, R: R.bottom + scrollY, B: r.querySelector(".dg-check-actions").getBoundingClientRect().bottom + scrollY }; },
      [".dg-darat-head", await row.elementHandle()]);
    const vh = 900; let y;
    // whole span fits -> centre it; else keep the Terlaksana button fully visible if that cuts at most ~14 px of the head
    // card's top padding (eyebrow + date stay visible); else head first.
    if (geo.R - geo.H <= vh - 16) y = geo.H - (vh - (geo.R - geo.H)) / 2;
    else if (geo.B - geo.H <= vh + 8) y = geo.B + 6 - vh;
    else y = geo.H - 8;
    await page.evaluate(y => window.scrollTo(0, Math.max(0, y)), y);
    const ids = {
      tabs: page.locator(".dg-log-mode"), phst_head: head, date: head.locator(".dg-card-title"), crew: page.locator(".dg-darat-crew"),
      summary_a: page.locator(".dg-darat-pos"), summary_b: page.locator(".dg-darat-brief > .dg-well").nth(1), summary_d: page.locator(".dg-darat-d"),
      upload_btn: page.locator(".dg-upload"), checklist_head: page.locator(".dg-phst-checkhead"), row_0800: row, row_0800_terlaksana: ok,
      counter: page.locator(".dg-phst-progress"),
    };
    const meta = { row_time: rowTime, note: "upload_btn (Unggah PHST): since 2.2.0 every officer may upload the PHST (owner: the outgoing Perwira Jaga Darat uploads it)." };
    const tabBtn = (name) => page.locator(".dg-log-mode").getByRole("button", { name, exact: true });
    const tabIds = { tab_darat: tabBtn("Jaga Darat"), tab_laut: tabBtn("Jaga Laut"), tab_malam: tabBtn("Perintah Malam"), tab_arsip: tabBtn("Arsip Logbook") };
    const yKeep = await page.evaluate(() => scrollY);
    await page.evaluate(() => window.scrollTo(0, 0));
    await scrollTo(page, page.locator(".dg-log-mode"), 12);
    await shot(page, "L0", { ...ids, ...tabIds }, { note: "Top of Logbook · Jaga Darat with the four tabs (Jaga Darat, Jaga Laut, Perintah Malam, Arsip Logbook)." });
    await page.evaluate(y => window.scrollTo(0, y), yKeep);
    await shot(page, "L1", ids, meta);
    // checklist-focused variant (row fully in the upper part)
    const yL1 = await page.evaluate(() => scrollY);
    await scrollTo(page, page.locator(".dg-phst-checkhead"), 24);
    await shot(page, "L1b", ids, meta);
    // mark the row
    await ok.click();
    await row.locator(".dg-check-actions button.is-ok[aria-pressed=true]").waitFor({ timeout: 15000 });
    await settle(page, 1000);
    await shot(page, "L2b", ids, meta);
    await page.evaluate(y => window.scrollTo(0, y), yL1);
    await shot(page, "L2", ids, meta);

    // Jaga Laut
    await page.locator(".dg-log-mode").getByRole("button", { name: "Jaga Laut" }).click();
    await settle(page, 2000);
    const card = (t) => page.locator(".dg-card").filter({ has: page.locator(`text=${t}`) }).first();
    await page.evaluate(() => window.scrollTo(0, 0));
    await scrollTo(page, page.locator(".dg-log-mode"), 12);
    const laut = {
      tabs: page.locator(".dg-log-mode"), now: card("Jaga Laut · sekarang"), division: card("Pembagian divisi hari ini"),
      board: card("Pembagian jaga 24 jam"), position: card("Posisi kapal"),
    };
    await shot(page, "L3", laut);
    await scrollTo(page, card("Pembagian jaga 24 jam"), 24);
    await shot(page, "L3b", laut, { note: "Board + position card fully in view." });

    // Perintah Malam
    await page.locator(".dg-log-mode").getByRole("button", { name: "Perintah Malam" }).click();
    await settle(page, 2000);
    await page.locator(".dg-nite-order").first().waitFor({ timeout: 15000 });
    await scrollTo(page, page.locator(".dg-log-mode"), 12);
    const order = page.locator(".dg-nite-order.is-terbit").first();
    const pm = { tabs: page.locator(".dg-log-mode"), order, order_body: order.locator(".dg-nite-body"), ack: order.getByRole("button", { name: "Sudah dibaca" }), acks: order.locator(".dg-nite-readers") };
    await pm.ack.waitFor({ timeout: 20000 });
    await shot(page, "L4", pm);
    await order.getByRole("button", { name: "Sudah dibaca" }).click();
    await order.locator(".dg-nite-read").waitFor({ timeout: 15000 });
    await settle(page, 800);
    await shot(page, "L4b", { tabs: pm.tabs, order, ack_done: order.locator(".dg-nite-read"), acks: order.locator(".dg-nite-readers") },
      { note: "After 'Sudah dibaca'. The acks list (details) is left collapsed: opened, it would list the fictional Dimas twice (seeded ack + this account)." });

    // Arsip Logbook (daily logbook files, created automatically at 08.00 WIB)
    await page.locator(".dg-log-mode").getByRole("button", { name: "Arsip Logbook" }).click();
    const arch = page.locator("section.dg-archive").first();
    await arch.waitFor({ timeout: 20000 });
    await arch.locator(".dg-files li").first().waitFor({ timeout: 20000 }).catch(() => {});
    await settle(page, 1500);
    await page.evaluate(() => window.scrollTo(0, 0));
    await scrollTo(page, page.locator(".dg-log-mode"), 12);
    await shot(page, "L5", { tabs: page.locator(".dg-log-mode"), tab_arsip: page.locator(".dg-log-mode").getByRole("button", { name: "Arsip Logbook", exact: true }),
      archive: arch, head: arch.locator(".dg-card-head").first(), tools: arch.locator(".dg-archive-tools"), files: arch.locator(".dg-files"),
      first_file: arch.locator(".dg-files li").first(), second_file: arch.locator(".dg-files li").nth(1) },
      { note: "Arsip Logbook: daily logbook files (created automatically at 08.00 WIB), Word/PDF export." });
  }

  /* ---------------- Kondisi Teknis ---------------- */
  if (want("K") || want("R")) { await L.nav(page, "Kondisi Teknis"); await page.locator(".v3d-panel").first().waitFor({ timeout: 30000 }); await settle(page, 2500); }
  if (want("K")) {
    const sec = page.locator("section").filter({ has: page.locator("h2", { hasText: "Tandai kerusakan di kapal" }) }).first();
    const panel = sec.locator(".v3d-panel"), part = panel.locator("label.v3d-f", { hasText: "Bagian kapal" }), desc = panel.locator("label.v3d-f", { hasText: "Uraian kerusakan" }), prio = panel.locator("label.v3d-f", { hasText: "Prioritas" });
    const submit = panel.locator("button.v3d-btn.p", { hasText: "Laporkan ·" });
    await scrollTo(page, page.locator("h1", { hasText: "Kondisi Teknis" }), 12);
    const kb = () => ({
      report_btn: page.getByRole("button", { name: "+ Laporkan kerusakan" }), stats: statsLoc, model: sec.locator("canvas").first(), model_card: sec,
      form: panel, form_part: part, form_desc: desc, form_prio: prio, form_submit: submit,
    });
    const statsLoc = page.locator(".dg-kpi").first().locator("..");
    await shot(page, "K1", kb());
    // fill the form
    const sel = part.locator("select");
    const opts = await sel.locator("option").evaluateAll(os => os.map(o => ({ v: o.value, t: o.textContent.replace(" ●", "").trim() })));
    const pick = ["Pompa pemadam kebakaran", "Mesin kemudi", "Mesin utama 1 (kiri)"].map(t => opts.find(o => o.t === t)).find(Boolean) || opts[0];
    await sel.selectOption(pick.v);
    await settle(page, 1500);
    await shot(page, "K1b", kb(), { part: pick.t, note: "Step 1: part chosen (marker label on the model), description still empty." });
    await desc.locator("textarea").click();
    await page.keyboard.type("Kebocoran kecil pada sambungan pipa", { delay: 5 });
    const ps = prio.locator("select"); const pv = await ps.locator("option", { hasText: "Sedang" }).getAttribute("value"); await ps.selectOption(pv);
    await settle(page, 800);
    await shot(page, "K2", kb(), { part: pick.t });
    await submit.click();
    const list = page.locator(".dg-card").filter({ has: page.locator("h2", { hasText: "Kerusakan terbuka" }) }).first();
    const item = list.locator("li.dg-fault").filter({ hasText: "Kebocoran kecil pada sambungan pipa" }).first();
    await item.waitFor({ timeout: 15000 });
    await settle(page, 1200);
    await shot(page, "K3a", { form: panel, form_status: panel.locator("p, div").filter({ hasText: /^Laporan kerusakan tersimpan/ }).last(), stats: statsLoc, model: sec.locator("canvas").first() }, { part: pick.t, note: "Right after pressing Laporkan (same scroll as K2)." });
    await scrollTo(page, list, 24);
    await shot(page, "K3", { list, new_item: item }, { part: pick.t });
  }
  if (want("R")) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator("button", { hasText: "Laporan Kesiapan" }).first().click();
    await settle(page, 2500);
    const grid = page.locator(".dg-ops-grid").first(); await grid.waitFor({ timeout: 20000 });
    const itemDiajukan = page.locator("article.dg-ops-report.is-diajukan").first(), itemDiketahui = page.locator("article.dg-ops-report.is-diketahui").first();
    await scrollTo(page, grid, 24);
    await shot(page, "R1", {
      reports: grid, item_diajukan: itemDiajukan, item_diketahui: itemDiketahui, waiting_list: page.locator(".dg-ops-pendlist").first(),
      submit_btn: await inView(page, page.getByRole("button", { name: "Ajukan ke Komandan" })),
      withdraw_btn: await inView(page, page.getByRole("button", { name: "Tarik kembali" })),
    }, { note: "No separate 'create' button: each department/division card is filled with Ubah and sent with 'Ajukan ke Komandan' (submit_btn)." });
    await scrollTo(page, page.locator("h1, h2", { hasText: "Laporan Kesiapan" }).first(), 12);
    await shot(page, "R1b", { summary: page.locator(".dg-ops-summary").first(), waiting_list: page.locator(".dg-ops-pendlist").first(), reports: grid,
      item_diajukan: itemDiajukan, item_diketahui: itemDiketahui }, { note: "Top of Laporan Kesiapan (summary + 'Menunggu Diketahui Komandan' list)." });
  }

  /* ---------------- Stock ---------------- */
  if (want("S")) {
    await L.nav(page, "Stock");
    await page.getByText("Tangki BBM (HSD)").first().waitFor({ timeout: 30000 });
    await settle(page, 2500);
    const sec = page.locator("section").filter({ has: page.locator("h2", { hasText: "Tangki bahan bakar & air tawar" }) }).first();
    const cell = t => sec.locator(".v3d-cell").filter({ hasText: t }).first();
    await scrollTo(page, page.locator("h1", { hasText: "Stok & Logistik" }), 12);
    const statsS = page.locator(".dg-kpi").first().locator("..");
    await shot(page, "S1", {
      stats: statsS, tanks: sec, tanks_model: sec.locator("canvas").first(), gauge_bbm: cell("Tangki BBM (HSD)"), gauge_water: cell("Tangki air tawar"),
      catat_btn: page.getByRole("button", { name: "+ Catat masuk/keluar" }),
    });
    const grp = page.locator(".dg-card").filter({ has: page.locator("h2", { hasText: "Persediaan per kelompok" }) }).first();
    await scrollTo(page, grp, 24);
    const chips = grp.locator(".dg-stk-groups");
    await shot(page, "S2", { groups: chips, group_card: grp, table: grp.locator(".dg-stk-items"), selected_chip: grp.locator("button", { hasText: "Bahan Bakar" }).first() });
    // S3: movement dialog
    await scrollTo(page, page.locator("h1", { hasText: "Stok & Logistik" }), 12);
    await page.getByRole("button", { name: "+ Catat masuk/keluar" }).click();
    const dlg = page.locator('[role="dialog"]').last(); await dlg.waitFor();
    const itemSel = dlg.locator("select").first();
    const ov = await itemSel.locator("option").evaluateAll(os => os.map(o => ({ v: o.value, t: o.textContent })));
    const air = ov.find(o => /^Air tawar — tangki utama/.test(o.t)); if (!air) throw new Error("Air tawar option missing");
    await itemSel.selectOption(air.v);
    await dlg.getByRole("button", { name: /Masuk/ }).click();
    const qty = dlg.locator(".dg-stk-qty input");
    await qty.click(); await page.keyboard.type(process.env.QTY || "2000", { delay: 20 });
    await dlg.locator("details.dg-stk-more summary").click();
    const purpose = dlg.locator("label", { hasText: "Keperluan" }).locator("select");
    await purpose.selectOption("PENERIMAAN").catch(() => {});
    await settle(page, 600);
    const saveBtn = dlg.getByRole("button", { name: "Simpan", exact: true });
    if (await saveBtn.isDisabled()) throw new Error("S3 save disabled: " + await dlg.locator(".dg-stk-preview").textContent());
    const dcard = dlg.locator("> *").first();
    await shot(page, "S3", {
      dialog: dcard, field_item: dlg.locator(".dg-stk-field").filter({ has: page.locator("select") }).first(), field_type: dlg.locator('[role="group"][aria-label="Jenis"]'),
      field_qty: dlg.locator(".dg-stk-field").filter({ has: page.locator(".dg-stk-qty") }).first(), qty_input: qty, qty_preview: dlg.locator(".dg-stk-preview"), field_purpose: dlg.locator("label", { hasText: "Keperluan" }),
      save_btn: saveBtn,
    }, { qty: Number(process.env.QTY || 2000), note: "2.500 liter would exceed the 8.000 liter tank capacity (5.620 liter in tank) and the app disables Simpan, so 2.000 liter is used." });
    await saveBtn.click();
    await page.locator('[role="dialog"]').waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
    await settle(page, 1500);
    const hist = page.locator(".dg-card").filter({ has: page.locator("h2", { hasText: "Catatan masuk/keluar" }) }).first();
    await scrollTo(page, hist, 24);
    const firstRow = hist.locator("li.dg-stk-move").first();
    await shot(page, "S4", { history: hist, new_row: firstRow }, { new_row_text: (await firstRow.textContent() || "").replace(/\s+/g, " ").trim().slice(0, 140) });
    // also the top of the page with the updated tank gauge
    await scrollTo(page, page.locator("h1", { hasText: "Stok & Logistik" }), 12);
    await shot(page, "S4b", { stats: statsS, gauge_water: cell("Tangki air tawar"), status_msg: page.locator(".dg-notice").first(), tanks: sec }, { note: "Top of Stok right after saving: notice shown, the 3D tank panel has not reloaded yet (it reloads every 60 s / when the tab becomes visible)." });
    // the tank panel reloads on visibilitychange (same code path as its 60 s refresh): now the gauge shows the new balance
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await cell("Tangki air tawar").filter({ hasText: "7.620" }).waitFor({ timeout: 20000 });
    await settle(page, 1500);
    await shot(page, "S5", { stats: statsS, gauge_bbm: cell("Tangki BBM (HSD)"), gauge_water: cell("Tangki air tawar"), status_msg: page.locator(".dg-notice").first(), tanks: sec, tanks_model: sec.locator("canvas").first() },
      { note: "Top of Stok after the tank panel refreshed: fresh-water gauge shows the balance after the recorded 2.000 liter (7.620 liter)." });
  }

  /* ---------------- Personnel ---------------- */
  if (want("P")) {
    await L.nav(page, "Personnel");
    await page.locator(".dg-ppl-table").waitFor({ timeout: 30000 });
    await settle(page, 1000);
    await page.evaluate(() => window.scrollTo(0, 0));
    const search = page.locator(".dg-ppl-search input");
    await shot(page, "P1", { list: page.locator(".dg-ppl-list"), search: page.locator(".dg-ppl-search"), card: page.locator(".dg-ppl-list").locator("xpath=ancestor::*[contains(@class,'dg-card')][1]") });
    await search.click(); await page.keyboard.type("Rizky", { delay: 40 });
    await settle(page, 800);
    await shot(page, "P2", { list: page.locator(".dg-ppl-list"), search: page.locator(".dg-ppl-search"), first_row: page.locator(".dg-ppl-table tbody tr").first() });
  }

  /* ---------------- Archive ---------------- */
  if (want("A")) {
    await L.nav(page, "Archive");
    await page.locator("tr.is-rahasia").first().waitFor({ timeout: 30000 });
    await settle(page, 1000);
    await scrollTo(page, page.locator("h1", { hasText: "Pusat Arsip" }), 12);
    const rr = page.locator("tbody tr").first();
    await shot(page, "A1", {
      add_btn: page.getByRole("button", { name: "+ Tambah dokumen" }), filters: page.locator(".dg-arc-tools"), row_rahasia: page.locator("tr.is-rahasia").first(),
      badge_rahasia: page.locator("tr.is-rahasia .dg-arc-chip.is-rahasia").first(), row_terbatas: page.locator("tr.is-terbatas").first(),
      badge_terbatas: page.locator("tr.is-terbatas .dg-arc-chip.is-terbatas").first(), first_row: rr,
    });
    await page.getByRole("button", { name: "+ Tambah dokumen" }).click();
    const dlg = page.locator('[role="dialog"]').last(); await dlg.waitFor();
    await dlg.locator('input[type="file"]').setInputFiles({ name: "nota-dinas-rencana-patroli-desember.pdf", mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n") });
    const title = dlg.locator(".dg-arc-up input").first(); await title.waitFor();
    await title.fill(""); await title.click(); await page.keyboard.type("Nota Dinas: Rencana Patroli Desember", { delay: 5 });
    const cat = dlg.locator("label", { hasText: "Kategori" }).locator("select");
    const cv = await cat.locator("option", { hasText: "Nota Dinas" }).first().getAttribute("value"); await cat.selectOption(cv);
    const sifat = dlg.locator('[role="group"][aria-label="Sifat dokumen"]');
    await sifat.getByRole("button", { name: "Rahasia" }).click();
    await settle(page, 600);
    const hint = sifat.locator("small");
    // bring the sifat block into the dialog's visible area if the dialog body scrolls
    await sifat.evaluate(e => e.scrollIntoView({ block: "center" }));
    await settle(page, 400);
    await shot(page, "A2", {
      dialog: dlg.locator("> *").first(), field_file: dlg.locator(".dg-arc-up").first(), field_title: title, field_category: dlg.locator("label", { hasText: "Kategori" }),
      field_sifat: sifat, sifat_rahasia: sifat.getByRole("button", { name: "Rahasia" }), sifat_hint: hint, save_btn: dlg.getByRole("button", { name: /^Unggah/ }),
    }, { sifat_hint_text: (await hint.textContent() || "").trim(), note: "Not saved. The dialog's save button is labelled 'Unggah'." });
    await dlg.getByRole("button", { name: "Batal" }).click().catch(() => {});
  }
  await ctx.close();
}

async function phone(browser) {
  const opts = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
  let ctx = await L.newCtx(browser, opts);
  let page = await ctx.newPage();
  await page.clock.setFixedTime(L.FIXED);
  await page.goto(L.BASE + "/?login=1", { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.locator("#login-email").waitFor({ timeout: 60000 });
  await settle(page, 2500);
  const lb = () => ({ email: page.locator("#login-email"), password: page.locator("#login-password"), submit: page.locator(".loginbox form button"), logo: page.locator(".alnav-login-logo"), form: page.locator(".loginbox form") });
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "M1", lb());
  await page.locator("#login-email").tap(); await page.keyboard.type("dimas.saputra@navyhub.app", { delay: 15 });
  await shot(page, "M2", lb());
  await page.locator("#login-password").tap(); await page.keyboard.type("Alamang644!", { delay: 15 });
  await shot(page, "M3", lb(), { note: "Dummy password (masked dots); never submitted." });
  await ctx.close();
  ctx = await L.newCtx(browser, opts);
  page = await ctx.newPage();
  await L.openDemo(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await settle(page, 1500);
  await shot(page, "M4", { greeting: page.locator(".dg-titlebar h1"), hero: page.locator(".dg-dash-ship"), status: page.locator(".dg-dash-status") });
  await ctx.close();
}

async function ship(browser) {
  const ctx = await L.newCtx(browser, { reducedMotion: "no-preference" });
  const page = await ctx.newPage();
  await page.clock.install({ time: L.FIXED });
  await page.goto(L.BASE + "/?demo=local", { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForSelector("text=Status Kesiapan Kapal", { timeout: 60000 });
  await page.getByText("U (utara)").first().waitFor({ timeout: 60000 });
  await settle(page, 4000);
  await page.evaluate(() => window.scrollTo(0, 0));
  await verify(page, "SHIP");
  const el = page.locator(".dg-dash-ship");
  const dir = path.join(OUT, "ship"); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  await page.mouse.move(2, 898);
  await page.clock.pauseAt(new Date(Date.parse(await page.evaluate(() => new Date().toISOString())) + 1000));
  let prev = 0;
  for (let i = 0; i < FRAMES; i++) {
    const t = Math.round((i + 1) * 1000 / 30);
    await page.clock.runFor(t - prev); prev = t;
    await el.screenshot({ path: path.join(dir, String(i).padStart(5, "0") + ".jpg"), type: "jpeg", quality: 90 });
    if (i % 30 === 0) console.log("ship frame", i);
  }
  const b = await el.boundingBox();
  DB.SHIP = { dir: "ship", frames: FRAMES, fps: 30, pattern: "ship/%05d.jpg", size: [b.width, b.height], pixels: [Math.round(b.width * 2), Math.round(b.height * 2)],
    note: "Element screenshots of the dashboard 3D hero (.dg-dash-ship), fake clock stepped 1000/30 ms per frame, no reduced motion." };
  save();
  await ctx.close();
}

(async () => {
  const browser = await L.launch();
  try {
    if (["D", "N", "L", "K", "R", "S", "P", "A"].some(want)) await desktop(browser);
    if (want("M")) await phone(browser);
    if (want("SHIP")) await ship(browser);
  } finally { await browser.close(); }
  console.log("done →", JSON_PATH);
})().catch(e => { console.error(e); process.exit(1); });
