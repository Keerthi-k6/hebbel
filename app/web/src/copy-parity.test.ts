import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Copy parity with the owner brief (D-082): every in-scope string of
 * ops/design-brief-v9.md must appear in app/web/src, case-insensitive, or sit in the
 * allowlist below with its reason. The brief is read as data and never executed; only
 * this test's own logic runs on it.
 *
 * Scope, from the task and D-082: the copy tables and the pinned prose lines. Out of
 * scope are the Training Party section (D-065 item 6, deferred), the first-playable-set
 * table and the sample-run lines (D-067, later), the brief's intro paragraph (the
 * wordmark/numerals rule there is D-073: monospace everywhere, no pixel wordmark) and
 * the closing reference note. Design directions around the tables ("what the player
 * sees", the visual treatment paragraphs) describe pictures, not copy, and are not
 * checked.
 */

const BRIEF_PATH = fileURLToPath(
  new URL("../../../ops/design-brief-v9.md", import.meta.url),
);
const SRC_DIR = fileURLToPath(new URL(".", import.meta.url));

interface BriefString {
  text: string;
  where: string;
}

interface Deviation {
  /** A substring (or the whole) of the brief strings it exempts, compared normalised. */
  match: string;
  reason: string;
}

const LEAVE_REASON =
  "D-082 point 2: the brief's lose-the-run line is false here (progress saves per prompt); the planner's copy 'Leave this round? The clock keeps running.' is in the app (P1-77).";
const RESTART_REASON =
  "D-082 point 5: dropped on purpose, one run per day with progress saved per prompt.";
const SAMPLE_REASON =
  "D-119: the owner removed the fly-through (sample run) from the game; the brief still lists it.";
const HOME_REASON =
  "D-119 (UI v2 stage 2): home is one screen; the intro paragraph is gone and the facts line reads '7 prompts. 25 seconds each.' (no spaces around the slash).";
const HOF_REASON =
  "P1-81 (D-082 point 1): the Hall of Fame states that need public rankings (opt-in, posted, already posted, empty board, board error) are deliberately not built; the board ships with the personal best only.";

/**
 * The recorded deviations. Specific entries come first: matching takes the first entry
 * whose text sits inside the brief string. When a deviation lands, its entry stops
 * matching and the stale-entry test below asks for it to be removed.
 */
const DEVIATIONS: readonly Deviation[] = [
  {
    match: "Leave this run? Your current run will be lost",
    reason: LEAVE_REASON,
  },
  {
    match: "Leave run",
    reason:
      "P1-77: the leave confirmation's second button reads 'Leave round'.",
  },
  {
    match: "neurons strengthen their connection when they fire together",
    reason:
      "2026-12-28: the 12-28 answer 'Fire' (a chess engine) matched the word in the how-to-play copy and the open-day leak guard fails on it, so the FAQ says 'are active together'.",
  },
  { match: "Restart this run", reason: RESTART_REASON },
  { match: "Restart run", reason: RESTART_REASON },
  { match: "Watch the fly-through", reason: SAMPLE_REASON },
  { match: "A sample run doesn’t count", reason: SAMPLE_REASON },
  {
    match: "Name a vector database. The obvious one works",
    reason: HOME_REASON,
  },
  { match: "7 prompts / 25 seconds each", reason: HOME_REASON },
  { match: "See how a quiet board learns to light up", reason: SAMPLE_REASON },
  {
    match: "Pick the name that will appear on the board",
    reason: HOF_REASON,
  },
  { match: "Keep it private", reason: HOF_REASON },
  { match: "Post your score", reason: HOF_REASON },
  { match: "Score posted", reason: HOF_REASON },
  { match: "View rank", reason: HOF_REASON },
  { match: "already on the board", reason: HOF_REASON },
  { match: "No scores posted yet", reason: HOF_REASON },
  { match: "Rankings couldn't load", reason: HOF_REASON },
  {
    match: "Public rankings are unavailable right now",
    reason:
      "P1-81 (D-082 point 1), reworded by P2-33 (B-19, the B-05 class): the board row pins 'Public rankings are not available yet.' instead of the brief's 'right now'.",
  },
  {
    match: "Your best",
    reason:
      "P1-81 (D-082 point 1): the player row pins 'Personal best on this device' instead of the brief's 'Your best'.",
  },
  {
    match: "Off / On",
    reason:
      "P1-77: the sound control shows the current state after the label (Off or On), not both at once.",
  },
  {
    match: "Your private recap also shows your answers",
    reason:
      "P2-12 (S9): the recap shows matched answers and tiers; an unlisted answer shows its tier and points only, never the typed text.",
  },
  {
    match: "Open Training Party to play live",
    reason:
      "P2-12 (S10, D-065 item 6): Training Party is an unavailable entry, so the FAQ no longer presents it as live.",
  },
  {
    match: "Hallucination",
    reason:
      "The tier names render from the frozen contracts package (@hebbel/contracts, src/content.ts), which sits outside app/web/src; the name is pinned there.",
  },
];

/** Normalises copy for comparison: curly quotes to ASCII, the brief's · and the app's dashes to one separator, whitespace collapsed, lowercased. */
function norm(s: string): string {
  return s
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[·–—]/g, "|")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** True when a brief string carries no checkable words outside its {placeholders}. */
function placeholderOnly(s: string): boolean {
  const letters = s.replace(/\{[^{}]*\}/g, "").match(/[A-Za-z]/g) ?? [];
  return letters.length < 3;
}

function has(corpus: string, needle: string): boolean {
  // A trailing period may sit outside the app's string (a row label, a list item).
  return corpus.includes(needle) || corpus.includes(needle.replace(/\.$/, ""));
}

/** Case-insensitive presence, with {placeholders} standing for rendered values: their literal chunks (three letters or more) must each appear. */
function isInApp(fragment: string, corpus: string): boolean {
  const n = norm(fragment);
  if (!n) return true;
  if (!n.includes("{")) return has(corpus, n);
  const chunks = n
    .split(/\{[^{}]*\}/g)
    .map((c) => c.trim())
    .filter((c) => (c.match(/[a-z]/g) ?? []).length >= 3);
  return chunks.every((c) => has(corpus, c));
}

function deviationFor(fragment: string): Deviation | null {
  const n = norm(fragment);
  for (const d of DEVIATIONS) {
    if (n.includes(norm(d.match))) return d;
  }
  return null;
}

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

/** A copy table: the first column names the state, the rest is player-facing copy. */
function parseTable(body: string, where: string, out: BriefString[]): void {
  const rows = body.split("\n").filter((l) => l.trim().startsWith("|"));
  if (rows.length < 3) {
    throw new Error(`No copy table found in the brief section: ${where}`);
  }
  const header = cells(rows[0] ?? "");
  const drop = new Set<number>([0]);
  // The result table's first column is the tier name itself, which is copy.
  if (/^result$/i.test(header[0] ?? "")) drop.delete(0);
  header.forEach((h, i) => {
    if (/what the player sees/i.test(h)) drop.add(i);
    if (/^points$/i.test(h.trim())) drop.add(i);
  });
  for (const row of rows.slice(2)) {
    const cs = cells(row);
    const label = cs[0] ?? "";
    cs.forEach((c, i) => {
      if (drop.has(i) || /^[\d\s%./+-]+$/.test(c)) return;
      for (const frag of c.split("·")) {
        const t = frag.trim();
        if (!t || placeholderOnly(t)) continue;
        out.push({ text: t, where: `${where}: ${label}` });
      }
    });
  }
}

/** One copy fragment per ·-separated part of a line, if the line carries the prefix. */
function parseSeparated(
  line: string,
  prefix: string,
  where: string,
  out: BriefString[],
): boolean {
  if (!line.startsWith(prefix)) return false;
  for (const frag of line.slice(prefix.length).split("·")) {
    const t = frag.trim();
    if (t && !placeholderOnly(t)) out.push({ text: t, where });
  }
  return true;
}

/**
 * The first-run caption (D-085): prose after the result table, not a row, but it is
 * player-facing copy. The line reads "For a first run, … is enough: Connection saved."
 */
function parseFirstRunCaption(body: string, out: BriefString[]): void {
  const line = body.split("\n").find((l) => l.startsWith("For a first run"));
  if (!line) return;
  const m = /:\s*([^.]+\.)/.exec(line);
  const t = (m?.[1] ?? "").trim();
  if (t) out.push({ text: t, where: "Result cards: first-run caption" });
}

function parseTitleScreen(body: string, out: BriefString[]): void {
  for (const line of body.split("\n")) {
    const m = /^- ([A-Za-z ]+): (.*)$/.exec(line.trim());
    if (!m) continue;
    const where = `Title screen: ${m[1]}`;
    if (m[1] === "Small links") {
      // "How to play, Hall of Fame. Menu opens: …. Put "Watch the fly-through" …": the
      // link lists are copy, the trailing Put sentence is an instruction (D-067).
      for (const sentence of (m[2] ?? "").split(/(?<=\.)\s+/)) {
        const s = sentence.trim();
        if (s.startsWith("Put ")) continue;
        const list = (s.startsWith("Menu opens:") ? s.slice(11) : s)
          .replace(/\s*\([^)]*\)/g, "")
          .replace(/\.$/, "");
        for (const item of list.split(", ")) {
          const t = item.trim();
          if (t) out.push({ text: t, where });
        }
      }
      continue;
    }
    for (const part of (m[2] ?? "").split(", ")) {
      const t = part.trim();
      if (t) out.push({ text: t, where });
    }
  }
}

function parseHowToPlay(body: string, out: BriefString[]): void {
  let ledeDone = false;
  for (const line of body.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith("One prompt, two routes:")) {
      // The example panel: the app splits it into title, prompt, rows and closing, so
      // the line is checked sentence by sentence (the · versus dash rows still match).
      const where = "How to play: example panel";
      out.push({ text: "One prompt, two routes", where });
      for (const sentence of t
        .slice("One prompt, two routes:".length)
        .split(/(?<=\.)\s+/)) {
        const s = sentence.trim();
        if (s) out.push({ text: s, where });
      }
      continue;
    }
    if (parseSeparated(t, "Actions:", "How to play: actions", out)) continue;
    const step = /^\d+\.\s+(.+)$/.exec(t);
    if (step) {
      out.push({ text: step[1] ?? t, where: "How to play: steps" });
      continue;
    }
    if (!ledeDone) {
      out.push({ text: t, where: "How to play: lede" });
      ledeDone = true;
    }
  }
}

function parseFaq(body: string, out: BriefString[]): void {
  for (const line of body.split("\n")) {
    const m = /^\*\*(.+?)\*\*\s*(.*)$/.exec(line.trim());
    if (!m) continue;
    out.push({ text: m[1] ?? "", where: "FAQ: question" });
    const answer = (m[2] ?? "").trim();
    if (answer) out.push({ text: answer, where: "FAQ: answer" });
  }
}

function parseBrief(src: string): BriefString[] {
  const out: BriefString[] = [];
  const sections = src.split(/^## /m).slice(1); // the intro paragraph is meta and D-073
  for (const section of sections) {
    const nl = section.indexOf("\n");
    const title = section.slice(0, nl).trim();
    const body = section.slice(nl + 1);
    if (
      title.startsWith("Training Party") || // D-065 item 6: deferred
      title.startsWith("First playable set") || // D-067: sample-run material
      title.startsWith("Reference from") // background, not player-facing copy
    ) {
      continue;
    }
    if (title.startsWith("Title screen")) {
      parseTitleScreen(body, out);
    } else if (title.startsWith("How to play")) {
      parseHowToPlay(body, out);
    } else if (title.startsWith("FAQ")) {
      parseFaq(body, out);
    } else if (
      title.startsWith("Solo run") ||
      title.startsWith("Result cards") ||
      title.startsWith("Settings and help")
    ) {
      parseTable(body, title, out);
      if (title.startsWith("Result cards")) parseFirstRunCaption(body, out);
    } else if (title.startsWith("Run recap")) {
      // The summary line and the table are copy; the prose around them is design
      // notes, and the share block is an example with sample numbers (share-text.ts
      // pins the builder with its own tests).
      parseSeparated(
        body
          .split("\n")
          .find((l) => l.trim().startsWith("TRAINING COMPLETE")) ?? "",
        "",
        "Run recap: summary line",
        out,
      );
      parseTable(body, "Run recap", out);
    } else if (title.startsWith("Hall of Fame")) {
      parseSeparated(
        body.split("\n").find((l) => l.trim().startsWith("HALL OF FAME")) ?? "",
        "",
        "Hall of Fame: heading line",
        out,
      );
      parseTable(body, "Hall of Fame", out);
    } else {
      throw new Error(`Brief section not scoped for the parity test: ${title}`);
    }
  }
  return out;
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(p));
    else if (
      /\.(ts|tsx|astro)$/.test(entry.name) &&
      !entry.name.includes(".test.")
    )
      out.push(p);
  }
  return out;
}

const strings = parseBrief(readFileSync(BRIEF_PATH, "utf8"));
const corpus = sourceFiles(SRC_DIR)
  .map((p) => readFileSync(p, "utf8"))
  .map(norm)
  .join("\n");

function missingFrom(list: readonly BriefString[]): BriefString[] {
  return list.filter((s) => !deviationFor(s.text) && !isInApp(s.text, corpus));
}

describe("copy parity with the design brief (D-082)", () => {
  it("keeps every in-scope brief string in the app, allowlisting only the recorded deviations", () => {
    const missing = missingFrom(strings);
    expect(
      missing.map((m) => `${m.where}: ${m.text}`),
      "copy the brief asks for and the app lacks",
    ).toEqual([]);
  });

  it("parses the scoped sections, so a new or emptied section cannot slip through", () => {
    expect(strings.length, "brief strings parsed").toBeGreaterThan(60);
    const texts = strings.map((s) => norm(s.text));
    expect(texts).toContain(
      norm("That answer isn't on this round's list. Try another."),
    );
    expect(texts).toContain(norm("TRAINING COMPLETE"));
    expect(texts).toContain(
      norm("Best finished runs on this set of seven prompts."),
    );
    expect(texts).toContain(
      norm("See the result with less movement. Your score stays the same."),
    );
    // The first-run caption (D-085): prose, not a table row, so it is pinned here too.
    expect(texts).toContain(norm("Connection saved."));
  });

  it("notices a planted brief string that is not in the app (failure path)", () => {
    const planted: BriefString = {
      text: "Planted copy that is not in the app.",
      where: "failure path",
    };
    const missing = missingFrom([...strings, planted]);
    expect(missing).toContainEqual(planted);
    expect(missing.length).toBe(1);
  });

  it("every allowlist entry still matches a brief string, so a landed deviation gets its entry removed", () => {
    for (const d of DEVIATIONS) {
      const m = norm(d.match);
      expect(
        strings.some((s) => norm(s.text).includes(m)),
        `stale deviation entry, the copy is now checked: ${d.match}`,
      ).toBe(true);
    }
  });

  it("carries a reason for every deviation", () => {
    for (const d of DEVIATIONS) {
      expect(d.reason.length, `no reason for ${d.match}`).toBeGreaterThan(20);
    }
  });
});
