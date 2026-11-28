#!/usr/bin/env bash
# Run on the Mac (not in the container). Lists files outside game/ that are newer than a marker.
# Usage:
#   .devcontainer/isolation-snapshot.sh before   # take the marker and the "before" listing
#   ... run a full container session ...
#   .devcontainer/isolation-snapshot.sh after    # list new or changed files since the marker
# Output goes to stdout; the summary (counts, and any path that mentions hebbel) is what
# playbook/isolation.md records. Reads only metadata, never file contents.
set -euo pipefail

STATE="${TMPDIR:-/tmp}/hebbel-isolation"
GAME_DIR="$(cd "$(dirname "$0")/../.." && pwd)"   # the game/ folder
ROOTS=("$HOME")

mkdir -p "$STATE"
case "${1:-}" in
  before)
    touch "$STATE/marker"
    echo "marker set at $(date -u +%FT%TZ); game dir: $GAME_DIR"
    ;;
  after)
    [ -f "$STATE/marker" ] || { echo "run 'before' first" >&2; exit 1; }
    find "${ROOTS[@]}" -xdev \( -path "$GAME_DIR" -o -path "$HOME/Library/Caches/com.apple.*" \) -prune -o \
      -type f -newer "$STATE/marker" -print 2>/dev/null | sort > "$STATE/after.txt"
    echo "changed files outside game/: $(wc -l < "$STATE/after.txt")"
    echo "of which mention hebbel, docker volume names or container tooling:"
    grep -iE 'hebbel|playwright|wrangler|semgrep|pipx|devcontainer' "$STATE/after.txt" || echo "  none"
    echo "full listing: $STATE/after.txt"
    ;;
  *)
    echo "usage: $0 before|after" >&2
    exit 2
    ;;
esac
