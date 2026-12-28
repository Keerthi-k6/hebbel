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
  textCollision,
  topicAsPrompt,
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
  it("holds about 290 concrete topics across the allowed categories", () => {
    // The bound follows the real capacity need: the published and staged corpus
    // keeps growing, and the 14-day capacity test draws against what remains
    // after excluding every used subject and near-duplicate text (P2-47).
    expect(TOPIC_POOL.length).toBeGreaterThanOrEqual(220);
    // Includes the 24-topic expansion for the rolling three-day publish window.
    expect(TOPIC_POOL.length).toBeLessThanOrEqual(294);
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

  it("names the subject a prompt text is about, pool topic or unknown", () => {
    expect(subjectOfPrompt("Name a query language")).toBe("query language");
    // No pool stem matches: the normalised text itself is the unknown
    // subject, so the prompt still consumes its subject (P2-41).
    expect(subjectOfPrompt("Name a fixture topic number 15")).toBe(
      "name a fixture topic number 15",
    );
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
    // Headroom (P2-69, an estimate): at least 14 unused topics are left after
    // the 14 days, so the pool is not one published day from running dry again.
    expect(TOPIC_POOL.length - drawn.size).toBeGreaterThanOrEqual(14);
  });
});

describe("pool growth (P2-69)", () => {
  /** The pool size before P2-69; entries from here on are the appended ones. */
  const ORIGINAL_POOL_SIZE = 228;
  const squash = (s: string): string =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const stemsOfTopic = (t: PoolTopic): string[] =>
    [t.match ?? t.topic, ...(t.synonyms ?? [])].map(squash);
  /** True when one stem contains the other, as text or as a set of words. */
  const clash = (a: string, b: string): boolean => {
    const wa = a.split(" ");
    const wb = b.split(" ");
    return (
      a.includes(b) ||
      b.includes(a) ||
      wa.every((w) => wb.includes(w)) ||
      wb.every((w) => wa.includes(w))
    );
  };

  it("appends at least 30 topics and keeps the original entries in place", () => {
    expect(TOPIC_POOL.length - ORIGINAL_POOL_SIZE).toBeGreaterThanOrEqual(30);
    // The draw is seeded by the day id: the first entry and the last original
    // one must not have moved.
    expect(TOPIC_POOL[0]?.topic).toBe("ai assistant");
    expect(TOPIC_POOL[ORIGINAL_POOL_SIZE - 1]?.topic).toBe(
      "open-source licence change",
    );
  });

  it("gives every new topic a stem no existing stem contains or sits inside", () => {
    TOPIC_POOL.slice(ORIGINAL_POOL_SIZE).forEach((added, i) => {
      TOPIC_POOL.forEach((other, j) => {
        if (j === ORIGINAL_POOL_SIZE + i) return;
        for (const a of stemsOfTopic(added)) {
          for (const b of stemsOfTopic(other)) {
            expect(
              clash(a, b),
              `"${added.topic}" (${a}) clashes with "${other.topic}" (${b})`,
            ).toBe(false);
          }
        }
      });
    });
  });

  it("catches a clashing stem (failure path of the check itself)", () => {
    expect(clash("programming language", "early programming language")).toBe(
      true,
    );
    expect(clash("early programming", "programming language")).toBe(false);
    expect(clash("data breach", "major data breach")).toBe(true);
    expect(clash("ipo", "notable tech ipo")).toBe(true);
  });
});

describe("longest stem wins (P2-69)", () => {
  /** Stages a day whose second prompt (the fixture's "programming language") says `text`. */
  const stage = (text: string): string => {
    const root = tmpRoot();
    const d = dirs(root);
    const day = testDay();
    const p = day.prompts[1];
    if (!p) throw new Error("fixture");
    p.text = text;
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-20.json`, day);
    return root;
  };

  it("maps an early programming language to its own topic, not the broader one", () => {
    expect(subjectOfPrompt("Name an early programming language")).toBe(
      "early programming language",
    );
    expect(subjectOfPrompt("Name a programming language")).toBe(
      "programming language",
    );
  });

  it("does not clash the assigned subject with a used 'programming language' (the 12-20 case)", () => {
    const root = stage("Name a programming language");
    const used = usedSubjects(root);
    expect(used.has("programming language")).toBe(true);
    // The assigned subject is outside the used set, so the draw may hand it out...
    expect(used.has("early programming language")).toBe(false);
    // ...and the drafted prompt about it is classed as that subject, not a clash.
    const drafted = subjectOfPrompt("Name an early programming language");
    expect(used.has(drafted)).toBe(false);
    // A drafted prompt about the broad topic still clashes with the used one.
    expect(used.has(subjectOfPrompt("Name a programming language"))).toBe(true);
  });

  it("still marks both subjects of a compound prompt used", () => {
    const root = stage(
      "Name a linter that checks code style for a specific programming language",
    );
    const used = usedTopics(root);
    expect(used.has("linter")).toBe(true);
    expect(used.has("programming language")).toBe(true);
  });

  it("keeps duplicate-pair topics used together", () => {
    const root = stage("Name a retro game console");
    const used = usedTopics(root);
    expect(used.has("retro game console")).toBe(true);
    expect(used.has("retro gaming console")).toBe(true);
  });

  it("holds on the real published and staged days (the 12-20 used set)", () => {
    const used = new Set<string>();
    for (const root of contentRoots()) {
      for (const s of usedSubjects(root)) used.add(s);
    }
    // The real days use the broad topic; a draft about the assigned narrow
    // topic must not be classed as it, and a draft about the broad one still is.
    if (!used.has("programming language")) return;
    expect(subjectOfPrompt("Name an early programming language")).toBe(
      "early programming language",
    );
    expect(used.has(subjectOfPrompt("Name a programming language"))).toBe(true);
  });

  it("marks only the narrower topic used when a text is about it", () => {
    const root = stage("Name an early programming language");
    const used = usedTopics(root);
    expect(used.has("early programming language")).toBe(true);
    expect(used.has("programming language")).toBe(false);
  });

  it("marks only the broader topic used when a text is about it", () => {
    const root = stage("Name a programming language");
    const used = usedTopics(root);
    expect(used.has("programming language")).toBe(true);
    expect(used.has("early programming language")).toBe(false);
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

describe("near-duplicate subjects (P2-45)", () => {
  // The real prompt texts behind the owner's note, kept as fixtures here (the
  // staged and published day files are private and never committed). All
  // three ask for the same kind of thing, so they must map to one subject.
  const mlLibraryPrompt =
    "Which machine‑learning libraries are widely adopted for model development?";
  const mlFrameworkPrompt = "Name a machine learning framework";
  const deepLearningLibraryPrompt =
    "Name a machine‑learning library used for deep learning";

  it("maps the three real near-duplicates to one pool subject", () => {
    expect(subjectOfPrompt(mlLibraryPrompt)).toBe("machine learning framework");
    expect(subjectOfPrompt(mlFrameworkPrompt)).toBe(
      "machine learning framework",
    );
    expect(subjectOfPrompt(deepLearningLibraryPrompt)).toBe(
      "machine learning framework",
    );
  });

  it("maps the obvious sibling phrasings to the same pool subject", () => {
    for (const text of [
      "Name an ML framework",
      "Name an ML library",
      "Name a deep learning framework",
      "Name a deep learning library",
      "Name a machine learning library",
    ]) {
      expect(subjectOfPrompt(text)).toBe("machine learning framework");
    }
  });

  it("does not drag unrelated library prompts into the group", () => {
    expect(subjectOfPrompt("Name a javascript library")).toBe(
      "javascript library",
    );
    expect(subjectOfPrompt("Name an encryption library")).toBe(
      "encryption library",
    );
  });

  it("a used near-duplicate marks the subject used, so it is never drawn", () => {
    const root = tmpRoot();
    const d = dirs(root);
    // The published 12-03 phrasing alone must block the whole group.
    const day = testDay();
    const p = day.prompts[0];
    if (!p) throw new Error("fixture");
    p.text = mlLibraryPrompt;
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-03.json`, day);
    const used = usedSubjects(root);
    expect(used.has("machine learning framework")).toBe(true);
    for (let i = 0; i < 5; i++) {
      const drawn = drawTopics(`2026-12-2${i}`, used, TOPIC_POOL, new Set());
      expect(drawn.some((t) => t.topic === "machine learning framework")).toBe(
        false,
      );
    }
  });

  it("a near-duplicate draft is rejected against the used set", () => {
    const root = tmpRoot();
    const d = dirs(root);
    const day = testDay();
    const p = day.prompts[0];
    if (!p) throw new Error("fixture");
    // The published 12-06 phrasing is what the used set holds.
    p.text = mlFrameworkPrompt;
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-06.json`, day);
    const used = usedSubjects(root);
    // The redraft path's post-draft check: a drafted prompt phrased as one of
    // the near-duplicates resolves to the used subject and is refused.
    const drafted = subjectOfPrompt(deepLearningLibraryPrompt);
    expect(used.has(drafted)).toBe(true);
    // The draw-side guard: the pool topic itself is refused before any call.
    const topic = TOPIC_POOL.find(
      (t) => t.topic === "machine learning framework",
    );
    if (!topic) throw new Error("fixture");
    expect(() => assertFreshTopic(topic, used)).toThrow(
      /already used by a staged or published prompt/,
    );
  });
});

describe("up-front text exclusion (P2-47)", () => {
  // The real collision shape behind the owner's note, kept as a fixture (the
  // staged and published day files are private and never committed): the
  // topic's plain phrasing is a near-duplicate of a text another day already
  // holds, while the text maps to a different, more general subject — so the
  // subject set alone would not exclude the topic and a draft would be spent
  // on a prompt the post-duplicate gate then throws away.
  const collidingText = "Name a deprecated programming language today";
  const collidingTopic = "deprecated programming language";

  it("spots a text collision the subject mapping cannot see", () => {
    const topic = TOPIC_POOL.find((t) => t.topic === collidingTopic);
    if (!topic) throw new Error("fixture");
    expect(textCollision(topic, [collidingText])).toBe(true);
    expect(textCollision(topic, ["Name a text editor"])).toBe(false);
  });

  it("the draw never offers a topic whose plain phrasing near-duplicates a used text", () => {
    const root = tmpRoot();
    const d = dirs(root);
    const day = testDay();
    const p = day.prompts[0];
    if (!p) throw new Error("fixture");
    p.text = collidingText;
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-01.json`, day);
    // The subject set holds the text's own subject, not the colliding topic:
    // only the text-level check can exclude it.
    const used = usedSubjects(root);
    expect(used.has(collidingTopic)).toBe(false);
    expect(used.has("programming language")).toBe(true);
    for (let i = 0; i < 10; i++) {
      const drawn = drawTopics(`2026-12-2${i}`, used, TOPIC_POOL, new Set(), [
        collidingText,
      ]);
      expect(drawn.some((t) => t.topic === collidingTopic)).toBe(false);
    }
  });

  it("counts text-colliding topics against the pool and names the remainder", () => {
    const used = new Set(
      TOPIC_POOL.slice(0, TOPIC_POOL.length - PROMPT_SLOTS).map((t) => t.topic),
    );
    // Seven topics would remain; a used text colliding with one of them
    // leaves six, and the draw stops naming that number.
    const first = TOPIC_POOL[TOPIC_POOL.length - PROMPT_SLOTS];
    if (!first) throw new Error("fixture");
    expect(() =>
      drawTopics("2026-12-02", used, TOPIC_POOL, new Set(), [
        topicAsPrompt(first),
      ]),
    ).toThrow(/has 6 unused, unfailed topics left.*extend the pool/);
  });
});

describe("subject mapping (P2-41)", () => {
  // The real prompt texts behind the 12-08 leak, kept as fixtures here (the
  // staged day files are private and never committed).
  const milestonePrompt =
    "Name an open‑source project that marked a major milestone (e.g., 1 M stars on GitHub, 10 k contributors, 10‑year anniversary, or a landmark release) in the past five years";
  const anniversaryPrompt =
    "Name an open‑source project that celebrated its 10‑year anniversary in the past five years";
  const transcriptionPrompt = "Name an AI transcription service";

  it("prefers the most specific stem over pool order", () => {
    // The leak: "milestone in ai history" (stem "milestone") sits earlier in
    // the pool than "open source milestone" and shadowed it, so the real
    // subject stayed drawable forever and the exclusion list never named it.
    expect(subjectOfPrompt(milestonePrompt)).toBe("open source milestone");
    // A prompt that is only about an AI-history milestone still maps there.
    expect(subjectOfPrompt("Name a milestone in AI history")).toBe(
      "milestone in ai history",
    );
  });

  it("maps an off-pool prompt to its unknown subject instead of null", () => {
    expect(subjectOfPrompt(anniversaryPrompt)).toBe(
      "name an open source project that celebrated its 10 year anniversary in the past five years",
    );
  });

  it("keeps the earlier mappings intact", () => {
    expect(subjectOfPrompt(transcriptionPrompt)).toBe("ai transcription");
    expect(subjectOfPrompt("Name a diagramming tool")).toBe("diagram tool");
    expect(subjectOfPrompt("Name a password manager")).toBe("password manager");
  });

  it("consumes an off-pool prompt's subject in the used set", () => {
    const root = tmpRoot();
    const d = dirs(root);
    const day = testDay();
    const p = day.prompts[0];
    if (!p) throw new Error("fixture");
    p.text = anniversaryPrompt;
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-01.json`, day);
    const used = usedSubjects(root);
    expect(
      used.has(
        "name an open source project that celebrated its 10 year anniversary in the past five years",
      ),
    ).toBe(true);
    // an untouched topic is still not in the set
    expect(used.has("game engine")).toBe(false);
  });

  it("the milestone prompt marks the real subject used, so it is never drawn again", () => {
    const root = tmpRoot();
    const d = dirs(root);
    const day = testDay();
    const p = day.prompts[0];
    if (!p) throw new Error("fixture");
    p.text = milestonePrompt;
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-01.json`, day);
    const used = usedSubjects(root);
    expect(used.has("open source milestone")).toBe(true);
    // usedTopics also marks the shadowed history topic (its stem "milestone"
    // is in the text); that over-blocks, which is the safe direction.
    expect(used.has("milestone in ai history")).toBe(true);
    for (let i = 0; i < 5; i++) {
      const drawn = drawTopics(`2026-12-2${i}`, used, TOPIC_POOL, new Set());
      expect(drawn.some((t) => t.topic === "open source milestone")).toBe(
        false,
      );
    }
  });
});
