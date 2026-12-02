/** Static pages: one list feeds the sitemap and the footer links. Files starting with _ are not routes. */
export interface PageInfo {
  path: string;
  title: string;
  description: string;
}

export const HOME_PAGE: PageInfo = {
  path: "/",
  title: "Hebbel: daily AI trivia, rare answers win",
  description:
    "Hebbel is a daily trivia game about AI and software. Seven typed prompts a day, and the rarer your correct answer, the more your small neural network learns.",
};

export const STATIC_PAGES: readonly PageInfo[] = [
  HOME_PAGE,
  {
    path: "/how-to-play/",
    title: "How to play Hebbel",
    description:
      "Seven open-ended prompts about AI and computing, 25 seconds each. How rarity tiers, the pixel and sharing work, plus the FAQ.",
  },
  {
    path: "/hall-of-fame/",
    title: "Hebbel Hall of Fame",
    description:
      "Your personal best on this device and the public board for the daily set of seven prompts. Public rankings are not available yet.",
  },
  {
    path: "/about/",
    title: "About Hebbel and how to say it",
    description: "What Hebbel is and how to pronounce the name.",
  },
  {
    path: "/privacy/",
    title: "Privacy at Hebbel",
    description:
      "Hebbel has no accounts and keeps your progress on your device. This page is a placeholder until the full policy lands.",
  },
  {
    path: "/archive/",
    title: "Hebbel answer archive",
    description:
      "Prompts, top answers, rare gems and sources for every closed day of Hebbel.",
  },
];
