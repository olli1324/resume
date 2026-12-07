CREATE TABLE IF NOT EXISTS es_case_ratings (
 case_id TEXT PRIMARY KEY REFERENCES es_kanban_status(case_id),
 rating INTEGER CHECK(rating IS NULL OR rating BETWEEN 1 AND 5),
 rating_revision INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO es_case_ratings(case_id) SELECT case_id FROM es_kanban_status;
