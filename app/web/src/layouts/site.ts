/**
 * Site-wide SEO helpers: the site URL, canonical links, indexing switch and JSON-LD.
 * Pure functions with the environment passed in, so tests need no build.
 *
 * Owner settings before any deploy (the site is private for now):
 * - PUBLIC_SITE_URL: the real origin, no trailing slash (for example https://example.com).
 * - PUBLIC_SITE_INDEXABLE=true: lets search engines in. Without it every page says noindex
 *   and robots.txt disallows everything.
 */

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

/** Absolute URL for a site path. Paths must start with a slash. */
export function absoluteUrl(env: SiteEnv, path: string): string {
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${siteUrl(env)}${p}`;
}

export interface Faq {
  question: string;
  answer: string;
}

/** The how-to-play questions. One list feeds both the page and its JSON-LD. */
export const HOW_TO_PLAY_FAQ: readonly Faq[] = [
  {
    question: "How does Hebbel work?",
    answer:
      "Each day has seven typed prompts. You type an answer, and the rarer the correct answer, the more your small neural network learns.",
  },
  {
    question: "What counts as a rare answer?",
    answer:
      "Common answers are slop and earn little. Rarer ones climb through baseline, fine-tuned and emergent to frontier. A made-up answer is a hallucination and weakens the network.",
  },
  {
    question: "Is there a timer?",
    answer:
      "Yes. Each prompt has a short timer. If it runs out, the signal is lost and no points are earned.",
  },
  {
    question: "Do I need an account?",
    answer:
      "No. There is no login. Your network and progress are saved on your device.",
  },
  {
    question: "When does a new day start?",
    answer:
      "A new set of seven prompts opens once a day. Yesterday's answers are published in the archive once that day is closed.",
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
