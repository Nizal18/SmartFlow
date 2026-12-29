# NexFlow
A project-management workspace built for ChatGPT Sites. Hosted sign-in supplies a stable user ID and email. Cloudflare D1 provides durable storage.

## V2 collaboration
- The original personal workspace and its data are unchanged.
- Create or join separate team workspaces. Signed-in members have an Owner, Admin, or Member role. Owner/admin manage projects and tasks; members can comment and progress their assigned tasks to review. Only owners change roles or revoke workspace membership.
- Invitation codes are generated randomly, hashed in storage, bound to the recipient email, single-use, and expire after 24 hours. Codes must be shared manually. For a private Site, the recipient also needs Site viewer access separately.
- Updates use version checks and server-side membership checks. Shared workspaces refresh automatically every 25 seconds while visible and not being edited; manual refresh remains available. WebSocket updates and email delivery are not implemented.
- Independent password registration is not implemented: authentication uses the hosting platform.

## V3 notifications
- In-app alerts for assignments, review submissions, approval, returned tasks, comments and deadline changes. Personal and assigned shared work also has due-date reminders.
- Read receipts are per user and stored durably. Alerts are scoped to current membership. The inbox polls every 25 seconds when the browser is visible; it does not send email or OS push notifications.

## Build and test
`bash scripts/build.sh`
`node scripts/validate-artifact.mjs`
`node scripts/test.mjs`
`node scripts/test-shared.mjs`
`node scripts/test-notifications.mjs`

The Worker uses the D1 DB binding and migrations in drizzle/. The UI files in web/ are assembled into worker/index.js. Local tests use an isolated SQLite adapter with fake identities; the dev server must not be deployed or used to authenticate production visitors. Do not trust arbitrary identity headers on an independently hosted service.

## V4 production-readiness hardening
- Mutation APIs require JSON and reject cross-origin browser writes. The server reads bounded UTF-8 request bodies, including streamed bodies. Workspace writes are capped at 1 MB; collaboration commands at 12 KB; notification read receipts at 50 KB.
- The HTML response permits only the build-time SHA-256 hash of the application script (no arbitrary inline script or inline event handlers). Responses use no-store and MIME-sniffing protections. Camera, microphone, geolocation and payment APIs are disabled.
- Collaboration limits: 50 team memberships per account, 100 members per team, 100 pending invitations per team, and no more than 1,000 notification events per workspace mutation. These caps are enforced by the server. Existing records are not removed.
- The inbox retrieves only relevant shared task summaries (at most 81 candidates) rather than downloading full workspace documents. The interface prevents editing while switching/loading and discards stale notification responses; a conflicting save is not silently replayed.
- Run all four regression suites with `npm test` after `npm run build`. Run `npm run validate` to verify the Worker artifact.
- Before public launch: test two distinct authorized ChatGPT accounts against the hosted D1 database, verify role transitions and revoked access, test mobile and accessibility, confirm data retention/backup and restore procedures with the host, run a realistic load test, and arrange an independent security assessment. The test adapter is SQLite with simulated identity; it does not prove the production identity boundary or D1 concurrency behavior.
