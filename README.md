# Personal Dashboard (local Express + SQLite)

A self-contained dashboard that runs entirely on your own computer: clock, calculator, notes (with pasted images), tasks, calendar, reminders, a daily briefing, jokes, and an optional Azure DevOps work-item view. Data is stored in a local SQLite file (via sql.js) behind an Express API bound to `127.0.0.1`, so nothing is exposed to the network.

An optional Chrome/Edge extension turns the browser new-tab page into the dashboard and delivers reminder notifications.

## Quick start (new user)

### 1. Prerequisites
- [Node.js](https://nodejs.org/) 18 or newer (includes `npm`). Check with `node -v`.
- Git, to clone the repo.
- Chrome or Edge (only needed for the optional extension).

### 2. Clone and install
```bash
git clone https://github.com/jtorres-mela/personaldashboard.git
cd personaldashboard
npm install
```

### 3. Start the server
```bash
npm start
```
You should see `[dashboard] API running at http://127.0.0.1:3000`. Open that URL in your browser.

- The database is created automatically on first run. There is nothing to migrate or seed.
- To use a different port: `PORT=3100 npm start` (macOS/Linux/Git Bash) or `$env:PORT=3100; npm start` (PowerShell).
- Leave the terminal open while you use the dashboard. See [Running in the background](#running-in-the-background) to avoid that.

### 4. (Optional) Connect Azure DevOps
Open the **Settings** app in the dashboard and fill in the Azure DevOps section:

| Field | Value |
| --- | --- |
| Organization URL | e.g. `https://dev.azure.com/your-org` |
| Project | The project name |
| Personal Access Token | Created at Azure DevOps > User settings > Personal access tokens. A **read-only** token with the **Work Items (Read)** scope is enough. |

Use **Test** to confirm the connection, then **Save**. The Azure app lists your work items and groups them by sprint, using iteration paths whose last segment looks like `YYYY.MM` (for example `Project\2026.12`). If your sprints are named differently, use the "all" filter or pick a path from the dropdown.

If the PAT expires or is revoked, the Azure app will say so; paste a new one in Settings.

> **Security note:** the PAT is stored in plain text in your local `data.db` (and is included in database exports). Use a read-only, short-lived token, and don't share your `data.db` or exports.

### 5. (Optional) Install the browser extension
The extension in `extension/` makes new tabs open your dashboard and fires reminder notifications.

1. Start the server (`npm start`).
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select the `extension` folder.
5. Open a new tab.

How it behaves:
- It looks for the dashboard on `http://127.0.0.1:3000` and automatically tries ports 3000-3010, then verifies it is really this dashboard before opening it. If you use a different port, set the base URL on the extension's page.
- It polls the local server for due reminders (every ~30 seconds plus a precise alarm for the next one) and shows a browser notification. Allow notifications for the browser if prompted.
- Reminders only fire while the server is running. If the server is down, the new tab shows a status page instead.
- After pulling updates that change `extension/`, click the reload icon on the extension's card in `chrome://extensions`.

## Running in the background
To keep the dashboard running without a terminal window, use [pm2](https://pm2.keymetrics.io/):
```bash
npm install -g pm2
pm2 start server.js --name dashboard
pm2 save
```
Use `pm2 start scripts/run-project-db.js --name dashboard` instead if you want the repo-local database (see below). On Windows, pm2 does not restart on login by itself; use `pm2-windows-startup` or a Task Scheduler entry that runs `pm2 resurrect`.

Useful commands: `pm2 status`, `pm2 logs dashboard`, `pm2 restart dashboard`, `pm2 stop dashboard`.

## Data storage
By default the database lives in a per-user app-data folder:

| OS | Location |
| --- | --- |
| Windows | `%APPDATA%\PersonalDashboard\data.db` |
| macOS | `~/Library/Application Support/PersonalDashboard/data.db` |
| Linux | `${XDG_DATA_HOME:-~/.local/share}/PersonalDashboard/data.db` |

Notes, tasks, calendar events, reminders, backgrounds, Azure settings and pasted note images (stored as BLOBs) all live in this one file.

Overrides:
- `DASHBOARD_DATA_DIR` sets the base data folder.
- `DASHBOARD_DB_PATH` sets the exact DB file path.
- `npm run start:projectdb` uses `data.db` in the repo folder (already git-ignored).

**Backup / move to another machine:** use `GET /api/db/export` (open `http://127.0.0.1:3000/api/db/export` to download the file), or copy the `data.db` file while the server is stopped. Restore with `POST /api/db/import` (FormData `file`) or by replacing the file.

**Starting fresh:** stop the server, delete the DB file, and run `npm start` again. `data.db.example` is an empty starter DB you can copy to your DB path as `data.db` if you prefer.

## Troubleshooting
- **`EADDRINUSE` / port already in use:** another process (or an older dashboard instance) has the port. Stop it, or start with a different `PORT`.
- **Browser can't connect:** make sure the server is running and you're using `127.0.0.1` (the server only listens on loopback).
- **Extension shows "not reachable":** start the server; if you changed the port, set it on the extension page.
- **No reminder notifications:** check the server is running, the extension is loaded and enabled, and browser/OS notifications are allowed (check Focus/Do Not Disturb on your OS).
- **Azure says the PAT was rejected:** the token expired or lacks the Work Items (Read) scope; create a new one and save it in Settings.
- **Blank or stale page after an update:** hard-refresh (Ctrl+Shift+R) and run `npm install` in case dependencies changed.

## API overview (local only)
- `GET /api/health`, `GET /api/version`
- `GET /api/db/export`, `POST /api/db/import` (FormData `file`)
- Notes: `GET/POST /api/notes`, `PUT/DELETE /api/notes/:id`, `POST /api/notes/:id/assets` (FormData `file`), `GET /api/assets/:id`
- Tasks: `GET /api/tasks?date=YYYY-MM-DD`, `POST /api/tasks`, `PUT/DELETE /api/tasks/:id`, `POST /api/tasks/reorder`
- Calendar events: `GET/POST /api/events`, `PUT/DELETE /api/events/:id`
- Backgrounds: `GET/POST /api/backgrounds`, `DELETE /api/backgrounds/:id`, `PUT /api/backgrounds/rotation`
- Reminders: `GET/POST /api/reminders`, `PUT/DELETE /api/reminders/:id`, `POST /api/reminders/:id/snooze`, `POST /api/reminders/due`
- Azure DevOps: `GET/PUT/DELETE /api/azure/config`, `GET /api/azure/workitems`
