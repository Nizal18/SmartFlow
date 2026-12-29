# SmartFlow

A full-stack web application for project management, task tracking and team collaboration.

Developed by **Mohamed Nizal**

## Live Demo

https://smartflow.nizal-dev.workers.dev/

## About

SmartFlow helps students and teams organize projects, assign tasks, manage deadlines and monitor project progress from a central workspace.

## Features

- User registration and login
- Email verification and password reset
- Personal and shared team workspaces
- Project and task management
- Kanban task boards
- Task priorities, deadlines and checklists
- Team invitations and role-based permissions
- Comments and notifications
- Dashboard, calendar and reports
- Responsive desktop and mobile interface

## Technologies

| Component | Technology |
|---|---|
| Frontend | HTML5, CSS3, JavaScript |
| Backend | Cloudflare Workers |
| Database | Cloudflare D1, SQL |
| Authentication | Firebase Authentication |
| Development | Node.js, npm |
| Hosting | Cloudflare |
| Version Control | Git and GitHub |

## Local Development

Requires Node.js 24 or newer.

```powershell
npm.cmd run build
npm.cmd run dev:memory
```

Open http://127.0.0.1:5173/

The local development server uses simulated accounts for testing. Never expose it publicly.

## Testing

```powershell
npm.cmd test
npm.cmd run validate
node cloud-v7/test-cloud-auth.mjs
node cloud-v7/test-seo.mjs
node cloud-v7/test-z-brand.mjs
```

## Configuration

Cloud deployment requires your own Firebase project, Cloudflare D1 database and secure session secret. The repository contains placeholder cloud configuration.

Never commit authentication secrets or private user data.

## Developer

**Mohamed Nizal**

Full-Stack Web Development Project
