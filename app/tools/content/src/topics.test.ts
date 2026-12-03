import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { CategorySchema } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { defaultRoot, dirs, writeJsonInside } from "./paths.ts";
import { testDay, tmpRoot } from "./testkit.ts";
import {
  assertFreshTopic,
  drawTopics,
  loadFailedSubjects,
  type PoolTopic,
  PROMPT_SLOTS,
  recordFailedSubject,
  subjectOfPrompt,
  TOPIC_POOL,
  usedSubjects,
  usedTopics,
} from "./topics.ts";

/**
 * The private staged and published days live in content/ of the checkout the
 * run started in. Inside a git worktree that is the main checkout, two levels
 * above the worktree root; the pool-size test skips the topics used there.
 */
const contentRoots = (): string[] => {
  const roots = [defaultRoot];
  const main = resolve(defaultRoot, "..", "..");
  if (main !== defaultRoot && existsSync(resolve(main, "content")))
    roots.push(main);
  return roots;
};

describe("topic pool (D-110)", () => {
  it("holds about 160 concrete topics across the allowed categories", () => {
    expect(TOPIC_POOL.length).toBeGreaterThanOrEqual(150);
    expect(TOPIC_POOL.length).toBeLessThanOrEqual(180);
    const topics = new Set(TOPIC_POOL.map((t) => t.topic));
    expect(topics.size).toBe(TOPIC_POOL.length);
    for (const t of TOPIC_POOL) {
      expect(CategorySchema.options).toContain(t.category);
      expect(t.topic.length).toBeGreaterThan(3);
    }
  });

  it("covers the subjects the test days stage, so the skip can see them", () => {
    const topics = new Set(TOPIC_POOL.map((t) => t.topic));
    for (const subject of [
      "vector database",
      "programming language",
      "web framework",
      "text editor",
      "cloud provider",
      "chatbot",
      "message queue",
    ]) {
      expect(topics.has(subject)).toBe(true);
    }
  });

  it("keeps narrow subjects out of the pool (D-114)", () => {
    // Every pool entry must be able to carry a prompt with at least 20
    // well-known, distinct, citable answers; these cannot.
    const topics = new Set(TOPIC_POOL.map((t) => t.topic));
    for (const narrow of [
      "gpu kernel",
      "feature store",
      "arpanet",
      "protein folding",
      "world model",
      "model quantization",
      "computer use agent",
      "ai moderation tool",
      "synthetic data",
      "interpretability",
      "game playing ai",
    ]) {
      expect(topics.has(narrow)).toBe(false);
    }
  });
});

describe("drawTopics", () => {
  it("draws seven distinct topics, none of them used", () => {
    const used = new Set(TOPIC_POOL.slice(0, 40).map((t) => t.topic));
    const drawn = drawTopics("2026-12-02", used);
    expect(drawn).toHaveLength(PROMPT_SLOTS);
    const names = new Set(drawn.map((t) => t.topic));
    expect(names.size).toBe(PROMPT_SLOTS);
    for (const t of drawn) expect(used.has(t.topic)).toBe(false);
  });

  it("is deterministic: the same day id draws the same topics", () => {
    const used = new Set(TOPIC_POOL.slice(0, 17).map((t) => t.topic));
    const first = drawTopics("2026-12-02", used).map((t) => t.topic);
    const second = drawTopics("2026-12-02", used).map((t) => t.topic);
    expect(second).toEqual(first);
  });

  it("draws different sets for different day ids", () => {
    const used = new Set<string>();
    const a = drawTopics("2026-12-02", used)
      .map((t) => t.topic)
      .sort();
    const b = drawTopics("2026-12-03", used)
      .map((t) => t.topic)
      .sort();
    const c = drawTopics("2027-01-01", used)
      .map((t) => t.topic)
      .sort();
    expect(b).not.toEqual(a);
    expect(c).not.toEqual(a);
    expect(c).not.toEqual(b);
  });

  it("throws when fewer than seven unused topics remain", () => {
    const used = new Set(
      TOPIC_POOL.slice(0, TOPIC_POOL.length - PROMPT_SLOTS + 1).map(
        (t) => t.topic,
      ),
    );
    expect(() => drawTopics("2026-12-02", used)).toThrow(
      /extend the pool in app\/tools\/content\/src\/topics.ts/,
    );
  });
});

describe("usedTopics", () => {
  it("collects the pool topics a staged day's prompt texts name", () => {
    const root = tmpRoot();
    const d = dirs(root);
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-01.json`, testDay());
    const used = usedTopics(root);
    for (const subject of [
      "vector database",
      "programming language",
      "web framework",
      "text editor",
      "cloud provider",
      "chatbot",
      "message queue",
    ]) {
      expect(used.has(subject)).toBe(true);
    }
    expect(used.has("game engine")).toBe(false);
  });

  it("ignores staged files that fail the content schema", () => {
    const root = tmpRoot();
    const d = dirs(root);
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-01.json`, {
      prompts: "not a day",
    });
    expect(usedTopics(root).size).toBe(0);
  });

  it("finds nothing when no days are staged or published", () => {
    expect(usedTopics(tmpRoot()).size).toBe(0);
  });
});

describe("failed subjects (D-116)", () => {
  it("is empty when the file is missing or corrupt", () => {
    expect(loadFailedSubjects(tmpRoot())).toEqual([]);
    const root = tmpRoot();
    mkdirSync(dirs(root).staging, { recursive: true });
    writeFileSync(`${dirs(root).staging}/failed-subjects.json`, "{oops");
    expect(loadFailedSubjects(root)).toEqual([]);
  });

  it("records a subject once, with the day that failed it", () => {
    const root = tmpRoot();
    recordFailedSubject(root, "query language", "2026-12-03", new Date(0));
    recordFailedSubject(root, "query language", "2026-12-04", new Date(0));
    const failed = loadFailedSubjects(root);
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      topic: "query language",
      dayId: "2026-12-03",
    });
  });

  it("names the pool topic a prompt text is about, or null", () => {
    expect(subjectOfPrompt("Name a query language")).toBe("query language");
    expect(subjectOfPrompt("Name a fixture topic number 15")).toBeNull();
  });

  it("maps a prompt phrased around its subject, not just the exact stem (P2-40)", () => {
    // The live collisions: the old substring match missed both, so a redraft
    // offered the subject again and the day drifted.
    expect(subjectOfPrompt("Name a diagramming tool")).toBe("diagram tool");
    expect(
      subjectOfPrompt(
        "Name a software tool used for creating flowcharts and diagrams",
      ),
    ).toBe("diagram tool");
    expect(subjectOfPrompt("Name a password manager")).toBe("password manager");
    // Morphological variants match by prefix; short stem words must be exact.
    expect(subjectOfPrompt("Name a text editors roundup")).toBe("text editor");
    expect(subjectOfPrompt("Name a package manager")).not.toBe(
      "password manager",
    );
  });

  it("drawTopics never offers a failed subject", () => {
    const failed = new Set(["query language", "compiler"]);
    for (let i = 0; i < 5; i++) {
      const drawn = drawTopics(`2026-12-1${i}`, new Set(), TOPIC_POOL, failed);
      expect(drawn).toHaveLength(PROMPT_SLOTS);
      for (const t of drawn) expect(failed.has(t.topic)).toBe(false);
    }
  });

  it("counts failed topics against the pool when checking the size", () => {
    const failed = new Set(
      TOPIC_POOL.slice(0, TOPIC_POOL.length - PROMPT_SLOTS + 1).map(
        (t) => t.topic,
      ),
    );
    expect(() =>
      drawTopics("2026-12-02", new Set(), TOPIC_POOL, failed),
    ).toThrow(/unused, unfailed topics left/);
  });
});

describe("pool size (D-110)", () => {
  it("supports 14 days (98 distinct topics) after a 20-topic skip", () => {
    const used = new Set(TOPIC_POOL.slice(0, 20).map((t) => t.topic));
    const drawn = new Set(used);
    for (let i = 0; i < 14; i++) {
      const topics = drawTopics(
        `2027-01-${String(i + 1).padStart(2, "0")}`,
        drawn,
      );
      expect(topics).toHaveLength(PROMPT_SLOTS);
      for (const t of topics) {
        expect(drawn.has(t.topic)).toBe(false);
        drawn.add(t.topic);
      }
    }
    expect(drawn.size - used.size).toBe(98);
  });

  it("supports 14 days after skipping the topics of the staged and published days", () => {
    const used = new Set<string>();
    for (const root of contentRoots()) {
      for (const t of usedTopics(root)) used.add(t);
    }
    const drawn = new Set(used);
    for (let i = 0; i < 14; i++) {
      const topics = drawTopics(
        `2027-02-${String(i + 1).padStart(2, "0")}`,
        drawn,
      );
      expect(topics).toHaveLength(PROMPT_SLOTS);
      for (const t of topics) {
        expect(drawn.has(t.topic)).toBe(false);
        drawn.add(t.topic);
      }
    }
    expect(drawn.size - used.size).toBe(98);
  });
});

describe("usedSubjects (P2-40)", () => {
  it("unions the exact stems, the broad per-prompt subjects and the failed list", () => {
    const root = tmpRoot();
    const d = dirs(root);
    // The fixture day names its seven topics with the exact stems.
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-01.json`, testDay());
    // A second staged day phrases its subject off-stem: the broad match must
    // still mark the subject used.
    const off = testDay();
    const p = off.prompts[0];
    if (!p) throw new Error("fixture");
    p.text = "Name a software tool used for creating flowcharts and diagrams";
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-02.json`, off);
    recordFailedSubject(root, "query language", "2026-12-02", new Date(0));
    const used = usedSubjects(root);
    // exact stems from the fixture day
    expect(used.has("vector database")).toBe(true);
    // the off-stem phrasing marks its subject used
    expect(used.has("diagram tool")).toBe(true);
    // the failed list is in the set
    expect(used.has("query language")).toBe(true);
    // an untouched topic is not
    expect(used.has("game engine")).toBe(false);
  });

  it("feeds the draw: a used subject is never drawn", () => {
    const root = tmpRoot();
    const d = dirs(root);
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-01.json`, testDay());
    const used = usedSubjects(root);
    const drawn = drawTopics("2026-12-05", used, TOPIC_POOL, new Set());
    expect(drawn).toHaveLength(PROMPT_SLOTS);
    for (const t of drawn) expect(used.has(t.topic)).toBe(false);
    // the diagram collision specifically: used, so never drawn
    expect(used.has("diagram tool")).toBe(false); // not staged here
    const withDiagram = new Set([...used, "diagram tool"]);
    for (let i = 0; i < 5; i++) {
      const more = drawTopics(
        `2026-12-1${i}`,
        withDiagram,
        TOPIC_POOL,
        new Set(),
      );
      expect(more.some((t) => t.topic === "diagram tool")).toBe(false);
    }
  });
});

describe("assertFreshTopic (P2-40)", () => {
  it("refuses a subject the staged or published days already use", () => {
    const topic: PoolTopic = { topic: "diagram tool", category: "tools" };
    expect(() => assertFreshTopic(topic, new Set(["diagram tool"]))).toThrow(
      /already used by a staged or published prompt/,
    );
  });

  it("passes a fresh subject", () => {
    expect(() =>
      assertFreshTopic(
        { topic: "game engine", category: "software" },
        new Set(["diagram tool"]),
      ),
    ).not.toThrow();
  });
});
