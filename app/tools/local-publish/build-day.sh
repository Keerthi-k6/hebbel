#!/usr/bin/env bash
# One game day, start to finish, inside the publisher worktree (D-124). Run by run.sh as
# its own process so `set -e` really stops at the first failing step. Expects
# GROQ_API_KEY (the gateway key), HEBBEL_GATEWAY_URL, HEBBEL_GENERATE_MODEL and
# HEBBEL_RECHECK_MODEL in the environment. Usage: build-day.sh <worktree> <yyyy-mm-dd>
set -euo pipefail
W="$1"
D="$2"
cd "$W/app"
npm run content:fill -w @hebbel/tool-content -- --from "$D" --days 1
npm run content:publish -w @hebbel/tool-content -- "$D" \
  --approved-by 'local-publisher (standing authorization: keerthi-k6)'
# The key is only for generating; the checks below never need it.
unset GROQ_API_KEY HEBBEL_GATEWAY_URL HEBBEL_GENERATE_MODEL HEBBEL_RECHECK_MODEL HEBBEL_CONCURRENCY
npm run content:bank
npm run content:bank-sql
npm run content:build -w @hebbel/api
npm run ci
npm run build:live -w @hebbel/web
