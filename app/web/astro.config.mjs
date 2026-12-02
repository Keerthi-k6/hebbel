import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import {
  assertDemoGuard,
  demoBasePath,
  isStaticDemo,
} from "./src/layouts/demo";

// Files the dev server must never serve, even with --host 0.0.0.0.
// Vite's own defaults come first, then the secret patterns (D-023).
export const devServerFsDeny = [
  ".env",
  ".env.*",
  "*.{crt,pem}",
  "**/.git/**",
  "**/.dev.vars",
  "**/.dev.vars.*",
  "**/.env",
  "**/.env.*",
  "**/*.pem",
  "**/*.key",
];

// Dev only: the browser talks to its own origin and the dev server forwards
// the API prefix to the local Worker. Vite's server options are not part of the
// production build, so this proxy does not exist there. No CORS headers (D-029).
export const API_PROXY_PREFIX = "/api/v1";
export const API_PROXY_TARGET = "http://127.0.0.1:8787";
export const devServerProxy = {
  [API_PROXY_PREFIX]: { target: API_PROXY_TARGET, changeOrigin: false },
};

// Static demo build (P1-84): PUBLIC_STATIC_DEMO=1 swaps the API client for the
// in-browser stand-in and PUBLIC_BASE_PATH sets the site base. The guard makes a
// demo build that is also indexable fail here, before anything is written.
const demoEnv = {
  PUBLIC_STATIC_DEMO: process.env.PUBLIC_STATIC_DEMO,
  PUBLIC_BASE_PATH: process.env.PUBLIC_BASE_PATH,
  PUBLIC_SITE_INDEXABLE: process.env.PUBLIC_SITE_INDEXABLE,
};
assertDemoGuard(demoEnv);
const demo = isStaticDemo(demoEnv);
const basePath = demoBasePath(demoEnv);
// Astro's base has no trailing slash; "/" is Astro's default and stays unset.
const astroBase = basePath === "/" ? undefined : basePath.replace(/\/+$/, "");

// The demo build's vite config differs from the normal one, so it gets its own dep
// cache: a shared cache would be re-optimised on every flag flip and race with any
// astro build running next to it. ASTRO_CACHE_DIR lets the build tests isolate both
// of their builds completely; everyone else keeps the default.
const viteCacheDir = demo
  ? "node_modules/.astro/demo"
  : (process.env.ASTRO_CACHE_DIR ?? "node_modules/.astro");

export default defineConfig({
  base: astroBase,
  integrations: [react()],
  devToolbar: { enabled: false },
  // Stylesheets are always linked, never inlined into the HTML. Astro inlines any sheet under
  // 4 kB, and a small inlined sheet put the word "cursor" (a CSS property) into index.html,
  // where the answer-leak scan reads it as the answer "Cursor" (UI v2 stage 5).
  build: { inlineStylesheets: "never" },
  vite: {
    cacheDir: viteCacheDir,
    // Pin the two demo variables so they are statically replaced: the stand-in
    // client and its bundled fixture day are tree-shaken out of the normal build.
    define: {
      "import.meta.env.PUBLIC_STATIC_DEMO": JSON.stringify(demo ? "1" : ""),
      "import.meta.env.PUBLIC_BASE_PATH": JSON.stringify(basePath),
    },
    plugins: [tailwindcss()],
    server: { fs: { deny: devServerFsDeny }, proxy: devServerProxy },
  },
});
