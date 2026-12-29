CREATE TABLE notification_events (
 id TEXT PRIMARY KEY NOT NULL,
 workspace_id TEXT NOT NULL REFERENCES shared_workspaces(id) ON DELETE CASCADE,
 recipient_roster_id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('assignment','review','approved','returned','comment','deadline')),
 title TEXT NOT NULL,
 message TEXT NOT NULL,
 created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX notification_events_recipient ON notification_events(recipient_roster_id,created_at DESC);
--> statement-breakpoint
CREATE TABLE notification_reads (
 user_id TEXT NOT NULL,
 notification_key TEXT NOT NULL,
 read_at TEXT NOT NULL,
 PRIMARY KEY(user_id,notification_key)
);
