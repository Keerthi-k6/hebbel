import type { ErrorCode, ErrorResponse } from "@hebbel/contracts";
import type { Context } from "hono";

export const MAX_BODY_BYTES = 2048;

export type FailStatus = 400 | 404 | 413 | 429 | 500;

export function fail(
  c: Context,
  status: FailStatus,
  code: ErrorCode,
  message: string,
  retryAfterSec?: number,
): Response {
  const body: ErrorResponse = {
    error: {
      code,
      message,
      ...(retryAfterSec === undefined ? {} : { retryAfterSec }),
    },
  };
  if (retryAfterSec !== undefined) {
    c.header("retry-after", String(retryAfterSec));
  }
  c.header("cache-control", "no-store");
  return c.json(body, status);
}

export type BodyResult =
  | { ok: true; json: unknown }
  | { ok: false; status: 400 | 413; code: ErrorCode; message: string };

/**
 * Reads a JSON body of at most `max` bytes. The size is counted from the bytes actually read,
 * so a missing or wrong content-length header does not help.
 */
export async function readJsonBody(
  req: Request,
  max = MAX_BODY_BYTES,
): Promise<BodyResult> {
  const tooLarge: BodyResult = {
    ok: false,
    status: 413,
    code: "payload_too_large",
    message: "Request body is too large.",
  };
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return tooLarge;
  if (!req.body) {
    return {
      ok: false,
      status: 400,
      code: "bad_request",
      message: "Request body is missing.",
    };
  }
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return tooLarge;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  try {
    return { ok: true, json: JSON.parse(new TextDecoder().decode(all)) };
  } catch {
    return {
      ok: false,
      status: 400,
      code: "bad_request",
      message: "Request body is not valid JSON.",
    };
  }
}
