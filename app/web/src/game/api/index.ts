import {
  type ApiClient,
  type ApiClientOptions,
  createApiClient as createNetworkClient,
  REQUEST_TIMEOUT_MS,
} from "./client";
import { createStaticDemoClient } from "./static-demo";

export { ApiError, type ApiErrorKind, isApiError } from "./errors";
export { makeSessionId } from "./session-id";
export { type FetchDayStatsOptions, fetchDayStats } from "./stats";
export type { ApiClient, ApiClientOptions };
export { REQUEST_TIMEOUT_MS };

/**
 * The one client factory the UI builds its API access from. In the flagged static
 * demo build (PUBLIC_STATIC_DEMO=1, P1-84) it returns the in-browser stand-in that
 * serves the fixture day; in every other build the flag folds to false, this dead
 * branch is tree-shaken away and the factory is exactly the network client.
 */
export function createApiClient(opts: ApiClientOptions): ApiClient {
  if (import.meta.env.PUBLIC_STATIC_DEMO === "1") {
    return createStaticDemoClient(opts);
  }
  return createNetworkClient(opts);
}
