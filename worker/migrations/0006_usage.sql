-- The last day (days since 1970) Stremio asked each copy for something. Only the day is kept: not what was opened or from where.
ALTER TABLE users ADD COLUMN seen INTEGER;
CREATE INDEX IF NOT EXISTS users_seen ON users (seen) WHERE seen IS NOT NULL;
-- Totals shown on the setup page, worked out once an hour.
CREATE TABLE IF NOT EXISTS site_stats (k TEXT PRIMARY KEY, v TEXT NOT NULL);
