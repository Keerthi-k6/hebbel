/**
 * Site-wide SEO helpers: the site URL, canonical links, indexing switch and JSON-LD.
 * Pure functions with the environment passed in, so tests need no build.
 *
 * Owner settings before any deploy (the site is private for now):
 * - PUBLIC_SITE_URL: the real origin, no trailing slash (for example https://example.com).
 * - PUBLIC_SITE_INDEXABLE=true: lets search engines in. Without it every page says noindex
 *   and robots.txt disallows everything.
 */
import { demoBasePath, withBasePath } from "./demo";

/** A reserved TLD (RFC 2606): a placeholder that can never be a real site. */
export const PLACEHOLDER_SITE_URL = "https://hebbel.invalid";
export const SITE_NAME = "Hebbel";
export const SITE_TAGLINE =
  "A daily rare-answer trivia game about AI and software";
export const DEFAULT_OG_IMAGE_PATH = "/og-default.svg";

export interface SiteEnv {
  PUBLIC_SITE_URL?: string;
  PUBLIC_SITE_INDEXABLE?: string;
}

/** Reads the two public settings from Vite's env (build time). */
export function readSiteEnv(env: Record<string, unknown>): SiteEnv {
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  return {
    PUBLIC_SITE_URL: str(env.PUBLIC_SITE_URL),
    PUBLIC_SITE_INDEXABLE: str(env.PUBLIC_SITE_INDEXABLE),
  };
}

/** The origin without a trailing slash. Anything that is not an http(s) origin falls back. */
export function siteUrl(env: SiteEnv): string {
  const raw = env.PUBLIC_SITE_URL?.trim();
  if (!raw) return PLACEHOLDER_SITE_URL;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") {
      return PLACEHOLDER_SITE_URL;
    }
    return u.origin;
  } catch {
    return PLACEHOLDER_SITE_URL;
  }
}

export function isIndexable(env: SiteEnv): boolean {
  return env.PUBLIC_SITE_INDEXABLE === "true";
}

/**
 * The visible way home at the top of every reading page (D-094, UI v2 stage 5): the same word
 * as the Home button on the game screens. The browser back still returns to the home page at
 * its scroll position; the link gives the same way back in the page.
 */
export const HOME_LINK_LABEL = "Home";

/** The Home link's href: the home page, base-path aware. */
export function homeHref(env: { PUBLIC_BASE_PATH?: unknown }): string {
  return withBasePath(demoBasePath(env), "/");
}

/** Absolute URL for a site path. Paths must start with a slash. */
export function absoluteUrl(env: SiteEnv, path: string): string {
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${siteUrl(env)}${p}`;
}

export interface Faq {
  question: string;
  answer: string;
}

/**
 * How-to-play guide copy, pinned to the owner brief (ops/design-brief-v9.md,
 * "How to play") and the design page's #how-it-works section. One source feeds
 * the page, its tests and the JSON-LD.
 */
export const HOW_TO_PLAY_INTRO =
  "Find a right answer. Then think of a rarer one.";

export const HOW_TO_PLAY_STEPS: readonly string[] = [
  "Read an open-ended prompt about AI or computing. You have 25 seconds.",
  "Type one answer that fits. A common answer still scores. A good deep cut scores more.",
  "Follow your signal. The pixel gets brighter and the route it learned stays lit.",
];

export interface HowToPlayExample {
  title: string;
  prompt: string;
  rows: readonly string[];
  closing: string;
}

export const HOW_TO_PLAY_EXAMPLE: HowToPlayExample = {
  title: "One prompt, two routes",
  prompt: "Name a vector database.",
  rows: ["Pinecone — Slop — +5 pts", "Qdrant — Fine-tuned — +45 pts"],
  closing:
    "Both fit. Qdrant leaves a stronger trace. The mascot has already formed an opinion.",
};

/** The how-to-play questions, verbatim from the brief's FAQ section. One list feeds both the page and its JSON-LD. */
export const HOW_TO_PLAY_FAQ: readonly Faq[] = [
  {
    question: "What kind of trivia is Hebbel?",
    answer:
      "Seven open-ended questions about AI and computing. You have 25 seconds for each. “Name a vector database” can have several right answers. The trick is finding one that fits and earns a higher rarity tier.",
  },
  {
    question: "How does rarity work?",
    answer:
      "The answer list gives each recognized answer a tier. Slop earns 5, Baseline 20, Fine-tuned 45, Emergent 70, and Frontier 100. Common answers still count. If your answer is missing from the list, you can try another before the clock runs out. A timeout or a dead end earns zero. If three players send the same answer that is not on the list, it can appear in the reveal for that prompt.",
  },
  {
    question: "What am I seeing in the tunnel?",
    answer:
      "That’s your answer in flight. It enters at the input, lights up the route ahead, and reaches the little pixel. Then the camera pulls back and a pulse travels the other way. Watch the wires it passes over. They’re the connections your answer strengthened, and they stay lit for the rest of the run.",
  },
  {
    question: "Why Hebbel? What is the pixel learning?",
    answer:
      "Hebbel is Hebb + pixel. Hebb’s idea was that neurons strengthen their connection when they are active together. We turned that into a game you can see. The little pixel starts dim and keeps a bit of every answer that reaches it. By the last round the lit wires are a record of how you played. Its charge is your score as a percentage of 700. The learning happens inside the game.",
  },
  {
    question: "What can I share after a run?",
    answer:
      "Copy result gives you the total, pixel charge, and seven round symbols. Your typed answers stay out of it, so someone else can try the prompts without spoilers. Your private recap shows your matched answers and tiers, plus the network you built.",
  },
  {
    question: "How can I play with friends?",
    answer:
      "Training Party is not available yet. When it lands, everyone gets the same prompts on the same clock. If you’ve already finished a solo run, use Challenge a friend to share a link with your score. They can play the same set whenever they’re ready.",
  },
  {
    question: "How do I get into the Hall of Fame?",
    answer:
      "Finish all seven rounds to set a personal best. When public rankings are available, choose Post score and give your run a display name. The board ranks completed runs on the same prompt set.",
  },
  {
    question: "Can I play without the tunnel?",
    answer:
      "Use Skip animation during a flight, or turn on Reduce effects in Settings. Your points and the connections you earned still count.",
  },
];

type JsonLd = Record<string, unknown>;

export function websiteLd(env: SiteEnv): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    description: SITE_TAGLINE,
    url: `${siteUrl(env)}/`,
    inLanguage: "en",
  };
}

export function webApplicationLd(env: SiteEnv): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: SITE_NAME,
    description: SITE_TAGLINE,
    url: `${siteUrl(env)}/`,
    applicationCategory: "GameApplication",
    genre: "Trivia",
    operatingSystem: "Any",
    browserRequirements: "Requires a browser with scripts turned on",
    inLanguage: "en",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  };
}

export function faqLd(faq: readonly Faq[]): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  };
}

/** JSON for a script tag. `<` is escaped so text can never close the tag. */
export function serializeLd(data: JsonLd): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
