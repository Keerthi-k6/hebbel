import {
  API_BASE_PATH,
  DayIdSchema,
  ErrorResponseSchema,
  SESSION_HEADER,
  SessionIdSchema,
  type StatsResponse,
  StatsResponseSchema,
} from "@hebbel/contracts";
import { REQUEST_TIMEOUT_MS } from "./client";
import { ApiError } from "./errors";

/**
 * The day stats read (P2-67): GET /api/v1/stats/:dayId. It sits beside the client, not in it,
 * so the ApiClient interface and its fakes stay as they are. The error mapping below is a
 * copy of the few lines in client.ts for the same reason.
 *
 * The session id goes into the SESSION_HEADER of this one request and nowhere else, and only
 * when it is a valid id: a bad one is dropped, not sent. The response is parsed with the
 * contract schema, whose open shape is strict, so an open day that carries a mostCommon key
 * fails as a bad response and never reaches the screen.
 */

export interface FetchDayStatsOptions {
  /** The device's session id. Without one the percentile comes back null. */
  sessionId?: string | undefined;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

function parseRetryAfter(value: string | null): number | undefined {
  if (value === null) return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return undefined;
  }
}

async function errorFrom(res: Response): Promise<ApiError> {
  const parsed = ErrorResponseSchema.safeParse(await readJson(res));
  const code = parsed.success ? parsed.data.error.code : undefined;
  const status = res.status;
  if (status === 429 || code === "rate_limited") {
    const retryAfterSec = parsed.success
      ? (parsed.data.error.retryAfterSec ??
        parseRetryAfter(res.headers.get("retry-after")))
      : parseRetryAfter(res.headers.get("retry-after"));
    return new ApiError("rate_limited", {
      status,
      ...(retryAfterSec === undefined ? {} : { retryAfterSec }),
    });
  }
  if (code === "day_not_open") return new ApiError("day_not_open", { status });
  if (status === 404 || code === "not_found") {
    return new ApiError("not_found", { status });
  }
  if (status >= 400 && status < 500)
    return new ApiError("bad_request", { status });
  return new ApiError("internal", { status });
}

/** Fetches one day's stats. Returns the parsed value or throws an ApiError. */
export async function fetchDayStats(
  dayId: string,
  opts: FetchDayStatsOptions = {},
): Promise<StatsResponse> {
  const id = DayIdSchema.safeParse(dayId);
  if (!id.success) throw new ApiError("bad_request");
  const session =
    opts.sessionId === undefined
      ? null
      : SessionIdSchema.safeParse(opts.sessionId);
  const headers: Record<string, string> = { accept: "application/json" };
  if (session?.success) headers[SESSION_HEADER] = session.data;
  const timeoutMs = opts.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const url = `${API_BASE_PATH}/stats/${encodeURIComponent(id.data)}`;

  async function attempt(): Promise<StatsResponse> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    try {
      let res: Response;
      try {
        res = await (opts.fetch ?? globalThis.fetch)(url, {
          method: "GET",
          headers,
          credentials: "same-origin",
          signal: controller.signal,
        });
      } catch {
        throw new ApiError("network", { timedOut });
      }
      if (!res.ok) throw await errorFrom(res);
      let json: unknown;
      try {
        json = await res.json();
      } catch {
        throw timedOut
          ? new ApiError("network", { timedOut })
          : new ApiError("bad_response", { status: res.status });
      }
      const parsed = StatsResponseSchema.safeParse(json);
      if (!parsed.success) {
        throw new ApiError("bad_response", { status: res.status });
      }
      return parsed.data;
    } finally {
      clearTimeout(timer);
    }
  }

  try {
    return await attempt();
  } catch (e) {
    // A read is idempotent: one retry on a network or server failure, none on a 4xx.
    if (
      e instanceof ApiError &&
      (e.kind === "network" || e.kind === "internal")
    ) {
      return await attempt();
    }
    throw e;
  }
}
