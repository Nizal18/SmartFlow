CREATE TABLE cloud_auth_sessions (
 token_hash TEXT PRIMARY KEY NOT NULL,
 encrypted_token TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 last_mail_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX cloud_auth_sessions_expiry ON cloud_auth_sessions(expires_at);
CREATE TABLE cloud_auth_limits (
 bucket TEXT PRIMARY KEY NOT NULL,
 hits INTEGER NOT NULL,
 expires_at INTEGER NOT NULL
);
CREATE INDEX cloud_auth_limits_expiry ON cloud_auth_limits(expires_at);
