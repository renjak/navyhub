---
name: project-current-state
description: Current production release, in-flight version and pending approvals (update on every release)
type: project
---

- Production (navyhub.app): **Versi 2.2.1**, feat/navyhub-operational-modules at 8f6c482 (= branch versi-2-2-1; app code
  4dba373), Vercel deployment dpl_DUsqWX1XLxuysF8KbZD8wahk1nb8 (redeploy of Preview dpl_77tyBqjdJe6pYhu13rpv1dg1Zjir,
  1 Dec 2026 WIB). No production migration in 2.2.1: an officer's PHST upload skips whole days the Komandan already
  reviewed (no order/checklist/A-B-D-F log rows), client-only.
  Previous: Versi 2.2.0 784d238 (dpl_32yPmRvvvku5xh5F3Eut5T1GhEdh; production migration v220_phst_officer_upload version
  20261201010242, post-apply test 36/36): every active officer may upload the daily PHST (owner: the outgoing Perwira
  Jaga Darat uploads it; accounts have no NRP so not restricted to one officer), uploader stamped server-side, officers
  blocked after Komandan Randu, no delete.
  Previous: Versi 2.1.9 f4c5e3e (dpl_6E9tscCiq9BMwe13GhtsxCBqHHfd; no production migration; demo DB only:
  alnav_demo_v219_unmark, alnav_demo_v219b_arsip_rahasia).
  Previous: Versi 2.1.8 80d14ad (dpl_4N7fwXCUwesBfPKvyj3wnWxScxDT; migration v218_account_identity 20261130163330,
  post-apply test 74/74). Weather follows the stored Admin fix read server-side (verified live on navyhub.app).
  Open: BMKG_MARITIME_AREA unset (production sea state shows "—"); native Android/iOS apps lack location permission
  (Master GPS only in browser/PWA); demo sample PDFs still say "DOKUMEN DEMO — FIKTIF" (owner OK); Figma read-back blocked;
  areas without a reporting METAR station within 200 km (e.g. Palu) show visibility "—".
  Previous: Versi 2.1.7 ecae853 (dpl_E45m41fgffSHqbcEoowepxs2Vi1X; migration v217_command_board 20261130120555);
  Versi 2.1.6 c3d9eee (dpl_3hwCvpVymqoYtawPn5TR1yH1uU8J; migration v216_drop_resupply_liferafts 20261130094344:
  resupply + liferaft tables gone); Versi 2.1.5 5ac43f8 (dpl_7oe3bE8HxVuHF1NRMVi9ywkX1ZkY; migrations
  v215_readiness_night_notices 20261130070621, v215_resupply_reference 20261130070828, v215_sensor_readings 20261130070908);
  Versi 2.1.4 e863de7 (dpl_9R2BCKfhV7EKjJKPc4XgLD8Xow2v; archive_documents 20261130041138); Versi 2.1.3 c19cf7b
  (dpl_BBy4imJoWFBRNCmknGBmbq79ec6q).
- Owner decision (30 Nov 2026): keep policy personnel_delete_manage as is (Admin/Komandan API delete possible; UI has none).
- Versi 2.1.4 archive rules (owner): upload by admin/commander/officer/operator; delete ONLY DEPLOG (department LOG,
  not viewer); classification Biasa/Terbatas/Rahasia enforced in RLS incl. storage; private bucket arsip-kapal (50 MB);
  web demo uploads shared but limited (4 MB, 5 types, 24 h, seed docs undeletable).
- Demo DB (rjuldxmnfljslehxzsom): real Komandan in live rows (lock trigger from alnav_demo_komandan_lock removed again in
  2.1.6 per owner: Komandan editable like other rows); seed functions demo_seed_1..5 refreshed from seed.sql parts 2–6 and verified
  by md5 (30 Nov 2026), so demo_reset() keeps the real Komandan. 2.1.5 demo SQL applied 30 Nov 2026 (alnav_demo_v215, version 20261130070013; md5 = repo file).
  2.1.6 demo SQL applied (alnav_demo_v216: Komandan unlocked, plain NRPs). 2.1.7 demo SQL applied as alnav_demo_v217
  (20261130120836, pre-R7 text); final v217.sql (md5 c02ad2f3708e34da2b4e37467a3c944c) re-applied 30 Nov 2026 as
  alnav_demo_v217_final (version 20261130124932; md5 verified = repo file): today's demo night order says "Mesin utama dan
  generator siap", submitted/acknowledged readiness rows all siap, board operasi / Laskar Sakti-26.
- Versi 2.1.9 contents (released 1 Dec 2026): SOG during simulation = simulated speed (Dashboard,
  Jaga Laut); demo data without "(demo)" markers, air-tawar notice by Kadep Mesin. No production migration. Demo DB:
  alnav_demo_v219_unmark applied 30 Nov 2026 (version 20261130180153) — live for the production web demo too.
  Also alnav_demo_v219b_arsip_rahasia (8th sample archive doc, Rahasia; its PDF ships with the 2.1.9 app release).
- Versi 2.1.8 contents (released 30 Nov 2026): sailing 3D, caption-free Dashboard, Dashboard clock, simulation/Master GPS
  ON/OFF switches, BMKG visibility fallback (METAR, reporting Indonesian stations), Admin = ship position (auto Master
  GPS), account name & rank editing, BMKG weather follows the ship position (server-side fix; reviewed three times).
  Demo DB: alnav_demo_v218 applied 30 Nov 2026 (version 20261130151142, md5 = repo file).
- Versi 2.1.5 contents (released): Laporan Kesiapan with fixed divisions (OPS Senbah/Navkom, SIN MPK/MB, LOG Minlog, EKA
  dept-level) and Tarik kembali; Perintah Malam; Pengumuman; NMEA sensor simulation (labelled,
  memory-only) + onboard NMEA ingest (/api/gps hardware path, public.ingest_vessel_sensor); Pasang Surut. (Rencana Bekal Ulang and Rakit Penolong were removed in 2.1.6.)
  Spec: thesis ideas only, not its claims or PHP/LAN design. Optional follow-up: admin-manage-user LINKS for new tables.
- In flight (1 Dec 2026): LMS training video (tools/lms-video, see reference-lms-video.md): narration + storyboard + audio
  done, full 60 fps render in progress/finished — owner has not yet seen the video. Known gap: no database-level lock on
  activity_logs rows of a Randu day (client-side skip only); offer to the owner if wanted.
  Demo DB has no uploaded_* columns (not needed: web demo uses the service role; local emulator stamps the uploader).
- Known open items: Supabase "leaked password protection" disabled (owner action in Dashboard); repo migration
  file versions differ from remote versions (history out of sync, documented in the implementation log).

**Why:** releases happen across sessions; git log alone does not show what was deployed or applied.
**How to apply:** read before any release/migration; update this file after each production release.
