---
name: project-current-state
description: Current production release, in-flight version and pending approvals (update on every release)
type: project
---

- Production (navyhub.app): **Versi 2.1.3**, commit c19cf7b on feat/navyhub-operational-modules, Vercel deployment
  dpl_BBy4imJoWFBRNCmknGBmbq79ec6q (30 Nov 2026 WIB). Production DB migrations applied then:
  phst_commander_reviews (remote 20261129225845) and report_maintenance_fault (remote 20261129225916);
  85/85 rolled-back RLS tests passed after apply.
- In progress: **Versi 2.1.4** on branch versi-2-1-4 — Pusat Arsip as the ship's document archive (Komandemen):
  any file, surat masuk/keluar, laporan kerusakan, surat pengajuan, etc. Owner decisions: every operational account
  (admin/commander/officer/operator) uploads; ONLY DEPLOG accounts (department_code LOG, not viewer) delete;
  classification Biasa (all) / Terbatas (admin, commander, officer) / Rahasia (admin, commander, uploader) enforced in
  RLS incl. storage; new private bucket arsip-kapal (navyhub-files untouched); web demo uploads shared but limited
  (4 MB, PDF/Word/Excel/JPG/PNG, auto-delete after 24 h, seed docs undeletable). Migration file
  supabase/migrations/20261130090000_archive_documents.sql is NOT applied until the owner says produksi.
- Demo DB (rjuldxmnfljslehxzsom): live rows already show the real Komandan (migration alnav_demo_komandan_asli, 30 Nov 2026),
  but the stored seed functions private.demo_seed_1..6 still hold the old seed until seed.sql parts 2–6 are re-applied
  (do it together with supabase/demo/archive.sql after 2.1.4 is ready), otherwise demo_reset() would bring back the old name.
- 2.1.4 status: Preview READY (commit 91a3112, branch versi-2-1-4); demo DB already has archive table/bucket/seed (migration alnav_demo_archive). Production migration 20261130090000_archive_documents NOT applied; RLS tests 209/209 (rollback).
- 2.1.5 in progress on versi-2-1-5 (branched from versi-2-1-4): personnel NRP/Periode edit + rank order; Laporan Kesiapan (dept/division chain with fixed divisions per owner, Tarik kembali); Perintah Malam; Pengumuman; Rencana Bekal Ulang; onboard sensor ingest (gyro HDT heading, depth, weather; optional fields on /api/gps hardware path); Rakit Penolong; Pasang Surut & Arus; NMEA sensor simulation; demo Komandan lock. Migrations 20261130120000/120100/120200 NOT applied; demo SQL supabase/demo/v215.sql to apply on the existing demo DB. Spec: thesis ideas only, not its claims or PHP/LAN design. Keep 4 departments (OPS/SIN/EKA/LOG).
- Known open items: Supabase "leaked password protection" disabled (owner action in Dashboard); repo migration
  file versions differ from remote versions (history out of sync, documented in the implementation log).

**Why:** releases happen across sessions; git log alone does not show what was deployed or applied.
**How to apply:** read before any release/migration; update this file after each production release.
