-- Hebbel API schema v1 (ADR-005). Local D1 in Phase 1.
-- days, prompts and answers are created now and stay empty until Phase 2 (CONTENT_SOURCE=d1).
CREATE TABLE days (
  day_id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'quarantined')),
  content_version TEXT NOT NULL
);

CREATE TABLE prompts (
  prompt_id TEXT PRIMARY KEY,
  day_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  text TEXT NOT NULL,
  category TEXT NOT NULL
);

CREATE TABLE answers (
  answer_id TEXT NOT NULL,
  prompt_id TEXT NOT NULL,
  display TEXT NOT NULL,
  aliases_json TEXT NOT NULL,
  tier TEXT NOT NULL,
  sources_json TEXT NOT NULL,
  est_share REAL NOT NULL,
  origin TEXT NOT NULL,
  PRIMARY KEY (prompt_id, answer_id)
);

-- Distinct sessions per answer. norm is a:<answer id> for a listed answer, n:<normalised answer> otherwise.
-- shown = 1 when the key may appear in a public top list (listed, or valid but unlisted).
CREATE TABLE answer_counts (
  prompt_id TEXT NOT NULL,
  norm TEXT NOT NULL,
  sessions INTEGER NOT NULL DEFAULT 0,
  shown INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (prompt_id, norm)
);

-- Judge-written entries have written_by = 'judge'. The weekly review writes 'review'.
-- The runbook flush (when the unlisted cap changes) deletes only written_by = 'judge'.
CREATE TABLE score_cache (
  prompt_id TEXT NOT NULL,
  norm TEXT NOT NULL,
  tier TEXT NOT NULL,
  matched_id TEXT,
  scored_by TEXT NOT NULL,
  provider TEXT,
  model TEXT,
  prompt_version TEXT,
  written_by TEXT NOT NULL DEFAULT 'judge' CHECK (written_by IN ('judge', 'review')),
  outcome_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (prompt_id, norm)
);

-- Pre-scored answers (ADR-007 bank stage). Not in ADR-005's list; added for the AnswerBank dependency.
CREATE TABLE bank (
  prompt_id TEXT NOT NULL,
  norm TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('scored', 'no_signal')),
  tier TEXT,
  matched_answer_id TEXT,
  PRIMARY KEY (prompt_id, norm)
);

-- Deleted after SUBMISSION_RETENTION_DAYS (proposed 30). session_hash only; never the raw id.
CREATE TABLE submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  prompt_id TEXT NOT NULL,
  norm TEXT NOT NULL,
  result TEXT NOT NULL,
  session_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX submissions_created_at ON submissions (created_at);

-- One scored attempt per prompt per session. status: open (no scored answer yet), scored, timeout.
CREATE TABLE locks (
  prompt_id TEXT NOT NULL,
  session_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'scored', 'timeout')),
  no_signal_count INTEGER NOT NULL DEFAULT 0,
  last_reason TEXT,
  result_json TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (prompt_id, session_hash)
);

CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  prompt_id TEXT NOT NULL,
  norm TEXT NOT NULL,
  note TEXT,
  session_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Daily judge budget: chain runs per UTC date.
CREATE TABLE judge_budget (
  budget_day TEXT PRIMARY KEY,
  used INTEGER NOT NULL DEFAULT 0
);
