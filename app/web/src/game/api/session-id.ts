export interface RandomSource {
  getRandomValues<T extends ArrayBufferView | null>(array: T): T;
}

/**
 * Version 4 UUID from crypto.getRandomValues. crypto.randomUUID is missing on
 * insecure origins such as http://<lan address> on a phone, so it is not used.
 */
export function makeSessionId(
  source: RandomSource = globalThis.crypto as RandomSource,
): string {
  const b = new Uint8Array(16);
  source.getRandomValues(b);
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0"));
  return [
    hex.slice(0, 4).join(""),
    hex.slice(4, 6).join(""),
    hex.slice(6, 8).join(""),
    hex.slice(8, 10).join(""),
    hex.slice(10, 16).join(""),
  ].join("-");
}
