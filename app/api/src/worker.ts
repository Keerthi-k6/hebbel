import { createApp } from "./app";
import type { ApiEnv } from "./env";

// The Worker entry exports only the handler: the runtime rejects other named exports.
const app = createApp();

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<ApiEnv>;
