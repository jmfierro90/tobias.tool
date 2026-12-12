CREATE TABLE pending_connections (
  state TEXT PRIMARY KEY,
  callback_url TEXT NOT NULL,
  challenge TEXT NOT NULL,
  installation_id INTEGER,
  code_hash TEXT,
  expires_at INTEGER NOT NULL
);

CREATE TABLE connections (
  token_hash TEXT PRIMARY KEY,
  installation_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX pending_connections_expiry ON pending_connections(expires_at);
