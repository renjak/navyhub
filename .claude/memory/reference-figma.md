---
name: reference-figma
description: Owner's Figma file for ALNAV DMS UI, how screens get there (tools/figma-capture), Starter-plan MCP limit
type: reference
---

- Figma file "ALNAV DMS — UI 2.1.7", key nIqnzYHsk2IUwPXk8XwBCe (owner's team, Starter plan, View seat), created
  30 Nov 2026. Two imports of the 2.1.7 web-demo dashboard (Desktop 1440, iPad 1180/820, HP 390) as editable layers:
  page "Dasbor 2.1.7 (dari aplikasi)" = first import (frames named; a few labels wrap, e.g. "063°", "Lihat arsip");
  a newer page = corrected import (frames 6:2–9:2, single-line texts kept on one line; not yet renamed/arranged).
  The owner should edit the newer page; the first can be deleted.
- Pipeline: tools/figma-capture (README) → html_to_figma → POST to mcp.figma.com (host added to the "navyhub" cloud
  environment allowlist on 30 Nov 2026 with owner approval).
- Figma MCP tool-call limit for the Starter plan was reached on 30 Nov 2026 after ~10 calls (create file, session,
  skills, 2× html_to_figma, 1 use_figma). Reading the owner's edits back needs one of: limit reset / plan upgrade,
  a Figma personal access token for the REST API (request_credential, host api.figma.com, header X-Figma-Token —
  never pasted in chat), or the owner's exported screenshots.

**Why:** the owner wants to design in Figma and have the edits implemented in code.
**How to apply:** before Figma work, re-check the plan limit (whoami) and budget the calls; implement edits on a new
versi-X-Y-Z branch with the usual Preview → "produksi" flow; logo/data rules still apply.
