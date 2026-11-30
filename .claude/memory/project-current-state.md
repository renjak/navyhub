---
name: project-current-state
description: Current production release, in-flight version and pending approvals (update on every release)
type: project
---

- Production (navyhub.app): **Versi 2.1.4**, commit e863de7 on feat/navyhub-operational-modules (= branch versi-2-1-4),
  Vercel deployment dpl_9R2BCKfhV7EKjJKPc4XgLD8Xow2v (30 Nov 2026 WIB), promoted from Preview dpl_9bV2gtJUzcqq5rwYdtsbXXBQapZs.
  Contents: Pusat Arsip + personnel editor (Admin/Komandan edit every field incl. NRP/Periode, automatic rank order, no
  delete button). Production migration applied: archive_documents (remote version 20261130041138, 30 Nov 2026; post-apply RLS 211/211). Previous: Versi 2.1.3 c19cf7b
  (dpl_BBy4imJoWFBRNCmknGBmbq79ec6q; migrations phst_commander_reviews 20261129225845, report_maintenance_fault 20261129225916).
- Open owner question: policy personnel_delete_manage still allows Admin/Komandan API deletes of personnel (UI has none).
- Versi 2.1.4 archive rules (owner): upload by admin/commander/officer/operator; delete ONLY DEPLOG (department LOG,
  not viewer); classification Biasa/Terbatas/Rahasia enforced in RLS incl. storage; private bucket arsip-kapal (50 MB);
  web demo uploads shared but limited (4 MB, 5 types, 24 h, seed docs undeletable).
- Demo DB (rjuldxmnfljslehxzsom): real Komandan in live rows; Komandan row locked by trigger demo_lock_komandan_personnel
  (alnav_demo_komandan_lock, 30 Nov 2026); seed functions demo_seed_1..5 refreshed from seed.sql parts 2–6 and verified
  by md5 (30 Nov 2026), so demo_reset() keeps the real Komandan. 2.1.5 demo SQL applied 30 Nov 2026 (alnav_demo_v215, version 20261130070013; md5 = repo file).
- 2.1.5 in progress on versi-2-1-5 (owner confirmed 30 Nov 2026: keep implementing): Laporan Kesiapan (fixed divisions,
  Tarik kembali), Perintah Malam, Pengumuman, Rencana Bekal Ulang, onboard sensor ingest (gyro HDT heading, depth, weather;
  optional fields on /api/gps hardware path) + NMEA sensor simulation, Rakit Penolong, Pasang Surut & Arus. Personnel
  editor and demo Komandan lock shipped in 2.1.4 (the 2.1.4 lock is the single demo rule). Migrations
  20261130120000/120100/120200 NOT applied (need owner "produksi"); demo SQL supabase/demo/v215.sql to apply on the
  existing demo DB after komandan-lock.sql. versi-2-1-4 merged into versi-2-1-5 (30 Nov 2026). Spec: thesis ideas only,
  not its claims or PHP/LAN design. Keep 4 departments (OPS/SIN/EKA/LOG).
- 2.1.5 Preview READY (commit f7376f7, dpl_2LXBEHHJKhBEjCK9xM1oFxezsVrb, navyhub-git-versi-2-1-5-644warship-2118.vercel.app);
  reviews: security 0, functional 0, UX 3 minor fixed. Waiting for owner review + explicit "produksi".
- Known open items: Supabase "leaked password protection" disabled (owner action in Dashboard); repo migration
  file versions differ from remote versions (history out of sync, documented in the implementation log).

**Why:** releases happen across sessions; git log alone does not show what was deployed or applied.
**How to apply:** read before any release/migration; update this file after each production release.
