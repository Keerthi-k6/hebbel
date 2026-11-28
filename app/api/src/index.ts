import { createApp } from "./app";

export const name = "@hebbel/api";
export { createApp } from "./app";

const app = createApp();

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<import("./env").ApiEnv>;
