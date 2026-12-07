CREATE TABLE IF NOT EXISTS es_participants (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 name_key TEXT NOT NULL UNIQUE,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS es_individual_ratings (
 case_id TEXT NOT NULL REFERENCES es_kanban_status(case_id),
 participant_id TEXT NOT NULL REFERENCES es_participants(id),
 rating INTEGER CHECK(rating IS NULL OR rating BETWEEN 1 AND 5),
 rating_revision INTEGER NOT NULL DEFAULT 1,
 PRIMARY KEY (case_id,participant_id)
);
CREATE INDEX IF NOT EXISTS es_individual_ratings_participant ON es_individual_ratings(participant_id);
