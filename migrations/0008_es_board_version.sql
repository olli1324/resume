CREATE TABLE IF NOT EXISTS es_board_version (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 version INTEGER NOT NULL DEFAULT 1
);
INSERT OR IGNORE INTO es_board_version(singleton,version) VALUES(1,1);
