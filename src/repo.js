'use strict';
const { db } = require('./db');
const D = require('./lib/dates');
const { rankItems } = require('./lib/ranking');

const Q = {
  centers: db.prepare('SELECT id, name, sort_order, active FROM centers ORDER BY sort_order, id'),
  fcRange: db.prepare('SELECT date, center_id, count FROM center_files WHERE date >= ? AND date < ? ORDER BY date'),
  fcTotalsRange: db.prepare('SELECT center_id, SUM(count) AS t FROM center_files WHERE date >= ? AND date < ? GROUP BY center_id'),
  fcAllRows: db.prepare('SELECT date, center_id, count FROM center_files ORDER BY date'),
  fcAllTotals: db.prepare('SELECT center_id, SUM(count) AS t FROM center_files GROUP BY center_id'),
  fcBounds: db.prepare('SELECT MIN(date) AS first, MAX(date) AS last, COUNT(DISTINCT date) AS days FROM center_files'),
  bfSummary: db.prepare(`
    SELECT b.id, b.name, b.active,
           COALESCE(SUM(f.count), 0) AS total,
           MAX(CASE WHEN f.count > 0 THEN f.date END) AS last_date
    FROM branches b LEFT JOIN branch_files f ON f.branch_id = b.id
    GROUP BY b.id ORDER BY total DESC, b.name COLLATE NOCASE`),
  bfRange: db.prepare('SELECT date, branch_id, count FROM branch_files WHERE date >= ? AND date < ? ORDER BY date'),
  branches: db.prepare('SELECT id, name, active FROM branches ORDER BY name COLLATE NOCASE'),
};

// ---------------------------------------------------------------- FileGate (centers)
function activeOrUsed(list, totals) { return list.filter((c) => c.active || (totals.get(c.id) || 0) > 0); }

function fcPeriod(rows, centers, totalsMap, prevMap) {
  const shown = activeOrUsed(centers, totalsMap);
  const idx = new Map(shown.map((c, i) => [c.id, i]));
  const byDate = new Map();
  for (const r of rows) {
    const i = idx.get(r.center_id);
    if (i === undefined) continue;
    let row = byDate.get(r.date);
    if (!row) { row = { date: r.date, v: new Array(shown.length).fill(0), total: 0 }; byDate.set(r.date, row); }
    row.v[i] += r.count; row.total += r.count;
  }
  const outRows = [...byDate.values()];
  const totals = shown.map((c) => totalsMap.get(c.id) || 0);
  const grand = totals.reduce((a, b) => a + b, 0);
  const days = outRows.length;
  const ranking = rankItems(shown.map((c, i) => ({
    id: c.id, name: c.name, order: i, total: totals[i], days, prevTotal: prevMap ? (prevMap.get(c.id) || 0) : null,
  })));
  return { centers: shown.map((c) => ({ id: c.id, name: c.name })), rows: outRows, totals, grandTotal: grand, days, ranking };
}

function fcMonth(year, month) {
  const [a, b] = D.monthRange(year, month);
  const [py, pm] = D.prevMonth(year, month);
  let [pa, pb] = D.monthRange(py, pm);
  // In-progress month: compare against the same days of last month (like for like), not the whole month.
  const today = D.todayLocal();
  let partial = false;
  if (today >= a && today < b) {
    partial = true;
    const cap = `${py}-${String(pm).padStart(2, '0')}-${String(Number(today.slice(8)) + 1).padStart(2, '0')}`;
    if (cap < pb) pb = cap;
  }
  const centers = Q.centers.all();
  const totalsMap = new Map(Q.fcTotalsRange.all(a, b).map((r) => [r.center_id, r.t]));
  const prevMap = new Map(Q.fcTotalsRange.all(pa, pb).map((r) => [r.center_id, r.t]));
  const out = fcPeriod(Q.fcRange.all(a, b), centers, totalsMap, prevMap);
  const prevGrand = [...prevMap.values()].reduce((x, y) => x + y, 0);
  return Object.assign({ year, month, prevPartial: partial, prevGrandTotal: prevGrand, avgPerDay: out.days ? Math.round((out.grandTotal / out.days) * 10) / 10 : 0 }, out);
}

function fcAll() {
  const centers = Q.centers.all();
  const totalsMap = new Map(Q.fcAllTotals.all().map((r) => [r.center_id, r.t]));
  const out = fcPeriod(Q.fcAllRows.all(), centers, totalsMap, null);
  const bounds = Q.fcBounds.get();
  return Object.assign({ firstDate: bounds.first, lastDate: bounds.last }, out);
}

// ---------------------------------------------------------------- Branches
function bfSummary() {
  const rows = Q.bfSummary.all();
  const grand = rows.reduce((s, r) => s + r.total, 0);
  return {
    totalBranches: rows.length,
    activeBranches: rows.filter((r) => r.total > 0).length,
    grandTotal: grand,
    branches: rows.map((r) => ({ id: r.id, name: r.name, active: !!r.active, total: r.total, lastDate: r.last_date })),
  };
}

function bfMonth(year, month) {
  const [a, b] = D.monthRange(year, month);
  const rows = Q.bfRange.all(a, b);
  const names = new Map(Q.branches.all().map((r) => [r.id, r.name]));
  const tot = new Map(), days = new Map(), dates = new Set();
  for (const r of rows) {
    dates.add(r.date);
    tot.set(r.branch_id, (tot.get(r.branch_id) || 0) + r.count);
    if (r.count > 0) days.set(r.branch_id, (days.get(r.branch_id) || 0) + 1);
  }
  const active = [...tot.entries()].filter(([, t]) => t > 0)
    .sort((x, y) => (y[1] - x[1]) || String(names.get(x[0])).localeCompare(String(names.get(y[0]))));
  const idx = new Map(active.map(([id], i) => [id, i]));
  const byDate = new Map();
  for (const d of [...dates].sort()) byDate.set(d, { date: d, v: new Array(active.length).fill(0), total: 0 });
  for (const r of rows) {
    const i = idx.get(r.branch_id);
    if (i === undefined) continue;
    const row = byDate.get(r.date); row.v[i] += r.count; row.total += r.count;
  }
  const branches = active.map(([id, t], i) => {
    const d = days.get(id) || 0;
    return { id, name: names.get(id), total: t, days: d, avg: d ? Math.round((t / d) * 10) / 10 : 0, rank: i + 1 };
  });
  return {
    year, month, branches, rows: [...byDate.values()].reverse(),   // newest date first (as before)
    grandTotal: branches.reduce((s, x) => s + x.total, 0), days: dates.size, totalBranches: names.size,
  };
}

// Matrix (dates x branches) used for Excel exports. opts: {from,to,branchId,order:'asc'|'desc',onlyWithData}
function bfMatrix(opts) {
  opts = opts || {};
  const where = [], args = [];
  if (opts.from) { where.push('f.date >= ?'); args.push(opts.from); }
  if (opts.to) { where.push('f.date <= ?'); args.push(opts.to); }
  if (opts.branchId) { where.push('f.branch_id = ?'); args.push(opts.branchId); }
  const rows = db.prepare(`SELECT f.date, f.branch_id, f.count FROM branch_files f ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY f.date`).all(...args);
  let branches = Q.branches.all();
  if (opts.branchId) branches = branches.filter((b) => b.id === opts.branchId);
  const used = new Set(rows.filter((r) => r.count > 0).map((r) => r.branch_id));
  if (opts.onlyWithData) branches = branches.filter((b) => used.has(b.id));
  const idx = new Map(branches.map((b, i) => [b.id, i]));
  const byDate = new Map();
  for (const r of rows) {
    const i = idx.get(r.branch_id); if (i === undefined) continue;
    let row = byDate.get(r.date);
    if (!row) { row = { date: r.date, v: new Array(branches.length).fill(0) }; byDate.set(r.date, row); }
    row.v[i] += r.count;
  }
  let list = [...byDate.values()];
  if (opts.order === 'desc') list.reverse();
  return { branches, rows: list };
}

// ---------------------------------------------------------------- overview numbers (admin / sadmin)
function counts() {
  const one = (sql) => db.prepare(sql).get();
  const fc = one('SELECT COUNT(*) AS n, COALESCE(SUM(count),0) AS files, COUNT(DISTINCT date) AS days, MIN(date) AS first, MAX(date) AS last FROM center_files');
  const bf = one('SELECT COUNT(*) AS n, COALESCE(SUM(count),0) AS files, COUNT(DISTINCT date) AS days, MIN(date) AS first, MAX(date) AS last FROM branch_files');
  return {
    centers: one('SELECT COUNT(*) AS n FROM centers').n,
    branches: one('SELECT COUNT(*) AS n FROM branches').n,
    centerFiles: fc, branchFiles: bf,
  };
}

module.exports = { Q, fcMonth, fcAll, bfSummary, bfMonth, bfMatrix, counts };
