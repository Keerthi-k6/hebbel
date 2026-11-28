// Tests for the guard, format and stop hooks (task P0-04).
// Run with: node --test app/tools/ci/hooks.test.mjs   (from the repository root)
// Uses node:test so it needs no dependencies. If Vitest's default include picks this file up,
// exclude `tools/ci/*.test.mjs` in the Vitest config and run it through this command instead.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..", "..", "..");
const GUARD = path.join(ROOT, ".claude", "hooks", "guard.mjs");
const { evaluate, isSecretName } = await import(GUARD);
const { parseTask } = await import(
  path.join(ROOT, ".claude", "hooks", "stop.mjs")
);

const bash = (command, branch = "task/P0-04", cwd = ROOT) =>
  evaluate(
    { tool_name: "Bash", tool_input: { command }, cwd },
    { root: ROOT, stopRoots: [ROOT], branch },
  );
const tool = (tool_name, tool_input) =>
  evaluate(
    { tool_name, tool_input, cwd: ROOT },
    { root: ROOT, stopRoots: [ROOT] },
  );

const blocked = (res, pattern) => {
  assert.equal(res.blocked, true, "expected the call to be blocked");
  if (pattern) assert.match(res.message, pattern);
};
const allowed = (res) =>
  assert.equal(
    res.blocked,
    false,
    `expected the call to pass, got: ${res.message}`,
  );

describe("file tools", () => {
  test("block writes and edits outside the repository", () => {
    blocked(
      tool("Write", { file_path: "/etc/hosts" }),
      /outside the repository/,
    );
    blocked(
      tool("Edit", { file_path: path.join(os.homedir(), ".zshrc") }),
      /outside the repository/,
    );
    blocked(
      tool("Write", { file_path: path.join(ROOT, "..", "elsewhere.txt") }),
      /outside the repository/,
    );
    blocked(tool("NotebookEdit", { notebook_path: "/tmp/x.ipynb" }), /outside/);
  });
  test("allow writes and edits inside the repository", () => {
    allowed(
      tool("Write", { file_path: path.join(ROOT, "app", "src", "x.ts") }),
    );
    allowed(tool("Edit", { file_path: "docs/README.md" }));
  });
  test("block secret files for every file tool", () => {
    for (const p of [
      ".dev.vars",
      "app/api/.dev.vars",
      ".env",
      ".env.local",
      "certs/server.pem",
      "certs/server.key",
    ]) {
      blocked(tool("Read", { file_path: path.join(ROOT, p) }), /secret/);
    }
    blocked(tool("Write", { file_path: path.join(ROOT, ".env") }), /secret/);
    blocked(
      tool("Grep", { pattern: "KEY", path: path.join(ROOT, ".dev.vars") }),
      /secret/,
    );
    blocked(tool("Glob", { pattern: "**/.env*" }), /secret/);
  });
  test("allow reading ordinary files", () => {
    allowed(tool("Read", { file_path: path.join(ROOT, "README.md") }));
    allowed(tool("Grep", { pattern: "env", path: ROOT }));
    allowed(tool("Glob", { pattern: "**/*.md" }));
  });
  test("secret name matcher", () => {
    for (const n of [
      ".dev.vars",
      ".env",
      ".env.production",
      "a.pem",
      "a/b/id.key",
    ])
      assert.equal(isSecretName(n), true, n);
    for (const n of [
      "environment.ts",
      "monkey.ts",
      "keyboard.md",
      ".key",
      "dev.vars.md",
    ])
      assert.equal(isSecretName(n), false, n);
  });
});

describe("git push", () => {
  test("allow task/* and dev on origin", () => {
    allowed(bash("git push origin task/P0-04"));
    allowed(bash("git push -u origin task/P0-04"));
    allowed(bash("git push origin dev"));
    allowed(bash("git push origin HEAD", "task/P0-04"));
    allowed(bash("git push origin HEAD:task/P0-04"));
    allowed(bash("git push origin refs/heads/dev"));
    allowed(bash("git push -u origin", "task/P1-01"));
    allowed(bash("git push origin --delete task/P0-04"));
    allowed(bash("git push origin :task/P0-04"));
    allowed(bash("git -C . push origin dev"));
  });
  test("block any push to main", () => {
    blocked(bash("git push origin main"), /main/);
    blocked(bash("git push origin HEAD:main"), /main/);
    blocked(bash("git push origin task/P0-04:main"), /main/);
    blocked(bash("git push origin refs/heads/main"), /main/);
    blocked(bash("git push origin HEAD", "main"), /main/);
    blocked(bash("git push origin dev main"), /main/);
    blocked(bash("git push", "main"), /remote/);
  });
  test("block force pushes", () => {
    blocked(bash("git push --force origin task/P0-04"), /Force/);
    blocked(bash("git push -f origin task/P0-04"), /Force/);
    blocked(bash("git push origin task/P0-04 --force-with-lease"), /Force/);
    blocked(bash("git push origin +task/P0-04"), /Force/);
    blocked(bash("git push --mirror origin"), /Force/);
  });
  test("block other remotes and unclear pushes", () => {
    blocked(bash("git push upstream task/P0-04"), /remote/);
    blocked(bash("git push https://example.com/x.git task/P0-04"), /remote/);
    blocked(bash("git push"), /remote/);
    blocked(bash("git push --all origin"), /not allowed/);
    blocked(bash("git push --tags origin"), /not allowed/);
    blocked(bash("git push origin feature/x"), /task\/\* and dev/);
    blocked(bash("git push origin v1.0.0"), /task\/\* and dev/);
  });
  test("block pushes hidden in compound commands, subshells and wrappers", () => {
    blocked(bash("npm run ci && git push origin main"), /main/);
    blocked(bash("echo ok; git push --force origin dev"), /Force/);
    blocked(bash('bash -c "git push origin main"'), /main/);
    blocked(bash("echo $(git push origin main)"), /main/);
    blocked(bash("FOO=1 git push origin main"), /main/);
    blocked(bash("git -c core.x=1 push origin main"), /main/);
  });
});

describe("history rewrites", () => {
  test("block reset --hard, rebase and filter-* on dev and main", () => {
    for (const b of ["dev", "main"]) {
      blocked(bash("git reset --hard HEAD~1", b), /reset --hard/);
      blocked(bash("git rebase origin/main", b), /rebase/);
      blocked(bash("git filter-branch --tree-filter x", b), /filter-branch/);
      blocked(bash("git filter-repo --path x", b), /filter-repo/);
    }
  });
  test("block a rewrite after switching to dev or main in the same command", () => {
    blocked(
      bash("git checkout dev && git reset --hard origin/dev", "task/P0-04"),
      /reset --hard/,
    );
    blocked(bash("git switch main; git rebase x", "task/P0-04"), /rebase/);
  });
  test("block moving or deleting dev and main refs", () => {
    blocked(bash("git branch -f main HEAD", "task/P0-04"), /dev or main/);
    blocked(bash("git branch -D dev", "task/P0-04"), /dev or main/);
    blocked(
      bash("git update-ref refs/heads/main HEAD", "task/P0-04"),
      /update-ref/,
    );
  });
  test("block filter-* on a branch that is not task/*", () => {
    blocked(bash("git filter-branch --all", "task/P0-04"), /filter-branch/);
    blocked(bash("git filter-branch x", "feature"), /filter-branch/);
  });
  test("allow the same operations on task branches and ordinary git", () => {
    allowed(bash("git reset --hard HEAD~1", "task/P0-04"));
    allowed(bash("git rebase dev", "task/P0-04"));
    allowed(bash("git reset --soft HEAD~1", "dev"));
    for (const c of [
      "git status",
      "git diff",
      "git log --oneline",
      "git branch",
      "git worktree list",
      "git add -A",
      'git commit -m "x"',
      "git checkout -b task/P0-05",
    ]) {
      allowed(bash(c, "dev"));
    }
  });
});

describe("shell commands", () => {
  test("block cd outside the repository", () => {
    blocked(bash("cd /tmp && ls"), /outside/);
    blocked(bash("cd .."), /outside/);
    blocked(bash("cd ~"), /outside/);
    blocked(bash("cd"), /not allowed/);
    blocked(bash('cd "$SOMEWHERE"'), /cannot be resolved/);
    blocked(bash("ls && (cd /etc; cat hosts)"), /outside/);
    blocked(bash("echo $(cd /etc && pwd)"), /outside/);
  });
  test("allow cd inside the repository", () => {
    allowed(bash("cd app && npm run ci"));
    allowed(bash("cd docs/architecture; ls"));
    allowed(bash("cd ./app/tools && ls"));
  });
  test("track cd so relative writes resolve from the new directory", () => {
    blocked(bash("cd app && echo x > ../../outside.txt"), /outside/);
    allowed(bash("cd app && echo x > ../inside.txt"));
  });
  test("block writes outside the repository", () => {
    blocked(bash("echo hi > /tmp/x"), /outside/);
    blocked(bash("echo hi >> ~/notes.txt"), /outside/);
    blocked(bash("echo hi &> /etc/x"), /outside/);
    blocked(bash("cat a | tee /tmp/out"), /outside/);
    blocked(bash("rm -rf /tmp/foo"), /outside/);
    blocked(bash("rm -rf ../sibling"), /outside/);
    blocked(bash("mv a.txt /tmp/a.txt"), /outside/);
    blocked(bash("cp a.txt ~/a.txt"), /outside/);
    blocked(bash("mkdir -p /var/x"), /outside/);
    blocked(bash("touch $HOME/x"), /outside/);
    blocked(bash("rm -rf $UNKNOWN/x"), /cannot be resolved/);
    blocked(bash("dd if=a of=/tmp/b"), /outside/);
    blocked(bash("sed -i s/a/b/ /etc/hosts"), /outside/);
    blocked(bash("curl -o /tmp/x https://example.com"), /outside/);
    blocked(bash("npm install -g typescript"), /global/);
    blocked(bash('bash -c "echo x > /tmp/y"'), /outside/);
  });
  test("allow writes inside the repository and to /dev/null", () => {
    allowed(bash("echo hi > app/.cache/x.txt"));
    allowed(bash("echo hi >> notes.md"));
    allowed(bash("npm run build 2>&1 | tee app/.cache/build.log"));
    allowed(bash("npm run ci > /dev/null 2>&1"));
    allowed(bash("mkdir -p app/.cache/npm"));
    allowed(bash("cp /usr/share/dict/words app/.cache/words"));
    allowed(bash("rm -rf app/dist"));
    allowed(bash("sed -i s/a/b/ docs/README.md"));
    allowed(bash(`rm -f ${path.join(ROOT, "app", "x")}`));
  });
  test("block reading secret files through the shell", () => {
    blocked(bash("cat .dev.vars"), /secret/);
    blocked(bash("cat app/api/.dev.vars"), /secret/);
    blocked(bash("head -n1 .env.local"), /secret/);
    blocked(bash("grep KEY .env"), /secret/);
    blocked(bash("cat certs/server.pem"), /secret/);
    blocked(bash("less certs/server.key"), /secret/);
    blocked(bash("cat < .env"), /secret/);
    blocked(bash('bash -c "cat .env"'), /secret/);
    blocked(bash("echo $(cat .dev.vars)"), /secret/);
    blocked(bash("cp .env /tmp/x"), /secret/);
    blocked(bash("echo x > .env"), /secret/);
  });
  test("allow ordinary commands", () => {
    for (const c of [
      "npm run ci",
      "npm ci",
      "npm test",
      "npx biome check .",
      "node --test app/tools/ci/hooks.test.mjs",
      "ls -la docs",
      'git commit -m "P0-04: add hooks"',
      'grep -rn "environment" docs',
      'node -e "console.log(a.key)"',
      'echo "cd /tmp is blocked"',
      "git commit -m \"$(cat <<'EOF'\nP0-04: message\n\ncd /tmp\ncat .env\nEOF\n)\"",
    ]) {
      allowed(bash(c));
    }
  });
});

describe("kill switch", () => {
  const base = path.join(ROOT, "app", ".cache");
  fs.mkdirSync(base, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(base, "hooks-test-"));
  after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  test("blocks every tool call while ops/STOP exists, and none after it is removed", () => {
    const res = (name, ti) =>
      evaluate(
        { tool_name: name, tool_input: ti, cwd: tmp },
        { root: tmp, stopRoots: [tmp], branch: "task/x" },
      );
    allowed(res("Read", { file_path: path.join(tmp, "a.txt") }));
    fs.mkdirSync(path.join(tmp, "ops"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "ops", "STOP"), "");
    for (const [name, ti] of [
      ["Read", { file_path: path.join(tmp, "a.txt") }],
      ["Write", { file_path: path.join(tmp, "a.txt") }],
      ["Bash", { command: "ls" }],
      ["Grep", { pattern: "x" }],
      ["mcp__anything__tool", {}],
    ]) {
      blocked(res(name, ti), /Kill switch/);
    }
    fs.rmSync(path.join(tmp, "ops", "STOP"));
    allowed(res("Bash", { command: "ls" }));
  });

  test("a symlink inside the repository that points outside is treated as outside", () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "hebbel-outside-"));
    try {
      fs.symlinkSync(outside, path.join(tmp, "link"));
      const res = evaluate(
        {
          tool_name: "Write",
          tool_input: { file_path: path.join(tmp, "link", "x.txt") },
          cwd: tmp,
        },
        { root: tmp, stopRoots: [tmp] },
      );
      blocked(res, /outside/);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe("guard process (stdin, exit codes)", () => {
  const run = (payload) =>
    spawnSync("node", [GUARD], {
      input: JSON.stringify(payload),
      encoding: "utf8",
      cwd: ROOT,
    });
  test("exit 2 with a message when blocked", () => {
    const r = run({
      tool_name: "Bash",
      tool_input: { command: "git push origin main" },
      cwd: ROOT,
    });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /Blocked by the Hebbel guard hook/);
    assert.match(r.stderr, /main/);
  });
  test("exit 0 when allowed", () => {
    const r = run({
      tool_name: "Bash",
      tool_input: { command: "git status" },
      cwd: ROOT,
    });
    assert.equal(r.status, 0, r.stderr);
  });
  test("fail closed on malformed input", () => {
    const r = spawnSync("node", [GUARD], {
      input: "not json",
      encoding: "utf8",
      cwd: ROOT,
    });
    assert.equal(r.status, 2);
  });
});

describe("stop hook task parsing", () => {
  test("reads the retry count and the backticked commands in the Checks section", () => {
    const text =
      "---\nid: X-01\nretries: 3\n---\n\n## Goal\n\n`not a check`\n\n## Checks\n\n- `cd app && npm run ci` and the hook tests.\n- `node --test x`\n\n## Out of scope\n\n- `nope`\n";
    const { fm, commands } = parseTask(text);
    assert.equal(fm.retries, "3");
    assert.deepEqual(commands, ["cd app && npm run ci", "node --test x"]);
  });
  test("the real P0-04 task file yields its check command", () => {
    const text = fs.readFileSync(
      path.join(ROOT, "docs", "architecture", "tasks", "P0-04-guard-hooks.md"),
      "utf8",
    );
    assert.deepEqual(parseTask(text).commands, ["cd app && npm run ci"]);
  });
});

describe("settings.json", () => {
  const settings = JSON.parse(
    fs.readFileSync(path.join(ROOT, ".claude", "settings.json"), "utf8"),
  );
  test("sandbox is on and strict", () => {
    assert.equal(settings.sandbox.enabled, true);
    assert.equal(settings.sandbox.allowUnsandboxedCommands, false);
    assert.equal(settings.sandbox.failIfUnavailable, true);
    assert.ok(
      settings.sandbox.network.allowedDomains.includes("registry.npmjs.org"),
    );
  });
  test("cache environment variables point inside app/.cache", () => {
    for (const k of [
      "npm_config_cache",
      "PLAYWRIGHT_BROWSERS_PATH",
      "WRANGLER_LOG_PATH",
    ]) {
      assert.match(settings.env[k], /^app\/\.cache\//, k);
    }
  });
  test("hooks are wired and no bypass is configured", () => {
    assert.match(settings.hooks.PreToolUse[0].hooks[0].command, /guard\.mjs/);
    assert.match(settings.hooks.PostToolUse[0].hooks[0].command, /format\.mjs/);
    assert.match(settings.hooks.Stop[0].hooks[0].command, /stop\.mjs/);
    assert.notEqual(settings.permissions.defaultMode, "bypassPermissions");
    assert.ok(
      !settings.permissions.allow.some((r) => /git push (-f|--force)/.test(r)),
    );
  });
  test("secrets are denied for Read, Edit and Write", () => {
    for (const t of ["Read", "Edit", "Write"]) {
      for (const f of [".dev.vars", ".env", "*.pem", "*.key"])
        assert.ok(
          settings.permissions.deny.includes(`${t}(**/${f})`),
          `${t} ${f}`,
        );
    }
  });
});
