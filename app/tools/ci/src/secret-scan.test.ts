import { afterEach, describe, expect, it } from "vitest";
import { runAudit } from "../audit.mjs";
import { parseAllowlist, scanRepo, scanText } from "../secret-scan.mjs";
import {
  commitAll,
  git,
  initRepo,
  makeScratch,
  removeScratch,
  write,
} from "./test-helpers";

// Git-based tests spawn git and time out at the default 5000 ms when several agents
// share the machine (D-020, D-047b).
const GIT_TEST_TIMEOUT_MS = 30_000;

// Fake secrets are assembled at run time so this file does not contain a real-looking key.
const fake = {
  aws: `${"AKIA"}${"QRSTUVWX23456723"}`,
  github: `${"ghp"}_${"a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"}`,
  anthropic: `${"sk-ant"}-${"api03-Zx9Qw8Er7Ty6Ui5Op4As3Df2Gh1"}`,
  google: `${"AIza"}${"Sy9Qw8Er7Ty6Ui5Op4As3Df2Gh1Jk0LzXcV"}`,
  groq: `${"gsk"}_${"a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8s9T0"}`,
  slack: `${"xoxb"}-${"1234567890-abcdefghij"}`,
  privateKey: `-----${"BEGIN"} ${"RSA"} PRIVATE KEY-----`,
  jwt: `${"eyJhbGciOiJIUzI1NiJ9"}.${"eyJzdWIiOiIxMjM0NTY3ODkwIn0"}.${"dBjftJeZ4CVPmB92K27uhbUJU1p1r"}`,
  value: "k8Jd92LsPq7XvB3nZt0RwY5hQe",
};

const rules = (text: string, path = "src/a.ts") =>
  scanText(text, { path }).map((f) => f.rule);

describe("secret scan: planted fake secrets", () => {
  it.each([
    ["aws-access-key-id", `const id = "${fake.aws}";`],
    ["github-token", `GH=${fake.github}`],
    ["anthropic-api-key", `key: ${fake.anthropic}`],
    ["google-api-key", `url?key=${fake.google}`],
    ["groq-api-key", `x = "${fake.groq}"`],
    ["slack-token", `SLACK=${fake.slack}`],
    ["private-key-block", fake.privateKey],
    ["jwt", `Authorization: Bearer ${fake.jwt}`],
    ["generic-secret-assignment", `CLOUDFLARE_API_TOKEN = "${fake.value}"`],
    ["generic-secret-assignment", `"api_key": "${fake.value}"`],
  ])("detects %s", (rule, text) => {
    expect(rules(text)).toContain(rule);
  });

  it("reports the line number and never the value", () => {
    const findings = scanText(`line one\nconst k = "${fake.aws}";\n`, {
      path: "x.ts",
    });
    expect(findings).toEqual([
      { path: "x.ts", line: 2, rule: "aws-access-key-id" },
    ]);
    expect(JSON.stringify(findings)).not.toContain(fake.aws);
  });

  it("detects .dev.vars content but not comments, templates or placeholders", () => {
    const body = `# comment\nGROQ_KEY=${fake.value}\nEMPTY=\nOTHER=your-key-here\n`;
    expect(rules(body, "api/.dev.vars")).toEqual(["dev-vars-entry"]);
    expect(rules(body, "api/.dev.vars.example")).toEqual([]);
  });
});

describe("secret scan: known false positives", () => {
  it.each([
    ["a code reference", "const token = process.env.GROQ_API_TOKEN_VALUE;"],
    ["a low-entropy value", 'password = "aaaaaaaaaaaaaaaaaaaaaaaa"'],
    [
      "an identifier-like value",
      'secret_name = "database_connection_string_name"',
    ],
    ["a placeholder", 'api_key = "your-api-key-goes-here-1234"'],
    ["the word token in prose", "The token bucket refills every second."],
    [
      "a package lock integrity hash",
      '"integrity": "sha512-Zx9Qw8Er7Ty6Ui5Op4As3Df2Gh1Jk0LzXcVb"',
    ],
    ["a short sk- prefix", "const flag = 'sk-short';"],
  ])("ignores %s", (_name, text) => {
    expect(rules(text)).toEqual([]);
  });

  it("honours the inline marker", () => {
    expect(rules(`const id = "${fake.aws}"; // secret-scan:allow`)).toEqual([]);
  });

  it("honours the allowlist, per file and per rule", () => {
    const allow = parseAllowlist(
      [
        "# comment",
        "docs/**",
        "fixtures/*.txt aws-access-key-id  # reason",
        "",
      ].join("\n"),
    );
    const text = `id = ${fake.aws}\nkey = "${fake.github}"`;
    expect(scanText(text, { path: "docs/deep/a.md", allow })).toEqual([]);
    expect(
      scanText(text, { path: "fixtures/a.txt", allow }).map((f) => f.rule),
    ).toEqual(["github-token"]);
    expect(scanText(text, { path: "src/a.ts", allow })).toHaveLength(2);
  });
});

describe("secret scan: repository scan", {
  timeout: GIT_TEST_TIMEOUT_MS,
}, () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) removeScratch(d);
  });

  function repo() {
    const dir = makeScratch("scan");
    dirs.push(dir);
    initRepo(dir);
    write(dir, "README.md", "hello\n");
    commitAll(dir, "init");
    return dir;
  }

  it("passes a clean repository", () => {
    const dir = repo();
    expect(scanRepo({ root: dir }).findings).toEqual([]);
  });

  it("finds a secret that is only staged, even if the working copy is cleaned", () => {
    const dir = repo();
    write(dir, "src/a.ts", `export const k = "${fake.aws}";\n`);
    git(dir, "add", "src/a.ts");
    write(dir, "src/a.ts", "export const k = 1;\n");
    const findings = scanRepo({ root: dir }).findings;
    expect(findings.map((f) => `${f.path}:${f.rule}:${f.source}`)).toEqual([
      "src/a.ts:aws-access-key-id:staged",
    ]);
  });

  it("finds a secret in a new file that is not added yet, and skips ignored folders", () => {
    const dir = repo();
    write(dir, ".gitignore", "ignored/\n");
    commitAll(dir, "ignore rules");
    write(dir, "src/new.ts", `export const k = "${fake.aws}";\n`);
    write(dir, "ignored/cache.ts", `export const k = "${fake.aws}";\n`);
    const findings = scanRepo({ root: dir }).findings;
    expect(findings.map((f) => `${f.path}:${f.rule}`)).toEqual([
      "src/new.ts:aws-access-key-id",
    ]);
  });

  it("finds a tracked secret file and a secret in a tracked file", () => {
    const dir = repo();
    write(dir, ".dev.vars", `KEY=${fake.value}\n`);
    write(dir, "notes.md", `${fake.privateKey}\n`);
    commitAll(dir, "oops");
    const found = scanRepo({ root: dir }).findings.map(
      (f) => `${f.path}:${f.rule}`,
    );
    expect(found).toEqual(
      expect.arrayContaining([
        ".dev.vars:secret-file-tracked",
        ".dev.vars:dev-vars-entry",
        "notes.md:private-key-block",
      ]),
    );
  });

  it("skips an allowlisted file", () => {
    const dir = repo();
    write(dir, "notes.md", `${fake.privateKey}\n`);
    write(dir, "ops/secret-scan-allowlist.txt", "notes.md private-key-block\n");
    commitAll(dir, "doc");
    expect(scanRepo({ root: dir }).findings).toEqual([]);
  });
});

describe("audit step", () => {
  it("is a warning only: exits 0 when npm audit reports issues", () => {
    const lines: string[] = [];
    const code = runAudit({
      run: () => ({ status: 1 }),
      log: (l) => lines.push(l),
    });
    expect(code).toBe(0);
    expect(lines.join("\n")).toMatch(/WARNING/);
  });

  it("exits 0 when npm audit cannot run, and 0 when it is clean", () => {
    expect(
      runAudit({
        run: () => ({ status: null, error: new Error("offline") }),
        log: () => {},
      }),
    ).toBe(0);
    expect(runAudit({ run: () => ({ status: 0 }) })).toBe(0);
  });

  it("fails in strict mode (the Phase 2 gate)", () => {
    expect(
      runAudit({ run: () => ({ status: 1 }), strict: true, log: () => {} }),
    ).toBe(1);
  });
});
