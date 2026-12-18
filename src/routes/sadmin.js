'use strict';
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const cfg = require('../config');
const { db, audit } = require('../db');
const repo = require('../repo');
const D = require('../lib/dates');
const X = require('../lib/excelExport');
const imp = require('../lib/excelImport');
const M = require('../middleware');
const { HttpError, asyncH } = M;

const router = express.Router();
const actor = () => cfg.sadminUser;

// ------------------------------------------------------------ session
router.post('/login', (req, res) => {
  M.throttleCheck(req, 'sadmin');
  const { username, password } = req.body || {};
  const ok = M.safeEqual(username || '', cfg.sadminUser) & M.safeEqual(password || '', cfg.sadminPass);
  if (!ok) { M.throttleFail(req, 'sadmin'); audit('anonymous', 'sadmin.login.failed', { ip: req.ip }); throw new HttpError(401, 'Invalid username or password.'); }
  M.throttleOk(req, 'sadmin');
  req.session.sadmin = { user: cfg.sadminUser, at: Date.now() };
  audit(cfg.sadminUser, 'sadmin.login', { ip: req.ip });
  req.session.save((e) => (e ? res.status(500).json({ success: false, error: 'Could not start the session.' }) : res.json({ success: true, redirect: '/sadmin' })));
});
router.post('/logout', (req, res) => { if (req.session) delete req.session.sadmin; res.json({ success: true }); });
router.get('/me', (req, res) => res.json({ authenticated: !!(req.session && req.session.sadmin), user: req.session && req.session.sadmin ? req.session.sadmin.user : null }));

router.use(M.requireSadmin);

// ------------------------------------------------------------ backups
const BACKUP_RE = /^sebplc-[A-Za-z0-9._-]+\.db$/;
function listBackups() {
  return fs.readdirSync(cfg.backupDir).filter((f) => BACKUP_RE.test(f)).map((f) => {
    const st = fs.statSync(path.join(cfg.backupDir, f));
    return { name: f, size: st.size, modified: st.mtime.toISOString() };
  }).sort((a, b) => (a.modified < b.modified ? 1 : -1));
}
function pruneBackups(keep) {
  listBackups().slice(keep).forEach((b) => { try { fs.unlinkSync(path.join(cfg.backupDir, b.name)); } catch (_) {} });
}
async function createBackup(label) {
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const name = `sebplc-${stamp}${label ? '-' + label : ''}.db`;
  await db.backup(path.join(cfg.backupDir, name));
  pruneBackups(60);
  return name;
}
const hasData = () => { const c = repo.counts(); return c.centers + c.branches + c.centerFiles.n + c.branchFiles.n > 0; };

// ------------------------------------------------------------ status
router.get('/status', (req, res) => {
  const size = (f) => { try { return fs.statSync(f).size; } catch (_) { return 0; } };
  res.json({
    success: true, counts: repo.counts(),
    db: { path: path.basename(cfg.dbPath), bytes: size(cfg.dbPath) + size(cfg.dbPath + '-wal') },
    backups: listBackups().slice(0, 15),
    imports: db.prepare('SELECT id, at, kind, filename, mode, summary FROM import_log ORDER BY id DESC LIMIT 15').all()
      .map((r) => ({ ...r, summary: r.summary ? JSON.parse(r.summary) : null })),
    node: process.version, uptimeSec: Math.round(process.uptime()),
  });
});

router.post('/backups', asyncH(async (req, res) => {
  const name = await createBackup('manual');
  audit(actor(), 'backup.create', { name });
  res.json({ success: true, name, message: 'Backup created.' });
}));
router.get('/backups/:name', (req, res) => {
  if (!BACKUP_RE.test(req.params.name)) throw new HttpError(400, 'Invalid backup name.');
  const f = path.join(cfg.backupDir, req.params.name);
  if (!fs.existsSync(f)) throw new HttpError(404, 'Backup not found.');
  res.download(f, req.params.name);
});

// ------------------------------------------------------------ original-format Excel exports (round trip / safety copy)
router.get('/export/original/:kind', asyncH(async (req, res) => {
  if (req.params.kind === 'filegate') {
    const data = repo.fcAll();
    return X.send(res, X.fileGateWorkbook(data, { original: true }), 'file_counts.xlsx');
  }
  if (req.params.kind === 'branches') {
    return X.send(res, X.branchWorkbook(repo.bfMatrix({ order: 'desc' }), { original: true }), 'files.xlsx');
  }
  throw new HttpError(404, 'Unknown export.');
}));

// ------------------------------------------------------------ import: upload -> preview -> commit
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: cfg.maxUploadMB * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => (/\.xlsx$/i.test(file.originalname || '')
    ? cb(null, true) : cb(new HttpError(400, 'Please choose an .xlsx file (Excel 2007 or later).'))),
});
const previews = new Map();     // token -> {parsed, kind, filename, at}
const TTL = 20 * 60 * 1000;
function sweep() { const now = Date.now(); for (const [k, v] of previews) if (now - v.at > TTL) previews.delete(k); }

router.post('/import/preview', upload.single('file'), asyncH(async (req, res) => {
  const kind = req.body && req.body.kind;
  if (kind !== 'filegate' && kind !== 'branches') throw new HttpError(400, 'Choose which file you are uploading.');
  if (!req.file) throw new HttpError(400, 'No file received.');
  let parsed;
  try { parsed = await imp.parseWorkbook(req.file.buffer, kind); }
  catch (e) { if (e instanceof imp.ImportError) throw new HttpError(400, e.message); throw e; }

  const summary = imp.summarize(parsed);
  // Safety check: the two files look alike, so warn if the wrong one was dropped in the wrong box.
  const blockers = [];
  if (kind === 'filegate' && parsed.columns.length > 15) blockers.push(`This sheet has ${parsed.columns.length} columns, which looks like the BRANCH file (files.xlsx), not file_counts.xlsx.`);
  if (kind === 'branches' && parsed.columns.length <= 12 && parsed.columns.some((c) => /center|ccd/i.test(c.name))) blockers.push('The columns look like FileGate centers (file_counts.xlsx), not branches (files.xlsx).');
  summary.blockers = blockers;

  sweep();
  if (previews.size >= 6) previews.delete(previews.keys().next().value);
  const token = crypto.randomBytes(16).toString('hex');
  previews.set(token, { parsed, kind, filename: req.file.originalname, at: Date.now() });

  // What would happen right now (dry run) - so the admin sees new vs existing before anything is written
  const have = kind === 'filegate' ? repo.counts().centerFiles.n : repo.counts().branchFiles.n;
  res.json({ success: true, token, filename: req.file.originalname, bytes: req.file.size, databaseHasData: have > 0, existingRecords: have, summary });
}));

router.post('/import/commit', asyncH(async (req, res) => {
  const { token, mode, acknowledgeWarnings } = req.body || {};
  sweep();
  const p = previews.get(token);
  if (!p) throw new HttpError(410, 'This upload expired. Please choose the file again.');
  if (mode !== 'skip' && mode !== 'overwrite') throw new HttpError(400, 'Choose how to handle existing numbers.');
  const blockers = imp.summarize(p.parsed);                       // cheap; recompute nothing heavy
  void blockers;
  let backup = null;
  if (hasData()) backup = await createBackup('pre-import');       // safety copy BEFORE touching anything
  let result;
  try { result = imp.commit(p.parsed, mode); }
  catch (e) { if (e instanceof imp.ImportError) throw new HttpError(400, e.message); throw e; }
  previews.delete(token);
  const summary = {
    columns: p.parsed.columns.length, dates: p.parsed.dates.size, totalFiles: p.parsed.totalFiles,
    ...result, backup, warnings: p.parsed.warnings.length,
  };
  db.prepare('INSERT INTO import_log(kind, filename, mode, summary) VALUES (?,?,?,?)').run(p.kind, p.filename, mode, JSON.stringify(summary));
  audit(actor(), 'import.' + p.kind, { filename: p.filename, mode, inserted: result.inserted, updated: result.updated, unchanged: result.unchanged, kept: result.keptDifferent });
  res.json({ success: true, result: summary, counts: repo.counts() });
}));

router.delete('/import/preview/:token', (req, res) => { previews.delete(req.params.token); res.json({ success: true }); });

module.exports = router;
module.exports.createBackup = createBackup;
module.exports.hasData = hasData;
