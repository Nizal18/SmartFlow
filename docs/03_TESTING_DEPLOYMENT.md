# 03 — Testing, deployment and maintenance

## Automated checks

From the project folder:

```powershell
npm.cmd run build
npm.cmd test
npm.cmd run validate
```

| Test suite | Coverage |
|---|---|
| test.mjs | Personal data, authentication, validation, version conflict, cross-user isolation |
| test-shared.mjs | Team creation, invitations, roles, reviewer restrictions, membership removal |
| test-notifications.mjs | Assignment, review, returned/completed work, deadline alerts, read receipts, isolation and conflict deduplication |
| test-hardening.mjs | Security headers and CSP hash, cross-origin requests, strict JSON, streamed UTF-8 byte limit, team/invitation capacity |

The exported package passed all four suites and the artifact validation under Node.js v24.24.0 on Linux. The local server was additionally exercised via loopback HTTP with two separate simulated users: personal data isolation, team invitation and persistence after restarting both processes all passed. The Windows build path uses platform-neutral Node APIs, but it has not been run on your actual Windows laptop yet.

## Limits in this release

- 1 MB UTF-8 workspace write payload; 12 KB collaboration command; 50 KB notification read payload.
- Up to 100 projects, 1,000 tasks, 100 members per workspace, 150 activity entries, 200 comments per task and 100 checklist items per task (subject to total payload cap).
- 50 shared memberships per account, 100 pending invitations per team, 1,000 generated notification events per mutation.
- Inbox displays at most 80 due-date reminders and 100 recent collaboration events.
- The local database uses SQLite, with simulated identities and no external sign-in; the existing hosted Site has D1 and platform sign-in.
- The source includes a buildable Worker, but does not include a generic public authentication service. Email or operating-system push notifications and independent password registration are not implemented.

## Current deployment

The live private Site is already published at https://nexflow-workspace.hushedpheasant128.chatgpt.site. Opening it requires permitted access through the hosting platform. The ZIP is an independent working copy, not a remote Git checkout of that Site. The .openai/hosting.json contains binding names but the original production project ID is intentionally omitted; no hosted data or credentials are exported.

For another **ChatGPT Site** deployment:
1. Create or select a Site you own and keep it private unless you intentionally choose another audience.
2. Use the Sites development and publication workflow for that Site, with its actual registered project ID and D1 DB binding. Do not use a guessed ID.
3. Install the three schema migrations on the provisioned DB (Sites applies migration files during deployment).
4. Build and validate the Worker ESM artifact at dist/server/index.js.
5. Publish through the supported Sites deployment workflow and verify the resulting URL.
6. Verify real identity headers are supplied by the hosting platform, not accepted from arbitrary public clients.
7. If inviting a teammate, first grant that person Site viewer access through hosting controls, then create an in-app email-bound invitation. Do not share the owner login.

For independent public hosting (Cloudflare Workers or another provider):
This requires further engineering rather than merely uploading this ZIP. Provision a production database, implement and verify a real authentication/session boundary, strip untrusted identity headers, adapt the identity helper to the verified auth claims, configure trusted deployment/runtime bindings and secrets, secure session cookies/CSRF, and implement production rate limits and monitoring. Never deploy scripts/dev.mjs, its simulated users, or SQLite local data to a publicly accessible service. GitHub Pages alone cannot run this server or database.

## Manual production release gate

- [ ] Two real, authorized accounts sign in separately; each sees only its own personal state.
- [ ] Owner invites Member and Admin, wrong account cannot redeem, expired/revoked invite fails.
- [ ] Member cannot edit protected task attributes or approve their own task.
- [ ] Owner removes membership, removed user loses team and alerts access.
- [ ] Two users edit concurrently, conflict is handled without silently overwriting.
- [ ] Project/task archives, filters, comments, reports, exports and notification deep links work.
- [ ] Test on Windows Chrome/Edge, mobile Chrome/Safari, keyboard-only and zoomed layouts.
- [ ] Validate data retention, database backup and actual restore on a separate safe environment.
- [ ] Test realistic load and cost limits; monitor slow queries, 4xx/5xx and resource usage.
- [ ] Arrange independent authorization/security review and fix findings.
- [ ] Confirm audience, accessibility, privacy policy and support/maintenance owner before any public launch.

Do not claim the project is production-certified until these are completed. The existing published V4 passed local tests and browser checks, not an independent penetration test or verified real two-account hosted test.

## Maintenance
Keep each released source commit tagged. Add migrations rather than modifying ones already applied. Run tests before publishing, back up local data safely, review error logs, and plan D1/hosting backups with the provider. Report unexpected failures without exposing credentials or team data.
