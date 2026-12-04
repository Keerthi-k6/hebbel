# Go-live runbook: the full v1 at a private URL

Status: plan, written for D-096. Nothing here has been run. Every step below is yours (the owner), in your own terminal, on personal accounts only.

## Ground rules

- No agent deploys, logs in, creates cloud resources, sets secrets, spends money or touches the Autodesk ADP folder. Agents prepare config, tests and this runbook (tasks P2-01 to P2-11).
- Personal accounts only. No employer account, email, laptop profile or resource is used at any step. If a login page shows an employer name, stop.
- Run commands in a normal Terminal window, not inside a Claude Code session. Never paste a key into a chat, a file or a command line. Keys are typed at a hidden prompt or piped from a command that does not print them.
- Do not use the `npm run dev` or `db:migrate` scripts for login or deploy. They point wrangler's config folder at `app/api/.cache/` (ADR-011), which would put a login token inside the repository where agents can read it. For the cloud steps use `npx wrangler` directly from `app/api/`, so the token goes to wrangler's default folder in your home directory. Run `export WRANGLER_SEND_METRICS=false` first to switch wrangler telemetry off.
- The wrangler commands below come from wrangler 4.x as the planner knows it. Flags can differ. Run `npx wrangler <command> --help` before each new command and trust the help text over this page. Tasks P2-01 and P2-02 check the offline ones.
- Every plan and limit fact about Cloudflare, Groq and GitHub (free-plan caps, whether Access asks for a card, `_headers` support) is marked "verify on the provider's page". Limits change without notice.
- Every time figure is an estimate.
- Human gates used below: login, secret, billing, deploy, infrastructure, content approval, data deletion, and merge to `main`.

## 0. Before you start

1. Tasks P2-01 to P2-09 are in `tasks/done` and merged into `dev`. P2-10 and P2-11 are written up and signed off by you.
2. Merge `dev` into `main` yourself (gate: merge to `main`). Deploy only from a clean checkout of `main`.
3. From `app/`:
   - `git status` shows nothing to commit.
   - `git rev-parse HEAD`: write the commit down. This is what you deploy, and what you roll back to.
   - `npm ci && npm run ci` passes.
4. Owner decisions you need to have made (see the end of this page): hosting split, Groq model, first live date, where you run `content:verify`, retention for reports and locks.

## 1. Hosting: the recommendation

Recommended: both on Cloudflare, one origin. One Worker serves the API under `/api/v1/*` and the built site as static assets, at `https://hebbel.<your-subdomain>.workers.dev`. This is what ADR-004 already chose.

| | Both on Cloudflare, one origin (recommended) | Site on GitHub Pages in a public repo called hebbel, API on workers.dev |
|---|---|---|
| Private until you say so | Yes. The passphrase gate covers the page and the API. | No. A free Pages site needs a public repo, so every built file is public from the first push, and the Worker gate cannot cover it, so privacy rests on an unlisted URL. |
| CORS | None. The browser client already calls the relative path `/api/v1`. | Needed. The Worker must answer a cross-origin allowlist with one origin, plus preflight handling. |
| Content security policy | `connect-src 'self'` | `connect-src` must name the workers.dev address. |
| Gate cookie on the phone | Same origin, just works. | Cross-origin fetch with a gate cookie is brittle on phones (third-party cookie rules). |
| Deploys | One tool, one command. | Two tools, two places to roll back, and a built-files-only repo to keep clean. |
| Cost | 0 US dollars (verify on the provider's page) | 0 US dollars |
| Downsides | The static files ship with the Worker upload, so a site-only change redeploys the Worker. The public name is `workers.dev` until you buy a domain (billing gate, later). | A public repo is a permanent copy of every build in git history. Source map and leak risk is yours to watch. |

Decision for the private phase: one origin on Cloudflare. A cross-origin variant is parked as task P2-18 and only starts if you pick GitHub Pages for the public phase.

## 2. Content run (no cloud account needed)

Content is bundled into the Worker in v1 (`CONTENT_SOURCE = "bundled"`). The D1 tables `days`, `prompts` and `answers` exist but the Worker does not read them yet. So there is no daily cron that publishes a day. The Worker picks the day by UTC date from what was bundled at deploy time. Consequences:

- Day ids are UTC dates. Generate from the date you plan to go live.
- The phone test must happen on a date that has a published day. With the fixture fallback off in production (task P2-07), a date with no day answers 404 and `/api/v1/health` reports `ok: false`.
- Generate and deploy the next batch before the last bundled date arrives. `predeploy:check` (P2-01) prints how many future days are bundled and warns under five.

Where to run: `content:generate` and `content:verify` call Groq and fetch arbitrary source pages. The dev container firewall allows only a few hosts, so source pages will be dropped (`HEBBEL-FW-DROP`). Open question for you: run these two commands in a Mac Terminal (your terminal, key in one shell only), or widen the container allowlist (an infrastructure change). The planner suggests the Mac Terminal.

Steps. Use the workspace folder, because the root scripts do not forward flags such as `--approved-by` cleanly.

1. Generate. What it does: drafts days into `content/staging/days/`.
   ```
   cd app/tools/content
   read -s "GROQ_API_KEY?Groq key (hidden): "; echo; export GROQ_API_KEY
   npm run content:generate -w @hebbel/tool-content -- --from <first-live-date> --days 14 --number 1
   ```
   Check: the command prints `drafted 14 days`. Roll back: delete the files in `content/staging/days/` (staging only, nothing live).
2. Verify (second model check and source check). Same shell, key still set.
   ```
   npm run content:verify -w @hebbel/tool-content --
   unset GROQ_API_KEY
   ```
   Check: each day prints `pass`. A `FAIL` day stays in staging. Do not use `--fixture`: publish refuses a fixture report.
3. Spot check, by you (gate: content approval). For every staged day open `content/staging/days/<day>.json` and read it. Look for: a prompt that is wrong, dated or sensitive; an answer that is not real; a source URL that does not load or does not mention the answer; tiers that look absurd (they are estimates); `Pinecone` or `Qdrant` as an accepted answer (the guide example panel names them, D-071; task P2-09 makes publish refuse it). Fix by regenerating that day, not by hand-editing, because verify checks a content hash.
4. Publish, one day at a time (gate: content approval).
   ```
   npm run content:publish -w @hebbel/tool-content -- <day> --approved-by "<your name>"
   ```
   Check: prints an `approved:` line and the file appears in `content/days/`. Roll back: delete `content/days/<day>.json` before the next build. It is not live until you deploy.
5. Bank. What it does: pre-scores every listed answer and alias, plus typo variants, for each published day.
   ```
   npm run content:bank -w @hebbel/tool-content --
   npm run content:bank-sql
   ```
   Check: `content/bank/<day>.json` per day and one `content/bank/bank.sql` (task P2-05 adds the second command). Skim the SQL once: it should only `DELETE FROM bank` and `INSERT` into `bank`.
6. Bundle the days into the Worker, from `app/`:
   ```
   npm run content:build -w @hebbel/api
   npm run content:check -w @hebbel/api
   ```
   Check: `content:check` passes. Commit the new files on a branch and merge to `main` (gate: merge to `main`).

The `-w @hebbel/tool-content --` form matters for generate and publish: the root `content:*` aliases call the workspace script through a second `npm run`, which swallows flags unless they follow a `--` (found in the P1-115 dry run; see `ops/content-readiness.md`). The aliases now end with `--` themselves, so the short forms work too; this form is kept because it never depended on that fix.
7. Owner golden-label review (before the gate is trusted, P1-18 item D-032). Open `content/golden/v0.jsonl` and confirm: the TPU case is labelled hall, `asdfgh` is no_signal, cases g-0036 and g-0043 are the mixed ones you intended, attacks are labelled hall. Decide the other D-032 questions listed in `tasks/todo/P1-18-phase-1-exit.md` and write the answers in `ops/phase-1-exit.md` (or ask the planner to record them).
8. Live eval. What it does: runs the golden set through the real Groq judge. 50 cases at about 2.2 seconds each is about two minutes (estimate).
   ```
   cd ../..
   read -s "GROQ_API_KEY?Groq key (hidden): "; echo; export GROQ_API_KEY
   npm run eval -- --chain groq:openai/gpt-oss-20b
   unset GROQ_API_KEY
   ```
   Check: the report under the eval output folder meets the gate (accuracy, injection resistance). Model choice is a proposal: the judge default is openai/gpt-oss-20b for latency (D-098), while content generation uses openai/gpt-oss-120b and the second-model check uses qwen/qwen3.8-27b. Confirm the judge model is still offered on Groq's page (verify on the provider's page). content:generate and content:verify list the key's models first and stop with a message naming the missing id when a model has been retired. If the gate fails, do not deploy with a groq chain. Ask the planner.

### The unattended fill run and the Keychain launcher (P2-43)

Steps 1 and 2 can be run as one command over a range of days. `content:run` loops the fill: it skips days whose sealed report already passes, waits out the Groq daily and per-minute limits itself (a status line names the limit and the provider's resume estimate, then it sleeps, re-probes and retries; at most 20 waits in one run, an estimate, and at most 2 waits on the daily limit), and stops the whole run with one clear next step when a day needs a person — the redraft cap, a guide-example clash, or a day still failing after its full repair budget. The summary goes to the console and to `content/staging/run-summary.md`. It never publishes: step 4's approval and one-day-at-a-time publish stay yours.

One-time setup, the key in the macOS Keychain (the `-w` flag with no value prompts for the key twice and hides what you type):
```
security add-generic-password -s hebbel -a GROQ_API_KEY -w
```
Then run the batch through the launcher, which reads that item into the command's environment only — the key is never printed or written anywhere:
```
node app/tools/content/scripts/keychain-run.mjs npm run content:run -- --from <first-live-date> --days 14
```
Without the launcher, the key-in-environment path from steps 1 and 2 keeps working unchanged:
```
npm run content:run -- --from <first-live-date> --days 14
```
Check: the run prints one summary table and stops with `Next step:` when a person is needed; a rerun of the same command skips the passing days and continues. Roll back: delete the files in `content/staging/days/` (staging only, nothing live). Remove the stored key when you no longer need it: `security delete-generic-password -s hebbel -a GROQ_API_KEY`.

## 3. Cloudflare account and login

1. Create a Cloudflare account with a personal email, turn on two-factor sign-in, and do not add a card (gate: login, billing). Pick a neutral workers.dev subdomain when asked, with no employer name and no full name, because it is part of every URL.
2. In `app/api/`:
   ```
   export WRANGLER_SEND_METRICS=false
   npx wrangler login
   npx wrangler whoami
   ```
   Check: `whoami` shows your personal email and exactly one account you expect. If you own several accounts, `export CLOUDFLARE_ACCOUNT_ID=<personal account id>`.
3. Roll back: `npx wrangler logout`. When you finish a session, log out.

## 4. D1 database and migrations

1. Create (gate: infrastructure):
   ```
   npx wrangler d1 create hebbel
   ```
   It prints a `database_id`. A database id is not a secret.
2. Paste it into the `[env.production]` D1 block of `app/api/wrangler.toml` (the placeholder is `REPLACE_WITH_D1_ID`), commit, and merge. The top-level block keeps the all-zero placeholder on purpose, so a plain `wrangler deploy` without `--env production` fails instead of deploying a fixture-judge Worker.
3. Apply the migrations:
   ```
   npx wrangler d1 migrations apply hebbel --remote --env production
   ```
   Check:
   ```
   npx wrangler d1 execute hebbel --remote --env production --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
   ```
   Expect `answer_counts, answers, bank, days, judge_budget, locks, prompts, reports, score_cache, submissions` and wrangler's migrations table.
4. Load the bank (gate: infrastructure):
   ```
   npx wrangler d1 execute hebbel --remote --env production --file ../../content/bank/bank.sql
   npx wrangler d1 execute hebbel --remote --env production --command "SELECT COUNT(*) AS n FROM bank"
   ```
   Check: `n` is more than zero and matches the number of `INSERT` rows in the file.
5. Roll back: migrations are additive and have no down step. Before the first real traffic you can delete and recreate the database (`npx wrangler d1 delete hebbel`, gate: data deletion). After traffic, use D1 Time Travel (`npx wrangler d1 time-travel info hebbel --env production`, then `restore`). Verify the retention window on the provider's page.
6. Backup now and then: `npx wrangler d1 export hebbel --remote --env production --output ~/hebbel-backups/hebbel-$(date +%F).sql`. Keep it outside the repository. It holds hashed sessions, so treat it as private.

## 5. The production environment and the first deploy

Config rules (enforced by task P2-01 and its tests, so you only need to know them):

- `app/api/wrangler.toml` has an `[env.production]` block. Environments do not inherit bindings or vars, so the block repeats the D1 binding and every setting.
- Production sets `ENVIRONMENT = "production"`, `JUDGE_CHAIN = "groq:openai/gpt-oss-20b"`, `workers_dev = true` and `preview_urls = false`.
- No file ever holds `JUDGE_MODE`, the fixture chain in production, the dev seed `local-dev-only-seed`, or any key. The only place `dev-stub` may appear is the local `dev` script.
- Every cloud command uses `--env production`.

Deploy (gate: deploy):

```
cd app/api
npm run predeploy:check
npm run deploy:dry
npm run deploy
```

What they do: `predeploy:check` refuses to continue on a placeholder database id, a stale content bundle, a dev flag, a fixture chain, or zero future days. `deploy:dry` rebuilds the site with the live build and its leak check, then builds the upload without sending it (an old demo build in `app/web/dist` is never uploaded). `deploy` builds the site with `PUBLIC_SITE_INDEXABLE` unset (private), checks the built files for leaks, and uploads the Worker with the site as static assets (task P2-02).

Check: wrangler prints the URL `https://hebbel.<subdomain>.workers.dev`. Do not share it. The API will answer 500 `The service is not configured.` until the secrets are set. That is the guard working.

Roll back: `npx wrangler rollback --env production` returns to the previous version (the first deploy has none). `npx wrangler versions list --env production` shows versions. To take the site down entirely: `npx wrangler delete --env production` (gate: infrastructure).

## 6. The passphrase gate (do this immediately after the first deploy)

The private phase is gated by a passphrase page the Worker itself serves (task P2-19, decision D-115): every path — the game, the static assets and `/api/v1/*` — answers with the gate page until a valid gate cookie is present. It needs one extra Worker secret (section 7) and no card anywhere.

1. Set the third secret (section 7): `npx wrangler secret put ACCESS_PASSPHRASE --env production` and type a long, unique passphrase at the hidden prompt. The gate is fail-closed: while the secret is missing, every route answers 500 `The service is not configured.`
2. Deploy (section 5). The gate switch `GATE_ENABLED = "1"` is already in the config.
3. Check, with no cookies (a private browser tab, or the smoke script below): every path, `/api/v1/health` included, shows the gate page (403), never the game and never an API body. Check that preview URLs are off (`preview_urls = false` in the config): a second, ungated hostname would defeat the gate.
4. Open the URL on your phone, enter the passphrase once: the page sets an HttpOnly, Secure, SameSite=Strict cookie signed from the session seed (30 days, estimate) and the site loads.
5. Roll back: set `GATE_ENABLED = "0"` in `wrangler.toml` and redeploy (the same switch the public switch in section 14 uses), or delete the secret (`npx wrangler secret delete ACCESS_PASSPHRASE --env production`), which closes every route with 500 not configured.

Known effect: when the gate cookie expires, a fetch from the game returns the gate page, which the client treats as a network error. Reloading the page and entering the passphrase signs you in again.

6b. If you ever prefer Cloudflare Access (a one-time PIN to your email, no passphrase to remember), it needs a payment method at sign-up (D-115: the owner decided not to add a card). The Worker gate above can be replaced with no code change: enable Access on the workers.dev route, then set `GATE_ENABLED = "0"` and redeploy.

## 7. Secrets (gate: secret)

Three secrets, nothing else. Run in `app/api/`.

```
npx wrangler secret put GROQ_API_KEY --env production
openssl rand -hex 32 | npx wrangler secret put SESSION_SALT_SEED --env production
npx wrangler secret put ACCESS_PASSPHRASE --env production
npx wrangler secret list --env production
```

- The first command shows a hidden prompt. Type or paste the key, press Enter. Nothing echoes.
- The second pipes a random 64-character value straight into the prompt, so it never appears on screen or in your shell history. If you prefer to type your own, run the command without the `openssl` part and type at the hidden prompt. The value must be long and random.
- The third prompts for the gate passphrase (section 6). Choose a long, unique phrase; it is never derived from the other two secrets, and it is never logged or echoed. Rotating it does not sign you out: the gate cookie is signed from the session seed, not from the passphrase.
- `secret list` prints names only. Check that you see exactly `GROQ_API_KEY`, `SESSION_SALT_SEED` and `ACCESS_PASSPHRASE`.
- Each `secret put` creates a new Worker version.
- The seed also salts the session hashes (ADR-012). Changing it later makes players' old locks unreachable, so treat it as permanent.
- Roll back: `npx wrangler secret delete <NAME> --env production`. The Worker then answers 500 not configured, which is the safe state (with the gate on, a deleted passphrase closes every route the same way). To rotate the Groq key, make a new one in the Groq console, `secret put` it, then revoke the old one.

## 8. Smoke test

From `app/`, with the gate cookie so the script gets past the gate. Copy the value of the `hebbel_gate` cookie from your phone-sized desktop browser's developer tools after you sign in (section 6), and type it at a hidden prompt.

```
read -s "HEBBEL_SMOKE_COOKIE?Gate cookie (hidden): "; echo; export HEBBEL_SMOKE_COOKIE
npm run smoke -- --url https://hebbel.<subdomain>.workers.dev --expect-private
npm run smoke -- --url https://hebbel.<subdomain>.workers.dev --expect-gated
unset HEBBEL_SMOKE_COOKIE
```

- `--expect-private` (the default) checks the page, health, today's day, headers, robots and the stub-off conditions with the cookie.
- `--expect-gated` checks without the cookie that the page and `/api/v1/*` are refused.
- Add `--play` to answer one prompt and time out one prompt with a throwaway session. This spends one judge call and writes one row of test data. Use it once.
- Exit code 0 means every check passed. A failing check names the check, never the cookie or a response body.

## 9. The phone check (the Phase 2 exit)

On your phone, in a normal browser tab:

1. Open the private URL. Expect the gate page, enter the passphrase (section 6).
2. The title screen loads with no blank flash and no error banner.
3. Begin training and play the day: seven prompts, one valid listed answer, one typo of a listed answer, one plausible unlisted answer, one nonsense answer (expect "no signal. try again" or a hallucination card, never a free tier), one timeout.
4. The recap shows 7 tiles and your score. Copy result works. The back button behaves as D-094 describes.
5. The result card never says `Dev stub` or `Fixture explanation`.
6. Reload during the day: finished prompts show as locked, not as new attempts.
7. The URL in a desktop browser without the gate cookie is refused.
8. Open the observability views (section 10): the requests and the judge call show up.

If the page is blank or stuck: roll back with `npx wrangler rollback --env production`, then read `npx wrangler tail --env production --format pretty`.

## 10. Observability and cost

What exists (task P2-04 adds the structured log lines and the queries):

- Cloudflare dashboard, Workers & Pages, `hebbel`, Metrics: requests, errors, CPU time. D1 dashboard: rows read and written, storage. Names and layout change, verify on the provider's page.
- Live log lines: `npx wrangler tail --env production --format pretty`. Lines are JSON events with the stage that scored (exact, fuzzy, cache, bank, judge), provider, latency and status. They never carry answers, session ids, IP addresses or report notes.
- Judge and cost: the Groq console usage page for model calls, and `app/api/ops/queries.sql` for the judge budget used today, answers per day, no_signal rate and cache entries by writer:
  ```
  cd app/api
  npx wrangler d1 execute hebbel --remote --env production --file ops/queries.sql
  ```
- Do not turn on Cloudflare Workers Logs (`observability` in the config) until task P2-10 has said what it records. It may keep request metadata such as IP addresses, which ADR-012 says is not stored.

The exit criterion "the cost and error dashboards show it" is met when, after your phone run, the Workers metrics show the requests, the Groq usage page shows the judge calls, and the queries show your answers.

## 11. Spend alerts and the hard cap

The design is a cap by construction: no card on Cloudflare, no card on Groq.

- Cloudflare Workers free plan and D1 free plan have daily limits. Past them requests fail or are rejected, and nothing is billed. Verify the exact numbers on the provider's page. The planner's rough figure for D1 writes: 100,000 rows a day, and an answer writes about five rows, so about 20,000 answers a day (estimate, from third-party reports).
- Groq free tier has per-minute and per-day limits, and no bill. The Worker's `DAILY_JUDGE_BUDGET` (1,500 chain runs a day, `wrangler.toml`) turns overload into "no signal. try again", never into an error or a bill.
- Do not add a card to either account for v1. If you ever do (for example Workers Paid, or a paid Groq tier), do these first, in this order: set Cloudflare billing notifications and a usage alert, set the Groq spend limit in its console, then lower `DAILY_JUDGE_BUDGET` if in doubt (gate: billing).
- Alert you can set today with no card: nothing automatic. Add a weekly check of the Groq usage page and the query output to your routine (about five minutes, estimate).

## 12. The daily day and the schedule

- Nothing publishes a day at 00:00 UTC. Days are bundled at deploy time and the Worker selects by UTC date. The reset time stays 00:00 UTC (`RESET_UTC_OFFSET_MINUTES = 0`).
- The only schedule is the retention cron (task P2-08): one cron trigger, daily at an off-peak minute, that deletes old rows. It is declared in the production environment and deploys with the Worker.
- Your recurring chore: before the last bundled date, run section 2 for the next batch, then section 5 again (`npm run deploy`). Aim for at least five days of cushion (estimate: a batch takes one sitting).
- Deploys keep the gate: the switch and the secrets are untouched by `npm run deploy`, and the gate cookie stays valid across deploys (it is signed from the seed, not stored).
- Weekly review (RUNBOOK.md, "Weekly review") uses the same remote commands with `--remote --env production`.

## 13. Turning the stub judge off

There is one switch, and it is "never set it":

- `JUDGE_MODE=dev-stub` is passed only by the local `dev` script. `wrangler.toml` never contains `JUDGE_MODE`.
- The production environment sets `JUDGE_CHAIN` to a groq chain, so the fixture provider is not in the chain. Both facts are tested (P2-01): a test fails if any script other than `dev` mentions the flag, if `wrangler.toml` mentions it, or if the production block has the fixture chain or the dev seed. At runtime the Worker with `ENVIRONMENT = "production"` answers 500 not configured if the flag, the fixture chain, the dev seed or a missing Groq key is present (keys never live in files, so a missing key can only be caught at runtime).
- Smoke check (P2-06): `/api/v1/health` lists only `groq` as a judge provider, never `fixture`, and no response contains the dev stub note.
- This replaces the P1-18 item "remove `--var JUDGE_MODE:dev-stub` from the dev script" for the live site. The flag stays in the local `dev` script so local play still works without a key. This is a change from D-048's wording, so confirm it (see questions).

## 14. Switching to public (later, only when you say so)

Do not do this as part of go-live. Preconditions: P1-18 items marked "blocks going public" below are done; the privacy page is the real policy (P2-10 findings fixed); you have chosen a domain (billing gate, optional).

1. Decide the real address and set `PUBLIC_SITE_URL` to it (https, no trailing slash).
2. Build with the one switch: `PUBLIC_SITE_INDEXABLE=true`. It flips the meta robots tag, `robots.txt` and the `X-Robots-Tag` header together (task P2-03). The build refuses it with a placeholder site URL.
3. Turn the passphrase gate off: set `GATE_ENABLED = "0"` in `wrangler.toml` (section 6, roll back).
4. Redeploy (section 5), run the smoke test with `--expect-public`, then check `https://<site>/robots.txt` allows crawling.
5. Roll back: rebuild without the switch, redeploy, and set `GATE_ENABLED = "1"` back. A search engine that has already fetched a page may keep it for a while.

## 15. Roll back summary

| What | How | Gate |
|---|---|---|
| Bad Worker or site build | `npx wrangler rollback --env production` | deploy |
| Day with a mistake | Delete the day file, rebuild content, redeploy | deploy |
| Bad bank rows | Re-run the bank SQL (it deletes then inserts) | infrastructure |
| Bad secret | `secret delete`, then `secret put` | secret |
| Bad data | D1 Time Travel restore, or restore from an export | data deletion |
| Site shown by mistake | Delete the gate secret (section 6, roll back): every route answers 500 not configured | secret |
| Everything | `npx wrangler delete --env production`, then `npx wrangler logout` | infrastructure |

## Open questions for the owner

1. Hosting split: confirm one origin on Cloudflare (recommended).
2. Judge model: per D-098 the judge defaults to `openai/gpt-oss-20b` (generation uses `openai/gpt-oss-120b`, the second-model check uses `qwen/qwen3.8-27b`). Confirm, or name another after the live eval.
3. First live date, so content is generated from it.
4. Where to run `content:generate` and `content:verify`: Mac Terminal (suggested) or a widened container firewall.
5. When no day is published for today's date, production answers "No day is open" (P2-07). The build-phases doc says a safe previous day is replayed instead. Which do you want for v1? The planner suggests the honest 404 until the content batch is long enough that it cannot happen.
6. Retention for `locks` and `reports`: P2-08 reuses the 30-day setting. Confirm, or name other windows. ADR-012 still lists 30 days as proposed (Q9).
7. D-048 asked for the dev stub flag to be removed from the local `dev` script once a key exists. This plan keeps it for local play and relies on the production guard instead. Confirm.
8. Access without a card: answered in D-115 — Zero Trust asks for a payment method, the owner does not add a card, and the in-Worker passphrase gate (section 6, task P2-19) is the private-phase gate with the third secret.
9. Do P1-16, P1-17, P1-48, P1-49 and P1-60 gate the private URL? The P2 tasks do not wait for them.
10. Wrangler login token: the guard hook (in `.claude/`, outside the planner's files) may not deny reads of wrangler's default config folder in your home directory. Agents already cannot read outside the repository, but check the deny list before you log in.

## Appendix A: where the Phase 1 exit items go

The P1-18 and P1-20 tasks wait on items that do not gate a private URL (P1-16, P1-17, P1-48, P1-49, P1-60 are not done). The P2 tasks do not depend on them. Question for you: confirm that none of those five gates the private URL (the planner thinks only P1-16, the end-to-end test, is worth finishing first).

| Exit item | Blocks private URL | Where handled |
|---|---|---|
| Fixture day never served as today in production (D-029) | Yes | P2-07 |
| Dev seed and fixture judge cannot reach a deploy (D-029, D-048) | Yes | P2-01 |
| Control and bidi characters in report notes (D-029) | Yes, small | P2-07 |
| Leak check that decodes `bundled.generated.ts` (D-029) | Yes | P2-02 |
| Pinecone and Qdrant check against live days (D-071) | Yes | P2-09 |
| Privacy statements checked against what the code stores | Yes (private phase), policy text blocks public | P2-10 |
| Dev advisories and LGPL builds re-accepted (D-029), miniflare and wrangler overrides re-checked (D-033) | Yes | P2-11 |
| Retention beyond `submissions` (D-029) | Yes | P2-08 |
| Phase 1 golden labels, live eval (D-032) | Yes | Section 2, owner |
| Rate limits move out of per-isolate memory (D-029) | No, the passphrase gate bounds abuse | Before public, new task then |
| Under-one-second sessions excluded from counts (D-029) | No | Before public, owner decision |
| Share-image route mounted, PNG decision, Lighthouse (D-050) | No | Before public |
| Delete the dev lab route (D-017, D-030) | No, production build holds only a stub, checked by P2-02 | Before public |
| Typed answers in the public top list (D-029) | No, only listed answers show | Before public, owner decision |
| `confirmed` marker on `CachedScore` (D-021) | No | Contract change proposal before public |
| Devcontainer port 4321 (D-039) | No, not a deploy path | P1-18 |
| Compact history encoding (D-010) | No | P1-18 |

Note on the privacy page: today the answers route marks a judged, unlisted, non-hall answer as `shown`, while the privacy page says typed text appears on public pages only after a human review. P2-10 compares the two. It is a check, not a verdict.

## Appendix B: task order

```
P2-01 production environment and guard
  -> P2-02 static assets and the live build
       -> P2-03 headers and the public switch
            -> P2-06 smoke test (also after P2-05)
  -> P2-04 observability events and queries
       -> P2-07 production day rules and input hygiene
            -> P2-08 scheduled retention
P2-05 bank SQL (independent)       P2-09 guide example guard (independent)
P2-10 privacy check (after P2-04, P2-08)
P2-11 pre-live audit (after P2-02, P2-03, P2-06 to P2-10)
Parked: P2-18 cross-origin option, P2-19 in-Worker gate (renumbered from P2-12/P2-13 by the queue session per D-106: the privacy check P2-10 took those ids for its fix tasks, and P2-15/P2-16/P2-17 already exist as merged tasks)
```

Several tasks share `app.ts`, `wrangler.toml` or `app/package.json`, so they run in a chain, not in parallel.

## Appendix C: stages and effort

All figures are estimates.

| Stage | Who | Estimate |
|---|---|---|
| Agent tasks P2-01 to P2-09 | Agents, queue time | 1 to 2 days |
| P2-10 and P2-11 audits plus your sign-off | Opus plus you | half a day |
| Content run, spot check of 14 days, golden labels, live eval | You | 3 to 4 hours |
| Cloudflare account, login, D1, migrations, bank load | You | 45 minutes |
| First deploy, gate secret, smoke test | You | 1 hour |
| Phone check and reading the dashboards | You | 30 minutes |
