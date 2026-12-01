/* ALNAV DMS LMS video — storyboard as code (script v3, checked against the app screens of 2.2.x).
   Every beat is anchored to a phrase of the narration: at(scene, phrase) returns the moment that phrase is spoken
   (character→time map from vo/align.py; build-data.js falls back to a linear map before the narration exists).
   Boxes come from the captured shots (shots.json); a few sub-areas without a captured box are given as constants. */
"use strict";
window.buildTimeline = function () {
  const D = window.DATA, plan = {}; for (const p of D.plan) plan[p.id] = p;
  const missing = (window.__missing = []);
  const idx = (p, phrase, nth) => { const T = p.text.toLowerCase(), q = phrase.toLowerCase(); let i = -1; for (let k = 0; k <= nth; k++) { i = T.indexOf(q, i + 1); if (i < 0) break; } return i; };
  const tAt = (p, i) => { const k = i / p.step, k0 = Math.min(Math.floor(k), p.cmap.length - 1), k1 = Math.min(k0 + 1, p.cmap.length - 1); return p.voStart + p.cmap[k0] + (p.cmap[k1] - p.cmap[k0]) * (k - Math.floor(k)); };
  /** start of `phrase` in scene `id` (+off seconds); nth = 0 first occurrence, 1 second ... */
  const at = (id, phrase, off = 0, nth = 0) => { const p = plan[id], i = idx(p, phrase, nth); if (i < 0) { missing.push(id + ": " + phrase); return p.voStart + off; } return tAt(p, i) + off; };
  /** end of sentence n (0-based) of scene id */
  const sEnd = (id, n, off = 0) => { const p = plan[id]; return p.voStart + (p.sents[n] ? p.sents[n].t1 : p.vo) + off; };
  const B = (shot, name) => { const s = D.shots[shot]; if (s && s.boxes && s.boxes[name]) return s.boxes[name]; missing.push("box " + shot + "." + name); return null; };
  const C = (shot, name, dx = 0, dy = 0) => { const b = B(shot, name); return b ? [b[0] + b[2] / 2 + dx, b[1] + b[3] / 2 + dy] : null; };
  const R = (x, y, w, h) => [x, y, w, h];
  const U = (...bs) => { bs = bs.filter(Boolean); if (!bs.length) return null; const x0 = Math.min(...bs.map(b => b[0])), y0 = Math.min(...bs.map(b => b[1])), x1 = Math.max(...bs.map(b => b[0] + b[2])), y1 = Math.max(...bs.map(b => b[1] + b[3])); return [x0, y0, x1 - x0, y1 - y0]; };
  const shot = (t, s, fx = "blur", dur = 0.7) => TL.shots.push({ t, shot: s, fx, dur });
  const cam = (t, box, dur = 1.1, max = 1.8) => TL.cam.push({ t, box, dur, max });
  const spot = (t, box, dur = 0.5) => TL.spot.push({ t, box, dur });
  const cur = (t, p, dur = 0.8, click = false) => { if (p) TL.cursor.push({ t, at: p, dur, click }); };
  const hide = (t) => TL.cursor.push({ t, at: null });
  const call = (t0, t1, title, text, box, side, step, scale) => { if (t1 - t0 < 0.9) t1 = t0 + 0.9; TL.callouts.push({ t0, t1, title, text, box, side, step, scale }); };
  const chap = (t, n, title) => TL.chapters.push({ t, n, title });
  const sheen = (t, dur = 1.0) => TL.sheen.push({ t, dur });
  /** chapter change: wipe to a new screen, camera back to the full view */
  const tr = (t, s, fx = "wipe") => { shot(t, s, fx, fx === "wipe" ? 0.95 : 0.7); cam(t, null, 0.9); spot(t, null, 0.3); hide(t); sheen(t + 0.1, 1.0); };
  /** scroll on the same page to another captured scroll position */
  const scroll = (t, s, dur = 0.9) => { spot(t - 0.05, null, 0.25); shot(t, s, "scroll", dur); };
  /** spotlight hops over list items exactly when each one is named */
  const hops = (id, pairs, lead = 0.14, dur = 0.32) => { for (const [phrase, box, nth] of pairs) spot(at(id, phrase, -lead, nth || 0), box, dur); };

  /* ───────── 0 · pembuka ───────── */
  const I = plan.intro; TL.intro = { t0: I.start, t1: I.end };

  /* ───────── tujuan pembelajaran (ponsel + daftar; bilah bab = kerangka modul) ───────── */
  const T = plan.tujuan, homeShot = D.shots.M4 ? "M4" : "M1";
  chap(T.start, 0, "Tujuan Pembelajaran");
  TL.phone.push({ t: T.start - 0.2, on: true, dur: 1.1, x: 360, y: 108, rot: 10 });
  TL.pshots.push({ t: T.start - 0.2, shot: homeShot, dur: 0 });
  TL.side.push({ t0: T.start + 0.1, t1: T.end - 0.75, x: 900, y: 210, head: "Setelah modul ini, Anda mampu", rows: [
    { t: at("tujuan", "mengakses sistem", -0.15), icon: "1", title: "Mengakses sistem sesuai kewenangan" },
    { t: at("tujuan", "membaca informasi", -0.15), icon: "2", title: "Membaca informasi Dasbor" },
    { t: at("tujuan", "mengelola Logbook", -0.15), icon: "3", title: "Mengelola Logbook jaga" },
    { t: at("tujuan", "melaporkan kondisi", -0.15), icon: "4", title: "Melaporkan kondisi teknis" },
    { t: at("tujuan", "serta mengelola data", -0.1), icon: "5", title: "Mengelola perbekalan, personel, arsip, dan pengumuman" },
  ] });

  /* ───────── 1 · masuk (ponsel) ───────── */
  const M = plan.masuk;
  chap(M.start, 1, "Masuk");
  TL.pshots.push({ t: M.start - 0.3, shot: "M1", dur: 0.55 });
  const tOpen = at("masuk", "Buka alamat"), tEmail = at("masuk", "masukkan email"), tPass = at("masuk", "kata sandi"), tTap = at("masuk", "tombol Masuk"),
    tOk = at("masuk", "Sistem akan menampilkan"), tRole = at("masuk", "sesuai dengan peran"), tSum = at("masuk", "Dengan demikian");
  const pt = (s, n) => { const b = B(s, n); return b ? [b[0] + b[2] / 2, b[1] + b[3] / 2] : [195, 500]; };
  TL.ptaps.push({ t: tEmail - 0.15, at: pt("M1", "email") });
  TL.pshots.push({ t: tEmail + 0.3, shot: "M2", dur: 0.4 });
  TL.ptaps.push({ t: tPass - 0.1, at: pt("M2", "password") });
  TL.pshots.push({ t: tPass + 0.35, shot: "M3", dur: 0.4 });
  TL.ptaps.push({ t: tTap + 0.25, at: pt("M3", "submit") });
  TL.pshots.push({ t: tOk - 0.25, shot: homeShot, dur: 0.7 });
  TL.side.push({ t0: M.start + 0.1, t1: M.end - 0.7, x: 900, y: 170, head: "Langkah masuk", rows: [
    { t: tOpen - 0.15, icon: "1", title: "Buka navyhub.app", text: "Melalui peramban di komputer, tablet, atau ponsel." },
    { t: tEmail - 0.15, icon: "2", title: "Masukkan email & kata sandi", text: "Diberikan oleh Admin kapal, lalu tekan tombol Masuk." },
    { t: tRole - 0.2, icon: "3", title: "Sesuai peran dan departemen", text: "Menu dan data mengikuti kewenangan Anda.", chips: ["OPS", "Mesin", "Elektronika", "Logistik"] },
    { t: tSum - 0.1, icon: "✓", title: "Ringkas dan relevan", text: "Setiap pengguna melihat yang sesuai dengan tugasnya." },
  ] });
  TL.phone.push({ t: M.end - 0.9, on: false, dur: 0.9, x: 200, y: 108, rot: 25 });

  /* ───────── 2 · dasbor ───────── */
  const Dd = plan.dasbor;
  TL.device.push({ t: M.end - 0.8, on: true, dur: 1.2, from: "zoom" });
  shot(M.end - 0.8, "D1", "cut", 0);
  cam(M.end - 0.8, null, 0.1);
  chap(Dd.start, 2, "Dasbor");
  const hero = B("D1", "hero"), dStatus = B("D1", "status"), dBoard = B("D1", "board");
  const dMain = at("dasbor", "Dasbor merupakan"), dTop = at("dasbor", "Pada bagian atas"), dModel = at("dasbor", "model tiga dimensi"), dWith = at("dasbor", "didampingi"),
    dSt = at("dasbor", "Status Kesiapan Kapal"), dOp = at("dasbor", "status operasi"), dNav = at("dasbor", "Selanjutnya, kartu");
  if (hero) TL.ship.push({ t0: M.end - 0.8, t1: dNav - 0.7, box: hero });
  cam(Dd.voStart + 0.2, R(250, 40, 1180, 760), 2.2, 1.1);
  call(dMain + 0.4, dTop - 0.3, "Halaman utama", "Gambaran kondisi kapal secara menyeluruh, dalam satu layar.", B("D1", "clock"), "below");
  cam(dTop - 0.3, hero, 1.1, 1.3); spot(dModel - 0.2, hero);
  call(dModel, dWith - 0.15, "Model 3D kapal", "Memvisualisasikan kondisi kapal sesuai data navigasi.", hero, "below");
  cam(dWith - 0.2, U(dStatus, dBoard), 1.0, 1.5); spot(dSt - 0.2, dStatus, 0.4); spot(dOp - 0.15, dBoard, 0.4);
  call(dSt - 0.1, sEnd("dasbor", 2, 0.3), "Status Kesiapan · Status operasi", "Kesiapan kapal, serta OPERASI atau BINPANG yang sedang berlaku.", U(dStatus, dBoard), "left");
  // Info Navigasi (scroll down the same page)
  const nav = B("D2", "nav"), tNavCard = at("dasbor", "kartu Info Navigasi");
  scroll(dNav - 0.55, "D2", 0.95); cam(dNav - 0.55, nav, 1.15, 1.75); spot(tNavCard - 0.1, nav, 0.4);
  call(tNavCard + 0.1, sEnd("dasbor", 3, 0.15), "Info Navigasi", "Posisi · haluan · kecepatan · kedalaman", nav, "right");
  hops("dasbor", [["posisi,", B("D2", "nav_pos")], ["haluan,", B("D2", "nav_heading")], ["kecepatan,", B("D2", "nav_sog")], ["dan kedalaman.", B("D2", "nav_depth")]]);
  // sumber data: sensor kapal melalui NMEA (label berganti di tempat yang sama, sorotan berpindah ke nilainya)
  const dSrc = at("dasbor", "Seluruh data tersebut"), sGps = at("dasbor", "posisi dari GPS"), sGyro = at("dasbor", "haluan dari giro"), sLog = at("dasbor", "kecepatan dari speed"), sEcho = at("dasbor", "dan kedalaman dari");
  spot(dSrc - 0.1, nav, 0.4);
  call(dSrc + 0.2, sGps - 0.2, "Sensor kapal", "Seluruh data navigasi melalui protokol NMEA.", nav, "right", "SUMBER DATA", 1.12);
  spot(sGps - 0.15, B("D2", "nav_pos"), 0.3); call(sGps - 0.1, sGyro - 0.12, "GPS kapal", "Posisi", nav, "right", "SENSOR · NMEA", 1.3);
  spot(sGyro - 0.15, B("D2", "nav_heading"), 0.3); call(sGyro - 0.1, sLog - 0.12, "Gyro", "Haluan", nav, "right", "SENSOR · NMEA", 1.3);
  spot(sLog - 0.15, B("D2", "nav_sog"), 0.3); call(sLog - 0.1, sEcho - 0.12, "Speed log", "Kecepatan", nav, "right", "SENSOR · NMEA", 1.3);
  spot(sEcho - 0.15, B("D2", "nav_depth"), 0.3); call(sEcho - 0.1, sEnd("dasbor", 4, 0.25), "Echo sounder", "Kedalaman", nav, "right", "SENSOR · NMEA", 1.3);
  // cuaca
  const dW = at("dasbor", "Kartu Cuaca"), dVis = at("dasbor", "sedangkan jarak pandang"), wx = B("D2", "weather");
  cam(dW - 0.4, wx, 1.1, 1.8); spot(dW - 0.1, wx, 0.45);
  call(dW + 0.1, dVis - 0.15, "Cuaca gabungan", "Analisis weather system kapal + data BMKG.", wx, "right", "SUMBER DATA", 1.12);
  spot(dVis + 0.1, B("D2", "weather_vis"), 0.4);
  call(dVis + 0.15, sEnd("dasbor", 5, 0.3), "Jarak pandang", "Mengacu pada data BMKG.", B("D2", "weather_vis"), "right", "SUMBER DATA", 1.12);
  // Informasi Umum (bagian bawah; posisi gulir sama)
  const dLow = at("dasbor", "Pada bagian bawah"), info = B("D3", "info_all"), special = B("D3", "special_order");
  shot(dLow - 0.3, "D3", "fade", 0.4); cam(dLow - 0.3, info, 1.2, 1.2); spot(at("dasbor", "Informasi Umum memuat", -0.1), info, 0.45);
  call(at("dasbor", "Informasi Umum memuat"), sEnd("dasbor", 6, 0.1), "Informasi Umum", "Pengumuman · PHST · Perintah Malam · Perintah Khusus", info, "above");
  hops("dasbor", [["pengumuman,", B("D3", "notices")], ["ringkasan pé", B("D3", "phst_card")], ["Perintah Malam,", B("D3", "night_card")], ["dan Perintah Khusus Komandan", special]]);
  const dPk = at("dasbor", "Perintah Khusus tetap");
  cam(dPk - 0.3, special, 1.0, 1.55); spot(dPk - 0.1, special, 0.4);
  call(dPk, Dd.end - 0.15, "Perintah Khusus Komandan", "Tetap berlaku hingga diubah oleh Komandan.", special, "left");

  /* ───────── 3 · logbook ───────── */
  const L = plan.logbook;
  chap(L.start, 3, "Logbook"); tr(L.start - 0.2, "L0");
  cam(L.voStart + 0.3, R(270, 0, 1160, 400), 2.0, 1.12);
  call(at("logbook", "yang berfungsi"), sEnd("logbook", 0, 0.2), "Logbook", "Pengganti buku jaga konvensional.", B("L0", "tabs"), "right");
  const lFour = at("logbook", "Logbook terdiri");
  cam(lFour - 0.3, R(280, 5, 760, 62), 1.0, 1.7);
  call(lFour + 0.2, sEnd("logbook", 1, 0.25), "Empat bagian", "Jaga Darat · Jaga Laut · Perintah Malam · Arsip Logbook", B("L0", "tabs"), "right");
  hops("logbook", [["Jaga Darat,", B("L0", "tab_darat")], ["Jaga Laut,", B("L0", "tab_laut")], ["Perintah Malam,", B("L0", "tab_malam")], ["dan Arsip Logbook", B("L0", "tab_arsip")]]);
  // Jaga Darat: PHST diunggah Perwira Jaga Darat sebelumnya
  const lJD = at("logbook", "Pada Jaga Darat"), lUp = at("logbook", "diunggah oleh"), upBtn = B("L0", "upload_btn");
  cam(lJD - 0.3, B("L0", "phst_head"), 1.1, 1.15); spot(lJD + 0.1, B("L0", "phst_head"), 0.45);
  cur(lUp - 0.75, C("L0", "upload_btn"), 0.7, true); spot(lUp - 0.15, upBtn, 0.4);
  call(at("logbook", "pé-ha-es-té harian"), sEnd("logbook", 2, 0.2), "PHST harian", "Diunggah oleh Perwira Jaga Darat yang bertugas sebelumnya (PDF atau Word).", upBtn, "left");
  const lSys = at("logbook", "Sistem kemudian"), sums = U(B("L0", "summary_a"), B("L0", "summary_b"), B("L0", "summary_d"));
  hide(lSys - 0.2);
  hops("logbook", [["petugas jaga", B("L0", "crew")], ["ringkasan situasi", B("L0", "summary_a")], ["tugas pokok,", B("L0", "summary_b")], ["dan hal khusus", B("L0", "summary_d")]], 0.14, 0.36);
  call(lSys + 0.3, sEnd("logbook", 3, 0.2), "Ditampilkan otomatis", "Petugas jaga · A Situasi · B Tugas pokok · D Khusus", sums, "below");
  // ceklis Bagian C
  const lC = at("logbook", "Selanjutnya, Perwira Jaga"), lMark = at("logbook", "sebagai terlaksana"), row = B("L1b", "row_0800");
  scroll(lC - 0.45, "L1b", 0.9); cam(lC - 0.45, row, 1.1, 1.2); spot(at("logbook", "setiap kegiatan Bagian C", -0.1), row, 0.45);
  cur(lMark - 0.6, C("L1b", "row_0800_terlaksana"), 0.7, true);
  shot(lMark + 0.3, "L2b", "fade", 0.3);
  call(at("logbook", "menandai setiap"), sEnd("logbook", 4, 0.25), "Ceklis Bagian C", "Tandai setiap kegiatan: Terlaksana atau Tidak Terlaksana.", row, "above");
  // Jaga Laut
  const lJL = at("logbook", "Pada Jaga Laut"), board = B("L3", "board");
  tr(lJL - 0.45, "L3"); cam(lJL + 0.5, board, 1.1, 1.15); spot(lJL + 0.6, board, 0.45);
  call(at("logbook", "ditampilkan pembagian"), sEnd("logbook", 5, 0.2), "Jaga Laut", "Pembagian jaga 24 jam untuk setiap divisi.", board, "above");
  // Perintah Malam
  const lPM = at("logbook", "Pada Perintah Malam"), lAck = at("logbook", "menandainya"), order = B("L4", "order");
  spot(lPM - 0.45, null, 0.25); shot(lPM - 0.4, "L4", "blur", 0.8); hide(lPM - 0.4); cam(lPM - 0.4, order, 1.1, 1.15);
  spot(at("logbook", "membaca perintah", -0.15), B("L4", "order_body"), 0.45);
  cur(lAck - 0.7, C("L4", "ack"), 0.7, true); spot(lAck - 0.2, B("L4", "ack"), 0.35);
  shot(lAck + 0.4, "L4b", "fade", 0.35); spot(lAck + 0.7, B("L4b", "ack_done"), 0.35);
  call(lPM + 0.5, sEnd("logbook", 6, 0.2), "Perintah Malam", "Baca perintah Komandan, lalu tekan Sudah dibaca.", order, "above");
  // Arsip Logbook
  const lAr = at("logbook", "Adapun Arsip"), files = B("L5", "files");
  spot(lAr - 0.45, null, 0.25); shot(lAr - 0.4, "L5", "blur", 0.8); hide(lAr - 0.4); cam(lAr - 0.4, B("L5", "archive"), 1.1, 1.12); spot(lAr + 0.5, files, 0.45);
  call(lAr + 0.5, L.end - 0.15, "Arsip Logbook", "File logbook harian dibuat otomatis pukul 08.00 WIB.", files, "below");

  /* ───────── 4 · kondisi teknis ───────── */
  const K = plan.teknis;
  chap(K.start, 4, "Kondisi Teknis"); tr(K.start - 0.2, "K1");
  const model = B("K1", "model"), form = B("K1", "form");
  cam(K.voStart + 0.2, model, 2.0, 1.12); spot(at("teknis", "melaporkan kerusakan", -0.2), model, 0.5);
  call(at("teknis", "yang digunakan"), sEnd("teknis", 0, 0.2), "Kondisi Teknis", "Laporkan kerusakan langsung pada model 3D kapal.", model, "above");
  const kP = at("teknis", "Prosedurnya"), k1 = at("teknis", "pilih bagian kapal"), k2 = at("teknis", "tuliskan uraian"), k3 = at("teknis", "tentukan tingkat prioritas"), k4 = at("teknis", "lalu tekan Laporkan");
  cam(kP - 0.3, form, 1.1, 1.4); spot(kP, form, 0.45);
  call(kP + 0.2, k1 - 0.2, "Empat langkah", "Ikuti urutan pada formulir.", form, "left", "PROSEDUR");
  cur(k1 - 0.6, C("K1", "form_part"), 0.6, true); spot(k1 - 0.1, B("K1", "form_part"), 0.35); shot(k1 + 0.25, "K1b", "fade", 0.3);
  call(k1 - 0.1, k2 - 0.15, "Pilih bagian kapal", "Pada daftar atau langsung di model 3D.", form, "left", "LANGKAH 1 DARI 4");
  cur(k2 - 0.55, C("K1b", "form_desc"), 0.55, true); spot(k2 - 0.1, B("K1b", "form_desc"), 0.35); shot(k2 + 0.5, "K2", "fade", 0.5);
  call(k2 - 0.1, k3 - 0.15, "Tulis uraian kerusakan", "Jelas dan lengkap.", form, "left", "LANGKAH 2 DARI 4");
  cur(k3 - 0.5, C("K2", "form_prio"), 0.5, true); spot(k3 - 0.1, B("K2", "form_prio"), 0.35);
  call(k3 - 0.1, k4 - 0.15, "Tentukan prioritas", "Rendah, sedang, atau tinggi.", form, "left", "LANGKAH 3 DARI 4");
  cur(k4 - 0.2, C("K2", "form_submit"), 0.55, true); spot(k4, B("K2", "form_submit"), 0.35);
  shot(k4 + 0.7, "K3a", "fade", 0.35); spot(k4 + 1.0, B("K3a", "form_status"), 0.35);
  call(k4 - 0.1, sEnd("teknis", 1, 0.35), "Tekan Laporkan", "Laporan tersimpan.", form, "left", "LANGKAH 4 DARI 4");
  const kL = at("teknis", "Laporan langsung tampil"), newItem = B("K3", "new_item");
  hide(kL - 0.5); scroll(kL - 0.45, "K3", 0.9); cam(kL - 0.45, B("K3", "list"), 1.1, 1.12); spot(at("teknis", "daftar Kerusakan Terbuka", -0.2), newItem, 0.45);
  call(kL + 0.3, sEnd("teknis", 2, 0.2), "Kerusakan Terbuka", "Laporan baru langsung tampil untuk ditindaklanjuti.", newItem, "below");
  // Laporan Kesiapan
  const kR = at("teknis", "Selain itu"), kKnown = at("teknis", "yang selanjutnya"), summary = B("R1b", "summary");
  tr(kR - 0.4, "R1b"); cam(kR + 0.55, U(summary, B("R1b", "waiting_list")), 1.1, 1.12); spot(at("teknis", "Laporan Kesiapan harian", -0.2), summary, 0.45);
  call(at("teknis", "setiap departemen menyampaikan"), kKnown - 0.15, "Laporan Kesiapan", "Disampaikan setiap departemen, setiap hari.", summary, "below");
  const rA = R(301, 272, 328, 600), rB = R(687, 272, 328, 600);
  scroll(kKnown - 0.35, "R1", 0.9); cam(kKnown - 0.35, R(290, 250, 740, 520), 1.1, 1.3); spot(kKnown + 0.45, rA, 0.4); spot(at("teknis", "diketahui oleh Komandan", -0.25), rB, 0.45);
  call(kKnown + 0.45, K.end - 0.15, "Diajukan → Diketahui Komandan", "Setelah diketahui Komandan, laporan terkunci.", rB, "right");

  /* ───────── 5 · stock ───────── */
  const S = plan.stock;
  chap(S.start, 5, "Stock"); tr(S.start - 0.2, "S1");
  cam(S.voStart + 0.2, R(270, 20, 1160, 620), 2.0, 1.1); spot(at("stock", "mengelola perbekalan", -0.3), B("S1", "stats"), 0.45);
  call(at("stock", "yang digunakan"), sEnd("stock", 0, 0.2), "Stok & Logistik", "Saldo dihitung otomatis dari catatan masuk/keluar.", B("S1", "stats"), "below");
  const sG = at("stock", "Persediaan disajikan"), groups = B("S2", "groups");
  scroll(sG - 0.45, "S2", 0.9); cam(sG - 0.45, groups, 1.1, 1.2); spot(at("stock", "per kelompok", -0.15), groups, 0.45);
  call(sG + 0.3, sEnd("stock", 1, 0.2), "Tujuh kelompok", "Bahan bakar · air tawar · bahan basah · bahan kering · amunisi · medis · suku cadang", groups, "below");
  // catat masuk/keluar
  const sC = at("stock", "Setiap penerimaan"), sSave = at("stock", "agar data"), dlg = B("S3", "dialog");
  scroll(sC - 0.95, "S1", 0.8); cam(sC - 0.95, null, 0.8); cur(sC - 0.8, C("S1", "catat_btn"), 0.65, true);
  shot(sC + 0.05, "S3", "blur", 0.6); cam(sC + 0.05, R(400, 16, 640, 450), 0.9, 1.35);
  spot(at("stock", "penerimaan dan pemakaian", 0.35), B("S3", "field_type"), 0.4); spot(at("stock", "perlu dicatat", -0.1), B("S3", "field_qty"), 0.4);
  call(sC + 0.5, sSave + 0.75, "Catat masuk/keluar", "Pilih barang, jenis, dan jumlah, lalu Simpan.", R(400, 100, 640, 300), "right");
  cam(sSave - 0.75, R(400, 430, 640, 454), 0.7, 1.35); cur(sSave - 0.3, C("S3", "save_btn"), 0.6, true); spot(sSave + 0.1, B("S3", "save_btn"), 0.3);
  shot(sSave + 0.75, "S4", "blur", 0.7); hide(sSave + 0.8); cam(sSave + 0.75, R(280, 23, 1144, 420), 1.0, 1.15); spot(sSave + 1.2, B("S4", "new_row"), 0.4);
  call(sSave + 1.2, sEnd("stock", 2, 0.3), "Tercatat", "Riwayat masuk/keluar bertambah.", B("S4", "new_row"), "below");
  // saldo tangki
  const sT = at("stock", "Saldo tangki"), gauges = U(B("S5", "gauge_bbm"), B("S5", "gauge_water")), sAuto = at("stock", "diperbarui secara otomatis");
  scroll(sT - 0.5, "S5", 0.9); cam(sT - 0.5, null, 0.9); spot(sT, B("S5", "status_msg"), 0.4);
  cam(at("stock", "tangki bahan bakar", 0.25), gauges, 1.0, 1.5);
  spot(at("stock", "tangki bahan bakar", 0.5), B("S5", "gauge_bbm"), 0.4); spot(at("stock", "air tawar diperbarui", -0.15), B("S5", "gauge_water"), 0.4);
  call(sAuto, S.end - 0.15, "Saldo tangki otomatis", "Air tawar: 5.620 → 7.620 liter setelah dicatat masuk 2.000 liter.", gauges, "left");

  /* ───────── 6 · personnel ───────── */
  const P = plan.personnel, pList = R(301, 398, 1102, 492), pRank = R(676, 398, 165, 492);
  chap(P.start, 6, "Personnel"); tr(P.start - 0.2, "P1");
  cam(P.voStart + 0.2, R(270, 230, 1160, 660), 2.0, 1.12); spot(at("personnel", "daftar awak kapal", -0.2), pList, 0.45);
  call(at("personnel", "yang memuat"), sEnd("personnel", 0, 0.2), "Personnel", "Daftar seluruh awak kapal.", R(301, 340, 520, 44), "above");
  const pU = at("personnel", "Daftar ini tersusun");
  spot(at("personnel", "berdasarkan pangkat", -0.3), pRank, 0.45);
  call(pU + 0.2, sEnd("personnel", 1, 0.25), "Urut pangkat otomatis", "Pangkat tertinggi di atas.", pRank, "right");
  const pS = at("personnel", "Untuk mencari"), pType = at("personnel", "ketikkan");
  cam(pS - 0.3, R(280, 246, 1144, 330), 1.1, 1.2); cur(pType - 0.65, C("P1", "search"), 0.6, true); spot(pType - 0.15, B("P1", "search"), 0.35);
  shot(pType + 0.45, "P2", "fade", 0.4); spot(pType + 1.1, B("P2", "first_row"), 0.4); hide(pType + 1.2);
  call(pType + 0.3, P.end - 0.15, "Cari personel", "Ketik nama, pangkat, NRP, atau jabatan.", B("P2", "first_row"), "below");

  /* ───────── 7 · archive ───────── */
  const A = plan.archive, aRows = U(B("A1", "row_rahasia"), B("A1", "row_terbatas")), sifat = B("A2", "field_sifat");
  chap(A.start, 7, "Archive"); tr(A.start - 0.2, "A1");
  cam(A.voStart + 0.2, R(270, 140, 1160, 620), 2.0, 1.1); spot(at("archive", "surat, nota dinas", -0.3), aRows, 0.45);
  call(at("archive", "yaitu tempat"), sEnd("archive", 0, 0.2), "Pusat Arsip", "Surat, nota dinas, laporan, dan dokumen kapal lainnya.", aRows, "above");
  const aU = at("archive", "Saat mengunggah"), aS = at("archive", "pilih sifat dokumen");
  cur(aU - 0.8, C("A1", "add_btn"), 0.65, true); spot(aU - 0.35, B("A1", "add_btn"), 0.3);
  shot(aU + 0.0, "A2", "blur", 0.6); spot(aU + 0.02, null, 0.2); cam(aU + 0.0, R(360, 380, 720, 380), 1.0, 1.35); hide(aU + 0.3);
  spot(aS - 0.1, sifat, 0.4);
  call(aS, sEnd("archive", 1, 0.15), "Sifat dokumen", "Biasa · Terbatas · Rahasia", sifat, "above");
  hops("archive", [["Biasa,", R(379, 584, 222, 48)], ["Terbatas,", R(609, 584, 222, 48)], ["atau Rahasia", B("A2", "sifat_rahasia")]]);
  const aR = at("archive", "Perlu diperhatikan");
  spot(at("archive", "dokumen Rahasia hanya", -0.2), U(B("A2", "sifat_rahasia"), B("A2", "sifat_hint")), 0.4);
  call(aR + 0.2, sEnd("archive", 2, 0.2), "Rahasia", "Hanya dapat diakses Admin, Komandan, dan pengunggahnya.", sifat, "above", "PERLU DIPERHATIKAN");
  const aT = at("archive", "Oleh karena itu"), rowR = B("A1", "row_rahasia");
  spot(aT - 0.45, null, 0.25); shot(aT - 0.4, "A1", "blur", 0.8); cam(aT - 0.4, rowR, 1.1, 1.3); spot(aT + 0.4, B("A1", "badge_rahasia"), 0.4);
  call(aT + 0.2, A.end - 0.15, "Tentukan dengan cermat", "Sifat dokumen menentukan siapa yang dapat mengaksesnya.", rowR, "below", "CATATAN PENTING");

  /* ───────── 8 · pengumuman (dibuat dari Dasbor · Informasi Umum) ───────── */
  const N = plan.pengumuman, notices = B("D3", "notices");
  chap(N.start, 8, "Pengumuman"); tr(N.start - 0.2, "D3");
  cam(N.voStart + 0.1, B("D3", "info_all"), 1.6, 1.2); spot(at("pengumuman", "menyampaikan informasi", -0.3), notices, 0.45);
  call(at("pengumuman", "yang digunakan"), sEnd("pengumuman", 0, 0.2), "Pengumuman", "Informasi penting untuk seluruh awak.", notices, "right");
  const nD = at("pengumuman", "Pengumuman dibuat melalui"), nI = at("pengumuman", "pada bagian Informasi Umum"), link = B("D3", "all_notices_link"), createBtn = B("N0", "create_btn");
  cur(nD + 0.1, C("D3", "all_notices_link"), 0.7, true); spot(nD + 0.3, link, 0.35);
  call(nD + 0.3, nI - 0.4, "Dibuat dari Dasbor", "Buka Semua pengumuman.", link, "right");
  scroll(nI - 0.3, "N0", 0.8); cam(nI - 0.3, B("N0", "notices_card"), 1.0, 1.2); spot(nI + 0.5, createBtn, 0.35);
  call(nI + 0.5, sEnd("pengumuman", 1, 0.3), "Buat pengumuman", "Di bagian Informasi Umum pada Dasbor.", createBtn, "left");
  cur(sEnd("pengumuman", 1, -0.4), C("N0", "create_btn"), 0.6, true);
  const nC = at("pengumuman", "Pengumuman cukup dibuat"), nOne = at("pengumuman", "satu kali"), nShow = at("pengumuman", "dan akan langsung tampil"), nDlg = B("N1", "dialog");
  spot(nC - 0.15, null, 0.2); shot(nC - 0.1, "N1", "blur", 0.6); cam(nC - 0.1, nDlg, 1.0, 1.25); spot(nC + 0.5, B("N1", "field_title"), 0.35);
  call(nC + 0.4, nShow - 0.3, "Tulis satu kali", "Judul dan isi, lalu Terbitkan.", nDlg, "right");
  cur(nOne - 0.1, C("N1", "save_btn"), 0.65, true); spot(nOne + 0.25, B("N1", "save_btn"), 0.3);
  spot(nShow - 0.25, null, 0.2); shot(nShow - 0.2, "N2", "blur", 0.8); hide(nShow - 0.2); cam(nShow - 0.2, B("N2", "notices"), 1.1, 1.5); spot(nShow + 0.55, B("N2", "new_notice"), 0.4);
  call(nShow + 0.55, N.end - 0.15, "Langsung tampil di Dasbor", "Terlihat oleh setiap awak kapal.", B("N2", "new_notice"), "right");

  /* ───────── rangkuman: perangkat bergeser ke kiri dan memutar ulang tiap modul; butir rangkuman tumbuh di kanan ───────── */
  const Rk = plan.rangkuman;
  chap(Rk.start, 0, "Rangkuman");
  TL.device.push({ t: Rk.start - 0.3, on: true, dur: 1.3, s: 0.64, dx: -420 });
  cam(Rk.start - 0.3, null, 0.9); spot(Rk.start - 0.3, null, 0.3); hide(Rk.start - 0.3);
  const rD = at("rangkuman", "Dasbor menyajikan"), rL = at("rangkuman", "Logbook mendokumentasikan"), rK = at("rangkuman", "Kondisi Teknis dan"), rP = at("rangkuman", "Personnel, Archive");
  shot(rD - 0.35, "D1", "blur", 0.7); shot(rL - 0.3, "L0", "blur", 0.7); shot(rK - 0.3, "K1", "blur", 0.7); shot((rK + rP) / 2, "S1", "blur", 0.7);
  shot(rP - 0.3, "P1", "blur", 0.7); shot(rP + (Rk.end - rP) * 0.36, "A1", "blur", 0.7); shot(rP + (Rk.end - rP) * 0.7, "N2", "blur", 0.7);
  TL.side.push({ t0: Rk.start + 0.85, t1: Rk.end - 0.6, x: 1090, y: 250, head: "Rangkuman", rows: [
    { t: rD - 0.1, icon: "✓", title: "Dasbor", text: "Gambaran kondisi kapal." },
    { t: rL - 0.1, icon: "✓", title: "Logbook", text: "Dokumentasi kegiatan jaga." },
    { t: rK - 0.1, icon: "✓", title: "Kondisi Teknis · Stock", text: "Mendukung kesiapan materiil." },
    { t: rP - 0.1, icon: "✓", title: "Personnel · Archive · Pengumuman", text: "Menunjang administrasi sehari-hari." },
  ] });

  /* ───────── penutup ───────── */
  const Z = plan.penutup, tHelp = at("penutup", "apabila mengalami");
  chap(Z.start - 0.1, 0, "");
  TL.device.push({ t: Z.start - 0.2, on: false, dur: 1.0, from: "zoom" });
  TL.home = { t0: Z.start + 0.1, t1: tHelp - 0.2, x: 560, y: 108 };
  TL.side.push({ t0: Z.start + 0.4, t1: tHelp - 0.3, x: 1080, y: 330, head: "Langkah akhir", rows: [
    { t: Z.voStart, icon: "✓", title: "Pasang di layar utama", text: "Akses cepat, seperti aplikasi." },
    { t: at("penutup", "Jaga kerahasiaan", -0.1), icon: "✓", title: "Jaga kerahasiaan akun", text: "Jangan bagikan kata sandi Anda." },
  ] });
  TL.outro = { t0: tHelp - 0.1 };
  TL.end = Z.end;

  /* ───────── rapikan: urutkan kunci dan cegah gerakan yang saling menimpa ───────── */
  const byT = (a, b) => a.t - b.t;
  for (const k of ["shots", "cam", "spot", "cursor", "chapters", "phone", "pshots", "ptaps", "device", "sheen"]) TL[k] = TL[k].map((x, i) => [x, i]).sort((a, b) => byT(a[0], b[0]) || a[1] - b[1]).map(x => x[0]);
  const fit = (arr, min) => { for (let i = 0; i + 1 < arr.length; i++) { const gap = arr[i + 1].t - arr[i].t; if (arr[i].dur !== undefined && arr[i].dur > gap) arr[i].dur = Math.max(min, gap - 0.02); } };
  fit(TL.cam, 0.3); fit(TL.spot, 0.15); fit(TL.shots, 0.2); fit(TL.cursor.filter(c => c.at), 0.25);
  TL.callouts.sort((a, b) => a.t0 - b.t0);
  for (let i = 0; i + 1 < TL.callouts.length; i++) if (TL.callouts[i].t1 > TL.callouts[i + 1].t0 - 0.05) TL.callouts[i].t1 = Math.max(TL.callouts[i].t0 + 0.6, TL.callouts[i + 1].t0 - 0.05);
  if (missing.length) console.error("timeline: missing anchors/boxes: " + missing.join(" | "));
};
