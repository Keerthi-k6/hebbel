/**
 * Users, identities and the server copy of the player's state (ADR-013, migration 0002).
 * Nothing here stores an email address, a token, a profile field or an answer. Writes that can
 * lose a race report it as a value (never an exception), and a corrupt stored state reads as null.
 */

import {
  type PlayerStateV1,
  PlayerStateV1Schema,
  type SignInMethod,
} from "@hebbel/contracts";

export interface UserRow {
  userId: string;
  createdAt: string;
}

/**
 * Upper bound for one stored state, in UTF-8 bytes of the JSON. An estimate, not a measured
 * figure: 365 days of history is roughly 60 KB and a network cache adds tens of KB. P2-59 sets
 * the route body limit and may move this. D1 allows far larger rows.
 */
export const MAX_STATE_BYTES = 262_144;

export type CreateUserResult =
  | { status: "created"; user: UserRow }
  | { status: "duplicate_identity" };

/**
 * Makes a user and its first identity in one batch. If the identity already exists, nothing is
 * written and the result says so. `userId` is for tests; leave it out to get a random one.
 */
export async function createUserWithIdentity(
  db: D1Database,
  args: {
    provider: SignInMethod;
    subject: string;
    at: string;
    userId?: string;
  },
): Promise<CreateUserResult> {
  const userId = args.userId ?? crypto.randomUUID();
  const [made] = await db.batch([
    db
      .prepare(
        `INSERT INTO users (user_id, created_at)
         SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM identities WHERE provider = ? AND subject = ?)
         ON CONFLICT DO NOTHING`,
      )
      .bind(userId, args.at, args.provider, args.subject),
    db
      .prepare(
        `INSERT INTO identities (provider, subject, user_id, created_at)
         SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM users WHERE user_id = ?)
         ON CONFLICT DO NOTHING`,
      )
      .bind(args.provider, args.subject, userId, args.at, userId),
  ]);
  if ((made?.meta.changes ?? 0) === 0) return { status: "duplicate_identity" };
  return { status: "created", user: { userId, createdAt: args.at } };
}

export async function getUser(
  db: D1Database,
  userId: string,
): Promise<UserRow | null> {
  const row = await db
    .prepare("SELECT user_id, created_at FROM users WHERE user_id = ?")
    .bind(userId)
    .first<{ user_id: string; created_at: string }>();
  return row ? { userId: row.user_id, createdAt: row.created_at } : null;
}

export async function findUserByIdentity(
  db: D1Database,
  provider: SignInMethod,
  subject: string,
): Promise<UserRow | null> {
  const row = await db
    .prepare(
      `SELECT u.user_id, u.created_at
       FROM identities i JOIN users u ON u.user_id = i.user_id
       WHERE i.provider = ? AND i.subject = ?`,
    )
    .bind(provider, subject)
    .first<{ user_id: string; created_at: string }>();
  return row ? { userId: row.user_id, createdAt: row.created_at } : null;
}

export type AddIdentityResult =
  | { status: "added" }
  /** The (provider, subject) pair belongs to someone already. `sameUser` says whether it is this user. */
  | { status: "duplicate_identity"; sameUser: boolean }
  | { status: "unknown_user" };

export async function addIdentity(
  db: D1Database,
  args: { userId: string; provider: SignInMethod; subject: string; at: string },
): Promise<AddIdentityResult> {
  const res = await db
    .prepare(
      `INSERT INTO identities (provider, subject, user_id, created_at)
       SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM users WHERE user_id = ?)
       ON CONFLICT DO NOTHING`,
    )
    .bind(args.provider, args.subject, args.userId, args.at, args.userId)
    .run();
  if (res.meta.changes > 0) return { status: "added" };
  const owner = await findUserByIdentity(db, args.provider, args.subject);
  if (owner) {
    return {
      status: "duplicate_identity",
      sameUser: owner.userId === args.userId,
    };
  }
  return { status: "unknown_user" };
}

/** The sign-in methods linked to a user, oldest first, without repeats. */
export async function listMethods(
  db: D1Database,
  userId: string,
): Promise<SignInMethod[]> {
  const res = await db
    .prepare(
      `SELECT provider FROM identities WHERE user_id = ?
       GROUP BY provider ORDER BY MIN(created_at), provider`,
    )
    .bind(userId)
    .all<{ provider: SignInMethod }>();
  return (res.results ?? []).map((r) => r.provider);
}

export interface StoredState {
  state: PlayerStateV1;
  updatedAt: string;
}

/**
 * The server copy, or null when there is none or the stored JSON no longer parses against the
 * contract. A bad row is treated as absent and never thrown out of here.
 */
export async function getPlayerState(
  db: D1Database,
  userId: string,
): Promise<StoredState | null> {
  const row = await db
    .prepare(
      "SELECT state_json, updated_at FROM player_state WHERE user_id = ?",
    )
    .bind(userId)
    .first<{ state_json: string; updated_at: string }>();
  if (!row) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(row.state_json);
  } catch {
    return null;
  }
  const parsed = PlayerStateV1Schema.safeParse(raw);
  if (!parsed.success) return null;
  return { state: parsed.data, updatedAt: row.updated_at };
}

export type PutStateResult =
  | { status: "saved"; updatedAt: string }
  /** The server copy changed since `baseUpdatedAt`. `updatedAt` is the current one. Nothing was written. */
  | { status: "conflict"; updatedAt: string }
  | { status: "invalid" }
  | { status: "too_large" };

const byteLength = (s: string): number => new TextEncoder().encode(s).length;

/**
 * Saves the state with a last-writer rule. `baseUpdatedAt` is the updatedAt the caller last saw,
 * or null for a first save. The write happens only when it still matches, so a stale caller gets
 * a conflict and the newer copy stays. The round in progress (`today`) is not stored: it carries
 * an answer display string (ADR-012), and the server already holds the locked results.
 * A write whose new timestamp equals the current one is a conflict too, so the token always moves.
 */
export async function putPlayerState(
  db: D1Database,
  args: {
    userId: string;
    state: unknown;
    baseUpdatedAt: string | null;
    at: string;
  },
): Promise<PutStateResult> {
  const parsed = PlayerStateV1Schema.safeParse(args.state);
  if (!parsed.success) return { status: "invalid" };
  const { today: _dropped, ...kept } = parsed.data;
  const json = JSON.stringify(kept);
  if (byteLength(json) > MAX_STATE_BYTES) return { status: "too_large" };
  const row = await db
    .prepare(
      `INSERT INTO player_state (user_id, state_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE
         SET state_json = excluded.state_json, updated_at = excluded.updated_at
         WHERE player_state.updated_at = ? AND player_state.updated_at <> excluded.updated_at
       RETURNING updated_at`,
    )
    .bind(args.userId, json, args.at, args.baseUpdatedAt)
    .first<{ updated_at: string }>();
  if (row) return { status: "saved", updatedAt: row.updated_at };
  const current = await db
    .prepare("SELECT updated_at FROM player_state WHERE user_id = ?")
    .bind(args.userId)
    .first<{ updated_at: string }>();
  // The upsert wrote nothing, so a row exists and it is not the one the caller based on.
  return { status: "conflict", updatedAt: current?.updated_at ?? args.at };
}

/**
 * Deletes a user and everything tied to them in one batch. Leagues they own pass to the
 * longest-standing other member, or are removed when nobody else is in them. Returns false for
 * an unknown user (nothing changes). Wiring to a route is P2-64.
 */
export async function deleteUser(
  db: D1Database,
  userId: string,
): Promise<boolean> {
  const nextOwner = `SELECT m.user_id FROM league_members m
    WHERE m.league_id = %L AND m.user_id <> ? ORDER BY m.joined_at, m.user_id LIMIT 1`;
  const res = await db.batch([
    db
      .prepare(
        `UPDATE league_members SET role = 'owner'
         WHERE role = 'member'
           AND league_id IN (SELECT league_id FROM leagues WHERE owner_user_id = ?)
           AND user_id = (${nextOwner.replace("%L", "league_members.league_id")})`,
      )
      .bind(userId, userId),
    db
      .prepare(
        `UPDATE leagues SET owner_user_id = (${nextOwner.replace("%L", "leagues.league_id")})
         WHERE owner_user_id = ?
           AND EXISTS (SELECT 1 FROM league_members m WHERE m.league_id = leagues.league_id AND m.user_id <> ?)`,
      )
      .bind(userId, userId, userId),
    db.prepare("DELETE FROM league_members WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM leagues WHERE owner_user_id = ?").bind(userId),
    db.prepare("DELETE FROM daily_results WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM player_state WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM identities WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM users WHERE user_id = ?").bind(userId),
  ]);
  return (res[res.length - 1]?.meta.changes ?? 0) > 0;
}
