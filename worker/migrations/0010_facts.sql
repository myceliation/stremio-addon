-- Weekly update from Wikidata (src/factsync.js): new films and series by channel, setting and author.
-- fact_seen: what Wikidata listed, and whether it was looked up; fact_items: what goes into the rows.
CREATE TABLE IF NOT EXISTS fact_seen (imdb TEXT NOT NULL, q TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (imdb, q)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS fact_items (row TEXT NOT NULL, imdb TEXT NOT NULL, name TEXT NOT NULL, year TEXT, cc TEXT, g TEXT, added INTEGER, PRIMARY KEY (row, imdb)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS fact_state (k TEXT PRIMARY KEY, v INTEGER NOT NULL) WITHOUT ROWID;
