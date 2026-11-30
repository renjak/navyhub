---
name: project-current-state
description: Current production release, in-flight version and pending approvals (update on every release)
type: project
---

- Production (navyhub.app): **Versi 2.1.5**, commit 5ac43f8 on feat/navyhub-operational-modules (= branch versi-2-1-5),
  Vercel deployment dpl_7oe3bE8HxVuHF1NRMVi9ywkX1ZkY (30 Nov 2026 WIB), promoted from Preview dpl_GhakMNH5YJ5rix7xcXLGRmPfF4QG.
  Production migrations applied 30 Nov 2026: v215_readiness_night_notices 20261130070621, v215_resupply_reference
  20261130070828, v215_sensor_readings 20261130070908 (md5 = repo files). Previous: Versi 2.1.4 e863de7
  (dpl_9R2BCKfhV7EKjJKPc4XgLD8Xow2v; archive_documents 20261130041138); Versi 2.1.3 c19cf7b (dpl_BBy4imJoWFBRNCmknGBmbq79ec6q).
- Owner decision (30 Nov 2026): keep policy personnel_delete_manage as is (Admin/Komandan API delete possible; UI has none).
- Versi 2.1.4 archive rules (owner): upload by admin/commander/officer/operator; delete ONLY DEPLOG (department LOG,
  not viewer); classification Biasa/Terbatas/Rahasia enforced in RLS incl. storage; private bucket arsip-kapal (50 MB);
  web demo uploads shared but limited (4 MB, 5 types, 24 h, seed docs undeletable).
- Demo DB (rjuldxmnfljslehxzsom): real Komandan in live rows; Komandan row locked by trigger demo_lock_komandan_personnel
  (alnav_demo_komandan_lock, 30 Nov 2026); seed functions demo_seed_1..5 refreshed from seed.sql parts 2–6 and verified
  by md5 (30 Nov 2026), so demo_reset() keeps the real Komandan. 2.1.5 demo SQL applied 30 Nov 2026 (alnav_demo_v215, version 20261130070013; md5 = repo file).
- Versi 2.1.5 contents (released): Laporan Kesiapan with fixed divisions (OPS Senbah/Navkom, SIN MPK/MB, LOG Minlog, EKA
  dept-level) and Tarik kembali; Perintah Malam; Pengumuman; Rencana Bekal Ulang; NMEA sensor simulation (labelled,
  memory-only) + onboard NMEA ingest (/api/gps hardware path, public.ingest_vessel_sensor); Rakit Penolong; Pasang Surut.
  Spec: thesis ideas only, not its claims or PHP/LAN design. Optional follow-up: admin-manage-user LINKS for new tables.
- Versi 2.1.6 (branch versi-2-1-6, Preview navyhub-git-versi-2-1-6-644warship-2118.vercel.app): UI clean-up, Rencana Bekal
  Ulang + Rakit Penolong removed. Demo DB applied 30 Nov 2026: alnav_demo_seed_refresh_216 + alnav_demo_v216 (Komandan lock
  removed, plain NRPs, demo tables resupply_plans/resupply_plan_items/liferafts dropped). Production NOT yet: on "produksi"
  deploy the app first, THEN apply supabase/migrations/20261130140000_v216_drop_resupply_liferafts.sql (guard: tables empty;
  rolled-back test 46/46).
- Known open items: Supabase "leaked password protection" disabled (owner action in Dashboard); repo migration
  file versions differ from remote versions (history out of sync, documented in the implementation log).

**Why:** releases happen across sessions; git log alone does not show what was deployed or applied.
**How to apply:** read before any release/migration; update this file after each production release.
