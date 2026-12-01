---
name: project-owner-decisions
description: Durable product decisions by the owner (Komandan Randu, stock groups, Kondisi Teknis, demo, GPS)
type: project
---

- Komandan Randu: Logbook has Paga (Perwira Jaga) and Komandan views. When all Section C items are marked, Commander
  and Admin are notified; the button label is exactly "Komandan Randu" (+ optional "Catatan Komandan", max 2000),
  final/immutable, locks that day's checklist. Admin may also Randu. Lock covers Section C only.
- Section C checklist: only two buttons, "Terlaksana" and "Tidak Terlaksana".
- Stock shown as groups without class: Bahan Bakar, Air Tawar, Bahan Basah, Bahan Kering, Amunisi (separate from
  Suku Cadang), Medis, Suku Cadang. Transactions simple, quantity + unit, saved immediately, show who recorded.
- "Maintenance" → "Kondisi Teknis" (incl. menu). A new fault report raises the asset condition (never lowers).
- "bow gun" → "Meriam 30 MM"; Today/7/30-day tabs removed; "+ Log entry" removed; PHST tab "Arsip Logbook".
- Web demo (browser tab, no login, account KABUZEN, fictional crew) vs native app + installed PWA (login kept).
  Demo GPS uses the real latest position from the owner's iPad (admin device). Demo data is shared between visitors
  via a SEPARATE Supabase project (same account): rjuldxmnfljslehxzsom "ALNAV DMS".
- Web demo crew is fictional EXCEPT the Komandan KRI, who uses real data (owner, 30 Nov 2026):
  Letkol Laut (P) Rudi Sulistiyanto, S.T., M.M.D.S. (dataset KOMANDAN_NAME/KOMANDAN_RANK). NRP, TMT and education were
  not given → left empty ("—"), never invented. Fictional crew member renamed "Rizal Simanjuntak" to avoid a second "Rudi".
- Organisation (owner, 30 Nov 2026): keep 4 departments OPS/SIN/EKA/LOG. Divisions: OPS → Senbah, Navkom; SIN → MPK, MB;
  LOG → Minlog; EKA → none (department level only). Abbreviations only, no invented expansions (src/app/orgDivisions.ts,
  DB CHECK on readiness_reports.division). Unrelated to watch divisions A/B/C.
- Readiness reports: department head (or admin) may "Tarik kembali" a submitted report until the Komandan
  acknowledges. Kesiapan Kapal tile counts only submitted/acknowledged reports (drafts excluded).
- Sensors (owner: "simulasikan langsung, anggap dari NMEA"): gyro heading, depth and weather are simulated as real NMEA
  sentences ($HEHDT/$SDDPT/$SDDBT/$WIMDA/$WIMWV) parsed by the real parser, labelled "SIMULASI NMEA", memory-only,
  never persisted. Automatic in the web demo; on navyhub.app only while "Simulasi navigasi" runs; otherwise real data or "—".
- UI clean-up (owner, 30 Nov 2026, Versi 2.1.6): REMOVE Rencana Bekal Ulang and Rakit Penolong from the app AND drop their DB
  tables (resupply_plans, resupply_plan_items, liferafts; owner: "supaya tidak penuh"; production drop only after the 2.1.6
  app is live and only if the tables are empty); hide the long simulation notes, the raw NMEA sentence list, the "Keduanya tetap berjalan…" note, "Lambung baja…",
  "Master GPS · full access" in the account card, "Demo web · data fiktif" and the "Ringkasan KRI ALAMANG-644 ·" prefix.
  Keep only short labels (SIMULASI NMEA chip, DEMO chip). Demo: the real Komandan row is editable like any other row (lock
  removed); fictional NRPs are plain numbers (no "DEMO-").
- Dashboard layout (owner, 30 Nov 2026, Versi 2.1.7, from a reference image — layout and data only, keep ALNAV colours/glass):
  row 1 = 3D ship model WITHOUT card frame (left) + Status Kapal & Operasi yang Sedang Dilaksanakan (right); row 2 = Info
  Navigasi · Cuaca · Hidrografi; row 3 = Informasi Umum (Berita · PHST · Perintah Malam · Perintah Khusus); notifications
  (Logbook menunggu Komandan Randu, Kesiapan Kapal) at the bottom. Other dashboard cards removed (available in side menus).
  Side menu "PHST Logbook" renamed "Logbook"; no "Cari modul" box; no date under the greeting.
- Colour rules (owner, 30 Nov 2026): sea-state bar is a green→red scale (left calm → right dangerous); 3D ship hotspot dots
  in Kondisi Teknis use ONLY green (siap dan aman) and red (ada masalah).
- Dashboard corrections (owner, 30 Nov 2026, 2.1.7): no telemetry panel/toolbar on the dashboard 3D model; card title
  "Status Kesiapan Kapal" (demo shows SIAP); under it only two lines "OPERASI : <nama>" and "BINPANG", one lit, set manually by
  Komandan/Admin (not from ship condition); current operation "Laskar Sakti-26"; "Perintah Khusus" = Komandan's standing
  extra order (editable, not per department); Perintah Malam shows its date/time; Cuaca from BMKG with BMKG's condition text
  (never a bare "—"); Hidrografi sea-state bar green→red (the ONLY colour-graded status bar on the dashboard). Owner gave blanket approval to finish and release 2.1.7.
- Dashboard 3D (owner, 30 Nov 2026, 2.1.8: "Kembalikan simulasi 3D berjalan"): the dashboard model sails again while there is
  motion with a heading (navigation simulation → simulated $HEHDT; real data only GPS ≥ 0.5 kn + fresh gyro; never COG):
  ship turned to heading, moving water + wake, compass ring + "U (utara)" marker — still NO toolbar/telemetry panel/banner/
  status dots. Without motion: still side view.
- Dashboard text (owner, 30 Nov 2026, 2.1.8): the main Dashboard must look like real-time data — NO captions,
  explanations, source notes, simulation labels or source pills, and no "Simulasi berjalan" chip while the Dashboard is
  open (owner clarified: drop the NMEA/navigation-data labels, NOT security such as RLS). Kept: web demo "DEMO" tag,
  one-word "BMKG" attribution, the Info Navigasi control row (Master GPS button; "Simulasi navigasi" ON/OFF switch, also in
  the web demo), the header sim chip on OTHER modules. Dashboard clock (WIB · UTC + date) sits under the OPERASI/BINPANG
  card; the header clock shows only on other modules. Ship-app simulation is user-started, per-device, memory-only. Demo dataset texts still contain "(demo)".
- Use the EXISTING demo Supabase project for all demo tables (owner: no new database).
- Base44 cancelled; keep GitHub + Next.js + Supabase + Vercel.

**Why:** owner answers to the Nov 2026 master prompt and follow-ups.
**How to apply:** treat as requirements; do not revert without the owner.
- GPS (owner, 30 Nov 2026, 2.1.8): "Admin = posisi kapal". In the ship app (login; browser: navyhub.app/?login=1)
  the Admin's Master GPS starts by itself and posts admin_device_gps every 30 s; that stored fix is the ship position for
  every account and the web demo (/api/demo-position). Offline/closed → everyone sees the last stored fix. The web demo
  never reads the visitor's location. The simulation never moves the shown position (still drives speed/heading/depth/
  wind and the sailing 3D model). Master GPS is an ON/OFF switch; manual OFF is remembered per device (localStorage);
  fixes with accuracy > 1000 m are not sent; web demo follows the Admin fix every ~30 s (owner: "Di web pun ikutin posisi
  real GPS admin"); sign-out is local-scope so other devices never end the Admin GPS device's session.
  Owner: "Komandan tidak perlu diminta GPS, hanya 1, hanya admin saja patokannya" — only the single Admin account
  (production 30 Nov 2026: 1 active admin) is ever asked for location; Komandan, officers, viewers and demo visitors never.
- Weather visibility must never be empty (owner, 2.1.8): BMKG closest entry → BMKG entry ≤ 3 h → METAR WIHH/WIII.
- Account name & rank (owner, 30 Nov 2026, 2.1.8): editable by the Admin in the ship app (Administration + own sidebar
  account card) and in the web demo by the active web user (KABUZEN, demo admin). DB function
  public.admin_update_account_identity (active Admin of the unit only; identity columns only; audited).
- Weather follows the ship (owner, 2.1.8: "Data BMKG-nya sesuai lokasi GPS Admin"): the SERVER reads the stored
  Admin/ship fix (src/app/shipFix.server.ts, production service key) → nearest BMKG desa (src/app/data/bmkg-desa.json from
  geografis 1.3.2; provenance/ODbL note in THIRD_PARTY_NOTICES.md) + nearest METAR. Client ?lat&lon is only a cache key in
  production (trusted only on Preview/local). Far offshore → out_of_range, card shows "—", never Jakarta weather.
- SOG during simulation (owner, 30 Nov 2026, 2.1.9: "Saat simulasi kenapa SOG kosong?"): while the simulation runs, SOG
  (Dashboard, Logbook Jaga Laut; COG there too) shows the simulated speed that also drives the 3D ship; the position
  stays the stored Admin/ship GPS. Without simulation SOG comes from the stored fix ("—" if the device gives none).
- Demo data markers (owner, 30 Nov 2026, 2.1.9: "jangan di beri tanda demo dan jangan oleh kabuzen, ganti dengan kepala
  departemen mesin"): demo data texts carry no "(demo)"/"(fiktif)"/DEMO prefixes; only the app's "DEMO" banner marks the
  demo. Sample notice "Pengisian air tawar" is posted by the Kepala Departemen Mesin (demo account …a4).
- LMS tutorial video narration (owner, 1 Dec 2026, tools/lms-video): Info Navigasi = ship sensors via NMEA (position
  from the ship GPS, heading from gyro, speed from the speed log, depth from echo sounder); Kartu Cuaca = combined analysis
  of the ship's weather system + BMKG, visibility according to BMKG. Owner's chosen wording for videos/training, even though the app today reads BMKG/METAR only
  and production position is the Admin device fix; persona Perwira (no Admin menu), Komandan's name blurred.
- PHST upload procedure (owner, 1 Dec 2026: "perwira jaga darat sebelumnya yang upload PHST"): the daily PHST is
  uploaded by the previous (outgoing) Perwira Jaga Darat. The LMS narration says so. App gap at that date: the upload
  button and phst_daily_orders writes are Admin/Komandan only (page.tsx canManage) — widening it needs an RLS change.
