#!/usr/bin/env bash
# One-time setup inside the container. Caches land in named volumes, not on the Mac.
set -euo pipefail
cd /workspace/app

npm ci

# Playwright is not a project dependency yet (task P1-16 adds it). Until then there is
# nothing to install here. When P1-16 lands, install the browsers' system libraries in the
# Dockerfile as root (no runtime sudo), and run `npx playwright install chromium` here;
# browsers go to the playwright volume and need cdn.playwright.dev through the firewall.

# Audit tools live in the audit-tools volume. P0-12 owns the full list and scan configs;
# Semgrep is installed here because the ADR-015 audit program needs it.
pipx install semgrep || echo "WARN: semgrep install failed" >&2
