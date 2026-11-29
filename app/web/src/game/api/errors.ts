export type ApiErrorKind =
  | "rate_limited"
  | "network"
  | "bad_request"
  | "not_found"
  | "day_not_open"
  | "internal"
  | "bad_response";

const MESSAGES: Record<ApiErrorKind, string> = {
  rate_limited: "Too many tries. Wait a moment, then go again.",
  network: "Can't reach the server. Check your connection and try again.",
  bad_request: "That request didn't go through. Try again.",
  not_found: "We couldn't find that one.",
  day_not_open: "That day isn't open yet.",
  internal: "The server tripped. Try again in a moment.",
  bad_response: "The server sent something we couldn't read. Try again.",
};

/**
 * The only error the client throws. It carries a kind, a UI message and an
 * optional status. It never carries request bodies, so no answer text leaks.
 */
export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  readonly retryAfterSec?: number;
  /** True when the call ended because the 10 second timeout fired. */
  readonly timedOut: boolean;

  constructor(
    kind: ApiErrorKind,
    opts: {
      status?: number;
      retryAfterSec?: number;
      timedOut?: boolean;
    } = {},
  ) {
    super(MESSAGES[kind]);
    this.name = "ApiError";
    this.kind = kind;
    if (opts.status !== undefined) this.status = opts.status;
    if (opts.retryAfterSec !== undefined)
      this.retryAfterSec = opts.retryAfterSec;
    this.timedOut = opts.timedOut ?? false;
  }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;
