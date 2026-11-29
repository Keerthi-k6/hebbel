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

export default defineConfig({
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
    server: { fs: { deny: devServerFsDeny } },
  },
});
