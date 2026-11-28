#!/usr/bin/env node
// Stop hook: run the active task's checks and block the stop on failure, at most `retries` times
// (front matter key `retries`, default 2). The active task is tasks/doing/<id>*.md where the
// current branch is task/<id>. Checks are the backticked commands in the "## Checks" section.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_RETRIES = 2;

export function parseTask(text) {
  const fm = {};
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  if (m) {
    for (const line of m[1].split('\n')) {
      const kv = line.match(/^([A-Za-z_]+):\s*(.*)$/);
      if (kv) fm[kv[1]] = kv[2].trim();
    }
  }
  const start = text.search(/^## Checks\s*$/m);
  let commands = [];
  if (start >= 0) {
    const rest = text.slice(start).replace(/^## Checks\s*$/m, '');
    const end = rest.search(/^## /m);
    const body = end >= 0 ? rest.slice(0, end) : rest;
    commands = [...body.matchAll(/`([^`]+)`/g)].map((x) => x[1]);
  }
  return { fm, commands };
}

const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const tail = (s, n = 3000) => (s.length > n ? `...${s.slice(-n)}` : s);

function main() {
  let branch = '';
  try {
    branch = git('branch', '--show-current');
  } catch {}
  let warning = '';
  try {
    const n = git('worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length - 1;
    if (n > 3) warning = `Warning: ${n} extra git worktrees exist. Run npm run worktrees:prune.`;
  } catch {}
  const done = (extra = {}) => {
    if (warning && !extra.decision && !extra.systemMessage) extra.systemMessage = warning;
    process.stdout.write(JSON.stringify(extra));
    process.exit(0);
  };

  const m = branch.match(/^task\/(.+)$/);
  if (!m) return done();
  const dir = path.join(root, 'tasks', 'doing');
  let file;
  try {
    file = fs.readdirSync(dir).find((f) => f.endsWith('.md') && (f === `${m[1]}.md` || f.startsWith(`${m[1]}-`)));
  } catch {}
  if (!file) return done();
  const { fm, commands } = parseTask(fs.readFileSync(path.join(dir, file), 'utf8'));
  if (!commands.length) return done();

  const retries = Number.parseInt(fm.retries ?? '', 10);
  const maxRetries = Number.isFinite(retries) ? retries : DEFAULT_RETRIES;
  const stateDir = path.join(root, 'app', '.cache', 'hooks');
  const stateFile = path.join(stateDir, `stop-${m[1].replace(/[^A-Za-z0-9._-]/g, '_')}.json`);
  let attempts = 0;
  try {
    attempts = JSON.parse(fs.readFileSync(stateFile, 'utf8')).attempts ?? 0;
  } catch {}

  const failures = [];
  for (const cmd of commands) {
    const r = spawnSync('bash', ['-c', cmd], { cwd: root, encoding: 'utf8', timeout: 600000 });
    if (r.status !== 0) failures.push(`$ ${cmd}\n(exit ${r.status ?? r.signal})\n${tail(`${r.stdout ?? ''}${r.stderr ?? ''}`)}`);
  }
  if (!failures.length) {
    fs.rmSync(stateFile, { force: true });
    return done();
  }
  if (attempts >= maxRetries) {
    fs.rmSync(stateFile, { force: true });
    return done({ systemMessage: `Task ${m[1]} checks still fail after ${maxRetries} retries. Stopping anyway. Record the failure in the audit entry.` });
  }
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(stateFile, JSON.stringify({ attempts: attempts + 1 }));
  } catch {}
  done({
    decision: 'block',
    reason: `Task ${m[1]} checks failed (attempt ${attempts + 1} of ${maxRetries + 1}). Fix the failures, then stop again.\n\n${failures.join('\n\n')}${warning ? `\n\n${warning}` : ''}`,
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for await (const _ of process.stdin) {
    // drain the hook payload
  }
  main();
}
