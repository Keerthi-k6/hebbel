# Running the container session on ALF

The program owners of the Autodesk LLM Fleet (ALF) confirmed the owner may use it for this project (owner relayed, 2026-11-30). This guide sets up the container session to use it. The owner does the key, firewall and certificate steps. No agent ever sees the key.

## Rules that stay

- No secrets through ALF: no Groq key, no tokens, no `.dev.vars` content in any prompt. The ALF README says the models are not approved for secrets, customer data or confidential code.
- The ALF key lives only in the container's environment, typed at a hidden prompt. It never goes into the repo, a task file, a log or a chat.
- The guard hook still applies. It blocks secret file names, not environment variables, so treat anything in the container environment as readable by agents. That is why the key must be your own ALF developer key, nothing else.
- ALF is short-lived by its own description. Keep the setup replaceable: only the model settings change, nothing in the repo depends on it.

## Steps (owner)

1. Create your developer key in the ALF portal (README of `CodingAgentConfigScripts`, chapter 1). Do not paste it anywhere.
2. Run the Claude Code setup script from that README (chapter 2) **inside the container**, so the container's Claude Code gets the gateway address, the key and the model names. Paste the key at its prompt.
3. Let the container reach the gateway: add `alf.aac.adskeng.net` to the allowlist in `.devcontainer/` (an infrastructure change, owner only), and make sure the corporate root certificate is installed in the container (the scripts include `ssl_certs.py` for this). Docker usually needs the corporate network or VPN on.
4. Check reachability from the Mac: `docker exec <container> curl -sS -m 5 -o /dev/null -w "%{http_code}\n" https://alf.aac.adskeng.net`. Any HTTP status means the host is reachable. A timeout or a `HEBBEL-FW-DROP` line means the firewall still blocks it.
5. First run: start the session on one small task (a docs-only chore). Read the result before trusting the queue.

## Agents and models

The agent files in `.claude/agents/` name Claude model tiers. The setup script maps those tiers to ALF models with `ANTHROPIC_DEFAULT_*_MODEL`. Check in the first run that builders, reviewers and the advisor each get a working model. Open-weight models cannot read images, so any task that needs a screenshot stays with the corp Claude session.

## Rolling back

Unset the gateway variables in the container, or log in to the corp Claude account again as before. Nothing in the repo changes.
