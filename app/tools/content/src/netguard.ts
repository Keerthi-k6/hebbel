import { lookup as dnsLookup } from "node:dns/promises";

/**
 * SSRF guard for the reader (threat T2). Resolves the host, checks every address, fails closed.
 * Known gap: DNS rebinding. fetch resolves the name again when it connects, and plain fetch
 * gives no connect-time hook, so a name that flips to a private address between this check and
 * the connection is not caught. The reader has an empty environment and writes only to staging,
 * which limits the damage.
 */

export type Lookup = (host: string) => Promise<{ address: string }[]>;

export const defaultLookup: Lookup = (host) =>
  dnsLookup(host, { all: true, verbatim: true });

function parseIPv4(s: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
}

/** Expands an IPv6 literal to eight 16-bit groups, or null. */
function parseIPv6(input: string): number[] | null {
  let s = input.split("%")[0] ?? "";
  const tail = /(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(s);
  if (tail) {
    const v4 = parseIPv4(tail[1] as string);
    if (!v4) return null;
    const hi = ((v4[0] as number) << 8) | (v4[1] as number);
    const lo = ((v4[2] as number) << 8) | (v4[3] as number);
    s = `${s.slice(0, tail.index)}${hi.toString(16)}:${lo.toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const toGroups = (h: string) => (h === "" ? [] : h.split(":"));
  const head = toGroups(halves[0] as string);
  const rest = halves.length === 2 ? toGroups(halves[1] as string) : [];
  const fill = 8 - head.length - rest.length;
  if (halves.length === 2 ? fill < 1 : fill !== 0) return null;
  const zeros: string[] = halves.length === 2 ? Array(fill).fill("0") : [];
  const all = [...head, ...zeros, ...rest];
  if (all.length !== 8) return null;
  const nums = all.map((g) =>
    /^[0-9a-f]{1,4}$/i.test(g) ? Number.parseInt(g, 16) : Number.NaN,
  );
  return nums.some(Number.isNaN) ? null : nums;
}

function blockedIPv4(p: number[]): boolean {
  const [a, b, c] = p as [number, number, number, number];
  return (
    a === 0 || // 0.0.0.0/8, unspecified
    a === 10 ||
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT, includes 100.100.100.200
    a === 127 ||
    (a === 169 && b === 254) || // link-local, includes 169.254.169.254
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) || // 192.0.0.0/24 (includes 192.0.0.192), documentation
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224 // multicast, reserved, broadcast
  );
}

/** True when the literal address is not safe to fetch. Unparsable input counts as blocked. */
export function isBlockedAddress(addr: string): boolean {
  const ip = addr.toLowerCase().replace(/^\[|\]$/g, "");
  const v4 = parseIPv4(ip);
  if (v4) return blockedIPv4(v4);
  const g = parseIPv6(ip);
  if (!g) return true;
  const g6 = g[6] as number;
  const g7 = g[7] as number;
  const embedded = [g6 >> 8, g6 & 255, g7 >> 8, g7 & 255];
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    // ::ffff:a.b.c.d (mapped) and ::a.b.c.d (compatible); includes :: and ::1
    if (g[5] === 0 && g6 === 0 && (g7 === 0 || g7 === 1)) return true;
    return blockedIPv4(embedded);
  }
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
    return blockedIPv4(embedded); // NAT64
  }
  const top = g[0] as number;
  return (
    (top & 0xfe00) === 0xfc00 || // fc00::/7 unique local (includes fd00:ec2::254)
    (top & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (top & 0xffc0) === 0xfec0 || // fec0::/10 site-local
    (top & 0xff00) === 0xff00 || // multicast
    (top === 0x2001 && g[1] === 0x0db8) // documentation
  );
}

/** Returns an error message when the host must not be fetched, else null. Fails closed. */
export async function checkHost(
  hostname: string,
  lookup: Lookup = defaultLookup,
): Promise<string | null> {
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
  if (host === "") return "empty host";
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata"
  ) {
    return "private or local host not allowed";
  }
  if (parseIPv4(host) || host.includes(":")) {
    return isBlockedAddress(host) ? "private or local host not allowed" : null;
  }
  let addrs: { address: string }[];
  try {
    addrs = await lookup(host);
  } catch {
    return "host lookup failed";
  }
  if (addrs.length === 0) return "host lookup failed";
  return addrs.some((a) => isBlockedAddress(a.address))
    ? "host resolves to a private or local address"
    : null;
}
