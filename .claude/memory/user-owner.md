---
name: user-owner
description: Who the owner is and how they work with Claude on ALNAV DMS (language, review habit, approvals)
type: user
---

The owner runs ALNAV DMS for KRI ALAMANG-644 and decides product scope, security posture and releases.

- The owner is the system ADMIN, NOT the Komandan (owner, 30 Nov 2026: "Saya admin. Bukan komandan"). Never address
  them as "Komandan"; use no title (or "Anda"). The Komandan is a different person/account (the commander role).

- Writes in Bahasa Indonesia (sometimes English). Reply in Bahasa Indonesia.
- Reviews every change on the Vercel Preview (often on iPad/phone) and repeatedly asks
  "kirim link preview-nya kalau sudah siap" — send the Preview link only once it is built and verified.
- Gives production go-ahead explicitly ("rilis ke produksi", "lalu produksi"). That approval covers the
  additive migrations listed in the same message thread; ask again for anything destructive.
- Approves Supabase MCP confirmation prompts in the Claude app; prompts time out (~4 min) when they are away,
  so announce an apply right before sending it and retry when they reply.

**Why:** observed across the Nov 2026 sessions (versions 2.1.3/2.1.4).
**How to apply:** short status updates in Indonesian, Preview link + what was verified, then wait for "produksi".
