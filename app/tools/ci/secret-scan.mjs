// Secret scan (ADR-011, threat T3). Scans tracked and staged files for common
// key formats. Prints rule ids and locations only, never the matched value.
//
// Usage: node tools/ci/secret-scan.mjs   (from anywhere inside the repository)
// Allowlist: ops/secret-scan-allowlist.txt (format documented in that file).
// A line containing "secret-scan:allow" is skipped.
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { git, repoRoot } from "./git.mjs";

const PLACEHOLDER =
  /example|placeholder|changeme|change-me|your[-_ ]|<[^>]+>|x{4,}|\.{3}|dummy|sample|redacted|fake|todo/i;

/** @param {string} value */
function entropy(value) {
  const counts = new Map();
  for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let bits = 0;
  for (const n of counts.values()) {
    const p = n / value.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

/** @param {string} value */
function looksLikeSecretValue(value) {
  if (PLACEHOLDER.test(value)) return false;
  if (!/\d/.test(value) || !/[A-Za-z]/.test(value)) return false;
  return entropy(value) >= 3.2;
}

/**
 * @typedef {{ id: string, re: RegExp, check?: (match: RegExpExecArray) => boolean }} Rule
 * @type {Rule[]}
 */
export const RULES = [
  {
    id: "aws-access-key-id",
    re: /\b(?:AKIA|ASIA|AGPA|AIDA|AROA)[0-9A-Z]{16}\b/,
  },
  {
    id: "aws-secret-access-key",
    re: /aws_?secret_?access_?key["']?\s*[:=]\s*["']?[A-Za-z0-9/+=]{40}\b/i,
  },
  { id: "github-token", re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { id: "github-fine-grained-token", re: /\bgithub_pat_[A-Za-z0-9_]{50,}\b/ },
  { id: "anthropic-api-key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { id: "openai-api-key", re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}/ },
  { id: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { id: "groq-api-key", re: /\bgsk_[A-Za-z0-9]{40,}\b/ },
  { id: "huggingface-token", re: /\bhf_[A-Za-z0-9]{34,}\b/ },
  { id: "slack-token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { id: "stripe-live-key", re: /\b[sr]k_live_[A-Za-z0-9]{20,}\b/ },
  {
    id: "private-key-block",
    re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/,
  },
  {
    id: "jwt",
    re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  },
  {
    id: "generic-secret-assignment",
    re: /[A-Za-z0-9_.-]*(?:api[_-]?key|secret|token|passw(?:or)?d|credential)[A-Za-z0-9_]*["']?\s*[:=]\s*["']?([A-Za-z0-9/+_=-]{20,})/i,
    check: (match) => looksLikeSecretValue(match[1] ?? ""),
  },
];

const DEV_VARS_ENTRY =
  /^\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=\s*["']?([^\s"'#][^\s"']*)/;
const TEMPLATE_SUFFIX = /\.(?:example|sample|template|dist)$/i;
const SECRET_FILE = [
  /^\.dev\.vars(?:\..+)?$/,
  /^\.env(?:\..+)?$/,
  /\.(?:pem|key|p12|pfx)$/i,
  /^id_(?:rsa|dsa|ecdsa|ed25519)$/,
];

/** @param {string} path */
function isDevVarsFile(path) {
  return /^\.dev\.vars/.test(basename(path)) && !TEMPLATE_SUFFIX.test(path);
}

/** @param {string} path */
function isSecretFileName(path) {
  const name = basename(path);
  if (TEMPLATE_SUFFIX.test(name)) return false;
  return SECRET_FILE.some((re) => re.test(name));
}

/**
 * @param {string} glob
 * @returns {RegExp}
 */
export function globToRegExp(glob) {
  let pattern = glob.endsWith("/") ? `${glob}**` : glob;
  pattern = pattern.replace(/^\.\//, "");
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const ch = /** @type {string} */ (pattern[i]);
    if (ch === "*") {
      if (pattern[i + 1] === "*") {
        if (pattern[i + 2] === "/") {
          out += "(?:.*/)?";
          i += 2;
        } else {
          out += ".*";
          i += 1;
        }
      } else out += "[^/]*";
    } else if (ch === "?") out += "[^/]";
    else out += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

/**
 * Allowlist lines: `<path-glob> [rule-id|*]`. Blank lines and `#` comments are ignored.
 * @param {string} text
 * @returns {{ path: RegExp, rule: string }[]}
 */
export function parseAllowlist(text) {
  const entries = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, "").trim();
    if (!line || line.startsWith("#")) continue;
    const [glob, rule = "*"] = line.split(/\s+/);
    if (glob) entries.push({ path: globToRegExp(glob), rule });
  }
  return entries;
}

/**
 * @param {{ path: RegExp, rule: string }[]} allow
 * @param {string} path
 * @param {string} rule
 */
function isAllowed(allow, path, rule) {
  return allow.some(
    (entry) =>
      entry.path.test(path) && (entry.rule === "*" || entry.rule === rule),
  );
}

/**
 * Scan one file's text.
 * @param {string} text
 * @param {{ path?: string, allow?: { path: RegExp, rule: string }[] }} [options]
 * @returns {{ path: string, line: number, rule: string }[]}
 */
export function scanText(text, options = {}) {
  const path = options.path ?? "";
  const allow = options.allow ?? [];
  const findings = [];
  const add = (/** @type {number} */ line, /** @type {string} */ rule) => {
    if (!isAllowed(allow, path, rule)) findings.push({ path, line, rule });
  };
  const devVars = isDevVarsFile(path);
  text.split(/\r?\n/).forEach((line, index) => {
    if (line.includes("secret-scan:allow")) return;
    const n = index + 1;
    for (const rule of RULES) {
      const match = rule.re.exec(line);
      if (match && (!rule.check || rule.check(match))) add(n, rule.id);
    }
    if (devVars && !line.trim().startsWith("#")) {
      const value = DEV_VARS_ENTRY.exec(line)?.[1];
      if (value && !value.startsWith("$") && !PLACEHOLDER.test(value))
        add(n, "dev-vars-entry");
    }
  });
  return findings;
}

const MAX_BYTES = 2 * 1024 * 1024;

/**
 * Scan tracked files (the index already includes staged additions) plus the staged
 * version of every staged file.
 * @param {{ root?: string, allowlistPath?: string }} [options]
 * @returns {{ findings: { path: string, line: number, rule: string, source: string }[], filesScanned: number }}
 */
export function scanRepo(options = {}) {
  const root = options.root ?? repoRoot(process.cwd());
  const allowlistPath =
    options.allowlistPath ?? join(root, "ops", "secret-scan-allowlist.txt");
  const allow = existsSync(allowlistPath)
    ? parseAllowlist(readFileSync(allowlistPath, "utf8"))
    : [];

  // Tracked files, plus new files that are not ignored and not yet added. Without the second
  // list a secret in a brand-new file passes `npm run ci` until the builder runs `git add`.
  const tracked = [
    ...new Set(
      [
        git(["ls-files", "-z"], { cwd: root }) ?? "",
        git(["ls-files", "-z", "--others", "--exclude-standard"], {
          cwd: root,
        }) ?? "",
      ]
        .join("\0")
        .split("\0")
        .filter(Boolean),
    ),
  ];
  const staged = (
    git(["diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR"], {
      cwd: root,
    }) ?? ""
  )
    .split("\0")
    .filter(Boolean);

  /** @type {{ path: string, line: number, rule: string, source: string }[]} */
  const findings = [];
  const seen = new Set();
  const record = (
    /** @type {{ path: string, line: number, rule: string }[]} */ list,
    /** @type {string} */ source,
  ) => {
    for (const f of list) {
      const key = `${f.path}:${f.line}:${f.rule}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({ ...f, source });
    }
  };

  let filesScanned = 0;
  for (const path of tracked) {
    if (
      isSecretFileName(path) &&
      !isAllowed(allow, path, "secret-file-tracked")
    ) {
      record([{ path, line: 0, rule: "secret-file-tracked" }], "tracked");
    }
    const full = join(root, path);
    if (!existsSync(full) || !statSync(full).isFile()) continue;
    const buffer = readFileSync(full);
    if (buffer.length > MAX_BYTES || buffer.subarray(0, 8000).includes(0))
      continue;
    filesScanned++;
    record(scanText(buffer.toString("utf8"), { path, allow }), "working tree");
  }
  for (const path of staged) {
    const blob = git(["show", `:${path}`], { cwd: root, allowFail: true });
    if (blob === null || blob.length > MAX_BYTES || blob.includes("\0"))
      continue;
    record(scanText(blob, { path, allow }), "staged");
  }
  return { findings, filesScanned };
}

function main() {
  const { findings, filesScanned } = scanRepo();
  if (findings.length === 0) {
    console.log(`secret scan: ok (${filesScanned} files)`);
    return 0;
  }
  console.error(
    "secret scan: potential secrets found (values are not printed)",
  );
  for (const f of findings) {
    console.error(
      `  ${f.path}${f.line ? `:${f.line}` : ""}  ${f.rule}  [${f.source}]`,
    );
  }
  console.error(
    "Remove the secret and rotate it. For a false positive add a line to ops/secret-scan-allowlist.txt.",
  );
  return 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exit(main());
}
