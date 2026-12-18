'use strict';
// Builds synthetic copies of file_counts.xlsx and files.xlsx in the same shape as the bank's originals.
const ExcelJS = require('exceljs');

const CENTERS = ['Dhaka Center', 'Bashundhara Center', 'Khulna Center', 'Chattogram Center', 'Rajshahi Center', 'Sylhet Center', 'BR/EMP/CCD'];
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

function dateRange(from, to) { const out = []; for (let t = Date.UTC(...from); t <= Date.UTC(...to); t += 86400000) out.push(new Date(t)); return out; }

async function build() {
  const exp = { centers: {}, centerDates: 0, centerTotal: 0, branches: {}, branchTotal: 0, branchDates: 0, mismatches: 0 };
  // ---------- file_counts.xlsx (text dates like the original, Individual Total column, footer row)
  const wb1 = new ExcelJS.Workbook(); const ws1 = wb1.addWorksheet('Sheet1');
  ws1.addRow(['Date', ...CENTERS, 'Individual Total']);
  const days = dateRange([2026, 9, 20], [2026, 11, 10]).filter((d) => d.getUTCDay() !== 5);   // skip Fridays
  CENTERS.forEach((c) => { exp.centers[c] = 0; });
  days.forEach((d, i) => {
    const vals = CENTERS.map((c, k) => (i % 11 === 3 && k === 6 ? 0 : Math.floor(rnd() * 90) + (k === 0 ? 120 : k * 5)));
    // Make two centers tie in December: Sylhet == Rajshahi total handled below by overriding last day values
    vals.forEach((v, k) => { exp.centers[CENTERS[k]] += v; });
    let total = vals.reduce((a, b) => a + b, 0);
    if (i === 20) { total += 7; exp.mismatches++; }                    // deliberately wrong Excel total
    const dateCell = i % 9 === 0 ? d : iso(d);                           // some real date cells, most text like the original
    ws1.addRow([dateCell, ...vals, total]);
    exp.centerDates++;
  });
  ws1.addRow(['TOTAL', 1, 2, 3, 4, 5, 6, 7, 28]);                        // junk footer row that must be skipped, not imported
  exp.centerTotal = Object.values(exp.centers).reduce((a, b) => a + b, 0);

  // ---------- files.xlsx (date cells, many branches, mostly zeros, newest first, one duplicate date)
  const wb2 = new ExcelJS.Workbook(); const ws2 = wb2.addWorksheet('Files');
  const BR = Array.from({ length: 45 }, (_, i) => `Branch ${String.fromCharCode(65 + (i % 26))}${i >= 26 ? '2' : ''} <${i}>`);   // names with < > to test escaping
  ws2.addRow(['Date', ...BR]);
  BR.forEach((b) => { exp.branches[b] = 0; });
  const bdays = dateRange([2026, 10, 25], [2026, 11, 10]).reverse();
  bdays.forEach((d, i) => {
    const vals = BR.map((b, k) => (rnd() < 0.18 ? Math.floor(rnd() * 40) + 1 : 0));
    vals.forEach((v, k) => { exp.branches[BR[k]] += v; });
    const c = ws2.addRow([d, ...vals]); c.getCell(1).numFmt = 'yyyy-mm-dd';
    if (vals.some((v) => v > 0)) exp.branchDates++;
  });
  // duplicate row for an existing date (must be added together, not duplicated)
  const dupVals = BR.map((b, k) => (k === 0 ? 5 : 0)); exp.branches[BR[0]] += 5;
  ws2.addRow([bdays[3], ...dupVals]).getCell(1).numFmt = 'yyyy-mm-dd';
  exp.branchTotal = Object.values(exp.branches).reduce((a, b) => a + b, 0);
  return { file1: Buffer.from(await wb1.xlsx.writeBuffer()), file2: Buffer.from(await wb2.xlsx.writeBuffer()), exp, CENTERS, BR, lastDate: iso(days[days.length - 1]) };
}
module.exports = { build };
