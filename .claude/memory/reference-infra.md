---
name: reference-infra
description: IDs, release procedure and environment quirks for Vercel/Supabase/GitHub in this project
type: reference
---

- GitHub repo renjak/navyhub; Next.js app in src/. Production branch for releases: feat/navyhub-operational-modules
  (fast-forward only), but it is NOT Vercel's production branch.
- Vercel: project prj_NBiDqtZgs8i364HalRHQr8HdCLP2, team team_5PxIBONkFWqNSN1n6HiyWJQF, domain navyhub.app.
  Release = (1) Preview of the version branch READY and verified, (2) `git push origin HEAD:feat/navyhub-operational-modules`
  (fast-forward check first), (3) Vercel MCP create_deployment {name:"navyhub", deploymentId:<preview dpl id>,
  target:"production"}, (4) verify with web_fetch_vercel_url on the new deployment URL, (5) update README
  "Production baseline" line + docs/ALNAV-DMS-IMPLEMENTATION-LOG.md + .claude/memory/project-current-state.md.
- Supabase: production unrczmuesfcelqeesrnp (read-only except owner-approved additive migrations and BEGIN…ROLLBACK
  tests); demo rjuldxmnfljslehxzsom (service role via server proxy only; reset with `select public.demo_reset();`
  from the SQL editor; seed.sql is generated per WIB day by supabase/demo/gen-seed.ts and applied in 8 parts).
- Vercel env (Production + Preview): DEMO_SUPABASE_URL, DEMO_SUPABASE_SERVICE_ROLE_KEY (sensitive).
  SUPABASE_SERVICE_ROLE_KEY is Production-only, so /api/demo-position returns 503 on Preview.
- Cloud container quirks: network proxy blocks *.supabase.co, *.vercel.app and navyhub.app (use the MCP tools);
  git branch deletion is refused (403); background jobs max 2 h; Workflow concurrency is 2 agents.

**Why:** these took several sessions to discover.
**How to apply:** follow the release steps verbatim; never deploy without the owner's go-ahead.
- Cloud env "navyhub" allowlist (owner-approved 30 Nov 2026) also has mcp.figma.com, api.bmkg.go.id, cuaca.bmkg.go.id,
  peta-maritim.bmkg.go.id, aviationweather.gov. Node's fetch ignores the proxy: run local servers with
  NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt to reach real hosts. cuaca.bmkg.go.id is behind a
  Cloudflare browser challenge (unusable server-side); api.bmkg.go.id accepts adm4 only.

