#!/usr/bin/env bash
# One-time setup inside the container. Caches land in named volumes, not on the Mac.
set -euo pipefail
cd /workspace/app

npm ci

# Playwright browsers and system libraries (browsers go to the playwright volume).
# Needs cdn.playwright.dev through the firewall; if it is not reachable yet, rerun later.
npx playwright install --with-deps chromium \
  || echo "WARN: playwright install failed; rerun it once the firewall allows it" >&2

# Audit tools live in the audit-tools volume. P0-12 owns the full list and scan configs;
# Semgrep is installed here because the ADR-015 audit program needs it.
pipx install semgrep || echo "WARN: semgrep install failed" >&2
