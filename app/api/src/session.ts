const enc = new TextEncoder();

const hex = (buf: ArrayBuffer): string =>
  Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );

async function hmac(key: string, message: string): Promise<string> {
  const k = await crypto.subtle.importKey(
    "raw",
    enc.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
}

/**
 * Hash of the session id with a salt that rotates per day (ADR-012). The raw id is never stored.
 * `dayId` is the day of the prompt, not the wall clock, so a session replaying yesterday's
 * prompt inside the grace window keeps the same hash and the same lock.
 */
export async function hashSession(
  seed: string,
  dayId: string,
  sessionId: string,
): Promise<string> {
  const salt = await hmac(seed, `salt:${dayId}`);
  return hmac(salt, sessionId);
}
