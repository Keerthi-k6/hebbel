#!/usr/bin/env node
// PostToolUse hook: format an edited file with Biome. Never blocks; failures are ignored.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EXT = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.jsonc', '.css']);

let raw = '';
for await (const chunk of process.stdin) raw += chunk;
try {
  const input = JSON.parse(raw);
  const file = input.tool_input?.file_path;
  if (typeof file === 'string') {
    const abs = path.resolve(input.cwd ?? root, file);
    const rel = path.relative(root, abs);
    const biome = path.join(root, 'app', 'node_modules', '.bin', 'biome');
    if (!rel.startsWith('..') && EXT.has(path.extname(abs)) && fs.existsSync(abs) && fs.existsSync(biome)) {
      spawnSync(biome, ['format', '--write', '--no-errors-on-unmatched', '--files-ignore-unknown=true', abs], {
        cwd: path.join(root, 'app'),
        stdio: 'ignore',
        timeout: 20000,
      });
    }
  }
} catch {}
process.exit(0);
