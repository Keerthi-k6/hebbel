# ADR-015: Isolated build environment and security audits

Status: accepted on 28 November 2026 (owner asked for a virtual environment that affects nothing else on the Mac, and for a security audit).

## Context

- Docker (29.9) and Podman are installed on the owner's Mac.
- Claude Code has a built-in Bash sandbox on macOS (Seatbelt), off by default. It restricts Bash writes to the working directory and temporary files and can restrict network to an allowlist. It does not cover the Read, Edit and Write tools, hooks or local MCP servers, which follow permission rules instead (Claude Code sandboxing docs).
- Anthropic publishes a reference dev container for Claude Code, and warns that running with `--dangerously-skip-permissions` inside a container still exposes the container's Claude credentials to a malicious project (Claude Code dev container docs).
- The owner's shell currently runs `claude` with `--dangerously-skip-permissions` by default (an alias). That skips approval prompts in every session.

## Decision

Isolation, in layers:

1. **Dev container (the "virtual environment").** Hands-off build sessions and all project tooling (Node, npm, Wrangler, Playwright browsers, audit tools) run inside a Docker dev container built from Anthropic's reference container. The repository is mounted; caches and tool installs live in container volumes, so nothing is installed on the Mac itself. An egress firewall allows only what the project needs (npm registry, GitHub, the Groq API, Cloudflare, documentation sites).
2. **Claude Code sandbox on the host.** For sessions on the Mac (planning, reviews), project settings turn the Bash sandbox on, refuse unsandboxed retries, and fail if the sandbox cannot start. Network uses the same allowlist.
3. **Permission rules and the guard hook** cover what the sandbox does not: deny reads and edits outside the repository and of secret files, deny pushes to `main` (ADR-010).
4. **No permission bypass for this project.** Hands-off runs rely on the allowlist, the sandbox and the hooks, not on `--dangerously-skip-permissions`. The owner is asked to start this project without the alias (Q11).

Security audit program:

| When | What | Tools |
|---|---|---|
| Every change | Secret scan, dependency audit, guard hooks, security reviewer agent | `npm run ci`, `security-reviewer` agent |
| Every pull request to `dev` | Security review against the threat model | The built-in `/security-review` skill when available, else the reviewer checklist |
| Phase 1 exit | Prototype audit: injection (prompt and HTML), output escaping in cards (answers are echoed back), API validation and rate limits, secrets in the bundle, security headers and content security policy, CORS, data minimisation, dependency licences | Semgrep (static analysis) and OWASP ZAP baseline scan, both run inside the container |
| Before launch | Full audit: everything above against the staging site, plus a manual review of the threat model and a fix-or-accept decision for each finding | Same, plus the SEO and accessibility audits |

Findings go to `ops/security/` with severity, fix and status. High findings block a merge to `main`.

## Alternatives considered

- Host only with the Claude Code sandbox: lighter, but tools still install caches and browsers on the Mac.
- A full virtual machine: heavier than needed when Docker is already installed.

## Consequences

- File watching through a mounted folder can be slower on macOS. If Vite reloads are sluggish, the dev server runs inside the container and the browser on the Mac connects through a forwarded port.
- Visual checks with the Chrome DevTools tools on the Mac still work against the forwarded port.

## Verify (task P0-11)

- The container builds, runs `npm run ci`, `wrangler dev`, Playwright and the audit tools, and nothing new appears outside `game/` on the Mac after a full run (compare a file listing before and after).
- The exact settings keys for the sandbox in a project settings file.
