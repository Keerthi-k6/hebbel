-- Hebbel API schema v2: optional accounts, leagues and daily results (ADR-013, ADR-012).
-- Adds six tables and their indexes. No existing table changes. Plain SQL, no tokens, no email
-- addresses, no profile fields, and no answer, prompt or display text in any column.
-- Deleting an account removes its rows from every table below (P2-64). Retention windows for
-- these tables are the owner's call and are not set here.

-- An account is an opaque id and a time. Nothing else about the person is stored.
CREATE TABLE users (
  user_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

-- One row per way to sign in. subject is the provider's opaque id, never an email address.
CREATE TABLE identities (
  provider TEXT NOT NULL CHECK (provider IN ('google', 'github', 'email')),
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users (user_id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (provider, subject)
);
-- identities_user serves: list a user's sign-in methods, delete a user's identities.
CREATE INDEX identities_user ON identities (user_id);

-- The server copy of the player's state, one row per user. state_json is validated by the
-- contract schema on the way in and out. Its size is bounded in the storage function.
-- updated_at is the last-writer token for sync.
CREATE TABLE player_state (
  user_id TEXT PRIMARY KEY REFERENCES users (user_id),
  state_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE leagues (
  league_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  invite_code TEXT NOT NULL UNIQUE,
  owner_user_id TEXT NOT NULL REFERENCES users (user_id),
  created_at TEXT NOT NULL
);
-- leagues_owner serves: hand over or remove the leagues of a deleted user.
CREATE INDEX leagues_owner ON leagues (owner_user_id);

-- nickname is the only name a league shows. Unique within a league, ignoring ASCII case.
CREATE TABLE league_members (
  league_id TEXT NOT NULL REFERENCES leagues (league_id),
  user_id TEXT NOT NULL REFERENCES users (user_id),
  nickname TEXT NOT NULL COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (league_id, user_id),
  UNIQUE (league_id, nickname)
);
-- The primary key serves: the members of one league (standings, member count).
-- league_members_user serves: list a user's leagues, delete a user's memberships.
CREATE INDEX league_members_user ON league_members (user_id);

-- Tiers and points only. tiers is the seven tier ids in prompt order, comma separated.
-- verified = 1 only for results the server recorded. Imported device history is verified = 0
-- and never counts in standings or stats.
CREATE TABLE daily_results (
  day_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users (user_id),
  tiers TEXT NOT NULL CHECK (length(tiers) - length(replace(tiers, ',', '')) = 6),
  points INTEGER NOT NULL CHECK (points >= 0),
  verified INTEGER NOT NULL CHECK (verified IN (0, 1)),
  created_at TEXT NOT NULL,
  PRIMARY KEY (day_id, user_id)
);
-- daily_results_user_day serves standings: for each league member, their verified results over
-- a day or a range of days (member user_id, then day_id range). Also a user's own result list.
CREATE INDEX daily_results_user_day ON daily_results (user_id, day_id);
-- daily_results_day_points serves daily stats: verified players for a day_id, in points order
-- (count and distribution), without a sort step.
CREATE INDEX daily_results_day_points ON daily_results (day_id, verified, points);
