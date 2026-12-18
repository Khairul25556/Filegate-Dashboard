'use strict';
const express = require('express');
const repo = require('../repo');
const D = require('../lib/dates');
const X = require('../lib/excelExport');
const { HttpError, asyncH } = require('../middleware');
const { db } = require('../db');

const router = express.Router();

function intIn(v, min, max, label) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `Invalid ${label}.`);
  return n;
}
function ymParam(q) {
  if (q.ym) { const p = D.parseYM(q.ym); if (!p) throw new HttpError(400, 'Invalid month.'); return p; }
  if (q.year || q.month) return [intIn(q.year, 1990, 2100, 'year'), intIn(q.month, 1, 12, 'month')];
  return D.currentYM();
}
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

router.get('/health', (req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ status: 'ok', time: new Date().toISOString(), today: D.todayLocal() });
});

router.get('/fc/month', (req, res) => { const [y, m] = ymParam(req.query); res.json({ success: true, today: D.todayLocal(), ...repo.fcMonth(y, m) }); });
router.get('/fc/all', (req, res) => res.json({ success: true, today: D.todayLocal(), ...repo.fcAll() }));
router.get('/bf/summary', (req, res) => res.json({ success: true, today: D.todayLocal(), ...repo.bfSummary() }));
router.get('/bf/month', (req, res) => { const [y, m] = ymParam(req.query); res.json({ success: true, today: D.todayLocal(), ...repo.bfMonth(y, m) }); });

// ---- Excel exports (the old ones were broken: wrong element ids, wrong URL, ignored the selected month)
router.get('/export/filegate', asyncH(async (req, res) => {
  if (req.query.scope === 'all') {
    const data = repo.fcAll();
    return X.send(res, X.fileGateWorkbook(data, { totalLabel: 'TOTAL' }), `FileGate_All_Files_${D.todayLocal()}.xlsx`);
  }
  const [y, m] = ymParam(req.query);
  const data = repo.fcMonth(y, m);
  await X.send(res, X.fileGateWorkbook(data, { totalLabel: 'MONTHLY TOTAL' }), `FileGate_${MONTH_NAMES[m - 1]}_${y}.xlsx`);
}));

router.get('/export/branches', asyncH(async (req, res) => {
  const scope = req.query.scope || 'month';
  if (scope === 'month') {
    const [y, m] = ymParam(req.query);
    const [a, b] = D.monthRange(y, m);
    const matrix = repo.bfMatrix({ from: a, to: D.addDays(b, -1), onlyWithData: true, order: 'desc' });
    return X.send(res, X.branchWorkbook(matrix, { totals: true, totalLabel: 'MONTHLY TOTAL' }), `Branch_Files_${MONTH_NAMES[m - 1]}_${y}.xlsx`);
  }
  const from = req.query.from, to = req.query.to;
  if (from && !D.isValidYmd(from)) throw new HttpError(400, 'Invalid start date.');
  if (to && !D.isValidYmd(to)) throw new HttpError(400, 'Invalid end date.');
  const branchId = req.query.branchId ? intIn(req.query.branchId, 1, 1e9, 'branch') : undefined;
  const matrix = repo.bfMatrix({ from, to, branchId, onlyWithData: true, order: 'desc' });
  await X.send(res, X.branchWorkbook(matrix, { totals: true, totalLabel: 'TOTAL' }), `Branch_Files_${from || 'start'}_to_${to || D.todayLocal()}.xlsx`);
}));

module.exports = router;
module.exports.helpers = { intIn, ymParam };
