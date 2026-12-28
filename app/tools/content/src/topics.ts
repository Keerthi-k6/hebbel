import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { type Category, DaySchema } from "@hebbel/contracts";
import { ContentError, dirs, readJson, writeJsonInside } from "./paths.ts";
// The plan-time text check (P2-47) uses the same similarity the post-draft
// duplicate gate runs on, so "excluded before the draft" and "rejected after
// it" can never disagree about what a near-duplicate is. verify.ts does not
// import this module, so the edge is acyclic.
import { jaccard, NEAR_DUPLICATE_THRESHOLD, pageKey } from "./verify.ts";

/**
 * One curated topic of the day seed list (D-110). The topic is a concrete
 * subject, not a whole category, so the model never free-picks the obvious
 * prompt ("a programming language") for every day.
 */
export interface PoolTopic {
  /** The subject, shown to the model as the assigned topic of a prompt slot. */
  topic: string;
  /** The category the prompt for this topic must use. */
  category: Category;
  /**
   * Lowercase stem looked for in staged and published prompt texts when
   * collecting used topics; defaults to `topic`. Broader than the topic where
   * prompts phrase it differently (for example "licen" matches both spellings
   * of licence/license and their plurals).
   */
  match?: string;
  /**
   * Extra stems that map to this topic (P2-45): near-duplicate phrasings of
   * the same subject share one pool topic, so the used-subject exclusion
   * catches them across days. A prompt about any synonym counts as a prompt
   * about the topic, and the topic is never drawn again once one of them is
   * used. Synonyms are full stems, not substrings; list an irregular plural
   * explicitly when the word matcher cannot reach it ("libraries" does not
   * start with "library").
   */
  synonyms?: readonly string[];
}

/**
 * The curated topic pool (D-110): concrete subjects across the allowed
 * categories. Reviewable and extendable data — add entries, never renumber;
 * the draw is seeded by the day id, so reordering changes which day gets
 * which topics. Since D-114 every entry must be able to carry a prompt with
 * at least 20 well-known, distinct, citable answers: narrow or obscure
 * entries (a single system, a technique with a handful of named answers, a
 * single-vendor niche) are not in the pool.
 */
export const TOPIC_POOL: readonly PoolTopic[] = [
  // ai
  { topic: "ai assistant", category: "ai", match: "ai assistant" },
  { topic: "chatbot", category: "ai" },
  { topic: "ai image generator", category: "ai" },
  { topic: "ai video generator", category: "ai" },
  { topic: "speech recognition", category: "ai" },
  { topic: "text to speech", category: "ai" },
  { topic: "ai coding assistant", category: "ai" },
  { topic: "ai writing assistant", category: "ai" },
  { topic: "voice assistant", category: "ai" },
  { topic: "recommendation system", category: "ai" },
  { topic: "embedding model", category: "ai" },
  {
    topic: "retrieval augmented generation",
    category: "ai",
    match: "retrieval augmented",
  },
  { topic: "agent framework", category: "ai" },
  { topic: "diffusion model", category: "ai" },
  { topic: "fine-tuning platform", category: "ai", match: "fine tuning" },
  { topic: "inference server", category: "ai" },
  { topic: "ai search engine", category: "ai" },
  { topic: "ai transcription", category: "ai" },
  { topic: "prompt engineering", category: "ai" },
  { topic: "image classifier", category: "ai" },
  { topic: "ai note taker", category: "ai" },
  {
    topic: "machine learning framework",
    category: "ai",
    // P2-45: the real near-duplicates. 12-03 prompt 2 ("machine-learning
    // libraries"), 12-06 prompt 6 ("machine learning framework") and 12-08
    // prompt 2 ("machine-learning library used for deep learning") ask for
    // the same kind of thing, so they share this one pool subject and the
    // used-subject exclusion keeps a near-duplicate from being drawn or
    // drafted on another day. The plural forms are listed too: "libraries"
    // does not start with "library" (the y-to-ies plural), so the word
    // matcher needs the explicit stem.
    synonyms: [
      "machine learning library",
      "machine learning libraries",
      "ml framework",
      "ml library",
      "ml libraries",
      "deep learning framework",
      "deep learning library",
      "deep learning libraries",
    ],
  },
  { topic: "ai meeting assistant", category: "ai" },
  { topic: "ai translation service", category: "ai" },
  { topic: "ai voice cloning", category: "ai" },
  { topic: "ai customer support agent", category: "ai" },
  { topic: "ai music generator", category: "ai" },
  { topic: "prompt library", category: "ai", match: "prompt" },
  { topic: "ai safety technique", category: "ai", match: "safety" },
  { topic: "dataset", category: "ai" },
  { topic: "ai legal service", category: "ai" },
  { topic: "ai healthcare tool", category: "ai" },
  { topic: "ai education tool", category: "ai" },
  { topic: "ai game playing system", category: "ai", match: "game playing" },
  { topic: "ai robotics platform", category: "ai", match: "robotics platform" },
  {
    topic: "model evaluation service",
    category: "ai",
    match: "evaluation service",
  },
  { topic: "ai data labelling service", category: "ai", match: "labelling" },
  {
    topic: "synthetic data generator",
    category: "ai",
    match: "synthetic data",
  },
  // software
  { topic: "programming language", category: "software" },
  { topic: "web framework", category: "software" },
  { topic: "javascript runtime", category: "software" },
  { topic: "package manager", category: "software" },
  { topic: "build system", category: "software" },
  { topic: "css framework", category: "software" },
  { topic: "mobile app framework", category: "software", match: "mobile" },
  { topic: "game engine", category: "software" },
  { topic: "testing framework", category: "software" },
  { topic: "static site generator", category: "software" },
  { topic: "query language", category: "software" },
  { topic: "compiler", category: "software" },
  { topic: "ml compiler", category: "software" },
  { topic: "debugger", category: "software" },
  { topic: "terminal emulator", category: "software" },
  { topic: "unix shell", category: "software", match: "shell" },
  { topic: "operating system", category: "software" },
  { topic: "time series database", category: "software" },
  { topic: "graph database", category: "software" },
  { topic: "search engine", category: "software" },
  { topic: "observability tool", category: "software" },
  { topic: "web server", category: "software" },
  { topic: "reverse proxy", category: "software" },
  { topic: "encryption library", category: "software" },
  { topic: "javascript library", category: "software" },
  { topic: "web browser", category: "software" },
  { topic: "javascript framework", category: "software" },
  { topic: "markup language", category: "software" },
  { topic: "serialization format", category: "software" },
  { topic: "instruction set architecture", category: "software" },
  { topic: "programming paradigm", category: "software" },
  { topic: "file system", category: "software" },
  {
    topic: "version control system",
    category: "software",
    match: "version control",
  },
  {
    topic: "cloud storage service",
    category: "software",
    match: "cloud storage",
  },
  { topic: "email protocol", category: "software", match: "mail protocol" },
  {
    topic: "configuration management tool",
    category: "software",
    match: "configuration management",
  },
  {
    topic: "container orchestration system",
    category: "software",
    match: "orchestration",
  },
  {
    topic: "secret management tool",
    category: "software",
    match: "secret management",
  },
  {
    topic: "feature flag service",
    category: "software",
    match: "feature flag",
  },
  { topic: "identity provider", category: "software" },
  {
    topic: "passwordless auth method",
    category: "software",
    match: "passwordless",
  },
  { topic: "webhook service", category: "software" },
  { topic: "distributed cache", category: "software" },
  {
    topic: "column store database",
    category: "software",
    match: "column store",
  },
  // tools
  { topic: "vector database", category: "tools" },
  { topic: "database engine", category: "tools" },
  { topic: "text editor", category: "tools" },
  { topic: "container orchestration", category: "tools", match: "container" },
  { topic: "message queue", category: "tools" },
  { topic: "streaming platform", category: "tools", match: "streaming" },
  {
    topic: "version control platform",
    category: "tools",
    match: "version control",
  },
  { topic: "workflow engine", category: "tools" },
  { topic: "notebook platform", category: "tools" },
  { topic: "api testing tool", category: "tools" },
  { topic: "load testing tool", category: "tools" },
  { topic: "bug tracker", category: "tools" },
  {
    topic: "design and prototyping tool",
    category: "tools",
    match: "prototyping",
  },
  { topic: "diagram tool", category: "tools" },
  { topic: "window manager", category: "tools" },
  { topic: "package registry", category: "tools" },
  { topic: "job scheduler", category: "tools" },
  { topic: "data pipeline tool", category: "tools", match: "data pipeline" },
  { topic: "password manager", category: "tools" },
  { topic: "note taking app", category: "tools" },
  { topic: "command line tool", category: "tools", match: "command line" },
  { topic: "browser extension", category: "tools" },
  { topic: "email client", category: "tools" },
  { topic: "ci cd platform", category: "tools", match: "ci cd" },
  { topic: "static analysis tool", category: "tools" },
  { topic: "web analytics tool", category: "tools" },
  { topic: "linter", category: "tools" },
  { topic: "documentation generator", category: "tools" },
  { topic: "compression tool", category: "tools" },
  { topic: "media player", category: "tools" },
  { topic: "image editor", category: "tools" },
  { topic: "video editor", category: "tools" },
  { topic: "screen recorder", category: "tools" },
  { topic: "api client", category: "tools" },
  {
    topic: "version control hosting service",
    category: "tools",
    match: "hosting",
  },
  { topic: "note-taking app", category: "tools", match: "note" },
  { topic: "to-do app", category: "tools", match: "to-do" },
  { topic: "calendar app", category: "tools" },
  { topic: "screenshot tool", category: "tools" },
  { topic: "font manager", category: "tools" },
  { topic: "color picker", category: "tools" },
  { topic: "wireframe tool", category: "tools" },
  { topic: "uml diagram tool", category: "tools", match: "uml" },
  { topic: "mind mapping tool", category: "tools", match: "mind map" },
  { topic: "time tracker", category: "tools" },
  { topic: "invoice app", category: "tools" },
  // companies
  { topic: "cloud provider", category: "companies" },
  {
    topic: "software company founded before 2000",
    category: "companies",
    match: "founded before",
  },
  { topic: "chip maker", category: "companies", match: "chip" },
  { topic: "open source company", category: "companies" },
  { topic: "developer platform", category: "companies" },
  { topic: "hardware maker", category: "companies" },
  { topic: "ai startup", category: "companies" },
  { topic: "robotics company", category: "companies" },
  { topic: "cybersecurity company", category: "companies" },
  { topic: "database vendor", category: "companies" },
  { topic: "web hosting provider", category: "companies", match: "hosting" },
  { topic: "payment processor", category: "companies" },
  { topic: "video game studio", category: "companies" },
  { topic: "open source foundation", category: "companies" },
  {
    topic: "acquired software company",
    category: "companies",
    match: "acquired",
  },
  { topic: "browser maker", category: "companies", match: "browser" },
  { topic: "social media platform", category: "companies" },
  { topic: "ecommerce company", category: "companies" },
  { topic: "video streaming service", category: "companies" },
  { topic: "smartphone maker", category: "companies" },
  { topic: "laptop maker", category: "companies" },
  { topic: "fintech company", category: "companies" },
  { topic: "tech news site", category: "companies" },
  {
    topic: "semiconductor equipment maker",
    category: "companies",
    match: "semiconductor equipment",
  },
  { topic: "game studio", category: "companies" },
  { topic: "design tool company", category: "companies", match: "design tool" },
  {
    topic: "telecom equipment company",
    category: "companies",
    match: "telecom",
  },
  { topic: "satellite company", category: "companies" },
  { topic: "drone maker", category: "companies" },
  { topic: "smart home company", category: "companies" },
  // research
  {
    topic: "large language model",
    category: "research",
    match: "large language model",
  },
  { topic: "ai research lab", category: "research", match: "research lab" },
  { topic: "benchmark or dataset", category: "research", match: "benchmark" },
  { topic: "transformer architecture", category: "research" },
  { topic: "reinforcement learning", category: "research" },
  {
    topic: "computer vision model",
    category: "research",
    match: "computer vision",
  },
  { topic: "reasoning model", category: "research" },
  { topic: "small language model", category: "research" },
  { topic: "multimodal model", category: "research" },
  { topic: "open weight model", category: "research", match: "open weight" },
  { topic: "ai safety lab", category: "research", match: "ai safety" },
  { topic: "neural network", category: "research" },
  { topic: "humanoid robot", category: "research", match: "humanoid" },
  { topic: "ai ethics", category: "research" },
  { topic: "machine learning algorithm", category: "research" },
  { topic: "neural network architecture", category: "research" },
  { topic: "clustering algorithm", category: "research" },
  { topic: "optimization algorithm", category: "research" },
  { topic: "cryptographic primitive", category: "research" },
  { topic: "data structure", category: "research" },
  { topic: "regular expression engine", category: "research", match: "regex" },
  { topic: "sorting algorithm", category: "research" },
  { topic: "loss function", category: "research" },
  {
    topic: "attention mechanism variant",
    category: "research",
    match: "attention",
  },
  { topic: "evaluation benchmark", category: "research", match: "benchmark" },
  { topic: "graph algorithm", category: "research" },
  {
    topic: "dimensionality reduction technique",
    category: "research",
    match: "dimensionality",
  },
  { topic: "sampling method", category: "research" },
  // history
  { topic: "open source licence", category: "history", match: "licen" },
  {
    topic: "classic software engineering book",
    category: "history",
    match: "software engineering book",
  },
  {
    topic: "deprecated programming language",
    category: "history",
    match: "no longer",
  },
  { topic: "mainframe computer", category: "history", match: "mainframe" },
  { topic: "computing pioneer", category: "history", match: "pioneer" },
  {
    topic: "discontinued software",
    category: "history",
    match: "discontinued",
  },
  { topic: "famous software bug", category: "history", match: "bug" },
  {
    topic: "deprecated web technology",
    category: "history",
    match: "deprecated",
  },
  { topic: "early web browser", category: "history", match: "web browser" },
  { topic: "milestone in ai history", category: "history", match: "milestone" },
  { topic: "retro game console", category: "history", match: "console" },
  { topic: "historic programming language", category: "history" },
  { topic: "classic arcade game", category: "history" },
  { topic: "home computer", category: "history" },
  { topic: "famous computer virus", category: "history" },
  { topic: "video game franchise", category: "history" },
  { topic: "dot-com company", category: "history", match: "dot-com" },
  { topic: "pioneering website", category: "history", match: "website" },
  {
    topic: "early programming language",
    category: "history",
    match: "early programming",
  },
  { topic: "famous hacker", category: "history" },
  { topic: "retro gaming console", category: "history", match: "console" },
  {
    topic: "early internet protocol",
    category: "history",
    match: "internet protocol",
  },
  // news
  { topic: "notable model release", category: "news", match: "model release" },
  { topic: "ai acquisition", category: "news", match: "acquisition" },
  { topic: "ai hardware announcement", category: "news", match: "ai hardware" },
  { topic: "developer survey", category: "news" },
  { topic: "notable tech lawsuit", category: "news", match: "lawsuit" },
  { topic: "major data breach", category: "news", match: "data breach" },
  {
    topic: "open source milestone",
    category: "news",
    match: "open source milestone",
  },
  {
    topic: "developer conference announcement",
    category: "news",
    match: "conference",
  },
  {
    topic: "programming language popularity shift",
    category: "news",
    match: "popularity",
  },
  { topic: "smartphone release", category: "news", match: "smartphone" },
  {
    topic: "major security vulnerability",
    category: "news",
    match: "security vulnerability",
  },
  { topic: "major tech merger", category: "news", match: "merger" },
  { topic: "notable tech ipo", category: "news", match: "ipo" },
  { topic: "notable tech layoff", category: "news", match: "layoff" },
  { topic: "open standards body", category: "news", match: "standards" },
  {
    topic: "billion-dollar ai investment",
    category: "news",
    match: "investment",
  },
  { topic: "regulation affecting tech", category: "news", match: "regulation" },
  { topic: "outage at a tech service", category: "news", match: "outage" },
  { topic: "ai copyright case", category: "news", match: "copyright" },
  {
    topic: "open-source licence change",
    category: "news",
    match: "licence change",
  },
  // P2-69: appended at the end, never inserted, so the seeded draw of every
  // earlier day is unchanged. Each entry has 20 or more citable answers and a
  // stem no existing stem contains or sits inside (checked in topics.test.ts).
  // software
  { topic: "linux distribution", category: "software" },
  { topic: "python library", category: "software" },
  { topic: "git command", category: "tools" },
  {
    topic: "software design pattern",
    category: "software",
    match: "design pattern",
  },
  {
    topic: "image file format",
    category: "software",
    match: "image file format",
  },
  {
    topic: "audio file format",
    category: "software",
    match: "audio file format",
  },
  { topic: "typeface", category: "software" },
  {
    topic: "content management system",
    category: "software",
    match: "content management",
  },
  { topic: "big data framework", category: "software", match: "big data" },
  // tools
  {
    topic: "project management tool",
    category: "tools",
    match: "project management",
  },
  { topic: "chat app", category: "tools" },
  {
    topic: "video conferencing tool",
    category: "tools",
    match: "video conferencing",
  },
  {
    topic: "cloud database service",
    category: "software",
    match: "cloud database",
  },
  { topic: "vpn service", category: "tools", match: "vpn" },
  {
    topic: "email marketing tool",
    category: "tools",
    match: "email marketing",
  },
  { topic: "crm software", category: "tools", match: "crm" },
  {
    topic: "online course platform",
    category: "tools",
    match: "online course",
  },
  // companies
  {
    topic: "enterprise software vendor",
    category: "companies",
    match: "enterprise software",
  },
  { topic: "venture capital firm", category: "companies" },
  {
    topic: "it consulting company",
    category: "companies",
    match: "consulting",
  },
  {
    topic: "food delivery company",
    category: "companies",
    match: "food delivery",
  },
  { topic: "tech founder", category: "companies" },
  // research
  { topic: "turing award winner", category: "research", match: "turing award" },
  { topic: "hash function", category: "research" },
  // history
  { topic: "macos release", category: "history" },
  { topic: "defunct social network", category: "history", match: "defunct" },
  {
    topic: "failed tech product",
    category: "history",
    match: "failed tech",
  },
  { topic: "indie game", category: "history" },
  { topic: "movie about technology", category: "history", match: "movie" },
  { topic: "fictional ai character", category: "history", match: "fictional" },
  // tools
  {
    topic: "it certification",
    category: "tools",
    match: "it certification",
  },
  // Pool extension (2026-12-23, after the 12-22 staging dropped the unused
  // headroom to 9 against the 14 the D-110 test demands). Same D-114 rule as
  // every entry: each subject must carry a prompt with at least 20 well-known,
  // distinct, citable answers.
  // ai
  { topic: "ai podcast tool", category: "ai", match: "ai podcast" },
  { topic: "ai spreadsheet tool", category: "ai", match: "ai spreadsheet" },
  // software
  { topic: "desktop environment", category: "software" },
  {
    topic: "font rendering engine",
    category: "software",
    match: "font rendering",
  },
  // tools
  {
    topic: "email client for developers",
    category: "tools",
    match: "developer email",
  },
  { topic: "database gui client", category: "tools", match: "database gui" },
  // companies
  {
    topic: "chip design software company",
    category: "companies",
    match: "eda company",
  },
  // research
  {
    topic: "distributed systems algorithm",
    category: "research",
    match: "distributed systems",
  },
  {
    topic: "cognitive science experiment",
    category: "research",
    match: "cognitive science",
  },
  // history
  {
    topic: "nineties tech gadget",
    category: "history",
    match: "nineties gadget",
  },
  {
    topic: "home automation pioneer",
    category: "history",
    match: "home automation",
  },
  {
    topic: "music notation software",
    category: "software",
    match: "music notation",
  },
  { topic: "software synthesizer", category: "software" },
  { topic: "digital audio workstation", category: "software" },
  { topic: "screen reader", category: "tools" },
  {
    topic: "reference management software",
    category: "tools",
    match: "reference management",
  },
  { topic: "genealogy software", category: "tools", match: "genealogy" },
  {
    topic: "computer chess engine",
    category: "software",
    match: "chess engine",
  },
  {
    topic: "flight simulation game",
    category: "software",
    match: "flight simulation",
  },
  { topic: "traditional roguelike", category: "history", match: "roguelike" },
  { topic: "rhythm game", category: "software" },
  { topic: "pinball video game", category: "history", match: "pinball" },
  {
    topic: "point and click adventure",
    category: "history",
    match: "point and click",
  },
  {
    topic: "virtual reality headset",
    category: "history",
    match: "reality headset",
  },
  {
    topic: "graphing calculator model",
    category: "history",
    match: "graphing calculator",
  },
  {
    topic: "single board computer",
    category: "history",
    match: "single board",
  },
  { topic: "drum machine model", category: "history", match: "drum machine" },
  {
    topic: "geographic information system",
    category: "tools",
    match: "geographic information",
  },
  {
    topic: "printed circuit board design tool",
    category: "tools",
    match: "circuit board",
  },
  {
    topic: "raster graphics editor",
    category: "software",
    match: "raster graphics",
  },
  {
    topic: "accounting software package",
    category: "tools",
    match: "accounting",
  },
  { topic: "bittorrent client", category: "software", match: "bittorrent" },
  { topic: "subtitle file format", category: "software", match: "subtitle" },
  {
    topic: "lossless compression algorithm",
    category: "research",
    match: "lossless compression",
  },
  {
    topic: "astronomical data catalog",
    category: "research",
    match: "astronomical catalog",
  },
];

/** Prompt slots per day; one assigned topic each (D-110). */
export const PROMPT_SLOTS = 7;

/**
 * The failed-subject memory (D-116): a local data file, content/staging/
 * failed-subjects.json, listing the pool topics whose prompt ended a fill run
 * under HOPELESS_UNDER valid answers. It sits under content/staging/, which
 * .gitignore already excludes, so it is local and never committed (the repo's
 * data convention for staging state). drawTopics never offers a failed
 * subject again, for any day.
 */

/** One failed subject: the pool topic, the day that failed it, and when. */
export interface FailedSubject {
  topic: string;
  dayId: string;
  at: string;
}

export const failedSubjectsPath = (root: string): string =>
  `${dirs(root).staging}/failed-subjects.json`;

/**
 * Reads the failed-subject list. A missing or malformed file counts as empty:
 * the list must never block a run, and a lost list only means a bad subject
 * can be tried once more.
 */
export function loadFailedSubjects(root: string): FailedSubject[] {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(failedSubjectsPath(root), "utf8"));
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: FailedSubject[] = [];
  for (const e of raw) {
    if (
      e !== null &&
      typeof e === "object" &&
      typeof (e as { topic?: unknown }).topic === "string" &&
      typeof (e as { dayId?: unknown }).dayId === "string"
    ) {
      const { topic, dayId } = e as { topic: string; dayId: string };
      out.push({
        topic,
        dayId,
        at:
          typeof (e as { at?: unknown }).at === "string"
            ? (e as { at: string }).at
            : "",
      });
    }
  }
  return out;
}

/** Adds a subject to the failed list when it is not already on it. */
export function recordFailedSubject(
  root: string,
  topic: string,
  dayId: string,
  at: Date = new Date(),
): void {
  const list = loadFailedSubjects(root);
  if (list.some((f) => f.topic === topic)) return;
  list.push({ topic, dayId, at: at.toISOString() });
  writeJsonInside(dirs(root).staging, failedSubjectsPath(root), list);
}

/**
 * The subject a prompt text is about: a pool topic name when a pool stem
 * matches, or the normalised prompt text itself when none does (an "unknown
 * subject", P2-41). It never returns null: an off-pool prompt still consumes
 * a subject, so the used set and the failed-subject list can hold it and a
 * redraft can neither draw nor draft it again.
 *
 * Since P2-40 the match is over whole words, not substrings, so a prompt
 * phrased around its subject still maps to it: "Name a diagramming tool" and
 * "Name a software tool used for creating flowcharts and diagrams" both map
 * to the pool topic "diagram tool", which the old substring match missed and
 * a redraft then offered again. Every stem word must appear in the text, so a
 * prompt about one subject never marks a whole family of topics used; a stem
 * word of four letters or more also matches a longer word it starts
 * ("diagram" matches "diagramming"), shorter ones must match exactly.
 *
 * Since P2-41 the most specific matching stem wins, not the first in pool
 * order: the pool's history entry "milestone in ai history" (stem
 * "milestone") shadowed the news entry "open source milestone" (stem
 * "open source milestone"), so a prompt about an open-source milestone marked
 * the wrong topic used and the real one stayed drawable forever.
 *
 * Since P2-45 a topic may carry synonym stems (a synonym group): the topic
 * matches when any of its stems hits, and the most specific stem that hits
 * stands for the topic in the specificity contest, so a near-duplicate
 * phrasing ("machine learning library") resolves to the same pool subject as
 * the topic's own stem ("machine learning framework") and the exclusion
 * catches it.
 */
export function subjectOfPrompt(
  text: string,
  pool: readonly PoolTopic[] = TOPIC_POOL,
): string {
  const toks = norm(text).split(" ").filter(Boolean);
  let best: PoolTopic | null = null;
  let bestSpec = -1;
  for (const t of pool) {
    const spec = topicSpecificity(t, (stem) => stemHits(stem, toks));
    if (spec < 0) continue;
    // Strictly greater keeps the earlier pool entry on a tie, so pool order
    // still breaks ties between equally specific stems.
    if (spec > bestSpec) {
      best = t;
      bestSpec = spec;
    }
  }
  return best === null ? norm(text) : best.topic;
}

/**
 * How specifically a text hits a topic, or -1 when it does not (P2-69): the
 * most specific of the topic's stems that hits stands for the topic. Once a
 * stem has hit, the topic's own full name also counts if it hits, for this
 * contest only (the name never makes a topic hit by itself): a text that says
 * "early programming language" prefers the topic of that name (three words)
 * over the broader "programming language" (two words), although the narrow
 * topic's match stem "early programming" is the shorter of the two.
 */
const topicSpecificity = (
  t: PoolTopic,
  hits: (stem: string) => boolean,
): number => {
  let spec = -1;
  for (const stem of stemsOf(t)) {
    if (!hits(stem)) continue;
    const s = stemSpecificity(stem);
    if (s > spec) spec = s;
  }
  if (spec < 0) return -1;
  const name = norm(t.topic);
  return hits(name) ? Math.max(spec, stemSpecificity(name)) : spec;
};

/** How specific a stem is: more words first, then more characters (an estimate). */
const stemSpecificity = (stem: string): number =>
  stem.split(" ").length * 1000 + stem.length;

/** Lowercases and reduces to letters, digits and single spaces, so stems match across hyphen and case variants. */
const norm = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const stemOf = (t: PoolTopic): string => norm(t.match ?? t.topic);

/** Every stem of a topic: its own, then its synonym group (P2-45). */
const stemsOf = (t: PoolTopic): readonly string[] => [
  stemOf(t),
  ...(t.synonyms ?? []).map(norm),
];

/** A stem word this long also matches a longer word it starts (an estimate). */
const PREFIX_TOKEN_MIN = 4;

const tokenHits = (stemTok: string, toks: readonly string[]): boolean =>
  toks.some(
    (t) =>
      t === stemTok ||
      (stemTok.length >= PREFIX_TOKEN_MIN && t.startsWith(stemTok)),
  );

const stemHits = (stem: string, toks: readonly string[]): boolean => {
  const stems = stem.split(" ").filter(Boolean);
  return stems.length > 0 && stems.every((s) => tokenHits(s, toks));
};

/** The normalised prompt texts of every schema-valid staged or published day. */
const promptTexts = (root: string): string[] => {
  const d = dirs(root);
  const texts: string[] = [];
  for (const dir of [d.stagingDays, d.days]) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .sort()) {
      const parsed = DaySchema.safeParse(readJson(`${dir}/${f}`));
      if (!parsed.success) continue;
      for (const p of parsed.data.prompts) texts.push(norm(p.text));
    }
  }
  return texts;
};

/**
 * The topics of the pool already used by staged or published days (D-110): a
 * pool topic counts as used when any of its stems (its own or a synonym,
 * P2-45) appears in any schema-valid prompt text. Files that fail the schema
 * are skipped, like the avoid list.
 */
export function usedTopics(root: string): Set<string> {
  const used = new Set<string>();
  for (const text of promptTexts(root)) {
    // Every topic with a hitting stem is used, as before. P2-69 drops one
    // only for the nested-name case: the text contains the full name of a
    // narrower topic whose own match stem deliberately splits that name
    // ("early programming" in "early programming language"), and every stem of
    // the broader topic that hits sits inside that name. A prompt about an
    // early programming language then marks that topic, not also the broader
    // "programming language". Two unrelated subjects in one prompt still
    // mark both, and so do duplicate pairs whose stems agree ("video game
    // studio" and "game studio").
    const hits = TOPIC_POOL.flatMap((t) => {
      const stems = stemsOf(t).filter((stem) => text.includes(stem));
      return stems.length === 0 ? [] : [{ t, stems }];
    });
    const splitNames = hits
      .map((h) => ({
        topic: h.t.topic,
        name: norm(h.t.topic),
        stems: stemsOf(h.t),
      }))
      .filter(
        (o) =>
          text.includes(o.name) &&
          !/ (or|and) /.test(o.name) &&
          !o.stems.includes(o.name),
      );
    for (const h of hits) {
      const shadowed = h.stems.every((stem) =>
        splitNames.some(
          (o) =>
            o.topic !== h.t.topic &&
            o.name.length > stem.length &&
            o.name.includes(stem) &&
            !o.stems.some((os) => os.includes(stem)),
        ),
      );
      if (!shadowed) used.add(h.t.topic);
    }
  }
  return used;
}

/**
 * The subject of every prompt in the staged and published days (P2-40):
 * subjectOfPrompt over every schema-valid prompt text, so a prompt phrased
 * around its subject marks that subject used even when the exact stem never
 * appears ("diagramming tool" marks "diagram tool"). Since P2-41 an off-pool
 * prompt contributes its normalised text as an unknown subject, so its
 * subject is consumed instead of leaving the set unchanged. Files that fail
 * the schema are skipped, like the avoid list.
 */
export function promptSubjects(root: string): Set<string> {
  const used = new Set<string>();
  for (const text of promptTexts(root)) {
    const subject = subjectOfPrompt(text);
    if (subject !== null) used.add(subject);
  }
  return used;
}

/**
 * The used-subject set the redraft draws and writes against (P2-40): every
 * pool topic usedTopics finds, plus the subject of every prompt in the staged
 * and published days (the broad match, so an off-stem phrasing still counts,
 * and since P2-41 an off-pool prompt's normalised text as an unknown
 * subject), plus the failed-subject list (D-116). A subject on this set is
 * never drawn again and is named in the redraft request's exclusion list, so
 * a redraft cannot spend a model call on a subject another prompt already
 * uses.
 */
export function usedSubjects(root: string): Set<string> {
  const used = usedTopics(root);
  for (const s of promptSubjects(root)) used.add(s);
  for (const f of loadFailedSubjects(root)) used.add(f.topic);
  return used;
}

/**
 * Refuses a subject a staged or published prompt already uses (P2-40), before
 * any model call is spent on it: the draw filters the used set, so this guard
 * only fires when the draw and the exclusion list have drifted apart, and the
 * run stops with the reason instead of drafting a prompt that repeats another.
 */
export function assertFreshTopic(
  topic: PoolTopic,
  used: ReadonlySet<string>,
): void {
  if (used.has(topic.topic)) {
    throw new ContentError(
      `subject "${topic.topic}" is already used by a staged or published prompt; drawing it again would repeat it (P2-40)`,
    );
  }
}

/** A deterministic 32-bit seed from the day id, so a day always draws the same topics. */
const seedFor = (dayId: string): number =>
  createHash("sha256").update(dayId).digest().readUInt32BE(0);

/**
 * The prompt a drawn topic would most plainly become (P2-47): the phrasing the
 * plan-time text check compares against the used texts.
 */
export const topicAsPrompt = (t: PoolTopic): string => `Name a ${t.topic}`;

/**
 * True when the topic, phrased as a prompt, would repeat or nearly duplicate a
 * used text (P2-47): the same page key, or a token Jaccard at or above the
 * verify threshold — the same bar the post-draft duplicate gate applies. This
 * is the text-level exclusion the subject set cannot always make: a text can
 * sit inside the near-duplicate threshold of a topic's plain phrasing while
 * mapping to a different, more general subject ("Name a deprecated programming
 * language today" maps to "programming language", not to the pool's
 * "deprecated programming language"). The collision is refused at plan time,
 * before a draft is spent on it, not caught by the post-draft gate.
 */
export function textCollision(
  topic: PoolTopic,
  usedTexts: readonly string[],
): boolean {
  const asPrompt = topicAsPrompt(topic);
  return usedTexts.some(
    (t) =>
      pageKey(asPrompt) === pageKey(t) ||
      jaccard(asPrompt, t) >= NEAR_DUPLICATE_THRESHOLD,
  );
}

/**
 * Draws the day's assigned topics (D-110): seven distinct pool topics, none of
 * them in `used`, none of them on the failed-subject list (D-116: a subject
 * that already failed is never offered again), and none of them whose plain
 * phrasing would repeat or nearly duplicate a text in `usedTexts` (P2-47: the
 * text-level exclusion, applied before any draft is spent). Seeded by the day
 * id so the same day always draws the same topics. Callers add the drawn
 * topics to `used` before the next day, so the days of one run never share a
 * topic. Throws when the pool cannot supply seven clear topics; extend the
 * pool in that case — the run never falls back to drafting a duplicate.
 */
export function drawTopics(
  dayId: string,
  used: ReadonlySet<string>,
  pool: readonly PoolTopic[] = TOPIC_POOL,
  failed: ReadonlySet<string> = new Set(),
  usedTexts: readonly string[] = [],
  count: 1 | typeof PROMPT_SLOTS = PROMPT_SLOTS,
): readonly PoolTopic[] {
  const available = pool.filter(
    (t) =>
      !used.has(t.topic) &&
      !failed.has(t.topic) &&
      !textCollision(t, usedTexts),
  );
  if (available.length < count) {
    throw new ContentError(
      `the topic pool has ${available.length} unused, unfailed topics left for ${dayId} after excluding the used subjects and near-duplicate texts, but ${count} are needed; extend the pool in app/tools/content/src/topics.ts`,
    );
  }
  // A linear congruential generator seeded from the day id: deterministic,
  // dependency-free, and different day ids walk the pool differently.
  let state = seedFor(dayId) || 0x9e3779b9;
  const next = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state;
  };
  const remaining = [...available];
  const picked: PoolTopic[] = [];
  while (picked.length < count) {
    const i = next() % remaining.length;
    picked.push(remaining.splice(i, 1)[0] as PoolTopic);
  }
  return picked;
}
