# AGENTS.md — zahin-mohammad/skills

Runtime: Node.js 18+ (built-in `node:test`, zero npm dependencies).

## Verify
- **Targeted (workers):** `node --test tests/t3-swarm/*.test.mjs` or `node --test tests/t3-box-router/*.test.mjs`
- **Full gate:** `npm test` (runs `node --test tests/t3-swarm/*.test.mjs tests/t3-box-router/*.test.mjs`)

## Rules
- **Source of truth:** Edit skills under `skills/<name>/` in this repository, **never** inside installed harness directories (`~/.claude/skills`, `~/.codex/skills`, `~/.gemini/config/skills`, `~/.agents/skills`). Keep installed skills symlinked to `skills/<name>/` on dev machines so updates take effect everywhere at once.
- **Public repository:** Do not commit private repo names, hostnames, UUIDs, home paths, tokens, or internal run artifacts to `main`.
- **Keep skills lean:** Put extended walkthroughs, specs, and media under `docs/<name>/`; keep `skills/<name>/SKILL.md` concise and move optional workflows into `skills/<name>/references/`.
- **Clean up worktrees:** Remove finished, merged worker worktrees and branches after integrating.
