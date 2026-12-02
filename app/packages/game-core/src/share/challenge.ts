import {
  type ChallengePayload,
  ChallengePayloadSchema,
  type DayId,
  TIER_IDS,
  TIERS,
  type TierId,
} from "@hebbel/contracts";
import { pointsFor } from "./share-text";

export const CHALLENGE_PREFIX = "#c=";
/** Real payloads encode to about 110 characters. Anything longer is rejected before parsing. */
export const MAX_ENCODED_LENGTH = 256;

export type ChallengeResult =
  | { ok: true; payload: ChallengePayload }
  | { ok: false; reason: "oversized" | "malformed" | "invalid" | "tampered" };

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(data: string): string {
  const b64 = data.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

/** Builds the link fragment. Points are computed from the tiers, never passed in. */
export function encodeChallenge(
  dayId: DayId,
  tiers: readonly TierId[],
): string {
  const payload = ChallengePayloadSchema.parse({
    v: 1,
    d: dayId,
    t: tiers.map((t) => TIERS[t].index),
    s: pointsFor(tiers),
  });
  return CHALLENGE_PREFIX + toBase64Url(JSON.stringify(payload));
}

/** Reads a fragment such as "#c=...". Never trusts `s`: a mismatch with the tiers is tampering. */
export function decodeChallenge(fragment: string): ChallengeResult {
  if (fragment.length > MAX_ENCODED_LENGTH + CHALLENGE_PREFIX.length) {
    return { ok: false, reason: "oversized" };
  }
  if (!fragment.startsWith(CHALLENGE_PREFIX)) {
    return { ok: false, reason: "malformed" };
  }
  const data = fragment.slice(CHALLENGE_PREFIX.length);
  if (!/^[A-Za-z0-9_-]+$/.test(data)) return { ok: false, reason: "malformed" };
  let json: unknown;
  try {
    json = JSON.parse(fromBase64Url(data));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const parsed = ChallengePayloadSchema.safeParse(json);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const tiers = parsed.data.t.map((i) => TIER_IDS[i] as TierId);
  if (pointsFor(tiers) !== parsed.data.s)
    return { ok: false, reason: "tampered" };
  return { ok: true, payload: { ...parsed.data, s: pointsFor(tiers) } };
}

/** Tiers of a decoded challenge. */
export function challengeTiers(payload: ChallengePayload): TierId[] {
  return payload.t.map((i) => TIER_IDS[i] as TierId);
}
