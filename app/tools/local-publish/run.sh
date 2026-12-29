#!/usr/bin/env bash
# Local daily publisher (D-124): generates the missing game days (today, +1, +2 UTC)
# on this Mac through the owner's gateway, checks them with the full CI, pushes them
# to dev and then merges dev into main. It does not deploy (a human gate).
#
# Needs the gateway reachable (Autodesk VPN), the key in the macOS Keychain
# (service hebbel-gateway-key, set once at a hidden prompt, never in a file), and
# the packages copied into .worktrees/publisher/app once (playbook step 2). Safe to run often: a day that
# already exists is skipped, and every step stops at the first failure.
# Never force-pushes. ops/STOP is the kill switch.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
W="$ROOT/.worktrees/publisher"
LOGDIR="$ROOT/ops/local-publish"
mkdir -p "$LOGDIR"
exec >>"$LOGDIR/$(date -u +%F).log" 2>&1

GATEWAY="${HEBBEL_GATEWAY_URL:-$(security find-generic-password -a "$USER" -s hebbel-gateway-url -w 2>/dev/null || true)}"
GENERATE="${HEBBEL_GENERATE_MODEL:-glm-5.3}"
RECHECK="${HEBBEL_RECHECK_MODEL:-kimi-k3-1-pro}"

say() { echo "$(date -u +%FT%TZ) $*"; }
notify() {
  /usr/bin/osascript -e "display notification \"$1\" with title \"Hebbel publisher\"" >/dev/null 2>&1 || true
}

LOCK="$LOGDIR/.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  say "another run holds the lock, stopping"
  exit 0
fi
trap 'rmdir "$LOCK"' EXIT

if [ -e "$ROOT/ops/STOP" ]; then
  say "ops/STOP exists, stopping"
  exit 0
fi

KEY="$(security find-generic-password -a "$USER" -s hebbel-gateway-key -w 2>/dev/null || true)"
if [ -z "$KEY" ] || [ -z "$GATEWAY" ]; then
  say "no gateway key or URL in the Keychain (services hebbel-gateway-key and hebbel-gateway-url); see playbook/local-publish.md"
  notify "No gateway key or URL in the Keychain"
  exit 3
fi

# The key goes to curl on stdin, so it never shows in the process list.
code="$(printf 'header = "Authorization: Bearer %s"\n' "$KEY" |
  curl -sS -m 20 -o /dev/null -w '%{http_code}' -K - "$GATEWAY/models" 2>/dev/null || true)"
if [ "$code" != "200" ]; then
  say "gateway not reachable (HTTP ${code:-none}); is the VPN up? Trying again at the next slot"
  exit 0
fi

git -C "$ROOT" fetch -q origin dev main
if [ ! -e "$W/.git" ]; then
  git -C "$ROOT" worktree add --detach "$W" origin/dev
fi
git -C "$W" checkout -q --detach origin/dev
git -C "$W" reset -q --hard origin/dev
# A failed run leaves its day's files untracked; without this the next run would
# call the day "already published" and never push it.
git -C "$W" clean -fdq -- content app/api/src
if [ ! -d "$W/app/node_modules" ]; then
  say "the publisher worktree has no packages; copy them in (see playbook/local-publish.md, step 2)"
  notify "Publisher worktree needs its packages"
  exit 4
fi

published=0
for n in 0 1 2; do
  d="$(date -u -v+"${n}"d +%F)"
  if [ -f "$W/content/days/$d.json" ]; then
    say "$d already published, skipping"
    continue
  fi
  say "publishing $d"
  if ! GROQ_API_KEY="$KEY" HEBBEL_GATEWAY_URL="$GATEWAY" \
    HEBBEL_GENERATE_MODEL="$GENERATE" HEBBEL_RECHECK_MODEL="$RECHECK" \
    HEBBEL_CONCURRENCY="${HEBBEL_CONCURRENCY:-4}" \
    bash "$HERE/build-day.sh" "$W" "$d"; then
    say "$d failed; nothing was pushed for it. Earlier days this run stay pushed."
    notify "Publishing $d failed, see ops/local-publish"
    break
  fi
  git -C "$W" add -- "content/days/$d.json" "content/bank/$d.json" \
    content/bank/bank.sql app/api/src/content/bundled.generated.ts
  git -C "$W" diff --cached --check
  git -C "$W" commit -q -m "content: publish verified game for $d

Generated and checked on the owner's Mac by the local publisher (D-124).

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
  git -C "$W" push origin HEAD:refs/heads/dev
  published=$((published + 1))
  say "$d pushed to dev"
done

if [ "$published" -gt 0 ]; then
  git -C "$W" fetch -q origin main dev
  git -C "$W" checkout -q -B publisher-main origin/main
  git -C "$W" merge --no-edit origin/dev
  git -C "$W" push origin HEAD:refs/heads/main
  git -C "$W" checkout -q --detach origin/dev
  say "$published day(s) merged to main; deploy is still yours"
  notify "$published day(s) on main. Deploy when ready."
fi
say "done"
