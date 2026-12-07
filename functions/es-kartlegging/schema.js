// Idempotent bootstrap also recovers after a deployment blocked by the daily D1 quota.
export const SCHEMA=[
  "CREATE TABLE IF NOT EXISTS es_participants (\n id TEXT PRIMARY KEY,\n name TEXT NOT NULL,\n name_key TEXT NOT NULL UNIQUE,\n created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))\n)",
  "CREATE TABLE IF NOT EXISTS es_individual_ratings (\n case_id TEXT NOT NULL REFERENCES es_kanban_status(case_id),\n participant_id TEXT NOT NULL REFERENCES es_participants(id),\n rating INTEGER CHECK(rating IS NULL OR rating BETWEEN 1 AND 5),\n rating_revision INTEGER NOT NULL DEFAULT 1,\n PRIMARY KEY (case_id,participant_id)\n)",
  "CREATE INDEX IF NOT EXISTS es_individual_ratings_participant ON es_individual_ratings(participant_id)",
  "CREATE TABLE IF NOT EXISTS es_board_version (\n singleton INTEGER PRIMARY KEY CHECK(singleton=1),\n version INTEGER NOT NULL DEFAULT 1\n)",
  "INSERT OR IGNORE INTO es_board_version(singleton,version) VALUES(1,1)"
];
