/* ALNAV DMS LMS video — storyboard as code. Every beat is anchored to a phrase of the narration (plan from build-data.js),
   so pictures and voice stay in sync whatever the voice's pace. Boxes come from the captured shots (shots.json). */
"use strict";
window.buildTimeline = function () {
  const D = window.DATA, plan = {}; for (const p of D.plan) plan[p.id] = p;
  const at = (id, phrase, off = 0) => {
    const p = plan[id], i = p.text.toLowerCase().indexOf(phrase.toLowerCase());
    return (i < 0 ? p.voStart : p.voStart + p.vo * (i / p.text.length)) + off;
  };
  const B = (shot, name) => { const s = D.shots[shot]; return s && s.boxes && s.boxes[name] ? s.boxes[name] : null; };
  const C = (shot, name, dx = 0, dy = 0) => { const b = B(shot, name); return b ? [b[0] + b[2] / 2 + dx, b[1] + b[3] / 2 + dy] : null; };
  const shot = (t, s, fx = "blur", dur = 0.7) => TL.shots.push({ t, shot: s, fx, dur });
  const cam = (t, box, dur = 1.1, max = 1.8) => TL.cam.push({ t, box, dur, max });
  const spot = (t, box, dur = 0.55) => TL.spot.push({ t, box, dur });
  const cur = (t, p, dur = 0.8, click = false) => { if (p) TL.cursor.push({ t, at: p, dur, click }); };
  const hide = (t) => TL.cursor.push({ t, at: null });
  const call = (t0, t1, title, text, box, side, step) => TL.callouts.push({ t0, t1, title, text, box, side, step });
  const chap = (t, n, title) => TL.chapters.push({ t, n, title });
  const sheen = (t, dur = 1.0) => TL.sheen.push({ t, dur });
  const tr = (t, s, fx = "wipe") => { shot(t, s, fx, fx === "wipe" ? 0.95 : 0.7); cam(t, null, 0.9); spot(t, null, 0.3); hide(t); sheen(t + 0.1, 1.0); };

  /* 0 · pembuka */
  const I = plan.intro; TL.intro = { t0: I.start, t1: I.end };

  /* tujuan pembelajaran (ponsel + daftar) — the chapter bar appears as the course outline */
  const T = plan.tujuan, homeShot = D.shots.M4 ? "M4" : "M1";
  chap(T.start, 0, "Tujuan Pembelajaran");
  TL.phone.push({ t: T.start - 0.2, on: true, dur: 1.1, x: 360, y: 108, rot: 10 });
  TL.pshots.push({ t: T.start - 0.2, shot: homeShot, dur: 0 });
  TL.side.push({ t0: T.start + 0.1, t1: T.end - 0.75, x: 900, y: 210, head: "Setelah modul ini, Anda mampu", rows: [
    { t: at("tujuan", "mengakses sistem"), icon: "1", title: "Mengakses sistem sesuai kewenangan" },
    { t: at("tujuan", "membaca informasi"), icon: "2", title: "Membaca informasi Dasbor" },
    { t: at("tujuan", "mengelola Logbook"), icon: "3", title: "Mengelola Logbook jaga" },
    { t: at("tujuan", "melaporkan kondisi"), icon: "4", title: "Melaporkan kondisi teknis" },
    { t: at("tujuan", "mengelola data"), icon: "5", title: "Mengelola perbekalan, personel, arsip, dan pengumuman" },
  ] });

  /* 1 · masuk (ponsel) */
  const M = plan.masuk;
  chap(M.start, 1, "Masuk");
  TL.pshots.push({ t: M.start - 0.3, shot: "M1", dur: 0.55 });
  const tEmail = at("masuk", "Masukkan email"), tPass = at("masuk", "kata sandi"), tTap = at("masuk", "tombol Masuk"), tOk = at("masuk", "Sistem akan menampilkan"), tRole = at("masuk", "sesuai dengan peran");
  const pt = (s, n) => { const b = B(s, n); return b ? [b[0] + b[2] / 2, b[1] + b[3] / 2] : [195, 500]; };
  TL.ptaps.push({ t: tEmail - 0.2, at: pt("M1", "email") });
  TL.pshots.push({ t: tEmail + 0.35, shot: "M2", dur: 0.45 });
  TL.ptaps.push({ t: tPass - 0.1, at: pt("M2", "password") });
  TL.pshots.push({ t: tPass + 0.4, shot: "M3", dur: 0.4 });
  TL.ptaps.push({ t: tTap, at: pt("M3", "submit") });
  TL.pshots.push({ t: tOk - 0.2, shot: homeShot, dur: 0.7 });
  TL.side.push({ t0: M.start + 0.1, t1: M.end - 0.7, x: 900, y: 270, head: "Langkah", rows: [
    { t: at("masuk", "buka"), icon: "1", title: "Buka navyhub.app", text: "Lewat peramban di komputer, tablet, atau ponsel." },
    { t: tEmail, icon: "2", title: "Masukkan email & kata sandi", text: "Diberikan oleh Admin kapal, lalu tekan tombol Masuk." },
    { t: tRole, icon: "3", title: "Sesuai peran Anda", text: "Menu dan data mengikuti peran dan departemen.", chips: ["OPS", "Mesin", "Elektronika", "Logistik"] },
  ] });
  TL.phone.push({ t: M.end - 0.9, on: false, dur: 0.9, x: 200, y: 108, rot: 25 });

  /* 2 · dasbor */
  const Dd = plan.dasbor;
  TL.device.push({ t: M.end - 0.8, on: true, dur: 1.2, from: "zoom" });
  shot(M.end - 0.8, "D1", "cut", 0);
  cam(M.end - 0.8, null, 0.1);
  chap(Dd.start, 2, "Dasbor");
  const hero = B("D1", "hero");
  if (hero) TL.ship.push({ t0: M.end - 0.8, t1: at("dasbor", "Perintah Khusus") + 0.4, box: hero });
  const tSt = at("dasbor", "Status Kesiapan"), tOp = at("dasbor", "status operasi"), tPk = at("dasbor", "Perintah Khusus");
  cam(Dd.voStart, hero, 2.2, 1.18);
  call(at("dasbor", "menyajikan gambaran"), tSt - 0.2, "Dasbor", "Gambaran kondisi kapal secara menyeluruh, dalam satu layar.", hero, "right");
  cam(tSt - 0.3, B("D1", "status"), 1.1, 1.55); spot(tSt - 0.1, B("D1", "status"));
  call(tSt, tOp - 0.15, "Status Kesiapan Kapal", "Ringkasan kesiapan seluruh departemen.", B("D1", "status"), "left");
  cam(tOp - 0.3, B("D1", "board"), 1.0, 1.55); spot(tOp - 0.1, B("D1", "board"));
  call(tOp, tPk - 0.2, "Status operasi", "OPERASI atau BINPANG.", B("D1", "board"), "left");
  shot(tPk - 0.35, "D3", "blur", 0.8); cam(tPk - 0.35, B("D3", "special_order"), 1.1, 1.6); spot(tPk + 0.3, B("D3", "special_order"));
  const tNav = at("dasbor", "Info Navigasi");
  call(tPk + 0.3, tNav - 0.2, "Perintah Khusus Komandan", "Berlaku hingga diubah oleh Komandan.", B("D3", "special_order"), "left");
  shot(tNav - 0.45, "D2", "wipe", 0.95); sheen(tNav - 0.4); cam(tNav - 0.45, B("D2", "nav"), 1.1, 1.5); spot(tNav + 0.2, B("D2", "nav"));
  call(tNav + 0.2, at("dasbor", "sensor kapal") - 0.15, "Info Navigasi", "Posisi · haluan · kecepatan · kedalaman", B("D2", "nav"), "right");
  call(at("dasbor", "sensor kapal"), at("dasbor", "Kartu Cuaca") - 0.2, "Dari sensor kapal (NMEA)", "Posisi: GPS kapal · Haluan: gyro · Kecepatan: speed log · Kedalaman: echo sounder", B("D2", "nav"), "right", "SUMBER DATA");
  cur(at("dasbor", "posisi") - 0.4, C("D2", "nav_pos"), 0.7);
  cur(at("dasbor", "haluan") - 0.4, C("D2", "nav_heading"), 0.6);
  cur(at("dasbor", "kecepatan") - 0.4, C("D2", "nav_sog"), 0.6);
  cur(at("dasbor", "kedalaman") - 0.4, C("D2", "nav_depth"), 0.6);
  cur(at("dasbor", "GPS kapal") - 0.35, C("D2", "nav_pos"), 0.6);
  cur(at("dasbor", "dari giro") - 0.3, C("D2", "nav_heading"), 0.5);
  cur(at("dasbor", "speed log") - 0.3, C("D2", "nav_sog"), 0.5);
  cur(at("dasbor", "echo sounder") - 0.3, C("D2", "nav_depth"), 0.5);
  const tW = at("dasbor", "Kartu Cuaca"), tV = at("dasbor", "jarak pandang"), t3d = at("dasbor", "Model tiga dimensi");
  hide(tW - 0.3); cam(tW - 0.35, B("D2", "weather"), 1.1, 1.6); spot(tW - 0.1, B("D2", "weather"));
  call(tW, tV - 0.1, "Cuaca gabungan", "Analisis weather system kapal + BMKG.", B("D2", "weather"), "right", "SUMBER DATA");
  spot(tV - 0.2, B("D2", "weather_vis"));
  call(tV, t3d - 0.25, "Jarak pandang", "Menurut BMKG.", B("D2", "weather_vis"), "right");
  shot(t3d - 0.4, "D1", "blur", 0.8); cam(t3d - 0.4, hero, 1.2, 1.35); spot(t3d - 0.4, null);
  if (hero) TL.ship.push({ t0: t3d - 0.4, t1: Dd.end + 0.6, box: hero });
  call(t3d + 0.2, Dd.end - 0.1, "Model 3D kapal", "Bergerak mengikuti data navigasi.", hero, "right");

  /* 3 · logbook */
  const L = plan.logbook;
  chap(L.start, 3, "Logbook"); tr(L.start - 0.2, "L1");
  const tJD = at("logbook", "Pada Jaga Darat"), tUp = at("logbook", "unggah"), tRs = at("logbook", "Ringkasan"), tCk = at("logbook", "mencentang");
  const tDua = at("logbook", "dua bagian");
  spot(tDua - 0.2, B("L1", "date"));
  call(tDua, tJD - 0.15, "Pengganti buku jaga", "Dua bagian: Jaga Darat · Jaga Laut", B("L1", "date"), "below");
  spot(tJD, B("L1", "phst_head"));
  call(tJD, tUp - 0.1, "Jaga Darat", "PHST harian: perwira, bintara, caraka, tenue.", B("L1", "phst_head"), "below");
  cur(tUp - 0.7, C("L1", "upload_btn"), 0.7, true); spot(tUp - 0.1, B("L1", "upload_btn"));
  call(tUp + 0.1, tRs - 0.1, "PHST harian", "Diunggah oleh Perwira Jaga Darat sebelumnya (PDF atau Word).", B("L1", "upload_btn"), "below");
  hide(tRs - 0.3);
  spot(tRs, B("L1", "summary_a")); spot(tRs + 1.4, B("L1", "summary_b"));
  call(tRs, tCk - 0.1, "Ringkasan otomatis", "A · Situasi   B · Tugas pokok   D · Khusus", B("L1", "summary_a"), "below");
  cam(tCk - 0.4, B("L1", "row_0800"), 1.1, 1.45); spot(tCk - 0.1, B("L1", "row_0800"));
  cur(tCk, C("L1", "row_0800_terlaksana"), 0.8, true);
  shot(tCk + 0.9, "L2", "fade", 0.3);
  call(tCk + 0.1, at("logbook", "Pada Jaga Laut") - 0.15, "Ceklis Bagian C", "Tandai Terlaksana saat kegiatan selesai.", B("L1", "row_0800"), "above");
  const tJL = at("logbook", "Pada Jaga Laut"), tPM = at("logbook", "Perintah Malam");
  tr(tJL - 0.4, "L3"); cam(tJL, B("L3", "board"), 1.1, 1.45); spot(tJL + 0.4, B("L3", "board"));
  call(tJL + 0.3, tPM - 0.15, "Jaga Laut", "Pembagian jaga per divisi.", B("L3", "board"), "right");
  shot(tPM - 0.35, "L4", "blur", 0.8); cam(tPM - 0.35, B("L4", "order"), 1.1, 1.5); spot(tPM + 0.3, B("L4", "order"));
  call(tPM + 0.3, L.end - 0.1, "Perintah Malam", "Dibaca para perwira, lalu ditandai telah dibaca.", B("L4", "order"), "right");
  const tAck = at("logbook", "ditandai");
  if (B("L4", "ack")) { cur(tAck - 0.6, C("L4", "ack"), 0.7, true); spot(tAck - 0.3, B("L4", "ack")); }
  if (D.shots.L4b) { shot(tAck + 0.35, "L4b", "fade", 0.35); if (B("L4b", "ack_done")) spot(tAck + 0.6, B("L4b", "ack_done")); }

  /* 4 · kondisi teknis */
  const K = plan.teknis;
  chap(K.start, 4, "Kondisi Teknis"); tr(K.start - 0.2, "K1");
  const tLk = at("teknis", "melaporkan kerusakan"), tPp = at("teknis", "pilih peralatan"), tPr = at("teknis", "prioritas"), tUr = at("teknis", "uraian"), tTk = at("teknis", "tekan Laporkan");
  spot(K.voStart + 0.2, B("K1", "model_card") || B("K1", "model"));
  cam(tLk - 0.2, B("K1", "form") ? [B("K1", "model")[0], B("K1", "form")[1], B("K1", "form")[0] + B("K1", "form")[2] - B("K1", "model")[0], B("K1", "form")[3]] : null, 1.1, 1.4);
  spot(tLk, B("K1", "form"));
  call(tLk, tPp - 0.1, "Lapor kerusakan", "Langsung dari model 3D kapal.", B("K1", "model"), "below");
  cur(tPp - 0.5, C("K1", "form_part"), 0.7, true); spot(tPp, B("K1", "form_part"));
  shot(tPp + 0.6, "K2", "fade", 0.35);
  cur(tPr - 0.5, C("K2", "form_prio"), 0.6, true); spot(tPr, B("K2", "form_prio"));
  cur(tUr - 0.5, C("K2", "form_desc"), 0.6, true); spot(tUr, B("K2", "form_desc"));
  call(tPp, tTk - 0.1, "Pilih · Prioritas · Uraian · Laporkan", "Tulis uraian kerusakan secara jelas dan lengkap.", B("K2", "form"), "left", "4 LANGKAH");
  cur(tTk - 0.5, C("K2", "form_submit"), 0.6, true); spot(tTk, B("K2", "form_submit"));
  const tLl = at("teknis", "Laporan akan"), tLK = at("teknis", "Laporan Kesiapan");
  if (D.shots.K3a) { shot(tTk + 0.4, "K3a", "fade", 0.35); if (B("K3a", "form_status")) spot(tTk + 0.6, B("K3a", "form_status")); }
  shot(tLl - 0.35, "K3", "blur", 0.8); cam(tLl - 0.35, B("K3", "list"), 1.1, 1.5); spot(tLl + 0.2, B("K3", "new_item")); hide(tLl - 0.3);
  call(tLl + 0.2, tLK - 0.15, "Laporan terkirim", "Diterima Komandan dan departemen terkait untuk segera ditindaklanjuti.", B("K3", "new_item"), "below");
  tr(tLK - 0.45, "R1"); cam(tLK, B("R1", "reports"), 1.1, 1.4);
  spot(tLK + 0.4, B("R1", "item_diajukan")); spot(at("teknis", "diketahui"), B("R1", "item_diketahui"));
  call(tLK + 0.4, K.end - 0.1, "Laporan Kesiapan", "Diajukan → Diketahui Komandan.", B("R1", "reports"), "right");

  /* 5 · stock */
  const S = plan.stock;
  chap(S.start, 5, "Stock"); tr(S.start - 0.2, "S1");
  const tKl = at("stock", "berdasarkan kelas"), tPn = at("stock", "Setiap penerimaan"), tSd = at("stock", "saldo tangki");
  spot(S.voStart, B("S1", "stats"));
  shot(tKl - 0.3, "S2", "blur", 0.8); cam(tKl - 0.3, B("S2", "groups"), 1.1, 1.5); spot(tKl + 0.3, B("S2", "groups"));
  call(tKl + 0.3, tPn - 0.15, "Dikelompokkan", "Bahan bakar, air tawar, makanan, amunisi, medis, suku cadang.", B("S2", "groups"), "below");
  shot(tPn - 0.35, "S3", "blur", 0.8); cam(tPn - 0.35, B("S3", "dialog"), 1.1, 1.35); spot(tPn + 0.2, B("S3", "field_qty"));
  call(tPn + 0.2, tSd - 0.15, "Catat penerimaan & pemakaian", "Agar data persediaan selalu akurat.", B("S3", "dialog"), "right");
  cur(tPn + 0.9, C("S3", "save_btn"), 0.7, true);
  if (B("S4", "new_row")) { shot(tPn + 1.9, "S4", "blur", 0.7); cam(tPn + 1.9, B("S4", "history"), 1.0, 1.4); spot(tPn + 2.3, B("S4", "new_row")); hide(tPn + 2.0); }
  shot(tSd - 0.4, "S1", "blur", 0.8); cam(tSd - 0.4, B("S1", "tanks"), 1.1, 1.45); spot(tSd + 0.2, B("S1", "gauge_bbm")); spot(tSd + 1.6, B("S1", "gauge_water")); hide(tSd - 0.4);
  call(tSd + 0.2, S.end - 0.1, "Saldo tangki otomatis", "BBM dan air tawar diperbarui dari catatan, tanpa perhitungan manual.", B("S1", "tanks"), "left");

  /* 6 · personnel */
  const P = plan.personnel;
  chap(P.start, 6, "Personnel"); tr(P.start - 0.2, "P1");
  const tTr = at("personnel", "tersusun"), tCr = at("personnel", "ketikkan");
  spot(tTr - 0.2, B("P1", "list"));
  call(tTr - 0.2, tCr - 0.1, "Urut pangkat", "Daftar awak kapal tersusun secara otomatis.", B("P1", "list"), "right");
  cur(tCr - 0.6, C("P1", "search"), 0.6, true); spot(tCr - 0.2, B("P1", "search"));
  shot(tCr + 0.5, "P2", "fade", 0.35); spot(tCr + 0.9, B("P2", "first_row")); hide(tCr + 0.9);
  call(tCr + 0.2, P.end - 0.1, "Cari personel", "Ketikkan nama, pangkat, atau jabatan.", B("P2", "first_row"), "right");

  /* 7 · archive */
  const A = plan.archive;
  chap(A.start, 7, "Archive"); tr(A.start - 0.2, "A1");
  const tSf = at("archive", "pilih sifat"), tRh = at("archive", "Dokumen Rahasia"), tTip = at("archive", "Karena itu");
  spot(A.voStart + 0.3, B("A1", "row_terbatas"));
  call(A.voStart + 0.3, tSf - 0.6, "Arsip digital", "Surat, nota dinas, dan laporan kapal.", B("A1", "row_terbatas"), "below");
  cur(tSf - 1.1, C("A1", "add_btn"), 0.6, true);
  shot(tSf - 0.4, "A2", "blur", 0.8); cam(tSf - 0.4, B("A2", "dialog"), 1.1, 1.3);
  cur(tSf + 0.2, C("A2", "field_sifat"), 0.7, true); spot(tSf + 0.4, B("A2", "field_sifat"));
  call(tSf + 0.4, tRh - 0.15, "Sifat dokumen", "Biasa · Terbatas · Rahasia", B("A2", "field_sifat"), "right");
  spot(tRh, B("A2", "sifat_hint"));
  call(tRh, tTip - 0.5, "Rahasia", "Hanya dapat diakses Admin, Komandan, dan pengunggah.", B("A2", "sifat_hint"), "right");
  shot(tTip - 0.5, "A1", "blur", 0.8); cam(tTip - 0.5, B("A1", "row_rahasia"), 1.0, 1.5); spot(tTip - 0.1, B("A1", "badge_rahasia")); hide(tTip - 0.5);
  call(tTip, A.end - 0.1, "Tentukan dengan cermat", "Pastikan sifat dokumen benar sebelum menyimpan.", B("A1", "row_rahasia"), "below", "CATATAN PENTING");

  /* 8 · pengumuman */
  const N = plan.pengumuman;
  const tSk = at("pengumuman", "satu kali"), tTm = at("pengumuman", "langsung tampil"), tCb = at("pengumuman", "cukup dibuat");
  chap(N.start, 8, "Pengumuman");
  if (D.shots.N0) {
    tr(N.start - 0.2, "N0"); spot(N.voStart + 0.3, B("N0", "create_btn")); cur(tCb - 0.9, C("N0", "create_btn"), 0.6, true);
    shot(tCb - 0.15, "N1", "blur", 0.7); spot(tCb - 0.15, null);
  } else tr(N.start - 0.2, "N1");
  cam(tCb - 0.15, B("N1", "dialog"), 1.0, 1.35); spot(tCb + 0.4, B("N1", "field_title"));
  cur(tSk + 0.1, C("N1", "save_btn"), 0.7, true);
  shot(tTm - 0.3, "N2", "blur", 0.8); cam(tTm - 0.3, B("N2", "notices"), 1.1, 1.5); spot(tTm + 0.3, B("N2", "new_notice")); hide(tTm - 0.3);
  call(tTm + 0.3, N.end - 0.1, "Tampil di Dasbor", "Dibuat satu kali, langsung terlihat seluruh awak.", B("N2", "new_notice"), "right");

  /* rangkuman: the device glides left and replays each module while the summary builds on the right */
  const R = plan.rangkuman;
  chap(R.start, 0, "Rangkuman");
  TL.device.push({ t: R.start - 0.3, on: true, dur: 1.3, s: 0.6, dx: -430 });
  cam(R.start - 0.3, null, 0.9); spot(R.start - 0.3, null, 0.3); hide(R.start - 0.3);
  const rD = at("rangkuman", "Dasbor menyajikan"), rL = at("rangkuman", "Logbook mendokumentasikan"), rK = at("rangkuman", "Kondisi Teknis dan"), rP = at("rangkuman", "Personnel, Archive");
  shot(rD - 0.3, "D1", "blur", 0.7); shot(rL - 0.3, "L1", "blur", 0.7); shot(rK - 0.3, "K1", "blur", 0.7); shot((rK + rP) / 2, "S1", "blur", 0.7);
  shot(rP - 0.3, "P1", "blur", 0.7); shot(rP + (R.end - rP) * 0.34, "A1", "blur", 0.7); shot(rP + (R.end - rP) * 0.67, "N2", "blur", 0.7);
  TL.side.push({ t0: R.start + 0.2, t1: R.end - 0.6, x: 1090, y: 250, head: "Rangkuman", rows: [
    { t: rD, icon: "✓", title: "Dasbor", text: "Gambaran kondisi kapal." },
    { t: rL, icon: "✓", title: "Logbook", text: "Dokumentasi kegiatan jaga." },
    { t: rK, icon: "✓", title: "Kondisi Teknis · Stock", text: "Mendukung kesiapan materiil." },
    { t: rP, icon: "✓", title: "Personnel · Archive · Pengumuman", text: "Menunjang administrasi sehari-hari." },
  ] });

  /* penutup */
  const Z = plan.penutup, tHelp = at("penutup", "apabila");
  TL.device.push({ t: Z.start - 0.2, on: false, dur: 1.0, from: "zoom" });
  TL.home = { t0: Z.start + 0.1, t1: tHelp - 0.2, x: 560, y: 108 };
  TL.side.push({ t0: Z.start + 0.4, t1: tHelp - 0.3, x: 1080, y: 330, head: "Langkah akhir", rows: [
    { t: Z.voStart, icon: "✓", title: "Pasang di layar utama", text: "Akses cepat, seperti aplikasi." },
    { t: at("penutup", "Jaga kerahasiaan"), icon: "✓", title: "Jaga kerahasiaan akun", text: "Jangan bagikan kata sandi Anda." },
  ] });
  TL.outro = { t0: tHelp - 0.1 };
  TL.end = Z.end;
};
