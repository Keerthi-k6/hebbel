#!/usr/bin/env bash
# One-time setup inside the container. Caches land in named volumes, not on the Mac.
set -euo pipefail
cd /workspace/app

npm ci

# Claude Code cannot start in the container with the project's sandbox setting; see the script.
bash /workspace/.devcontainer/install-claude-wrapper.sh

# Playwright is not a project dependency yet (task P1-16 adds it). Until then there is
# nothing to install here. When P1-16 lands, install the browsers' system libraries in the
# Dockerfile as root (no runtime sudo), and run `npx playwright install chromium` here;
# browsers go to the playwright volume and need cdn.playwright.dev through the firewall.

# Audit tools live in the audit-tools volume. Semgrep is pinned (PyPI, via pypi.org and
# files.pythonhosted.org, both on the firewall list). OWASP ZAP is pinned in the Dockerfile.
# Scan rules are local files in app/tools/security/semgrep; nothing here needs semgrep.dev.
SEMGREP_VERSION=1.187.0
pipx install --force "semgrep==${SEMGREP_VERSION}" || echo "WARN: semgrep install failed" >&2
semgrep --version | grep -qx "${SEMGREP_VERSION}" \
  || echo "WARN: semgrep is not ${SEMGREP_VERSION}; run npm run audit:static to find out why" >&2
