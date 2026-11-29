import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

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

export default defineConfig({
  integrations: [react()],
  devToolbar: { enabled: false },
  vite: {
    plugins: [tailwindcss()],
    server: { fs: { deny: devServerFsDeny }, proxy: devServerProxy },
  },
});
