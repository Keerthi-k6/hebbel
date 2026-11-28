import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

export const FOLDERS = ["todo", "doing", "review", "done"] as const;
export type Folder = (typeof FOLDERS)[number];

/** A refusal. The CLI prints the message and exits with code 1. */
export class OpsError extends Error {}

export type Git = (args: string[], cwd: string) => string;
export type CheckRunner = (
  command: string,
  cwd: string,
) => { code: number; output: string };

export const realGit: Git = (args, cwd) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

export const realRunner: CheckRunner = (command, cwd) => {
  const result = spawnSync("sh", ["-c", command], { cwd, encoding: "utf8" });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`
    .trim()
    .split("\n")
    .slice(-15)
    .join("\n");
  return { code: result.status ?? 1, output };
};

export const nowIso = (): string =>
  new Date().toISOString().replace(/\.\d+Z$/, "Z");

const ID_PATTERN = /^P\d+-\d{2,}$/;

export function assertValidId(id: string | undefined): asserts id is string {
  if (!id || !ID_PATTERN.test(id)) {
    throw new OpsError(
      `Invalid task id "${id ?? ""}". Expected something like P0-06.`,
    );
  }
}

export interface TaskLocation {
  id: string;
  folder: Folder;
  path: string;
  fileName: string;
}

export function findTask(root: string, id: string): TaskLocation | undefined {
  for (const folder of FOLDERS) {
    const dir = join(root, "tasks", folder);
    if (!existsSync(dir)) continue;
    const fileName = readdirSync(dir).find(
      (f) => f.endsWith(".md") && (f === `${id}.md` || f.startsWith(`${id}-`)),
    );
    if (fileName) return { id, folder, path: join(dir, fileName), fileName };
  }
  return undefined;
}

/** Find a task or refuse as unknown. */
export function requireTask(
  root: string,
  id: string | undefined,
): TaskLocation {
  assertValidId(id);
  const task = findTask(root, id);
  if (!task)
    throw new OpsError(
      `Unknown task id ${id}: no file in tasks/{todo,doing,review,done}.`,
    );
  return task;
}

export function moveTask(
  root: string,
  task: TaskLocation,
  to: Folder,
): TaskLocation {
  const destDir = join(root, "tasks", to);
  mkdirSync(destDir, { recursive: true });
  const path = join(destDir, task.fileName);
  renameSync(task.path, path);
  return { ...task, folder: to, path };
}

export type Value = string | string[];

export function parseFrontmatter(text: string): {
  data: Record<string, Value>;
  body: string;
} {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!match) return { data: {}, body: text };
  const data: Record<string, Value> = {};
  for (const line of (match[1] ?? "").split("\n")) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const raw = (kv[2] ?? "").trim();
    const list = /^\[(.*)\]$/.exec(raw);
    data[kv[1] as string] = list
      ? (list[1] ?? "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : raw;
  }
  return { data, body: text.slice(match[0].length) };
}

export function str(value: Value | undefined): string {
  return Array.isArray(value) ? value.join(", ") : (value ?? "");
}

export function list(value: Value | undefined): string[] {
  return Array.isArray(value) ? value : value ? [value] : [];
}

/** Set front matter keys, keeping order and appending new keys. */
export function setFrontmatter(
  text: string,
  updates: Record<string, string>,
): string {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!match) throw new OpsError("File has no front matter.");
  const lines = (match[1] ?? "").split("\n");
  for (const [key, value] of Object.entries(updates)) {
    const line = `${key}: ${value}`.trimEnd();
    const index = lines.findIndex((l) => l.startsWith(`${key}:`));
    if (index >= 0) lines[index] = line;
    else lines.push(line);
  }
  return `---\n${lines.join("\n")}\n---\n${text.slice(match[0].length)}`;
}

/** Replace (or append) the content of a `## heading` section. */
export function setSection(
  text: string,
  heading: string,
  content: string,
  mode: "replace" | "append" = "replace",
): string {
  const marker = `## ${heading}`;
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.trim() === marker);
  if (start < 0) return `${text.trimEnd()}\n\n${marker}\n\n${content.trim()}\n`;
  let end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  if (end < 0) end = lines.length;
  const previous = lines
    .slice(start + 1, end)
    .join("\n")
    .trim();
  const next =
    mode === "append" && previous
      ? `${previous}\n\n${content.trim()}`
      : content.trim();
  const before = lines.slice(0, start + 1).join("\n");
  const after = lines.slice(end).join("\n");
  return `${before}\n\n${next}\n${after ? `\n${after}` : ""}`;
}

export function auditPath(root: string, id: string): string {
  return join(root, "ops", "audit", `${id}.md`);
}

export function readText(path: string): string {
  return readFileSync(path, "utf8");
}

export function writeText(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** Commands from the backticked lines of the task's `## Checks` section. */
export function parseChecks(taskText: string): string[] {
  const lines = taskText.split("\n");
  const start = lines.findIndex((l) => l.trim() === "## Checks");
  if (start < 0) return [];
  const commands: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("## ")) break;
    const match = /^\s*(?:[-*]\s+)?`([^`]+)`\s*$/.exec(line);
    if (match?.[1]) commands.push(match[1]);
  }
  return commands;
}

export const worktreeDir = (root: string, id: string): string =>
  join(root, ".worktrees", id);

export interface Worktree {
  path: string;
  branch?: string;
}

export function listWorktrees(root: string, git: Git): Worktree[] {
  const out = git(["worktree", "list", "--porcelain"], root);
  const result: Worktree[] = [];
  let current: Worktree | undefined;
  for (const line of out.split("\n")) {
    if (line.startsWith("worktree ")) {
      current = { path: line.slice("worktree ".length) };
      result.push(current);
    } else if (line.startsWith("branch ") && current) {
      current.branch = line
        .slice("branch ".length)
        .replace(/^refs\/heads\//, "");
    }
  }
  return result;
}
