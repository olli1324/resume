CREATE TABLE IF NOT EXISTS es_case_notes (
 case_id TEXT PRIMARY KEY REFERENCES es_kanban_status(case_id),
 notes TEXT NOT NULL DEFAULT '',
 note_revision INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO es_case_notes(case_id) SELECT case_id FROM es_kanban_status;
