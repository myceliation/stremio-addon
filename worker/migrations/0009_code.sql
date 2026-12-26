-- Made for Guy. A short code for each copy's install link; the long link keeps working.
ALTER TABLE users ADD COLUMN code TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_code ON users (code) WHERE code IS NOT NULL;
