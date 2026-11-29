---
name: feedback-secrets
description: Never take API keys or passwords through chat; use provider env/credential forms
type: feedback
---

Never ask for or use secrets pasted into chat. The owner once pasted an API key; it was refused and they were
told to revoke it. Secrets go into Vercel environment variables (owner sets them, step by step if needed) or the
request_credential form. Service keys stay server-side only (e.g. demo proxy uses DEMO_SUPABASE_SERVICE_ROLE_KEY).

**Why:** CLAUDE.md security rules + incident in Nov 2026.
**How to apply:** if a key appears in chat, do not use it; tell the owner to revoke and set it in the provider.
