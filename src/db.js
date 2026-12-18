'use strict';
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const cfg = require('./config');

fs.mkdirSync(path.dirname(cfg.dbPath), { recursive: true });
fs.mkdirSync(cfg.backupDir, { recursive: true });

const db = new Database(cfg.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.pragma('foreign_keys = ON');
db.pragma('cache_size = -32000');   // ~32 MB page cache
db.pragma('temp_store = MEMORY');
db.pragma('busy_timeout = 5000');

const DATE_CHECK = "date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'";

// Schema. Mapping of the old Excel files:
//   file_counts.xlsx  : header row = Date + one column per center (+ "Individual Total", now computed)
//                       -> centers (one row per column, keeps column order) + center_files (date x center)
//   files.xlsx        : header row = Date + one column per branch
//                       -> branches + branch_files (date x branch)
db.exec(`
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS centers (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS center_files (
  date      TEXT    NOT NULL CHECK (${DATE_CHECK}),
  center_id INTEGER NOT NULL REFERENCES centers(id) ON DELETE RESTRICT,
  count     INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (date, center_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_center_files_center ON center_files(center_id, date);

CREATE TABLE IF NOT EXISTS branches (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS branch_files (
  id         INTEGER PRIMARY KEY,
  date       TEXT    NOT NULL CHECK (${DATE_CHECK}),
  branch_id  INTEGER NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  count      INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (date, branch_id)
);
CREATE INDEX IF NOT EXISTS idx_branch_files_branch ON branch_files(branch_id, date);

CREATE TABLE IF NOT EXISTS audit_log (
  id     INTEGER PRIMARY KEY,
  at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  actor  TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT
);

CREATE TABLE IF NOT EXISTS import_log (
  id       INTEGER PRIMARY KEY,
  at       TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  kind     TEXT NOT NULL,
  filename TEXT,
  mode     TEXT,
  summary  TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  sid     TEXT PRIMARY KEY,
  sess    TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires);
`);
db.prepare("INSERT OR IGNORE INTO meta(key,value) VALUES('schema_version','1')").run();

const insAudit = db.prepare('INSERT INTO audit_log(actor, action, detail) VALUES (?,?,?)');
function audit(actor, action, detail) {
  try { insAudit.run(String(actor || 'system'), action, detail == null ? null : (typeof detail === 'string' ? detail : JSON.stringify(detail))); }
  catch (e) { console.error('audit failed:', e.message); }
}

module.exports = { db, audit };
