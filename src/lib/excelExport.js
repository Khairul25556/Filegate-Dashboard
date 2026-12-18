'use strict';
const ExcelJS = require('exceljs');

// Soft colours (no pure white/black anywhere, including in the exported sheets).
const NAVY = 'FF1F3A5F', INK = 'FF1F2933', SOFT = 'FFEEF1F5', EDGE = 'FFB8C2CF', HEAD_TXT = 'FFF1F4F8', TOTAL_BG = 'FFDCE3EC';
const utcDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };

function colLetter(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }

function styleHeader(ws, cols) {
  const row = ws.getRow(1);
  row.height = 22;
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: HEAD_TXT }, name: 'Calibri', size: 11 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = { bottom: { style: 'thin', color: { argb: EDGE } } };
  });
  ws.views = [{ state: 'frozen', xSplit: 1, ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols } };
}

function baseWorkbook(title) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Southeast Bank PLC - Card Division';
  wb.title = title; wb.created = new Date();
  return wb;
}

// --- FileGate (centers). opts.original=true => same layout as the old file_counts.xlsx (text dates, plain numbers, no totals row)
function fileGateWorkbook(data, opts) {
  opts = opts || {};
  const wb = baseWorkbook('FileGate file counts');
  const ws = wb.addWorksheet(opts.original ? 'Sheet1' : 'File Counts');
  const head = ['Date'].concat(data.centers.map((c) => c.name), ['Individual Total']);
  ws.addRow(head);
  const first = 2, n = data.centers.length;
  const rows = opts.original ? data.rows.slice().sort((a, b) => (a.date < b.date ? -1 : 1)) : data.rows;
  rows.forEach((r, i) => {
    const rowNo = first + i;
    const vals = [opts.original ? r.date : utcDate(r.date)].concat(r.v);
    const total = r.v.reduce((a, b) => a + b, 0);
    vals.push(opts.original ? total : { formula: `SUM(B${rowNo}:${colLetter(n + 1)}${rowNo})`, result: total });
    ws.addRow(vals);
  });
  if (!opts.original) {
    const last = first + rows.length - 1;
    const tot = ['MONTHLY TOTAL'].concat(data.totals.map((t, i) => (rows.length ? { formula: `SUM(${colLetter(i + 2)}${first}:${colLetter(i + 2)}${last})`, result: t } : t)));
    tot.push(rows.length ? { formula: `SUM(${colLetter(n + 2)}${first}:${colLetter(n + 2)}${last})`, result: data.grandTotal } : data.grandTotal);
    tot[0] = opts.totalLabel || 'TOTAL';
    const tr = ws.addRow(tot);
    tr.eachCell((c) => { c.font = { bold: true, color: { argb: INK } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TOTAL_BG } }; c.border = { top: { style: 'thin', color: { argb: EDGE } } }; });
  }
  styleHeader(ws, head.length);
  ws.getColumn(1).width = 16;
  for (let c = 2; c <= head.length; c++) { ws.getColumn(c).width = Math.max(14, Math.min(26, String(head[c - 1]).length + 4)); ws.getColumn(c).numFmt = '#,##0'; ws.getColumn(c).alignment = { horizontal: 'right' }; }
  if (!opts.original) ws.getColumn(1).numFmt = 'dd-mmm-yyyy';
  ws.getColumn(head.length).font = { bold: true, color: { argb: INK } };
  return wb;
}

// --- Branches. matrix = {branches:[{id,name}], rows:[{date, v:[..]}]}
// opts.original => same as old files.xlsx (date cells with yyyy-mm-dd, all branches, no totals); opts.totals => Daily Total + totals row
function branchWorkbook(matrix, opts) {
  opts = opts || {};
  const wb = baseWorkbook('Branch file counts');
  const ws = wb.addWorksheet(opts.original ? 'Files' : 'Branch Files');
  const head = ['Date'].concat(matrix.branches.map((b) => b.name));
  if (opts.totals) head.push('Daily Total');
  ws.addRow(head);
  const n = matrix.branches.length;
  const colTotals = new Array(n).fill(0);
  matrix.rows.forEach((r, i) => {
    const rowNo = 2 + i;
    const vals = [utcDate(r.date)].concat(r.v);
    r.v.forEach((x, k) => { colTotals[k] += x; });
    if (opts.totals) vals.push({ formula: n ? `SUM(B${rowNo}:${colLetter(n + 1)}${rowNo})` : '0', result: r.v.reduce((a, b) => a + b, 0) });
    ws.addRow(vals);
  });
  if (opts.totals && matrix.rows.length) {
    const last = 1 + matrix.rows.length;
    const tot = [opts.totalLabel || 'TOTAL'].concat(colTotals.map((t, k) => ({ formula: `SUM(${colLetter(k + 2)}2:${colLetter(k + 2)}${last})`, result: t })));
    tot.push({ formula: `SUM(${colLetter(n + 2)}2:${colLetter(n + 2)}${last})`, result: colTotals.reduce((a, b) => a + b, 0) });
    const tr = ws.addRow(tot);
    tr.eachCell((c) => { c.font = { bold: true, color: { argb: INK } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TOTAL_BG } }; });
  }
  styleHeader(ws, head.length);
  ws.getColumn(1).width = 16; ws.getColumn(1).numFmt = opts.original ? 'yyyy-mm-dd' : 'dd-mmm-yyyy';
  for (let c = 2; c <= head.length; c++) { ws.getColumn(c).width = Math.max(12, Math.min(28, String(head[c - 1]).length + 3)); ws.getColumn(c).numFmt = '#,##0'; ws.getColumn(c).alignment = { horizontal: 'right' }; }
  return wb;
}

// Entries list (date, branch, files) for the admin export of a filtered list
function entriesWorkbook(rows) {
  const wb = baseWorkbook('Branch file entries');
  const ws = wb.addWorksheet('Entries');
  ws.addRow(['Date', 'Branch', 'Files']);
  rows.forEach((r) => ws.addRow([utcDate(r.date), r.branch, r.count]));
  styleHeader(ws, 3);
  ws.getColumn(1).width = 16; ws.getColumn(1).numFmt = 'dd-mmm-yyyy';
  ws.getColumn(2).width = 36; ws.getColumn(3).width = 12; ws.getColumn(3).numFmt = '#,##0';
  return wb;
}

async function send(res, wb, filename) {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]/g, '_')}"`);
  res.setHeader('Cache-Control', 'no-store');
  await wb.xlsx.write(res);
  res.end();
}

module.exports = { fileGateWorkbook, branchWorkbook, entriesWorkbook, send };
