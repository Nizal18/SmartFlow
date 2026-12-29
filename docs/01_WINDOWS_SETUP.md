# 01 — Windows setup and development

## Software checklist

| Tool | Purpose | Needed? |
|---|---|---|
| Windows 11 | Local development | Yes |
| Visual Studio Code | Write and edit source | Yes |
| Node.js 24 LTS | Build, local HTTP server, SQLite and tests | Yes |
| npm (bundled with Node.js) | Run project commands | Yes |
| Chrome or Edge | Preview and debug | Yes |
| Git | Version control | Recommended |
| GitHub account | Portfolio repository | Optional |
| Android Studio, Flutter | Not used in this web project | No |
| MySQL, PostgreSQL, Firebase | Not used in this release | No |

## First run
Download and extract the ZIP with File Explorer. Choose a location outside the compressed archive, for example `C:\development\NexFlow`. The actual extraction path might include an additional NexFlow folder; open the folder with package.json.

In PowerShell, confirm the tools:

```powershell
node --version
npm.cmd --version
git --version
```

Node should report v24.x or a later compatible release. Git is optional. If a command is not recognized, install the corresponding tool and restart VS Code so PATH updates take effect. Use npm.cmd rather than npm if PowerShell blocks npm.ps1; do not disable your execution policy.

```powershell
Get-Location
Get-ChildItem
npm.cmd run build
npm.cmd test
npm.cmd run validate
npm.cmd run dev
```

The last command remains active. Open http://127.0.0.1:5173/ in Edge/Chrome. Do not close the terminal while using it. You can stop it with Ctrl+C. To use another port:

```powershell
npm.cmd run dev -- --port 5180
```

Then visit http://127.0.0.1:5180/.

## First project exercise

1. Click New project. Name it "Student portfolio".
2. Create a task with a deadline and assignee. Change status from To do to In progress to Done.
3. Add a checklist and comment; view the calendar and reports.
4. Refresh the browser, then stop and restart Node. Confirm the task is still there.
5. Try theme settings. Settings > Export workspace produces a JSON snapshot of the active workspace. It is not a complete account backup or a restorable database file.

## Local collaboration (two simulated identities)

Use **two** separate VS Code terminals, in the same project folder. First stop any server already on 5173.

Owner terminal:

```powershell
npm.cmd run dev -- --user owner --port 5173
```

Member terminal:

```powershell
npm.cmd run dev -- --user member --port 5174
```

Open the two addresses:
- Owner: http://127.0.0.1:5173/ (owner@example.test)
- Member: http://127.0.0.1:5174/ (member@example.test)

At the owner site, click the workspace selector, Create workspace, and choose Team from the sidebar. Invite the member as **Member** with the exact email above, copy the generated code, and switch to the member tab. Click the workspace selector > Join workspace and paste the code. Both processes use the same local SQLite file. In the owner workspace, create a project and assign a task to the member. In the member workspace, refresh or wait for automatic update, open the task, and progress it through review. Owner can approve it as Done. Use Notifications to check alerts. Try using the same invite twice; it should be refused.

You can run a third simulator using `--user other --port 5175` to check nonmember access. These simulated profiles do not use actual passwords or email addresses; **never put real credentials into them**. For a fresh temporary workspace use `npm.cmd run dev:memory`; that mode is isolated and data disappears on stop.

## Edit and rebuild

- Change design in `web/style.css`.
- Change layout in `web/index.html`.
- Change behavior in `web/app.js`, `web/collaboration.js`, `web/notifications.js`.
- Server validation in `worker/api.js`, team rules in `worker/shared.js`, alerts in `worker/notifications.js`.
- Do not hand-edit generated `worker/index.js` or `dist/`. Run the build instead.
- Stop local processes before changing migrations; append a new numbered migration, never rewrite previously applied ones. Tests use fresh databases.

## Troubleshooting

| Symptom | Solution |
|---|---|
| node is not recognized | Install Node 24 LTS, restart VS Code, rerun node --version. |
| npm.ps1 cannot be loaded | Use npm.cmd. |
| Cannot find package.json | Open the correct extracted folder in VS Code. |
| EADDRINUSE | Stop the existing process or choose a different --port. |
| Browser cannot connect | Check the terminal is still running and use the exact URL. |
| Changes not showing | Stop server, run npm.cmd run build, start it again, reload browser. |
| Sign out leads to unavailable page | Local simulation does not have the hosted sign-out service; just return to the local URL. |
| Database locked | Stop other local servers and retry; do not delete the file. |

Local database backups: stop all NexFlow processes, then copy the entire .local-data directory to a separate safe folder. To restore, keep a copy of the current directory, stop all processes, and replace .local-data with the backup. Do not edit SQLite files by hand. Never commit them to GitHub.
