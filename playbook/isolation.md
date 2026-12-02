# Isolation: the dev container

Builds, tests, audits and hands-off agent runs happen inside a Docker dev container, so nothing is installed on the Mac and nothing outside `game/` changes. Decision: [ADR-015](../docs/architecture/adr/015-isolation-and-security-audit.md). Threats it covers: T3, T8, T9 in the [threat model](../docs/architecture/04-threat-model.md).

## Node version

Astro 7.4.13 needs Node 22.23.4 or later. The container's Node is 22.23.5, so it meets that. The Mac's Node was 22.17.1, which is too old: run `npm run ci` and `merge:dev` in the container, or update Node on the Mac.

## What is in `.devcontainer/`

| File | Job |
|---|---|
| `devcontainer.json` | Mounts, volumes, ports, capabilities, the Claude Code Feature |
| `Dockerfile` | Node 22 (Debian bookworm; Astro 7 needs 22.23.4 or later, the container has 22.23.5), Git, GitHub CLI, firewall tools, Python for audit tools |
| `hebbel-firewall.sh` | Egress firewall, started on every container start |
| `post-create.sh` | `npm ci`, pinned Semgrep (first create only; Playwright arrives with P1-16). OWASP ZAP and Java are installed in the `Dockerfile` |
| `install-claude-wrapper.sh` | Puts a `claude` wrapper first on the container's PATH that starts Claude Code with its own sandbox off. The project settings turn it on for the Mac, and on Linux it needs tools and namespace rights that Docker does not grant. A managed settings file did not override it; the `--settings` flag does. In the container the isolation is the container, the firewall, the non-root user, the guard hook and the permission rules |
| `isolation-snapshot.sh` | Run on the Mac to prove nothing leaked (see below) |

## Start it

You need Docker Desktop and either VS Code with the Dev Containers extension or the CLI (`npm i -g @devcontainers/cli` would install on the Mac, so use `npx @devcontainers/cli` instead).

```
npx @devcontainers/cli up --workspace-folder .
npx @devcontainers/cli exec --workspace-folder . bash
```

Run from the repository root (`game/hebbel/`). The first create takes a few minutes.

## What lives where

- Repository: bind-mounted at `/workspace`. This is the only host folder the container sees.
- Named volumes (managed by Docker, not visible in Finder): `hebbel-npm-cache`, `hebbel-playwright`, `hebbel-wrangler`, `hebbel-audit-tools`, `hebbel-node-modules`, `hebbel-claude-config`, `hebbel-shell-history`.
- `node_modules` is a volume, so Linux binaries never mix with the Mac's.
- Not mounted: your home folder, `~/.ssh`, `~/.aws`, `~/.config`, the Docker socket. Git authentication inside the container is `gh auth login` with a fine-grained token limited to this repository (never paste a token into a file).

Reset everything: `docker volume rm hebbel-npm-cache hebbel-playwright hebbel-wrangler hebbel-audit-tools hebbel-node-modules hebbel-claude-config hebbel-shell-history`.

## Egress firewall

Default deny for outgoing traffic. Allowed:

- npm registry (`registry.npmjs.org`)
- GitHub (the ranges GitHub publishes at `api.github.com/meta`)
- Groq API (`api.groq.com`)
- Cloudflare: `api.cloudflare.com`, `dash.cloudflare.com`, `developers.cloudflare.com`, `workers.cloudflare.com`
- Documentation: `docs.astro.build`, `react.dev`, `developer.mozilla.org`, `playwright.dev`
- Tool plumbing: `cdn.playwright.dev`, `playwright.download.prss.microsoft.com`, `pypi.org`, `files.pythonhosted.org`, and Anthropic's API and telemetry hosts, because Claude Code stops working without them
- Model gateway (D-052): `alf.aac.adskeng.net`, the Autodesk LLM Fleet gateway the container session uses when it runs on ALF models. See `playbook/alf-setup.md`. No secrets go through it.

Everything else is rejected at once (the connection fails fast) and logged with the prefix `HEBBEL-FW-DROP`:

```
sudo dmesg | grep HEBBEL-FW-DROP
```

To allow a new host, add it to `ALLOWED_DOMAINS` in `hebbel-firewall.sh`, then rebuild or run `sudo /usr/local/bin/hebbel-firewall.sh`. Limits to know: addresses are resolved once at start, so a host that moves IPs needs a restart; a CDN-hosted allowed domain can share addresses with other sites. The script ends with a self-test (`example.com` must fail, the npm registry must work) and fails the container start if either is wrong.

## Ports

| Port | Service | On the Mac |
|---|---|---|
| 4321 | Web app (Astro) | `http://localhost:4321` |
| 8787 | API (Wrangler) | `http://localhost:8787` |

Both are published on `127.0.0.1` only, so other machines on the network cannot reach them. Servers inside the container must listen on all interfaces, not just localhost: `npm run dev -- --host 0.0.0.0` for Astro and `--ip 0.0.0.0` for Wrangler (if `npm run dev` does not pass these through yet, fix that in the task that owns the dev script). The Chrome DevTools tools on the Mac then work against those URLs. If Vite reloads are slow on the bind mount, that is the macOS file-sharing cost noted in ADR-015.

## A hands-off session without `--dangerously-skip-permissions`

Inside the container, with the project settings and hooks active:

```
claude --permission-mode acceptEdits
```

This approves file edits in the repository and runs commands on the project allowlist (`.claude/settings.json`). Anything off the list still asks. For a fully unattended run, use headless mode with an explicit tool list:

```
claude -p "Do task P0-xx" --permission-mode acceptEdits --allowedTools "Bash(npm run *)" "Bash(git status)" "Bash(git diff *)"
```

Do not use `--dangerously-skip-permissions`, not even in the container. The firewall limits where data can go; the allowlist and the guard hook limit what the agent can do. You need both.

## Credential warning

From the Claude Code dev container docs: even with the firewall, a container run with `--dangerously-skip-permissions` is not protected against a malicious project, because the project can read the Claude credentials stored in the container and send them out through any allowed host. The same applies to a GitHub token. So:

- Use the container only with repositories you trust. This one is private and agent-written, so review what lands in it.
- Keep credentials in the container minimal: a Claude login you can revoke, and a GitHub token scoped to this repository only.
- Never put Groq or Cloudflare keys in the container environment. They go in Worker secrets or a gitignored `.dev.vars`, and the guard hook blocks agents from reading those.
- Revoke the container's logins (`claude /logout`, `gh auth logout`, remove the `hebbel-claude-config` volume) if you suspect a bad dependency or file.

## Verified in a running container (28 November 2026)

Run by the owner on the Mac with Docker Desktop, using the Dev Containers CLI 0.91.0.

| Check | Result |
|---|---|
| Container builds and starts | Passed, after four fixes: sudo rule for post-create permissions, renamed scripts (the Claude Code Feature overwrote `init-firewall.sh`), Playwright install removed, and test git identity |
| Firewall refuses an unlisted host (`curl https://example.com`) | Passed: connection refused |
| `npm ci && npm run ci` inside the container | Passed: lint, type check, tests, secret scan; the audit step prints its known warning (Astro, esbuild, sharp) |
| Allowed host reachable (registry.npmjs.org) | Passed: `npm ci` installed 351 packages |
| Web dev server starts inside the container | Passed: `npm run dev -w @hebbel/web -- --host 0.0.0.0` served port 4321, and the header and ZAP scans reached it |
| Ports 4321 and 8787 reachable from the Mac browser | Not yet run. The API on 8787 does not exist until Phase 1 |
| Semgrep 1.187.0 installed and runs | Passed: `npm run audit:static` ran with the local rules |
| Semgrep rules detect what they claim | Passed on a planted file: 7 findings (HTML sink, eval, three shell-execution forms, key pattern, open CORS) and none on plain string-literal commands. The first run missed interpolated shell commands, and the rule was fixed |
| `semgrep --validate` | Does not work behind the firewall: it downloads its own rules from semgrep.dev. A malformed rule fails the normal scan instead |
| OWASP ZAP 2.17.0 installed and runs | Passed: `npm run audit:dast` ran a passive baseline scan |
| `audit:headers` and `audit:licences` | Passed: both wrote findings files |

## Proof of isolation

Method: on the Mac, before the container run, `.devcontainer/isolation-snapshot.sh before`. Do a full run: build the container, `npm ci`, `npm run ci`, `npm run dev` (open both ports), Playwright, Semgrep. Then `.devcontainer/isolation-snapshot.sh after`. It lists files under your home folder outside `game/` that are newer than the marker, and highlights any that mention the project or its tools.

| Listing | Date | Files changed outside `game/` | Project-related |
|---|---|---|---|
| Before | not yet run | - | - |
| After | not yet run | - | - |

Status: the snapshot comparison is not yet run. No "before" listing was taken ahead of the first container run, so a valid comparison needs a fresh before-and-after pair. The owner runs the steps above and fills in the table. Docker Desktop's own files (its VM disk and settings) change when it runs, and they are expected to appear in the listing; they are Docker's, not the project's.
