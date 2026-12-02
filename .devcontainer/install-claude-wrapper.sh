#!/usr/bin/env bash
# Puts a `claude` wrapper first on the container's PATH (~/.audit-tools/bin, a persistent volume).
#
# Why: the project settings turn Claude Code's own Bash sandbox on and refuse to start without it
# (right for the Mac). On Linux that sandbox needs bubblewrap, socat and namespace rights that
# Docker does not grant, so Claude Code refuses to start in the container. A managed settings
# file did not override it, but a --settings flag does. Inside this container the isolation is
# the container itself, the default-deny egress firewall, the non-root user, the guard hook and
# the permission rules (ADR-015). The Mac is not affected: this runs only in the container.
set -euo pipefail

dir=/home/node/.audit-tools/bin
mkdir -p "$dir"
cat > "$dir/claude" <<'WRAPPER'
#!/usr/bin/env bash
exec /usr/local/bin/claude --settings '{"sandbox":{"enabled":false,"failIfUnavailable":false}}' "$@"
WRAPPER
chmod 755 "$dir/claude"
echo "claude wrapper installed at $dir/claude"
