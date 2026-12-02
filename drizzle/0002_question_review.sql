CREATE TABLE IF NOT EXISTS question_suggestions (
  id TEXT PRIMARY KEY NOT NULL,
  submission_id TEXT NOT NULL UNIQUE,
  body_hash TEXT NOT NULL,
  question_id TEXT NOT NULL,
  question_version TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  client_hash TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS question_suggestions_thread ON question_suggestions(question_id, hidden, created_at, id);
CREATE INDEX IF NOT EXISTS question_suggestions_rate ON question_suggestions(client_hash, created_at);
CREATE TABLE IF NOT EXISTS question_activations (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id TEXT NOT NULL UNIQUE,
  body_hash TEXT NOT NULL,
  review_question_id TEXT NOT NULL,
  question_version TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  decision_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS question_activations_question ON question_activations(review_question_id, seq);
