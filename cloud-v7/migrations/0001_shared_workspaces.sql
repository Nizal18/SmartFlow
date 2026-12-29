CREATE TABLE shared_workspaces (
 id TEXT PRIMARY KEY NOT NULL,
 data TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 1,
 updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE workspace_members (
 workspace_id TEXT NOT NULL REFERENCES shared_workspaces(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL,
 roster_id TEXT NOT NULL UNIQUE,
 name TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('Owner','Admin','Member')),
 PRIMARY KEY(workspace_id,user_id)
);
--> statement-breakpoint
CREATE INDEX workspace_members_user ON workspace_members(user_id);
--> statement-breakpoint
CREATE TABLE workspace_invites (
 digest TEXT PRIMARY KEY NOT NULL,
 workspace_id TEXT NOT NULL REFERENCES shared_workspaces(id) ON DELETE CASCADE,
 email TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('Admin','Member')),
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 consumed_at INTEGER,
 revoked_at INTEGER
);
--> statement-breakpoint
CREATE INDEX workspace_invites_workspace ON workspace_invites(workspace_id);
