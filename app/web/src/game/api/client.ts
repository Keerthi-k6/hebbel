import {
  type AnswerRequest,
  AnswerRequestSchema,
  type AnswerResponse,
  AnswerResponseSchema,
  API_BASE_PATH,
  DayIdSchema,
  ErrorResponseSchema,
  type GetDayResponse,
  GetDayResponseSchema,
  type HealthResponse,
  HealthResponseSchema,
  type ReportRequest,
  ReportRequestSchema,
  SESSION_HEADER,
  SessionIdSchema,
  type TimeoutRequest,
  TimeoutRequestSchema,
  type TimeoutResponse,
  TimeoutResponseSchema,
} from "@hebbel/contracts";
import { ApiError } from "./errors";

interface Schema<T> {
  safeParse(v: unknown): { success: true; data: T } | { success: false };
}

export const REQUEST_TIMEOUT_MS = 10_000;

export interface ApiClientOptions {
  /** The player's session id (a UUID). */
  sessionId: string | (() => string);
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface ApiClient {
  getToday(): Promise<GetDayResponse>;
  getDay(dayId: string): Promise<GetDayResponse>;
  answer(req: AnswerRequest): Promise<AnswerResponse>;
  timeout(req: TimeoutRequest): Promise<TimeoutResponse>;
  report(req: ReportRequest): Promise<void>;
  health(): Promise<HealthResponse>;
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

export function createApiClient(opts: ApiClientOptions): ApiClient {
  const timeoutMs = opts.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const doFetch = (...a: Parameters<typeof fetch>) =>
    (opts.fetch ?? globalThis.fetch)(...a);
  const sessionId = (): string => {
    const id =
      typeof opts.sessionId === "function" ? opts.sessionId() : opts.sessionId;
    // A bad id is our own bug; fail before anything is sent.
    if (!SessionIdSchema.safeParse(id).success)
      throw new ApiError("bad_request");
    return id;
  };

  /** One attempt. Returns the validated body, or throws an ApiError. */
  async function attempt<T>(
    method: "GET" | "POST",
    path: string,
    body: unknown,
    schema: Schema<T> | null,
  ): Promise<T | undefined> {
    const headers: Record<string, string> = {
      [SESSION_HEADER]: sessionId(),
      accept: "application/json",
    };
    const init: RequestInit = {
      method,
      headers,
      credentials: "same-origin",
    };
    if (method === "POST") {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    const controller = new AbortController();
    init.signal = controller.signal;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    try {
      let res: Response;
      try {
        res = await doFetch(`${API_BASE_PATH}${path}`, init);
      } catch {
        throw new ApiError("network", { timedOut });
      }
      if (!res.ok) throw await errorFrom(res);
      if (schema === null) return undefined;
      let json: unknown;
      try {
        json = await res.json();
      } catch {
        throw timedOut
          ? new ApiError("network", { timedOut })
          : new ApiError("bad_response", { status: res.status });
      }
      const parsed = schema.safeParse(json);
      if (!parsed.success) {
        throw new ApiError("bad_response", { status: res.status });
      }
      return parsed.data;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Reads are idempotent: one retry on a network or server failure. */
  async function read<T>(path: string, schema: Schema<T>): Promise<T> {
    try {
      return (await attempt("GET", path, undefined, schema)) as T;
    } catch (e) {
      if (
        e instanceof ApiError &&
        (e.kind === "network" || e.kind === "internal")
      ) {
        return (await attempt("GET", path, undefined, schema)) as T;
      }
      throw e;
    }
  }

  /** Checks a request body with the contract schema; sends the parsed value. */
  function checked<T>(schema: Schema<T>, req: unknown): T {
    const parsed = schema.safeParse(req);
    // The issues are dropped on purpose: they could echo the answer text.
    if (!parsed.success) throw new ApiError("bad_request");
    return parsed.data;
  }

  return {
    getToday: () => read("/day/today", GetDayResponseSchema),
    getDay(dayId) {
      const id = DayIdSchema.safeParse(dayId);
      if (!id.success) return Promise.reject(new ApiError("bad_request"));
      return read(`/day/${encodeURIComponent(id.data)}`, GetDayResponseSchema);
    },
    async answer(req) {
      const body = checked(AnswerRequestSchema, req);
      return (await attempt(
        "POST",
        "/answer",
        body,
        AnswerResponseSchema,
      )) as AnswerResponse;
    },
    async timeout(req) {
      const body = checked(TimeoutRequestSchema, req);
      return (await attempt(
        "POST",
        "/timeout",
        body,
        TimeoutResponseSchema,
      )) as TimeoutResponse;
    },
    async report(req) {
      const body = checked(ReportRequestSchema, req);
      await attempt("POST", "/report", body, null);
    },
    health: () => read("/health", HealthResponseSchema),
  };
}
