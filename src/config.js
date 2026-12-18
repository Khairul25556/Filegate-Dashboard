'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
require('dotenv').config({ path: path.join(root, '.env') });

const env = process.env;
// First non-empty value among several variable names (the old .env names still work).
const pick = (...names) => {
  for (const n of names) if (env[n] !== undefined && env[n] !== '') return env[n];
  return undefined;
};

const dataDir = path.resolve(root, pick('DATA_DIR') || 'data');
fs.mkdirSync(dataDir, { recursive: true });

// Session secret: from .env, otherwise generated once and kept so logins survive restarts.
function sessionSecret() {
  const fromEnv = pick('SESSION_SECRET', 'FILE_COUNT_SESSION_SECRET', 'BRANCH_SESSION_SECRET');
  if (fromEnv) return fromEnv;
  const f = path.join(dataDir, '.session-secret');
  try { return fs.readFileSync(f, 'utf8').trim(); } catch (_) { /* create below */ }
  const s = crypto.randomBytes(32).toString('hex');
  try { fs.writeFileSync(f, s, { mode: 0o600 }); } catch (_) { /* read-only fs: fall back to in-memory secret */ }
  return s;
}

module.exports = {
  root,
  port: parseInt(pick('PORT') || '3000', 10),
  host: pick('HOST') || '0.0.0.0',
  dataDir,
  dbPath: path.resolve(root, pick('DB_PATH') || path.join(dataDir, 'sebplc.db')),
  backupDir: path.join(dataDir, 'backups'),
  trustProxy: pick('TRUST_PROXY') === '1',
  sessionSecret: sessionSecret(),
  sessionHours: parseInt(pick('SESSION_HOURS') || '12', 10),
  // Main admin panel (/admin) - same credentials both old admin panels used.
  adminUser: pick('ADMIN_USERNAME', 'FILE_COUNT_ADMIN_USERNAME', 'BRANCH_ADMIN_USERNAME') || 'SEBPLC',
  adminPass: pick('ADMIN_PASSWORD', 'FILE_COUNT_ADMIN_PASSWORD', 'BRANCH_ADMIN_PASSWORD') || 'SEBPLC@123',
  // Super admin / migration panel (/sadmin).
  sadminUser: pick('SADMIN_USERNAME') || 'admin',
  sadminPass: pick('SADMIN_PASSWORD') || 'Sebplc@123',
  maxUploadMB: parseInt(pick('MAX_UPLOAD_MB') || '25', 10),
};
