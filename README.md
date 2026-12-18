# Southeast Bank PLC. – Card Division Dashboard (v3)

FileGate (centers) + Branch file dashboards, one admin panel, and a `/sadmin` migration panel.
SQLite (`better-sqlite3`) replaces the Excel files. **Runs fully offline** – Chart.js and icons are bundled; the CSP blocks any external load.

## Install (offline server)
Requires **Node.js 20 or newer**.
1. On a machine with internet and the **same OS / CPU / Node version** as the server: `npm install --omit=dev`
2. Copy the whole folder (including `node_modules`) to the bank server.
3. Copy your `logo.png` to `public/images/logo.png` (a built-in fallback logo is used until then).
4. Edit `.env` (change the default passwords!).
5. Start: `npm start` (or double-click `start.bat` on Windows). Open `http://SERVER-IP:3000/`.

For a permanent service use NSSM / Task Scheduler (Windows) or `systemd` / `pm2` (Linux).

## Migrating the existing Excel data
1. Open `/sadmin` → login `admin` / `Sebplc@123`.
2. Choose `file_counts.xlsx` (FileGate) and `files.xlsx` (Branches). Review the preview (counts, totals, warnings), then confirm.
3. A database backup is taken automatically before every import. Re-importing the same file never duplicates data (one value per date + center/branch). Mode **skip** keeps database values when they differ; **overwrite** replaces them.

## Pages
| URL | Purpose |
|---|---|
| `/file-count` | FileGate monthly view, all centers ranked 1st→last |
| `/file-count/monthly` | FileGate all files |
| `/branch-file-counts` | All branches |
| `/branch-file-counts/monthly` | Branches monthly |
| `/admin` | Single admin panel (Overview, Branch Files – Add/Edit/Delete, FileGate data grid, Centers, Branches) |
| `/sadmin` | Excel → SQLite migration, backups, original-format exports |

Old bookmarks (`/file-count/admin`, `/branch-file-counts/admin-login`, …) redirect to the new pages. The Daily Report link was removed.

## Data & backups
Everything lives in `data/` (`sebplc.db`). Backups: `data/backups/` (automatic at startup if the newest is older than 24 h, and before each import). **Back up the `data/` folder.**

## Behavior notes (differences from the old version)
- Dates are local (Bangladesh) – fixes the wrong "today" between 00:00–06:00.
- Zero cells for branches are not stored; branch tables show only branches with data in the period.
- Existing FileGate row dates are not editable (delete the day and re-add).
- Centers/branches with data cannot be deleted – deactivate them (history stays in reports).
- Duplicate dates inside an Excel file are summed (a warning is shown in the preview).
- "Individual Total" is computed; a mismatch with the Excel value is shown as a warning.
- In-progress month comparisons use the same days of last month.
- Footer links are external and only open where internet exists; the app itself needs none.

## Security notes
Change all default passwords in `.env`. Logins are throttled; state-changing API calls need a same-origin header (CSRF). `npm audit` reports advisories in ExcelJS transitive dependencies (zip extraction / CLI tools) that this app does not use.

## Tests
`npm test` (52 API / migration / export / performance checks on a temporary database) and `node test/ui-test.js` (browser check at 1366×768; needs Playwright).
