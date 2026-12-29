# 04 — GitHub and portfolio presentation

## Initialize Git locally (optional)

The export does not contain .git or remote credentials. In the NexFlow root:

```powershell
git init
git add .
git status
git diff --cached --stat
git commit -m "NexFlow V4 portable developer handover"
git branch -M main
```

Review staged content first. Never add .local-data, database files, environment secrets, tokens, production logs, or personal user data. The included .gitignore excludes common local paths. If Git needs your identity, use your own name and a GitHub privacy-protected email if preferred.

Create a **private** repository named NexFlow on GitHub. Do not publish the project publicly until you are comfortable with the source and licensing. After creating an empty repo, copy its own URL and substitute it for the placeholder:

```powershell
git remote add origin <your-repository-url>
git push -u origin main
```

The command above contains a placeholder; replace the entire placeholder with the URL GitHub gives you, e.g. https://github.com/YOUR_USERNAME/NexFlow.git. GitHub may require sign-in; follow GitHub's official flow. The GitHub repo is source storage only, not a full-stack hosting service.

## Portfolio description draft

**NexFlow — Project & Team Management Workspace**

A responsive full-stack project management application developed for student teams. It supports personal and shared workspaces, Kanban task workflows, deadlines, checklists, comments, role-based collaboration, email-bound single-use invitation codes, activity history and in-app notifications. The backend uses a JavaScript Worker, hosted D1 storage, optimistic versioning and server-side role checks. The local development edition runs using Node.js and SQLite.

**Tech stack:** HTML, CSS, JavaScript, Node.js, SQLite, Cloudflare Worker/D1, hosted ChatGPT authentication.

**What to demonstrate:** create a project; add and assign a task; progress through review; inspect notifications and reports; explain the database and authorization checks; run automated tests.

**Honest project status:** Functional private deployed prototype and independently runnable local source export. Local simulator tests and automated tests passed; full production load/security testing remains. Do not claim fully independent production authentication or email/push integrations.

## Suggested screenshots for your portfolio
Take your own screenshots with sample data (not real teammates' email addresses or invitation codes): dashboard, project board, calendar, team management, notifications, dark mode. Explain your own learning and contributions honestly. Before interviews, practice building and modifying features yourself so you can discuss the data model, state changes, SQL constraints, concurrency and test cases.

## What to learn next
JavaScript DOM events, Fetch API, HTTP status codes and JSON; SQL and transactions; authorization vs authentication; Git branching and PRs; responsive CSS and keyboard accessibility; automated test design. Later consider normalized task tables, pagination, true public identity integration, rate limiting, backups/restore, auditing and a tested independent deployment.
