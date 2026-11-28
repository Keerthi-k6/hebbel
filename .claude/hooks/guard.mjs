#!/usr/bin/env node
// PreToolUse guard hook (ADR-010, ADR-015, threat model T3 and T8).
// Reads the hook payload as JSON on stdin. Exit 2 with a message on stderr blocks the call.
// Pure Node, no dependencies. `evaluate` is exported so the tests can call it directly.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROTECTED = new Set(['main', 'dev']);
const ALLOWED_PUSH_BRANCH = /^(task\/[A-Za-z0-9._/-]+|dev)$/;
const WRITE_ALL_ARGS = new Set(['rm', 'rmdir', 'mv', 'mkdir', 'touch', 'chmod', 'chown', 'truncate', 'shred', 'unlink', 'tee']);
const WRITE_LAST_ARG = new Set(['cp', 'ln', 'install', 'rsync']);
const WRAPPERS = new Set(['sudo', 'env', 'command', 'time', 'nohup', 'exec', 'builtin', 'nice', 'then', 'do', 'else', '{', '!']);
const SAFE_DEVICES = new Set(['/dev/null', '/dev/stdout', '/dev/stderr', '/dev/tty']);

class Block extends Error {}
const block = (msg) => {
  throw new Block(msg);
};

// ---------- paths ----------

export function isSecretName(name) {
  const base = path.basename(String(name));
  return base.startsWith('.dev.vars') || base.startsWith('.env') || /^.+\.(pem|key)$/.test(base);
}

function realpathNearest(p) {
  let cur = p;
  const tail = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync(cur), ...tail.reverse());
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return p;
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
}

function expandHome(word) {
  const home = os.homedir();
  return word
    .replace(/^~(?=\/|$)/, home)
    .replace(/^\$\{HOME\}/, home)
    .replace(/^\$HOME(?![A-Za-z0-9_])/, home);
}

// Returns an absolute path, or null when the word cannot be resolved statically.
function resolveWord(word, cwd) {
  const w = expandHome(word);
  if (/[$`]/.test(w)) return null;
  return realpathNearest(path.resolve(cwd, w));
}

function isInside(abs, root) {
  const rel = path.relative(realpathNearest(root), abs);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function requireInside(word, cwd, root, what) {
  if (SAFE_DEVICES.has(word)) return;
  const abs = resolveWord(word, cwd);
  if (abs === null) block(`${what} uses "${word}", which cannot be resolved to a path inside the repository. Use a literal path inside the repository.`);
  if (!isInside(abs, root)) block(`${what} targets "${word}" (${abs}), which is outside the repository (${root}).`);
}

// ---------- shell tokenizer ----------

export function tokenize(s) {
  const out = [];
  let cur = '';
  let has = false;
  let i = 0;
  let heredocs = [];
  const push = () => {
    if (has) out.push({ w: cur });
    cur = '';
    has = false;
  };
  const op = (v) => {
    push();
    out.push({ op: v });
  };
  while (i < s.length) {
    const c = s[i];
    if (c === "'") {
      const j = s.indexOf("'", i + 1);
      const end = j < 0 ? s.length : j;
      cur += s.slice(i + 1, end);
      has = true;
      i = end + 1;
      continue;
    }
    if (c === '"') {
      i++;
      has = true;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === '\\' && i + 1 < s.length) {
          cur += s[i + 1];
          i += 2;
        } else cur += s[i++];
      }
      i++;
      continue;
    }
    if (c === '\\') {
      if (i + 1 < s.length) {
        cur += s[i + 1];
        has = true;
      }
      i += 2;
      continue;
    }
    if (c === '#' && !has) {
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }
    if (c === '\n') {
      op(';');
      i++;
      if (heredocs.length) {
        for (const delim of heredocs) {
          while (i < s.length) {
            let nl = s.indexOf('\n', i);
            if (nl < 0) nl = s.length;
            const line = s.slice(i, nl);
            i = nl + 1;
            if (line.trim() === delim) break;
          }
        }
        heredocs = [];
      }
      continue;
    }
    if (/\s/.test(c)) {
      push();
      i++;
      continue;
    }
    if (c === ';') {
      op(';');
      i++;
      continue;
    }
    if (c === '&') {
      if (s[i + 1] === '&') {
        op('&&');
        i += 2;
      } else if (s[i + 1] === '>') {
        op('>');
        i += s[i + 2] === '>' ? 3 : 2;
      } else {
        op('&');
        i++;
      }
      continue;
    }
    if (c === '|') {
      const dbl = s[i + 1] === '|';
      op(dbl ? '||' : '|');
      i += dbl ? 2 : 1;
      continue;
    }
    if (c === '(' || c === ')') {
      if (c === '(' && cur === '$') {
        cur = '';
        has = false;
      }
      op(c);
      i++;
      continue;
    }
    if (c === '`') {
      op(';');
      i++;
      continue;
    }
    if (c === '>' || c === '<') {
      if (has && /^\d+$/.test(cur)) {
        cur = '';
        has = false;
      } else push();
      i++;
      if (c === '<' && s[i] === '<' && s[i + 1] !== '<') {
        i++;
        if (s[i] === '-') i++;
        while (s[i] === ' ') i++;
        let delim = '';
        const q = s[i] === "'" || s[i] === '"' ? s[i] : null;
        if (q) i++;
        while (i < s.length && (q ? s[i] !== q : /[A-Za-z0-9_.-]/.test(s[i]))) delim += s[i++];
        if (q) i++;
        if (delim) heredocs.push(delim);
        continue;
      }
      let v = c;
      if (c === '>' && s[i] === '>') {
        v = '>>';
        i++;
      } else if (c === '>' && s[i] === '|') i++;
      if (c === '>' && s[i] === '&') {
        i++;
        out.push({ op: 'dup' });
        continue;
      }
      out.push({ op: v });
      continue;
    }
    cur += c;
    has = true;
    i++;
  }
  push();
  return out;
}

// Inner text of $(...) and `...` substitutions (outside single quotes), for recursive checks.
export function substitutions(s) {
  const found = [];
  let inSingle = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'") inSingle = !inSingle;
    else if (inSingle) continue;
    else if (c === '\\') i++;
    else if (c === '$' && s[i + 1] === '(') {
      let depth = 1;
      let j = i + 2;
      while (j < s.length && depth > 0) {
        if (s[j] === '(') depth++;
        else if (s[j] === ')') depth--;
        j++;
      }
      found.push(s.slice(i + 2, depth === 0 ? j - 1 : j));
    } else if (c === '`') {
      const j = s.indexOf('`', i + 1);
      if (j > 0) {
        found.push(s.slice(i + 1, j));
        i = j;
      }
    }
  }
  return found;
}

function segmentsOf(tokens) {
  const segs = [];
  let seg = { words: [], writes: [], reads: [] };
  const flush = () => {
    if (seg.words.length || seg.writes.length || seg.reads.length) segs.push(seg);
    seg = { words: [], writes: [], reads: [] };
  };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.w !== undefined) seg.words.push(t.w);
    else if (t.op === '>' || t.op === '>>') {
      if (tokens[i + 1]?.w !== undefined) seg.writes.push(tokens[++i].w);
    } else if (t.op === '<') {
      if (tokens[i + 1]?.w !== undefined) seg.reads.push(tokens[++i].w);
    } else if (t.op === 'dup') {
      if (tokens[i + 1]?.w !== undefined) i++;
    } else flush();
  }
  flush();
  return segs;
}

// ---------- git ----------

function gitBranch(dir) {
  try {
    const out = execFileSync('git', ['-C', dir, 'branch', '--show-current'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return out || null;
  } catch {
    return null;
  }
}

function checkPush(args, branch) {
  let force = false;
  const pos = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') {
      pos.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      if (a.startsWith('--force') || a === '--mirror') force = true;
      else if (['--all', '--tags', '--prune', '--follow-tags'].includes(a)) block(`git push ${a} is not allowed. Push one named branch: task/* or dev.`);
      else if (a === '--repo' || a.startsWith('--repo=')) block('git push --repo is not allowed. Push to origin only.');
      else if (a === '--push-option' || a === '--receive-pack' || a === '--exec') i++;
    } else if (a.startsWith('-') && a.length > 1) {
      if (/f/.test(a)) force = true;
      if (/o$/.test(a)) i++;
    } else pos.push(a);
  }
  if (force) block('Force pushes are not allowed (git push --force, --force-with-lease, --mirror or a "+" refspec).');
  const [remote, ...specs] = pos;
  if (!remote) block('git push without an explicit remote is not allowed. Use `git push origin <task/*|dev>`.');
  if (remote !== 'origin') block(`Pushing to "${remote}" is not allowed. Only the "origin" remote may be pushed to.`);
  const check = (name) => {
    if (name === 'main' || name === 'master') block('Pushing to main is not allowed. The owner merges to main.');
    if (!ALLOWED_PUSH_BRANCH.test(name) || name.includes('..')) block(`Pushing "${name}" is not allowed. Only task/* and dev may be pushed to origin.`);
  };
  if (specs.length === 0) {
    if (!branch) block('Cannot tell which branch this push would send. Use `git push origin <task/*|dev>`.');
    check(branch);
    return;
  }
  for (const spec of specs) {
    if (spec.startsWith('+')) block('Force pushes are not allowed (a "+" refspec forces the update).');
    const colon = spec.indexOf(':');
    let dst = colon >= 0 ? spec.slice(colon + 1) : spec;
    if (colon >= 0 && dst === '') block(`Refspec "${spec}" has no destination.`);
    dst = dst.replace(/^refs\/heads\//, '');
    if (dst === 'HEAD') {
      if (!branch) block('Cannot resolve HEAD to a branch. Name the branch to push.');
      dst = branch;
    }
    check(dst);
  }
}

function checkGit(words, state, root) {
  let i = 1;
  let dir = state.cwd;
  while (i < words.length && words[i].startsWith('-')) {
    const o = words[i];
    if (o === '-C') {
      requireInside(words[i + 1] ?? '', state.cwd, root, 'git -C');
      dir = resolveWord(words[i + 1], state.cwd) ?? dir;
      i += 2;
    } else if (o === '-c' || o === '--namespace' || o === '--exec-path') i += 2;
    else if (o === '--git-dir' || o === '--work-tree') {
      requireInside(words[i + 1] ?? '', state.cwd, root, `git ${o}`);
      i += 2;
    } else {
      if (/^--(git-dir|work-tree)=/.test(o)) requireInside(o.split('=')[1], state.cwd, root, `git ${o.split('=')[0]}`);
      i++;
    }
  }
  const sub = words[i];
  const args = words.slice(i + 1);
  if (!sub) return;
  const branch = () => state.branch ?? (state.branch = gitBranch(dir));
  const onProtected = () => PROTECTED.has(branch() ?? '');
  const names = (a) => a.filter((x) => !x.startsWith('-'));

  if (sub === 'push') return checkPush(args, branch());
  if (sub === 'checkout' || sub === 'switch') {
    const target = names(args).at(-1);
    if (target && (PROTECTED.has(target) || /^task\//.test(target))) state.branch = target;
    return;
  }
  if (sub === 'reset' && args.includes('--hard') && onProtected()) {
    block(`git reset --hard is not allowed on ${branch()}. Rewriting dev or main is blocked.`);
  }
  if (sub === 'rebase' && onProtected()) block(`git rebase is not allowed on ${branch()}. Rewriting dev or main is blocked.`);
  if (sub.startsWith('filter-')) {
    const risky = onProtected() || args.some((a) => PROTECTED.has(a) || a === '--all' || /refs\/heads\/(main|dev)\b/.test(a)) || !/^task\//.test(branch() ?? '');
    if (risky) block(`git ${sub} is not allowed here. History rewriting is blocked on dev, main and when the branch is not task/*.`);
  }
  if (sub === 'branch' && args.some((a) => /^-[a-zA-Z]*[fDMmC]|^--(force|move|copy|delete)/.test(a)) && names(args).some((a) => PROTECTED.has(a))) {
    block('Moving, forcing or deleting dev or main is not allowed.');
  }
  if (sub === 'update-ref' && args.some((a) => /^(refs\/heads\/)?(main|dev)$/.test(a))) block('git update-ref on dev or main is not allowed.');
}

// ---------- commands ----------

function checkSegment(seg, state, root, depth) {
  for (const w of [...seg.words, ...seg.reads]) {
    for (const part of w.split('=')) {
      if (isSecretName(part)) block(`"${part}" is a secret file (.dev.vars, .env*, *.pem, *.key). Reading or writing secret files is blocked.`);
    }
  }
  for (const target of seg.writes) {
    if (isSecretName(target)) block(`"${target}" is a secret file. Writing secret files is blocked.`);
    requireInside(target, state.cwd, root, 'Shell redirect');
  }
  const words = [...seg.words];
  while (words.length && (WRAPPERS.has(words[0]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0]))) words.shift();
  if (!words.length) return;
  const cmd = path.basename(words[0]);
  const args = words.slice(1);
  const positional = args.filter((a) => !a.startsWith('-'));

  if ((cmd === 'bash' || cmd === 'sh' || cmd === 'zsh') && depth < 4) {
    const k = args.findIndex((a) => /^-[a-z]*c$/.test(a));
    if (k >= 0 && args[k + 1] !== undefined) checkCommand(args[k + 1], state, root, depth + 1);
    return;
  }
  if (cmd === 'eval' && depth < 4) return checkCommand(args.join(' '), state, root, depth + 1);

  if (cmd === 'cd' || cmd === 'pushd') {
    const target = positional[0];
    if (target === undefined || target === '-') block(`${cmd} without a repository path is not allowed. Stay inside the repository.`);
    requireInside(target, state.cwd, root, cmd);
    state.cwd = resolveWord(target, state.cwd);
    state.branch = undefined;
    return;
  }
  if (cmd === 'git') return checkGit(words, state, root);

  if (WRITE_ALL_ARGS.has(cmd)) for (const p of positional) requireInside(p, state.cwd, root, cmd);
  else if (WRITE_LAST_ARG.has(cmd) && positional.length) requireInside(positional.at(-1), state.cwd, root, cmd);
  else if (cmd === 'dd') for (const a of args) if (a.startsWith('of=')) requireInside(a.slice(3), state.cwd, root, 'dd');
  if ((cmd === 'sed' || cmd === 'perl') && args.some((a) => /^-[a-zA-Z]*i/.test(a) || a.startsWith('--in-place'))) {
    for (const p of positional) requireInside(p, state.cwd, root, `${cmd} -i`);
  }
  if (cmd === 'curl' || cmd === 'wget') {
    args.forEach((a, k) => {
      if (['-o', '-O', '--output', '-P', '--directory-prefix'].includes(a) && args[k + 1]) requireInside(args[k + 1], state.cwd, root, cmd);
    });
  }
  if ((cmd === 'npm' || cmd === 'pnpm' || cmd === 'yarn') && args.some((a) => a === '-g' || a === '--global')) {
    block(`${cmd} global installs write outside the repository and are blocked.`);
  }
}

function checkCommand(command, state, root, depth = 0) {
  for (const inner of substitutions(command)) checkCommand(inner, state, root, depth + 1);
  for (const seg of segmentsOf(tokenize(command))) checkSegment(seg, state, root, depth);
}

// ---------- entry ----------

export function evaluate(input, opts = {}) {
  const root = opts.root;
  const stopRoots = opts.stopRoots ?? [root];
  for (const r of stopRoots) {
    if (fs.existsSync(path.join(r, 'ops', 'STOP'))) {
      return { blocked: true, message: 'Kill switch: ops/STOP exists, so every tool call is blocked. The owner removes ops/STOP to resume.' };
    }
  }
  const tool = input.tool_name ?? '';
  const ti = input.tool_input ?? {};
  const cwd = input.cwd ?? root;
  try {
    if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
      const p = ti.file_path ?? ti.notebook_path;
      if (p) {
        if (isSecretName(p)) block(`"${p}" is a secret file. Editing secret files is blocked.`);
        requireInside(p, cwd, root, tool);
      }
    } else if (['Read', 'Grep', 'Glob'].includes(tool)) {
      for (const p of [ti.file_path, ti.path, ti.pattern, ti.glob]) {
        if (typeof p === 'string' && isSecretName(p)) block(`"${p}" is a secret file (.dev.vars, .env*, *.pem, *.key). Reading secret files is blocked.`);
      }
    } else if (tool === 'Bash' && typeof ti.command === 'string') {
      const state = { cwd, branch: opts.branch };
      checkCommand(ti.command, state, root);
    }
  } catch (e) {
    if (e instanceof Block) return { blocked: true, message: e.message };
    throw e;
  }
  return { blocked: false };
}

function repoRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
}

function stopRootsFor(root) {
  const roots = new Set([root]);
  try {
    const common = execFileSync('git', ['-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (common) roots.add(path.dirname(common));
  } catch {}
  return [...roots];
}

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  const root = repoRoot();
  try {
    const input = JSON.parse(raw);
    const res = evaluate(input, { root, stopRoots: stopRootsFor(root) });
    if (res.blocked) {
      process.stderr.write(`Blocked by the Hebbel guard hook: ${res.message}\n`);
      process.exit(2);
    }
  } catch (e) {
    process.stderr.write(`Blocked by the Hebbel guard hook: it could not check this call safely (${e.message}).\n`);
    process.exit(2);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
