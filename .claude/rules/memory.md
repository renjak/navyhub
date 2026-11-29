# Memory (ALNAV DMS)

Project memory lives in the repo at `.claude/memory/` (index: `.claude/memory/MEMORY.md`, imported by CLAUDE.md),
because cloud containers are ephemeral and `~/.claude/projects/*/memory` does not survive a new session.

## Recall — before responding
Check memory when the message involves releases, versions, Preview links, migrations, owner decisions, the web demo,
or "last time / we decided". Read MEMORY.md, then only the matching files. Memory is a snapshot: verify against git,
Vercel and the live database before acting (CLAUDE.md: code and live DB are the source of truth).

## Remember — after responding
1. Did the exchange contain an owner directive, a decision, or a durable fact (release, applied migration, ID)? If not, stop.
2. Overlapping memory? Update it (contradiction → replace). Otherwise create a new kebab-case file with frontmatter
   (name, description, type: user | feedback | project | reference) and add one line to MEMORY.md.
3. Worth storing only if it cannot be recovered from the code/docs/git by a single lookup.
Always update `project-current-state.md` after a production release, and commit memory changes with the release docs.

## Never store
Secrets, keys, passwords, tokens; personal data (email, phone, addresses, health, money); code patterns or git history;
ephemeral task details.
