---
name: feedback-release-naming
description: Version-named branches and Preview links (versi-X-Y-Z); no feature names in links
type: feedback
---

Each update is developed on a branch named after its version: `versi-X-Y-Z` (e.g. `versi-2-1-4`).
Vercel drops dots from branch aliases (`versi-2.1.3` became `versi-213`), so use dashes →
Preview link `navyhub-git-versi-X-Y-Z-644warship-2118.vercel.app`. Keep `src/package.json` version equal.
Never use feature descriptions such as "upgrade-komandan-randu" in branch names.

**Why:** owner, 30 Nov 2026: "nama link webnya … Versi misal 2.1.3 dan jangan ada tulisan upgrade komandan Randu".
**How to apply:** start every update with `git checkout -b versi-<next>` from the last released version branch.
Branch deletion is blocked from the cloud container (HTTP 403); an extra branch `versi-2.1.3` exists (same commit as versi-2-1-3).

Release go-ahead: the owner usually says "produksi". For 2.1.8 (30 Nov 2026) the owner wrote "Jalankan hingga selesai …
langsung production, langsung deploy" — i.e. approve migration + production deploy in one go without a second check-in,
once the Preview is verified. Treat each new version's go-ahead as per-release unless the owner says it is standing.
