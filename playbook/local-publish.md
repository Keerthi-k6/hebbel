# Local daily publisher

Generates the next game days on the owner's Mac through the gateway (Autodesk VPN needed), checks them with the full CI, pushes them to `dev` and merges `dev` into `main`. It avoids the free-tier Groq limit, and the gateway key never goes into GitHub. It does not deploy: that stays a human step ([D-124](../ops/decisions.md)).

## What a run does

1. Stops if `ops/STOP` exists. Reads the key from the macOS Keychain. Exits quietly if the gateway does not answer (VPN off); the next slot tries again.
2. Resets the worktree `.worktrees/publisher` to `origin/dev`, so the owner's checkout is never touched.
3. For today, +1 and +2 (UTC) with no `content/days/<date>.json`: `content:fill`, `content:publish`, bank, bank SQL, API content build, `npm run ci`, `build:live`. A failing day stops the run. Days already pushed stay pushed.
4. Pushes each checked day to `dev`, then merges `dev` into `main` and pushes. Never force-pushes.
5. Sends a macOS notification and writes `ops/local-publish/<date>.log` (git-ignored).

Models (override with `HEBBEL_GENERATE_MODEL` and `HEBBEL_RECHECK_MODEL`): `glm-5.3` drafts and `kimi-k3-1-pro` checks, so the check stays a different model family. The gateway base URL (the one ending in `/v1`) comes from `HEBBEL_GATEWAY_URL` or the Keychain, and is not written in the repository.

## One-time setup (run in a normal Terminal)

1. Put the key in the Keychain. It prompts at a hidden input; nothing is echoed or saved to a file:
   ```
   security add-generic-password -a "$USER" -s hebbel-gateway-key -w
   ```
   Then the gateway base URL (the same ALF address as in `playbook/alf-setup.md`, ending in `/v1`), at the same kind of prompt:
   ```
   security add-generic-password -a "$USER" -s hebbel-gateway-url -w
   ```
2. Create the worktree and give it the packages the main checkout already has. This copies them (the workspace links inside are relative, so the copy stays self-contained) and downloads nothing. On 2026-12-28 `npm ci` hung for two hours with the VPN up, because the registry reset the connection, so the copy is the default:
   ```
   cd <repo>
   git fetch origin && git worktree add --detach .worktrees/publisher origin/dev
   cd app && find . -name node_modules -type d -prune -not -path './node_modules/*' -not -path '*/.cache/*' | while read d; do mkdir -p "../.worktrees/publisher/app/$(dirname "$d")" && cp -Rc "$d" "../.worktrees/publisher/app/$d"; done
   ```
   When the main checkout's dependencies change (a new package or a version bump), redo the copy. If the registry is reachable, `npm ci` inside `.worktrees/publisher/app` also works.
3. Try one run by hand, with the VPN up, and read the log:
   ```
   bash app/tools/local-publish/run.sh; tail -20 ops/local-publish/$(date -u +%F).log
   ```
4. Install the schedule (three slots a night: 21:00, 23:30 and 02:00 local):
   ```
   mkdir -p ops/local-publish
   sed -e "s#__ROOT__#$PWD#g" -e "s#__HOME__#$HOME#g" app/tools/local-publish/dev.hebbel.local-publish.plist.template > ~/Library/LaunchAgents/dev.hebbel.local-publish.plist
   launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/dev.hebbel.local-publish.plist
   ```
5. Optional, so a sleeping Mac wakes a few minutes before the first slot (needs sudo, so only you can run it): `sudo pmset repeat wakeorpoweron MTWRFSU 20:55:00`.

## Asleep, awake and the VPN

- Awake: runs at each slot. `caffeinate` keeps the Mac awake until the run ends.
- Asleep: launchd runs a missed slot when the Mac wakes. A scheduled wake (step 5) works only on power or with the lid open. A closed lid on battery will not wake.
- The VPN is the weak point. If it is not connected, the run exits with a log line and tries again at the next slot. Check `ops/local-publish/` if a day is missing.

## Turn it off or stop it

- Pause: `launchctl bootout gui/$(id -u)/dev.hebbel.local-publish`, or create `ops/STOP`.
- Remove: bootout, delete `~/Library/LaunchAgents/dev.hebbel.local-publish.plist`, then `git worktree remove --force .worktrees/publisher`.
- Rotate the key: rerun step 1 with `-U` added.

## What still needs a person

- Deploy: `cd app/api && npm run deploy`, then the bank load (`npx wrangler d1 execute hebbel --remote --env production --file ../../content/bank/bank.sql`).
- A day that fails CI. The usual cause is an answer or alias that also appears in site copy (the leak guard). The log names the test. Fix the copy or the topic, never the guard.
