import { createApp } from "./app";
import type { ApiEnv } from "./env";
import { scheduledRetention } from "./retention";

// The Worker entry exports only the handler: the runtime rejects other named exports.
const app = createApp();

export default {
  fetch: app.fetch,
  // P2-08: the retention cron (production environment only). Runs the daily delete and
  // logs counts only; it never throws out of the handler.
  scheduled: (controller, env) =>
    scheduledRetention(env, new Date(controller.scheduledTime)),
} satisfies ExportedHandler<ApiEnv>;
