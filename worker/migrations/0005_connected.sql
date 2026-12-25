-- Finds the accounts that keep themselves up to date without reading every account.
CREATE INDEX IF NOT EXISTS users_connected ON users (uid) WHERE auth_enc IS NOT NULL;
