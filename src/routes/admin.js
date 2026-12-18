'use strict';
const express = require('express');
const cfg = require('../config');
const { db, audit } = require('../db');
const repo = require('../repo');
const D = require('../lib/dates');
const X = require('../lib/excelExport');
const M = require('../middleware');
const { HttpError, asyncH } = M;
const { intIn } = require('./public').helpers;

const router = express.Router();
const actor = (req) => (req.session && req.session.admin && req.session.admin.user) || 'admin';

// ------------------------------------------------------------ session
router.post('/login', (req, res) => {
  M.throttleCheck(req, 'admin');
  const { username, password } = req.body || {};
  const ok = M.safeEqual(username || '', cfg.adminUser) & M.safeEqual(password || '', cfg.adminPass);
  if (!ok) { M.throttleFail(req, 'admin'); audit('anonymous', 'admin.login.failed', { ip: req.ip }); throw new HttpError(401, 'Invalid username or password.'); }
  M.throttleOk(req, 'admin');
  req.session.admin = { user: cfg.adminUser, at: Date.now() };
  audit(cfg.adminUser, 'admin.login', { ip: req.ip });
  req.session.save((e) => (e ? res.status(500).json({ success: false, error: 'Could not start the session.' }) : res.json({ success: true, redirect: '/admin' })));
});
router.post('/logout', (req, res) => {
  if (req.session) delete req.session.admin;
  res.json({ success: true });
});
router.get('/me', (req, res) => res.json({ authenticated: !!(req.session && req.session.admin), user: req.session && req.session.admin ? req.session.admin.user : null, today: D.todayLocal() }));

router.use(M.requireAdmin);

// ------------------------------------------------------------ overview
router.get('/overview', (req, res) => {
  res.json({
    success: true, today: D.todayLocal(), counts: repo.counts(),
    activity: db.prepare("SELECT id, at, actor, action, detail FROM audit_log WHERE action NOT LIKE '%login%' ORDER BY id DESC LIMIT 12").all(),
  });
});

// ------------------------------------------------------------ names
function cleanName(v, label) {
  const s = String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) throw new HttpError(400, `${label} name is required.`);
  if (s.length > 80) throw new HttpError(400, `${label} name is too long (max 80 characters).`);
  return s;
}

// ------------------------------------------------------------ centers & branches management (same shape)
function mountEntity(cfgE) {
  const { path: p, table, data, fk, label, ordered } = cfgE;
  const base = '/' + p;
  const list = db.prepare(`
    SELECT e.id, e.name, e.active, ${ordered ? 'e.sort_order,' : ''} COUNT(f.${fk}) AS entries, COALESCE(SUM(f.count),0) AS total,
           MIN(f.date) AS first_date, MAX(f.date) AS last_date
    FROM ${table} e LEFT JOIN ${data} f ON f.${fk} = e.id GROUP BY e.id
    ORDER BY ${ordered ? 'e.sort_order, e.id' : 'e.name COLLATE NOCASE'}`);
  const get = db.prepare(`SELECT id, name, active${ordered ? ', sort_order' : ''} FROM ${table} WHERE id = ?`);
  const byName = db.prepare(`SELECT id FROM ${table} WHERE name = ?`);       // column is COLLATE NOCASE
  const used = db.prepare(`SELECT COUNT(*) AS n FROM ${data} WHERE ${fk} = ?`);

  router.get(base, (req, res) => res.json({ success: true, items: list.all().map((r) => ({ ...r, active: !!r.active })) }));

  router.post(base, (req, res) => {
    const name = cleanName(req.body && req.body.name, label);
    if (byName.get(name)) throw new HttpError(409, `${label} "${name}" already exists.`);
    const info = ordered
      ? db.prepare('INSERT INTO centers(name, sort_order) VALUES (?, (SELECT COALESCE(MAX(sort_order),0)+1 FROM centers))').run(name)
      : db.prepare('INSERT INTO branches(name) VALUES (?)').run(name);
    audit(actor(req), `${p}.create`, { id: info.lastInsertRowid, name });
    res.json({ success: true, message: `${label} "${name}" added.`, id: Number(info.lastInsertRowid) });
  });

  router.put(`${base}/:id`, (req, res) => {
    const id = intIn(req.params.id, 1, 1e9, 'id');
    const cur = get.get(id);
    if (!cur) throw new HttpError(404, `${label} not found.`);
    const body = req.body || {};
    let name = cur.name, active = cur.active;
    if (body.name !== undefined) {
      name = cleanName(body.name, label);
      const dup = byName.get(name);
      if (dup && dup.id !== id) throw new HttpError(409, `Another ${label.toLowerCase()} is already called "${name}".`);
    }
    if (body.active !== undefined) active = body.active ? 1 : 0;
    db.prepare(`UPDATE ${table} SET name = ?, active = ? WHERE id = ?`).run(name, active, id);
    audit(actor(req), `${p}.update`, { id, from: cur.name, to: name, active: !!active });
    res.json({ success: true, message: name !== cur.name ? `${label} renamed from "${cur.name}" to "${name}".` : `${label} updated.` });
  });

  router.delete(`${base}/:id`, (req, res) => {
    const id = intIn(req.params.id, 1, 1e9, 'id');
    const cur = get.get(id);
    if (!cur) throw new HttpError(404, `${label} not found.`);
    const n = used.get(id).n;
    if (n > 0) throw new HttpError(409, `"${cur.name}" has ${n} saved records, so it cannot be deleted. Mark it inactive instead - its history is kept.`);
    db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
    audit(actor(req), `${p}.delete`, { id, name: cur.name });
    res.json({ success: true, message: `${label} "${cur.name}" deleted.` });
  });

  if (ordered) {
    router.post(`${base}/:id/move`, (req, res) => {
      const id = intIn(req.params.id, 1, 1e9, 'id');
      const dir = req.body && req.body.dir === 'up' ? 'up' : 'down';
      const all = db.prepare('SELECT id FROM centers ORDER BY sort_order, id').all().map((r) => r.id);
      const i = all.indexOf(id);
      if (i < 0) throw new HttpError(404, `${label} not found.`);
      const j = dir === 'up' ? i - 1 : i + 1;
      if (j >= 0 && j < all.length) {
        [all[i], all[j]] = [all[j], all[i]];
        const upd = db.prepare('UPDATE centers SET sort_order = ? WHERE id = ?');
        db.transaction(() => all.forEach((cid, k) => upd.run(k + 1, cid)))();
        audit(actor(req), 'centers.reorder', { id, dir });
      }
      res.json({ success: true });
    });
  }
}
mountEntity({ path: 'centers', table: 'centers', data: 'center_files', fk: 'center_id', label: 'Center', ordered: true });
mountEntity({ path: 'branches', table: 'branches', data: 'branch_files', fk: 'branch_id', label: 'Branch', ordered: false });

// ------------------------------------------------------------ FileGate daily grid (replaces the old "Edit Excel Data" screen)
router.get('/fc/rows', (req, res) => {
  const today = D.todayLocal();
  let from = req.query.from || D.addDays(today, -6), to = req.query.to || today;
  if (!D.isValidYmd(from) || !D.isValidYmd(to) || from > to) throw new HttpError(400, 'Invalid date range.');
  const rows = db.prepare('SELECT date, center_id, count FROM center_files WHERE date >= ? AND date <= ? ORDER BY date DESC').all(from, to);
  const withData = new Set(rows.map((r) => r.center_id));
  const centers = db.prepare('SELECT id, name, active FROM centers ORDER BY sort_order, id').all().filter((c) => c.active || withData.has(c.id));
  const by = new Map();
  for (const r of rows) { let o = by.get(r.date); if (!o) { o = { date: r.date, values: {} }; by.set(r.date, o); } o.values[r.center_id] = r.count; }
  res.json({ success: true, from, to, today, centers: centers.map((c) => ({ id: c.id, name: c.name })), rows: [...by.values()] });
});

router.put('/fc/rows', (req, res) => {
  const body = req.body || {};
  const rows = Array.isArray(body.rows) ? body.rows : [];
  const del = Array.isArray(body.deleteDates) ? body.deleteDates : [];
  if (rows.length > 400 || del.length > 400) throw new HttpError(400, 'Too many rows in one save.');
  const today = D.todayLocal();
  const validIds = new Set(db.prepare('SELECT id FROM centers').all().map((r) => r.id));
  for (const r of rows) {
    if (!D.isValidYmd(r.date)) throw new HttpError(400, `Invalid date "${r.date}".`);
    if (r.date > today) throw new HttpError(400, `${r.date} is in the future. Data can only be entered up to today.`);
    for (const [cid, v] of Object.entries(r.values || {})) {
      if (!validIds.has(Number(cid))) throw new HttpError(400, 'Unknown center in request.');
      if (!Number.isInteger(v) || v < 0 || v > 10000000) throw new HttpError(400, `Invalid number for ${r.date}: files must be whole numbers of 0 or more.`);
    }
  }
  for (const d of del) if (!D.isValidYmd(d)) throw new HttpError(400, `Invalid date "${d}".`);
  const up = db.prepare('INSERT INTO center_files(date, center_id, count) VALUES (?,?,?) ON CONFLICT(date, center_id) DO UPDATE SET count = excluded.count WHERE count <> excluded.count');
  const rm = db.prepare('DELETE FROM center_files WHERE date = ?');
  const result = db.transaction(() => {
    let changed = 0, removed = 0;
    for (const d of del) removed += rm.run(d).changes;
    for (const r of rows) for (const [cid, v] of Object.entries(r.values || {})) changed += up.run(r.date, Number(cid), v).changes;
    return { changed, removed };
  })();
  audit(actor(req), 'filegate.save', { rows: rows.length, cellsChanged: result.changed, cellsRemoved: result.removed, deletedDates: del });
  res.json({ success: true, message: `Saved. ${result.changed} value${result.changed === 1 ? '' : 's'} changed${result.removed ? `, ${result.removed} deleted` : ''}.`, ...result });
});

// ------------------------------------------------------------ Branch files: Add Files + list with edit / delete
router.post('/bf/add', (req, res) => {
  const { branchId, count, date } = req.body || {};
  const bid = intIn(branchId, 1, 1e9, 'branch');
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n > 10000000) throw new HttpError(400, 'Files to add must be a whole number of 1 or more.');
  if (!D.isValidYmd(date)) throw new HttpError(400, 'Please choose a valid date.');
  if (date > D.todayLocal()) throw new HttpError(400, 'Cannot enter data for a future date.');
  const br = db.prepare('SELECT id, name, active FROM branches WHERE id = ?').get(bid);
  if (!br) throw new HttpError(404, 'Branch not found.');
  if (!br.active) throw new HttpError(400, `"${br.name}" is marked inactive. Activate it first in the Branches tab.`);
  const out = db.transaction(() => {
    const cur = db.prepare('SELECT id, count FROM branch_files WHERE date = ? AND branch_id = ?').get(date, bid);
    if (cur) { db.prepare("UPDATE branch_files SET count = count + ?, updated_at = datetime('now','localtime') WHERE id = ?").run(n, cur.id); return { id: cur.id, prev: cur.count, now: cur.count + n }; }
    const info = db.prepare('INSERT INTO branch_files(date, branch_id, count) VALUES (?,?,?)').run(date, bid, n);
    return { id: Number(info.lastInsertRowid), prev: 0, now: n };
  })();
  audit(actor(req), 'branchfiles.add', { branch: br.name, date, added: n, total: out.now });
  res.json({ success: true, id: out.id, previousValue: out.prev, newValue: out.now, branch: br.name, date, message: `Added ${n.toLocaleString('en-US')} file${n === 1 ? '' : 's'} to ${br.name} for ${date}. Total for that day: ${out.now.toLocaleString('en-US')}.` });
});

function entryFilter(q) {
  const where = [], args = [];
  const today = D.todayLocal();
  const from = q.from === undefined ? D.addDays(today, -6) : q.from;     // default: last 7 days; empty string = no limit
  const to = q.to === undefined ? today : q.to;
  if (from) { if (!D.isValidYmd(from)) throw new HttpError(400, 'Invalid start date.'); where.push('f.date >= ?'); args.push(from); }
  if (to) { if (!D.isValidYmd(to)) throw new HttpError(400, 'Invalid end date.'); where.push('f.date <= ?'); args.push(to); }
  if (q.branchId) { where.push('f.branch_id = ?'); args.push(intIn(q.branchId, 1, 1e9, 'branch')); }
  if (q.q && String(q.q).trim()) { where.push("b.name LIKE ? ESCAPE '\\'"); args.push('%' + String(q.q).trim().replace(/[\\%_]/g, '\\$&') + '%'); }
  return { sql: where.length ? 'WHERE ' + where.join(' AND ') : '', args, from, to };
}

router.get('/bf/entries', (req, res) => {
  const f = entryFilter(req.query);
  const pageSize = Math.min(200, Math.max(5, parseInt(req.query.pageSize, 10) || 25));
  const sum = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(f.count),0) AS files FROM branch_files f JOIN branches b ON b.id = f.branch_id ${f.sql}`).get(...f.args);
  const pages = Math.max(1, Math.ceil(sum.n / pageSize));
  const page = Math.min(pages, Math.max(1, parseInt(req.query.page, 10) || 1));
  const order = req.query.sort === 'count' ? 'f.count DESC, f.date DESC' : req.query.sort === 'branch' ? 'b.name COLLATE NOCASE, f.date DESC' : 'f.date DESC, b.name COLLATE NOCASE';
  const rows = db.prepare(`SELECT f.id, f.date, f.branch_id AS branchId, b.name AS branch, f.count, f.updated_at AS updatedAt
    FROM branch_files f JOIN branches b ON b.id = f.branch_id ${f.sql} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...f.args, pageSize, (page - 1) * pageSize);
  res.json({ success: true, from: f.from, to: f.to, total: sum.n, files: sum.files, page, pages, pageSize, rows });
});

router.get('/bf/entries/export', asyncH(async (req, res) => {
  const f = entryFilter(req.query);
  const rows = db.prepare(`SELECT f.date, b.name AS branch, f.count FROM branch_files f JOIN branches b ON b.id = f.branch_id ${f.sql} ORDER BY f.date DESC, b.name COLLATE NOCASE`).all(...f.args);
  await X.send(res, X.entriesWorkbook(rows), `Branch_File_Entries_${D.todayLocal()}.xlsx`);
}));

router.get('/bf/export-all', asyncH(async (req, res) => {          // the whole files.xlsx, old layout
  const matrix = repo.bfMatrix({ order: 'desc' });
  await X.send(res, X.branchWorkbook(matrix, { original: true }), `Southeast_Bank_Files_${D.todayLocal()}.xlsx`);
}));

router.put('/bf/entries/:id', (req, res) => {
  const id = intIn(req.params.id, 1, 1e9, 'entry');
  const cur = db.prepare('SELECT f.id, f.date, f.branch_id, f.count, b.name FROM branch_files f JOIN branches b ON b.id = f.branch_id WHERE f.id = ?').get(id);
  if (!cur) throw new HttpError(404, 'That entry no longer exists. Refresh the list.');
  const body = req.body || {};
  const count = body.count === undefined ? cur.count : Number(body.count);
  const date = body.date === undefined ? cur.date : body.date;
  const branchId = body.branchId === undefined ? cur.branch_id : intIn(body.branchId, 1, 1e9, 'branch');
  if (!Number.isInteger(count) || count < 1 || count > 10000000) throw new HttpError(400, 'Files must be a whole number of 1 or more (use Delete to remove an entry).');
  if (!D.isValidYmd(date)) throw new HttpError(400, 'Invalid date.');
  if (date > D.todayLocal()) throw new HttpError(400, 'Cannot use a future date.');
  const br = db.prepare('SELECT id, name FROM branches WHERE id = ?').get(branchId);
  if (!br) throw new HttpError(404, 'Branch not found.');
  const clash = db.prepare('SELECT id FROM branch_files WHERE date = ? AND branch_id = ? AND id <> ?').get(date, branchId, id);
  if (clash) throw new HttpError(409, `${br.name} already has an entry on ${date}. Edit that entry instead, or delete one of them.`);
  db.prepare("UPDATE branch_files SET count = ?, date = ?, branch_id = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(count, date, branchId, id);
  audit(actor(req), 'branchfiles.edit', { id, from: { branch: cur.name, date: cur.date, count: cur.count }, to: { branch: br.name, date, count } });
  res.json({ success: true, message: `Entry updated: ${br.name}, ${date}, ${count.toLocaleString('en-US')} files.` });
});

router.delete('/bf/entries/:id', (req, res) => {
  const id = intIn(req.params.id, 1, 1e9, 'entry');
  const cur = db.prepare('SELECT f.id, f.date, f.count, b.name FROM branch_files f JOIN branches b ON b.id = f.branch_id WHERE f.id = ?').get(id);
  if (!cur) throw new HttpError(404, 'That entry was already deleted. Refresh the list.');
  db.prepare('DELETE FROM branch_files WHERE id = ?').run(id);
  audit(actor(req), 'branchfiles.delete', { branch: cur.name, date: cur.date, count: cur.count });
  res.json({ success: true, message: `Deleted ${cur.count.toLocaleString('en-US')} files for ${cur.name} on ${cur.date}.` });
});

module.exports = router;
