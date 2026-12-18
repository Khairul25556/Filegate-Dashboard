'use strict';
// End-to-end tests: starts the real server on a throw-away data folder and exercises every route.
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const assert = require('assert');
const ExcelJS = require('exceljs');
const fixtures = require('./fixtures');

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'sebplc-test-'));
let proc, pass = 0, failN = 0;

class Client {
  constructor() { this.cookie = ''; }
  async req(method, url, opts) {
    opts = opts || {};
    const headers = Object.assign({ 'X-Requested-With': 'fetch' }, opts.headers || {});
    if (this.cookie) headers.cookie = this.cookie;
    let body;
    if (opts.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.json); }
    if (opts.form) body = opts.form;
    const res = await fetch(BASE + url, { method, headers, body, redirect: 'manual' });
    const sc = res.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    let data = null;
    if (ct.includes('json')) data = await res.json(); else if (opts.raw) data = Buffer.from(await res.arrayBuffer()); else data = await res.text();
    return { status: res.status, data, headers: res.headers };
  }
  get(u, o) { return this.req('GET', u, o); }
  post(u, json, o) { return this.req('POST', u, Object.assign({ json }, o)); }
  put(u, json) { return this.req('PUT', u, { json }); }
  del(u) { return this.req('DELETE', u); }
}

async function t(name, fn) {
  try { await fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { failN++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e).toString().split('\n').slice(0, 4).join('\n       ')); }
}

async function waitUp() { for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/health'); if (r.ok) return; } catch (_) {} await new Promise((r) => setTimeout(r, 150)); } throw new Error('server did not start'); }

async function upload(c, kind, buf, name) {
  const fd = new FormData(); fd.append('kind', kind); fd.append('file', new Blob([buf]), name);
  return c.req('POST', '/api/sadmin/import/preview', { form: fd });
}
async function readXlsx(buf) { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf); return wb; }

(async () => {
  const F = await fixtures.build();
  proc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: Object.assign({}, process.env, { PORT, HOST: '127.0.0.1', DATA_DIR: DATA, SESSION_SECRET: 'test-secret' }), stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; proc.stdout.on('data', (d) => (log += d)); proc.stderr.on('data', (d) => (log += d));
  await waitUp();
  const anon = new Client(), admin = new Client(), sad = new Client();
  const today = new Date(); const pad = (n) => String(n).padStart(2, '0');
  const TODAY = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;

  console.log('\nPages & routing');
  for (const u of ['/', '/file-count', '/file-count/monthly', '/branch-file-counts', '/branch-file-counts/monthly', '/admin/login', '/sadmin/login']) {
    await t(`GET ${u} -> 200 html with footer, no external URLs`, async () => {
      const r = await anon.get(u);
      assert.strictEqual(r.status, 200);
      assert(r.data.includes('Md. Khairul Islam') && r.data.includes('https://ki.testlife.lol/') && r.data.includes('https://github.com/Khairul25556') && r.data.includes('https://www.linkedin.com/in/md-khairul-dev'), 'footer missing');
      assert(!/(src|href)=["']https?:\/\/(?!ki\.testlife\.lol|github\.com\/Khairul25556|www\.linkedin\.com\/in\/md-khairul-dev)/.test(r.data), 'external resource referenced');
      assert(!/Daily Report/i.test(r.data), 'Daily Report still present');
      assert(!/172\.17\.252\.17/.test(r.data), 'Daily Report link still present');
    });
  }
  await t('admin pages redirect to login when logged out', async () => {
    for (const [u, to] of [['/admin', '/admin/login'], ['/sadmin', '/sadmin/login']]) { const r = await anon.get(u); assert.strictEqual(r.status, 302); assert(r.headers.get('location').endsWith(to)); }
  });
  await t('legacy bookmarks redirect to the single admin / pages', async () => {
    const m = { '/file-count/admin': '/admin', '/branch-file-counts/admin': '/admin', '/file-count/admin-login': '/admin/login', '/branch-file-counts/admin-login': '/admin/login', '/admin-login': '/admin/login', '/all-files': '/file-count/monthly', '/branch-files': '/branch-file-counts' };
    for (const [u, to] of Object.entries(m)) { const r = await anon.get(u); assert.strictEqual(r.status, 302, u); assert(r.headers.get('location').endsWith(to), u + ' -> ' + r.headers.get('location')); }
  });
  await t('unknown page 404, unknown API 404 json', async () => {
    assert.strictEqual((await anon.get('/nope')).status, 404);
    const r = await anon.get('/api/nope'); assert.strictEqual(r.status, 404); assert.strictEqual(r.data.success, false);
  });
  await t('static assets are served locally (chart.js, icons, css, js, logo fallback)', async () => {
    for (const u of ['/vendor/chart.umd.min.js', '/vendor/icons.svg', '/css/theme.css', '/js/common.js', '/images/logo-fallback.svg']) assert.strictEqual((await anon.get(u)).status, 200, u);
  });
  await t('security: CSP header present and data/ folder not exposed', async () => {
    const r = await anon.get('/'); assert(/default-src 'self'/.test(r.headers.get('content-security-policy')));
    assert.strictEqual((await anon.get('/data/sebplc.db')).status, 404);
    assert.strictEqual((await anon.get('/src/db.js')).status, 404);
    assert.strictEqual((await anon.get('/.env')).status, 404);
  });

  console.log('\nAuthentication');
  await t('admin API needs a session (401)', async () => { assert.strictEqual((await anon.get('/api/admin/overview')).status, 401); assert.strictEqual((await anon.get('/api/sadmin/status')).status, 401); });
  await t('CSRF guard: POST without X-Requested-With is rejected', async () => {
    const res = await fetch(BASE + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.strictEqual(res.status, 400);
  });
  await t('admin: wrong password rejected, right password accepted', async () => {
    assert.strictEqual((await admin.post('/api/admin/login', { username: 'SEBPLC', password: 'nope' })).status, 401);
    const r = await admin.post('/api/admin/login', { username: 'SEBPLC', password: 'SEBPLC@123' }); assert.strictEqual(r.status, 200); assert(r.data.success);
    assert.strictEqual((await admin.get('/api/admin/me')).data.authenticated, true);
    assert.strictEqual((await admin.get('/admin')).status, 200);
  });
  await t('sadmin: admin / Sebplc@123 works; main-admin login does NOT open /sadmin', async () => {
    assert.strictEqual((await admin.get('/api/sadmin/status')).status, 401);
    assert.strictEqual((await sad.post('/api/sadmin/login', { username: 'admin', password: 'wrong' })).status, 401);
    const r = await sad.post('/api/sadmin/login', { username: 'admin', password: 'Sebplc@123' }); assert.strictEqual(r.status, 200);
    assert.strictEqual((await sad.get('/sadmin')).status, 200);
    assert.strictEqual((await sad.get('/api/admin/overview')).status, 401, 'sadmin must not imply admin');
  });
  await t('logout ends the session', async () => {
    const c = new Client(); await c.post('/api/admin/login', { username: 'SEBPLC', password: 'SEBPLC@123' });
    await c.post('/api/admin/logout', {}); assert.strictEqual((await c.get('/api/admin/me')).data.authenticated, false);
  });
  await t('login throttle after repeated failures', async () => {
    const c = new Client(); let last;
    for (let i = 0; i < 10; i++) last = await c.post('/api/sadmin/login', { username: 'admin', password: 'bad' + i });
    assert.strictEqual(last.status, 429);
  });

  console.log('\nMigration (/sadmin)');
  let tokFG, tokBR;
  await t('empty database: public APIs return empty, not errors', async () => {
    const a = await anon.get('/api/fc/month'); assert.strictEqual(a.status, 200); assert.deepStrictEqual(a.data.ranking, []);
    assert.strictEqual((await anon.get('/api/bf/summary')).data.totalBranches, 0);
  });
  await t('rejects non-xlsx and wrong-kind uploads', async () => {
    const fd = new FormData(); fd.append('kind', 'filegate'); fd.append('file', new Blob(['hello']), 'x.txt');
    assert.strictEqual((await sad.req('POST', '/api/sadmin/import/preview', { form: fd })).status, 400);
    const bad = await upload(sad, 'filegate', Buffer.from('not a zip'), 'broken.xlsx'); assert.strictEqual(bad.status, 400);
  });
  await t('preview file_counts.xlsx: columns, dates, totals, mismatch + footer-row warnings', async () => {
    const r = await upload(sad, 'filegate', F.file1, 'file_counts.xlsx'); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    const s = r.data.summary; tokFG = r.data.token;
    assert.deepStrictEqual(s.columns.map((c) => c.name), F.CENTERS);
    assert.strictEqual(s.dateCount, F.exp.centerDates);
    assert.strictEqual(s.totalFiles, F.exp.centerTotal);
    assert.strictEqual(s.stats.rowsSkipped, 1, 'TOTAL footer row should be skipped');
    assert.strictEqual(s.stats.totalColumnMismatches, F.exp.mismatches);
    assert.strictEqual(s.blockers.length, 0);
    const before = await anon.get('/api/fc/all'); assert.strictEqual(before.data.grandTotal, 0, 'preview must not write');
  });
  await t('wrong file in wrong box is flagged as a blocker', async () => {
    const r = await upload(sad, 'filegate', F.file2, 'files.xlsx'); assert(r.data.summary.blockers.length > 0);
  });
  await t('commit file_counts.xlsx: every record lands, totals identical to Excel', async () => {
    const r = await sad.post('/api/sadmin/import/commit', { token: tokFG, mode: 'skip' }); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    assert.strictEqual(r.data.result.inserted, F.exp.centerDates * F.CENTERS.length);
    const all = (await anon.get('/api/fc/all')).data;
    assert.strictEqual(all.grandTotal, F.exp.centerTotal);
    assert.strictEqual(all.days, F.exp.centerDates);
    all.centers.forEach((c, i) => assert.strictEqual(all.totals[i], F.exp.centers[c.name], c.name));
    assert.deepStrictEqual(all.centers.map((c) => c.name), F.CENTERS, 'column order preserved');
  });
  await t('re-importing the same file creates NO duplicates', async () => {
    const p = await upload(sad, 'filegate', F.file1, 'file_counts.xlsx');
    const r = await sad.post('/api/sadmin/import/commit', { token: p.data.token, mode: 'skip' });
    assert.strictEqual(r.data.result.inserted, 0); assert.strictEqual(r.data.result.unchanged, F.exp.centerDates * F.CENTERS.length);
    assert.strictEqual((await anon.get('/api/fc/all')).data.grandTotal, F.exp.centerTotal);
    assert(r.data.result.backup, 'a safety backup must be taken when data exists');
  });
  await t('branches: preview + commit, totals/dates identical (duplicate row added together)', async () => {
    const p = await upload(sad, 'branches', F.file2, 'files.xlsx'); assert.strictEqual(p.status, 200); tokBR = p.data.token;
    assert.strictEqual(p.data.summary.blockers.length, 0);
    assert.strictEqual(p.data.summary.totalFiles, F.exp.branchTotal);
    const r = await sad.post('/api/sadmin/import/commit', { token: tokBR, mode: 'skip' }); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    const s = (await anon.get('/api/bf/summary')).data;
    assert.strictEqual(s.grandTotal, F.exp.branchTotal);
    assert.strictEqual(s.totalBranches, F.BR.length);
    s.branches.forEach((b) => assert.strictEqual(b.total, F.exp.branches[b.name], b.name));
  });
  await t('conflict handling: skip keeps DB value, overwrite replaces', async () => {
    const fg = (await anon.get('/api/admin/centers')).status; // (public? no - 401 expected)
    assert.strictEqual(fg, 401);
    const ok = await admin.get('/api/admin/fc/rows?from=2026-12-01&to=' + TODAY); const row = ok.data.rows[0]; const cid = ok.data.centers[0].id;
    await admin.put('/api/admin/fc/rows', { rows: [{ date: row.date, values: { [cid]: 9999 } }] });
    const p1 = await upload(sad, 'filegate', F.file1, 'file_counts.xlsx');
    const r1 = await sad.post('/api/sadmin/import/commit', { token: p1.data.token, mode: 'skip' });
    assert.strictEqual(r1.data.result.keptDifferent, 1); assert.strictEqual(r1.data.result.conflicts[0].database, 9999);
    const p2 = await upload(sad, 'filegate', F.file1, 'file_counts.xlsx');
    const r2 = await sad.post('/api/sadmin/import/commit', { token: p2.data.token, mode: 'overwrite' });
    assert.strictEqual(r2.data.result.updated, 1);
    assert.strictEqual((await anon.get('/api/fc/all')).data.grandTotal, F.exp.centerTotal, 'back to the Excel numbers');
  });
  await t('expired / unknown upload token -> 410', async () => { assert.strictEqual((await sad.post('/api/sadmin/import/commit', { token: 'x', mode: 'skip' })).status, 410); });

  console.log('\nPublic data APIs');
  await t('FileGate month: ranking is complete, ordered 1..n, ties share a rank, deltas computed', async () => {
    const d = (await anon.get('/api/fc/month?year=2026&month=11')).data;
    assert.strictEqual(d.ranking.length, F.CENTERS.length, 'every center listed');
    for (let i = 1; i < d.ranking.length; i++) assert(d.ranking[i - 1].total >= d.ranking[i].total, 'sorted high->low');
    assert.strictEqual(d.ranking[0].rank, 1);
    d.ranking.forEach((r, i) => { const firstSame = d.ranking.findIndex((x) => x.total === r.total); assert.strictEqual(r.rank, firstSame + 1); });
    assert.strictEqual(d.ranking.reduce((s, r) => s + r.total, 0), d.grandTotal);
    assert(d.ranking.some((r) => r.delta !== null), 'month-over-month delta present');
    const sumRows = d.rows.reduce((s, r) => s + r.total, 0); assert.strictEqual(sumRows, d.grandTotal);
  });
  await t('ranking helper: ties & zero-count centers handled', async () => {
    const { rankItems } = require('../src/lib/ranking');
    const r = rankItems([{ id: 1, name: 'A', order: 0, total: 5, days: 1, prevTotal: 0 }, { id: 2, name: 'B', order: 1, total: 9, days: 1, prevTotal: 3 }, { id: 3, name: 'C', order: 2, total: 5, days: 1, prevTotal: 5 }, { id: 4, name: 'D', order: 3, total: 0, days: 1, prevTotal: 1 }]);
    assert.deepStrictEqual(r.map((x) => [x.name, x.rank]), [['B', 1], ['A', 2], ['C', 2], ['D', 4]]);
    assert.strictEqual(r[0].delta, 200); assert.strictEqual(r[3].total, 0); assert(r[1].tied && r[2].tied && !r[0].tied);
  });
  await t('FileGate: invalid month params -> 400, future month -> empty but valid', async () => {
    assert.strictEqual((await anon.get('/api/fc/month?year=abc&month=1')).status, 400);
    assert.strictEqual((await anon.get('/api/fc/month?year=2026&month=13')).status, 400);
    assert.strictEqual((await anon.get('/api/fc/month?year=2031&month=1')).data.grandTotal, 0);
  });
  await t('Branch month API: totals add up, columns only for active branches', async () => {
    const d = (await anon.get('/api/bf/month?ym=2026-12')).data;
    assert.strictEqual(d.grandTotal, d.rows.reduce((s, r) => s + r.total, 0));
    assert.strictEqual(d.grandTotal, d.branches.reduce((s, b) => s + b.total, 0));
    for (let i = 1; i < d.branches.length; i++) assert(d.branches[i - 1].total >= d.branches[i].total);
    d.rows.forEach((r) => assert.strictEqual(r.v.length, d.branches.length));
  });
  await t('HTML in branch names is returned as data (client escapes it)', async () => {
    const s = (await anon.get('/api/bf/summary')).data; assert(s.branches.some((b) => b.name.includes('<')));
  });

  console.log('\nExcel exports');
  await t('FileGate monthly export: valid xlsx, rows + totals match the screen data', async () => {
    const r = await anon.get('/api/export/filegate?scope=month&year=2026&month=11', { raw: true });
    assert.strictEqual(r.status, 200); assert(/spreadsheetml/.test(r.headers.get('content-type'))); assert(/Novem/.test(r.headers.get('content-disposition')));
    const ws = (await readXlsx(r.data)).worksheets[0]; const d = (await anon.get('/api/fc/month?year=2026&month=11')).data;
    assert.strictEqual(ws.rowCount, d.rows.length + 2);
    const last = ws.getRow(ws.rowCount); assert.strictEqual(last.getCell(1).value, 'MONTHLY TOTAL');
    assert.strictEqual(last.getCell(d.centers.length + 2).value.result, d.grandTotal);
  });
  await t('FileGate all-time export total matches', async () => {
    const r = await anon.get('/api/export/filegate?scope=all', { raw: true }); const ws = (await readXlsx(r.data)).worksheets[0];
    assert.strictEqual(ws.getRow(ws.rowCount).getCell(F.CENTERS.length + 2).value.result, F.exp.centerTotal);
  });
  await t('Branch monthly + range export are valid xlsx', async () => {
    const m = await anon.get('/api/export/branches?scope=month&year=2026&month=12', { raw: true }); assert.strictEqual(m.status, 200); await readXlsx(m.data);
    const a = await anon.get('/api/export/branches?scope=all', { raw: true }); const ws = (await readXlsx(a.data)).worksheets[0];
    const tot = ws.getRow(ws.rowCount); const lastCol = ws.getRow(1).cellCount; assert.strictEqual(tot.getCell(lastCol).value.result, F.exp.branchTotal);
  });
  await t('export with bad params -> clean 400 json, not a broken file', async () => {
    const r = await anon.get('/api/export/branches?scope=range&from=garbage'); assert.strictEqual(r.status, 400); assert(r.data.error);
  });
  await t('round trip: original-format exports re-import to identical totals in a fresh database', async () => {
    const e1 = await sad.get('/api/sadmin/export/original/filegate', { raw: true }); const e2 = await sad.get('/api/sadmin/export/original/branches', { raw: true });
    assert.strictEqual(e1.status, 200); assert.strictEqual(e2.status, 200);
    const { parseWorkbook } = require('../src/lib/excelImport');
    const p1 = await parseWorkbook(e1.data, 'filegate'), p2 = await parseWorkbook(e2.data, 'branches');
    assert.strictEqual(p1.totalFiles, F.exp.centerTotal); assert.strictEqual(p1.stats.rowsSkipped, 0); assert.strictEqual(p1.stats.totalColumnMismatches, 0);
    assert.strictEqual(p2.totalFiles, F.exp.branchTotal); assert.strictEqual(p1.dates.size, F.exp.centerDates);
  });

  console.log('\nAdmin: branch files (Add Files, edit, delete)');
  let bId, entryId;
  await t('add branch, reject duplicates / blanks', async () => {
    const r = await admin.post('/api/admin/branches', { name: '  Test   Branch  ' }); assert.strictEqual(r.status, 200); bId = r.data.id;
    assert.strictEqual((await admin.post('/api/admin/branches', { name: 'test branch' })).status, 409, 'case-insensitive duplicate');
    assert.strictEqual((await admin.post('/api/admin/branches', { name: '   ' })).status, 400);
  });
  await t('Add Files is accumulative per branch + date', async () => {
    const a = await admin.post('/api/admin/bf/add', { branchId: bId, count: 10, date: TODAY }); assert.strictEqual(a.data.newValue, 10); entryId = a.data.id;
    const b = await admin.post('/api/admin/bf/add', { branchId: bId, count: 5, date: TODAY }); assert.strictEqual(b.data.previousValue, 10); assert.strictEqual(b.data.newValue, 15); assert.strictEqual(b.data.id, entryId);
  });
  await t('Add Files validation: future date, zero, negative, decimals, unknown branch', async () => {
    const tm = new Date(Date.now() + 2 * 864e5); const fut = `${tm.getFullYear()}-${pad(tm.getMonth() + 1)}-${pad(tm.getDate())}`;
    for (const body of [{ branchId: bId, count: 3, date: fut }, { branchId: bId, count: 0, date: TODAY }, { branchId: bId, count: -4, date: TODAY }, { branchId: bId, count: 2.5, date: TODAY }, { branchId: 999999, count: 2, date: TODAY }, { branchId: bId, count: 2, date: '2026-02-30' }])
      assert([400, 404].includes((await admin.post('/api/admin/bf/add', body)).status), JSON.stringify(body));
  });
  await t('entries list shows the new entry with filters, paging and totals', async () => {
    const r = await admin.get(`/api/admin/bf/entries?branchId=${bId}&from=&to=`); assert.strictEqual(r.data.total, 1); assert.strictEqual(r.data.rows[0].count, 15);
    const all = await admin.get('/api/admin/bf/entries?from=&to=&pageSize=20&page=2'); assert(all.data.rows.length <= 20); assert(all.data.pages > 1);
    const q = await admin.get('/api/admin/bf/entries?from=&to=&q=Test'); assert.strictEqual(q.data.total, 1);
  });
  await t('EDIT entry: count, and conflict detection when moving onto an existing day', async () => {
    const e = await admin.put(`/api/admin/bf/entries/${entryId}`, { count: 22 }); assert.strictEqual(e.status, 200);
    assert.strictEqual((await anon.get('/api/bf/month?ym=' + TODAY.slice(0, 7))).data.branches.find((b) => b.id === bId).total, 22);
    const y = new Date(Date.now() - 864e5); const yd = `${y.getFullYear()}-${pad(y.getMonth() + 1)}-${pad(y.getDate())}`;
    const o = await admin.post('/api/admin/bf/add', { branchId: bId, count: 4, date: yd });
    assert.strictEqual((await admin.put(`/api/admin/bf/entries/${o.data.id}`, { date: TODAY })).status, 409);
    assert.strictEqual((await admin.put(`/api/admin/bf/entries/${entryId}`, { count: 0 })).status, 400);
    assert.strictEqual((await admin.put('/api/admin/bf/entries/999999', { count: 3 })).status, 404);
  });
  await t('DELETE entry removes it from totals; deleting twice is a clean 404', async () => {
    const before = (await anon.get('/api/bf/summary')).data.grandTotal;
    assert.strictEqual((await admin.del(`/api/admin/bf/entries/${entryId}`)).status, 200);
    assert.strictEqual((await anon.get('/api/bf/summary')).data.grandTotal, before - 22);
    assert.strictEqual((await admin.del(`/api/admin/bf/entries/${entryId}`)).status, 404);
  });
  await t('rename keeps data; delete blocked while data exists; inactive blocks Add Files', async () => {
    const e = await admin.get(`/api/admin/bf/entries?branchId=${bId}&from=&to=`); assert.strictEqual(e.data.total, 1);
    assert.strictEqual((await admin.put(`/api/admin/branches/${bId}`, { name: 'Renamed Branch' })).status, 200);
    assert.strictEqual((await admin.get(`/api/admin/bf/entries?branchId=${bId}&from=&to=`)).data.rows[0].branch, 'Renamed Branch');
    assert.strictEqual((await admin.del(`/api/admin/branches/${bId}`)).status, 409);
    await admin.put(`/api/admin/branches/${bId}`, { active: false });
    assert.strictEqual((await admin.post('/api/admin/bf/add', { branchId: bId, count: 1, date: TODAY })).status, 400);
    await admin.del(`/api/admin/bf/entries/${e.data.rows[0].id}`);
    assert.strictEqual((await admin.del(`/api/admin/branches/${bId}`)).status, 200, 'empty branch can be deleted');
  });
  await t('entries Excel export works', async () => {
    const r = await admin.get('/api/admin/bf/entries/export?from=&to=', { raw: true }); assert.strictEqual(r.status, 200); const ws = (await readXlsx(r.data)).worksheets[0]; assert(ws.rowCount > 10);
    const f = await admin.get('/api/admin/bf/export-all', { raw: true }); assert.strictEqual(f.status, 200); await readXlsx(f.data);
  });

  console.log('\nAdmin: centers & FileGate grid');
  let cId;
  await t('add / rename / reorder / deactivate / delete centers', async () => {
    const a = await admin.post('/api/admin/centers', { name: 'Barishal Center' }); assert.strictEqual(a.status, 200); cId = a.data.id;
    assert.strictEqual((await admin.post('/api/admin/centers', { name: 'BARISHAL center' })).status, 409);
    let list = (await admin.get('/api/admin/centers')).data.items; assert.strictEqual(list[list.length - 1].name, 'Barishal Center');
    await admin.post(`/api/admin/centers/${cId}/move`, { dir: 'up' }); list = (await admin.get('/api/admin/centers')).data.items; assert.strictEqual(list[list.length - 2].name, 'Barishal Center');
    assert.strictEqual((await admin.put(`/api/admin/centers/${cId}`, { name: 'Barisal Center' })).status, 200);
    assert.strictEqual((await admin.del(`/api/admin/centers/${list[0].id}`)).status, 409, 'center with data cannot be deleted');
  });
  await t('new center shows up (all centers visible, ranked, 0 files) on the monthly view', async () => {
    const d = (await anon.get('/api/fc/month?year=2026&month=11')).data; const r = d.ranking.find((x) => x.name === 'Barisal Center');
    assert(r, 'new center listed'); assert.strictEqual(r.total, 0); assert.strictEqual(d.ranking[d.ranking.length - 1].total, 0, 'zero-file centers sort last');
  });
  await t('FileGate grid: add row, edit numbers, save, delete day, validation', async () => {
    const g = (await admin.get('/api/admin/fc/rows?from=2026-12-01&to=' + TODAY)).data;
    assert(g.centers.some((c) => c.id === cId));
    const ids = g.centers.map((c) => c.id); const vals = {}; ids.forEach((i, k) => { vals[i] = k + 1; });
    const day = '2026-12-02'; const beforeTotal = (await anon.get('/api/fc/month?year=2026&month=12')).data.grandTotal;
    const s = await admin.put('/api/admin/fc/rows', { rows: [{ date: day, values: vals }] }); assert.strictEqual(s.status, 200, JSON.stringify(s.data));
    const after = (await anon.get('/api/fc/month?year=2026&month=12')).data;
    const dayRow = after.rows.find((r) => r.date === day); assert.strictEqual(dayRow.total, ids.length * (ids.length + 1) / 2);
    assert.strictEqual((await admin.put('/api/admin/fc/rows', { rows: [{ date: day, values: { [ids[0]]: -5 } }] })).status, 400);
    assert.strictEqual((await admin.put('/api/admin/fc/rows', { rows: [{ date: day, values: { [ids[0]]: 1.5 } }] })).status, 400);
    assert.strictEqual((await admin.put('/api/admin/fc/rows', { rows: [{ date: '2099-01-01', values: {} }] })).status, 400);
    assert.strictEqual((await admin.put('/api/admin/fc/rows', { rows: [], deleteDates: [day] })).status, 200);
    assert(!(await anon.get('/api/fc/month?year=2026&month=12')).data.rows.some((r) => r.date === day));
    assert.strictEqual(typeof beforeTotal, 'number');
  });
  await t('overview + audit log record the changes', async () => {
    const o = (await admin.get('/api/admin/overview')).data; assert(o.counts.branches >= F.BR.length); assert(o.activity.length > 3);
  });

  console.log('\nBackups & resilience');
  await t('sadmin backup create + download is a real SQLite file', async () => {
    const b = await sad.post('/api/sadmin/backups', {}); assert.strictEqual(b.status, 200);
    const d = await sad.get('/api/sadmin/backups/' + encodeURIComponent(b.data.name), { raw: true });
    assert.strictEqual(d.data.slice(0, 15).toString(), 'SQLite format 3');
    assert.strictEqual((await sad.get('/api/sadmin/backups/..%2F..%2Fserver.js')).status, 400, 'path traversal blocked');
  });
  await t('sessions persist across a server restart', async () => {
    const c = new Client(); await c.post('/api/admin/login', { username: 'SEBPLC', password: 'SEBPLC@123' });
    proc.kill('SIGTERM'); await new Promise((r) => proc.once('exit', r));
    proc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: Object.assign({}, process.env, { PORT, HOST: '127.0.0.1', DATA_DIR: DATA, SESSION_SECRET: 'test-secret' }), stdio: 'ignore' });
    await waitUp();
    assert.strictEqual((await c.get('/api/admin/me')).data.authenticated, true);
    assert.strictEqual((await anon.get('/api/fc/all')).data.grandTotal > 0, true, 'data survived the restart');
  });
  await t('performance: 1 year x 130 branches imports and every public endpoint answers < 250 ms', async () => {
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Files'); const cols = Array.from({ length: 130 }, (_, i) => 'Perf Branch ' + i);
    ws.addRow(['Date', ...cols]); for (let d = 0; d < 365; d++) { const dt = new Date(Date.UTC(2025, 0, 1 + d)); ws.addRow([dt, ...cols.map((_, k) => ((d + k) % 3 === 0 ? (k % 17) + 1 : 0))]).getCell(1).numFmt = 'yyyy-mm-dd'; }
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    let t0 = Date.now(); const p = await upload(sad, 'branches', buf, 'big.xlsx'); const parse = Date.now() - t0;
    t0 = Date.now(); const r = await sad.post('/api/sadmin/import/commit', { token: p.data.token, mode: 'skip' }); const commit = Date.now() - t0;
    assert.strictEqual(r.status, 200); console.log(`       (parse ${parse} ms, commit ${commit} ms, ${p.data.summary.cellCount} values)`);
    for (const u of ['/api/bf/summary', '/api/bf/month?ym=2025-06', '/api/fc/month?year=2026&month=11', '/api/fc/all', '/api/admin/bf/entries?from=&to=&page=3']) {
      const c = u.includes('admin') ? admin : anon; t0 = Date.now(); const x = await c.get(u); const ms = Date.now() - t0;
      assert.strictEqual(x.status, 200, u); assert(ms < 250, `${u} took ${ms} ms`);
    }
  });

  proc.kill('SIGTERM');
  fs.rmSync(DATA, { recursive: true, force: true });
  console.log(`\n${pass} passed, ${failN} failed`);
  if (failN) { console.log('\nserver log:\n' + log.slice(-1500)); process.exit(1); }
})().catch((e) => { console.error('TEST HARNESS ERROR', e); try { proc.kill(); } catch (_) {} process.exit(2); });
