// Init script for every capture page (ALNAV DMS LMS video). Runs in the browser before the app.
// - hides the DEMO banner, the Administration menu, admin/commander-only edit buttons and "Contoh" seed chips;
// - shows the signed-in demo account as a fictional officer (no Admin wording);
// - blurs the Komandan's real name wherever it appears (owner: "nama komandan samarkan").
// Extended for shots.cjs (officer persona): hides further Admin/Komandan-only controls (Paga|Komandan switch, Night Order
// composer, add/edit item/asset/personnel buttons, fault status selects, tank sounding, "Diketahui Komandan") and swaps the
// matching manager-only help texts for the exact texts the app shows a non-manager account. Demo-only wording
// ("Demo: hanya PDF…", "Contoh …" descriptions, "Lihat contoh (DEMO)") is hidden or replaced by the production text.
module.exports = function maskInit() {
  const KOMANDAN = "Rudi Sulistiyanto, S.T., M.M.D.S.";
  const SWAP = [
    ["KABUZEN", "Dimas Saputra"],
    // Kondisi Teknis (non-manager texts from MaintenanceWorkspace.tsx / page.tsx)
    ["Ubah status dari setiap laporan.", "Hanya Admin atau Komandan yang dapat mengubah status."],
    ["Kondisi naik otomatis saat kerusakan dilaporkan. Di tampilan Geladak model 3D Anda dapat memilih ruangan sebagai lokasi aset.", "Hanya baca untuk akun ini. Kondisi naik otomatis saat kerusakan dilaporkan."],
    ["Di tampilan Geladak, pilih ruangan untuk mengisi lokasi aset.", ""],
    // Stok (non-Admin texts from page.tsx / VesselModel3D.tsx)
    ["Masukkan hasil sounding untuk memperbarui saldo.", "Hanya Admin yang dapat memperbarui hasil sounding."],
    ["Menyimpan sounding mencatat penyesuaian saldo (PENYESUAIAN) di riwayat transaksi stok.", "Hanya Admin yang dapat memperbarui isi tangki."],
    // Perintah Malam (reader texts from NightOrders.tsx)
    ["Tulis draf, lalu terbitkan. Perintah yang sudah terbit tidak dapat diubah; tambahan ditulis sebagai adendum.", "Baca Perintah Malam yang sudah diterbitkan Komandan, lalu tandai sudah dibaca."],
    ["Belum ada Perintah Malam untuk malam ini.", "Belum ada Perintah Malam yang terbit untuk malam ini."],
    // Pusat Arsip: production upload rule text instead of the demo limits
    ["Demo: hanya PDF, Word (doc/docx), Excel (xls/xlsx), JPG dan PNG, maksimal 4 MB per file. Unggahan pengunjung terhapus otomatis setelah 24 jam.", "Semua jenis file, maksimal 50 MB per file."],
    ["-demo.pdf", ".pdf"],                                                       // fictional seed file names
    // Personel subtitle: production source note instead of the offline-demo note (page.tsx sourceNote)
    ["Hanya tersimpan sementara di browser ini", "Data langsung dari Supabase · dilindungi RLS"],
  ];
  const HIDE_BTN = [/^\+ Tambah aset$/, /^\+ Tambah barang( .*)?$/, /^Perbarui isi$/, /^Isi liter$/, /^Tambah data BBM skoci$/, /^\+ Tambah personel$/,
    /^Diketahui Komandan$/, /^Mulai dikerjakan$/, /^Lihat contoh \(DEMO\)$/];
  const css = `
    .dg-demo-banner{display:none!important}
    .dg-seed-chip{display:none!important}
    .dg-dash-edit{display:none!important}
    .dg-randu-chip,.dg-randu-badge,.dg-randu-tile,.dg-dash-alerts{display:none!important}
    .dg-log-view,.dg-nite-compose,.dg-arc-chip.is-seed,.dg-arc-info,.dg-sr-wrap,.dg-ppl-meta small{display:none!important}
    .lms-blur{filter:blur(5px);user-select:none}
    .lms-hide{display:none!important}
    *{caret-color:transparent}
    ::-webkit-scrollbar{width:0!important;height:0!important}`;
  const addCss = () => { if (document.head && !document.getElementById("lms-mask")) { const s = document.createElement("style"); s.id = "lms-mask"; s.textContent = css; document.head.appendChild(s); } };
  const hide = (el) => { if (el && !el.classList.contains("lms-hide")) el.classList.add("lms-hide"); };
  const fixText = (root) => {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const todo = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const t = n.nodeValue; if (!t) continue;
      if (t.includes(KOMANDAN) && !(n.parentElement && n.parentElement.classList.contains("lms-blur"))) todo.push(n);
      for (const [a, b] of SWAP) if (n.nodeValue.includes(a)) n.nodeValue = n.nodeValue.split(a).join(b);
    }
    for (const n of todo) {
      const parts = n.nodeValue.split(KOMANDAN), frag = document.createDocumentFragment();
      parts.forEach((p, i) => { if (p) frag.appendChild(document.createTextNode(p)); if (i < parts.length - 1) { const s = document.createElement("span"); s.className = "lms-blur"; s.textContent = KOMANDAN; frag.appendChild(s); } });
      n.parentNode && n.parentNode.replaceChild(frag, n);
    }
    // Administration menu item + admin role label
    document.querySelectorAll("button, a").forEach(b => { if (/^\s*Administration/.test(b.textContent || "")) b.classList.add("lms-hide"); });
    document.querySelectorAll(".dg-user-text small").forEach(s => { if (/admin/i.test(s.textContent || "")) s.textContent = "Officer"; });
    document.querySelectorAll(".dg-avatar").forEach(a => { if ((a.textContent || "").trim() === "K") a.textContent = "DS"; });
    document.querySelectorAll('[role="group"] button').forEach(b => { if (/^\s*Komandan(\s|$)/.test(b.textContent || "")) b.classList.add("lms-hide"); });
    document.querySelectorAll('[aria-label^="Ubah nama & pangkat"]').forEach(b => { b.querySelectorAll("svg, .dg-user-edit").forEach(x => x.classList.add("lms-hide")); });
    // Admin/Komandan-only buttons
    document.querySelectorAll("button").forEach(b => { const t = (b.textContent || "").trim(); if (HIDE_BTN.some(r => r.test(t))) hide(b); });
    document.querySelectorAll(".v3d-btn.s").forEach(b => { if ((b.textContent || "").trim() === "Selesai" && b.closest(".v3d-actions")) hide(b.closest(".v3d-actions")); });
    document.querySelectorAll(".dg-row-actions button, .dg-ppl-actions button").forEach(b => { if ((b.textContent || "").trim() === "Ubah") hide(b); });
    document.querySelectorAll('input[id^="v3d-tank-"]').forEach(i => hide(i.parentElement));
    // action cells left empty (asset table, personnel table) + their header cell
    document.querySelectorAll("table").forEach(tb => {
      const cells = [...tb.querySelectorAll("tbody td.dg-row-actions, tbody td.dg-ppl-actions")];
      if (!cells.length) return;
      if (cells.every(td => [...td.querySelectorAll("button")].every(b => b.classList.contains("lms-hide")))) { cells.forEach(hide); const th = tb.querySelector("thead tr th:last-child"); if (th && th.querySelector(".dg-sr")) hide(th); }
    });
    // personnel sort note (manager variant mentions TMT ordering)
    document.querySelectorAll("p.dg-note").forEach(p => { if (/^Pangkat yang sama diurutkan menurut TMT/.test(p.textContent || "")) hide(p); });
    // demo seed descriptions in Pusat Arsip ("Contoh nota dinas …")
    document.querySelectorAll(".dg-arc-desc").forEach(p => { if (/^\s*Contoh\b/.test(p.textContent || "")) hide(p); });
  };
  const run = () => { addCss(); if (document.body) fixText(document.body); };
  new MutationObserver(() => run()).observe(document, { subtree: true, childList: true, characterData: true });
  document.addEventListener("DOMContentLoaded", run);
  try { sessionStorage.setItem("alnav-intro-seen", "1"); } catch {}
};
