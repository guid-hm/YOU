-- This schema is private to the Node server. Keep it out of public API schemas.
REVOKE ALL ON SCHEMA you_data FROM PUBLIC;
CREATE TABLE IF NOT EXISTS you_data.revisions (
  revision integer PRIMARY KEY CHECK (revision > 0),
  saved_at timestamptz(3) NOT NULL DEFAULT now(),
  theme text NOT NULL CHECK (theme IN ('light','dark')),
  tracker jsonb NOT NULL CHECK (jsonb_typeof(tracker) = 'object')
);
CREATE TABLE IF NOT EXISTS you_data.browser_imports (
  id text PRIMARY KEY,
  origin text NOT NULL,
  imported_at timestamptz(3) NOT NULL DEFAULT now(),
  theme text NOT NULL CHECK (theme IN ('light','dark')),
  tracker jsonb NOT NULL CHECK (jsonb_typeof(tracker) = 'object')
);
REVOKE ALL ON you_data.revisions, you_data.browser_imports FROM PUBLIC;
