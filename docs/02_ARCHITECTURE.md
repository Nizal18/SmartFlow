# 02 — Architecture and database design

## Architecture

```
Browser: HTML/CSS/JavaScript
     | Same-origin fetch + JSON
     v
Worker API: identity, input validation, role checks
     | prepared SQL, version checks, atomic batches
     v
Hosted: Cloudflare D1
Local: loopback Node HTTP + SQLite adapter (simulated users)

Build: web/* + worker source --> worker/index.js --> dist/server/index.js
```

The deployed V4 authenticates visitors through the hosting platform. The stable user ID from that platform identifies personal workspace records and memberships. Team permissions are then checked separately by the server. The Node loopback server injects fixed local test identities; it does not authenticate real users.

## Folder structure

```
NexFlow/
  README.md
  package.json
  .gitignore
  .openai/hosting.json   # portable template, no production project ID
  docs/
  web/
    index.html           # app shell
    style.css            # design and responsive layout
    app.js               # dashboard, project and task workflows
    collaboration.js     # memberships, invitations, workspace switching
    notifications.js     # inbox, read receipts, background refresh
  worker/
    api.js               # request routing, validation, personal records
    shared.js            # roles, invitations, team state
    notifications.js     # server alerts, reminders, receipt storage
    index.js             # generated Worker ESM
  drizzle/
    0000_workspace.sql
    0001_shared_workspaces.sql
    0002_notifications.sql
  scripts/
    build.mjs            # Windows-compatible build
    assemble.mjs         # combines HTML, JS, CSS, worker + CSP hash
    dev.mjs              # local-only simulated identity server
    db-test-adapter.mjs   # SQLite adapter, migrations and transactions
    test*.mjs            # four regression suites
    validate-artifact.mjs
```

## Data model

The database is a hybrid document-relational model: workspace JSON stores projects and tasks together; access, invitations and notifications have separate relational tables. This is simpler for a student prototype, but a high-scale service should consider normalizing projects/tasks/comments into dedicated tables.

| Table | Primary key | Important fields |
|---|---|---|
| workspace_state | user_id | data (JSON), version, updated_at |
| shared_workspaces | id | data (JSON), version, updated_at |
| workspace_members | workspace_id + user_id | roster_id (unique), name, role |
| workspace_invites | digest | workspace_id, email, role, created_at, expires_at, consumed_at, revoked_at |
| notification_events | id | workspace_id, recipient_roster_id, task_id, kind, title, message, created_at |
| notification_reads | user_id + notification_key | read_at |

The local adapter adds **local_schema_migrations**, a local-only tracking table to apply the three migrations once. It is not part of the hosted schema.

```
shared_workspaces 1 --- many workspace_members
shared_workspaces 1 --- many workspace_invites
shared_workspaces 1 --- many notification_events
workspace_members.roster_id -> notification_events.recipient_roster_id
    (logical relationship; not a declared foreign key)
notification_reads -> notification key (logical relationship)
workspace_state -> authenticated user ID (external identity)
```

Workspace JSON:
- name, profile, theme
- projects: id, name, description, color, archived
- members: id, name, role (personal roster labels are not actual accounts)
- tasks: id, project, title, description, status, priority, due, assignee, archived, comments, checklist
- activity: id, text, at

The task belongs to one project. Assignee refers to a roster ID or empty string. Comments and checklist items have per-task IDs. Due dates are YYYY-MM-DD or empty. A task status is todo, active, review or done; priority is low, medium or high. IDs are validated and project/reference links must exist.

## API reference

All protected routes require a verified identity. JSON write requests need Content-Type: application/json. The server rejects cross-origin writes. IDs are generated on the server or validated. The JSON payload for workspace saves is `{ "version": 1, "data": { ... } }`.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /health | Basic health status |
| GET | /api/workspace | Read personal state and current version |
| PUT | /api/workspace | Create/versioned update personal state |
| GET | /api/teams | List only user's teams |
| POST | /api/teams | Create team, body {name} |
| POST | /api/teams/join | Join with {code}, email-bound and single-use |
| GET | /api/teams/:id | Read shared data, role and member ID |
| PUT | /api/teams/:id | Save versioned team state |
| GET | /api/teams/:id/invites | Manager lists invitations |
| POST | /api/teams/:id/invites | Create invite with {email, role} |
| DELETE | /api/teams/:id/invites | Revoke via {digest} |
| POST | /api/teams/:id/remove | Owner removes {memberId} |
| POST | /api/teams/:id/role | Owner changes {memberId, role} |
| GET | /api/notifications | Inbox + unread count; optional ?today=YYYY-MM-DD |
| POST | /api/notifications | Mark visible IDs as read via {ids: [...]} |

Status codes: 200 success; 201 created; 400 invalid input; 401 missing identity; 403 forbidden; 404 unavailable; 409 conflict/capacity; 413 oversized payload; 415 unsupported content type; 503 storage unavailable.

## Roles

Owner: manage projects/tasks, membership, roles and invitations. Admin: manage projects/tasks and invite Members; cannot grant Admin or change membership. Member: view team data, post comments, update assigned task checklist and move assigned work through allowed statuses; cannot approve own completion or change task metadata. Personal roster labels are not authenticated accounts.

## Security and consistency

- User IDs are trusted only from the verified hosted authentication boundary. Never trust headers supplied by public clients.
- Server-side membership checks plus prepared SQL and atomic writes. Role/status enforcement, invite email + randomized code and SHA-256 digest, expiration after 24 hours, single-use consumption.
- Optimistic versions prevent overwriting another edit; a failed save refreshes data and requires retry. Alerts generated by authorized mutations, per-user read receipts, no client-supplied recipient.
- Request byte limits, strict JSON content type, origin checks and CSP hash reduce common input/script risks. These do not replace formal security review.
- In-app inbox refreshes approximately every 25 seconds while visible. No email, push or WebSockets.
