-- Made for Guy. Mycelium's own film diary: one entry per title per day. Current rating and review stay in "ratings".
CREATE TABLE IF NOT EXISTS diary (
  uid     TEXT NOT NULL,
  id      TEXT NOT NULL,
  day     TEXT NOT NULL,                -- YYYY-MM-DD, the day it was watched
  type    TEXT NOT NULL,
  stars   REAL NOT NULL DEFAULT 0,      -- 0.5 to 5, 0 = no rating
  review  TEXT,
  rewatch INTEGER NOT NULL DEFAULT 0,
  spoiler INTEGER NOT NULL DEFAULT 0,
  tags    TEXT,
  added   INTEGER NOT NULL,
  PRIMARY KEY (uid, id, day)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS diary_by_day ON diary (uid, day);
ALTER TABLE ratings ADD COLUMN spoiler INTEGER NOT NULL DEFAULT 0;
-- a named list that is one of your own microgenres
ALTER TABLE lists ADD COLUMN mg INTEGER NOT NULL DEFAULT 0;
