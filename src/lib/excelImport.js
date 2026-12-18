'use strict';
// Reads file_counts.xlsx (FileGate centers) and files.xlsx (branches) and migrates them into SQLite.
// Both files have the same shape: row 1 = headers ("Date", then one column per center/branch), then one row per date.
const ExcelJS = require('exceljs');
const { db } = require('../db');
const D = require('./dates');

const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const keyOf = (s) => norm(s).toLowerCase();
const MAX_NOTES = 60;

class ImportError extends Error {}

function plain(v) {
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return plain(v.result);                       // formula
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return plain(v.text);                            // hyperlink
    return null;                                                      // error values etc.
  }
  return v;
}

function toNumber(v) {
  if (v == null || v === '') return { blank: true };
  if (typeof v === 'number') return Number.isFinite(v) ? { n: v } : { bad: true };
  if (typeof v === 'string') {
    const s = v.replace(/[,\s]/g, '');
    if (s === '' || s === '-') return { blank: true };
    const n = Number(s);
    return Number.isFinite(n) ? { n } : { bad: true };
  }
  return { bad: true };
}

async function parseWorkbook(buffer, kind) {
  if (kind !== 'filegate' && kind !== 'branches') throw new ImportError('Unknown import type.');
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); }
  catch (e) { throw new ImportError('This is not a valid .xlsx workbook (' + e.message + '). Old .xls files must be re-saved as .xlsx first.'); }
  const ws = wb.worksheets[0];
  if (!ws) throw new ImportError('The workbook contains no sheets.');

  // Locate the header row (normally row 1): the first row that has a "Date" cell.
  let headerRow = 0, dateCol = 0;
  for (let r = 1; r <= Math.min(ws.rowCount, 15) && !headerRow; r++) {
    ws.getRow(r).eachCell({ includeEmpty: false }, (cell, c) => {
      if (!headerRow && keyOf(plain(cell.value)) === 'date') { headerRow = r; dateCol = c; }
    });
  }
  if (!headerRow) throw new ImportError('Could not find a "Date" column in the first rows of the first sheet.');

  const warnings = [];
  const note = (msg) => { if (warnings.length < MAX_NOTES) warnings.push(msg); };
  const stats = {
    sheetName: ws.name, headerRow, rowsScanned: 0, rowsImported: 0, rowsSkipped: 0, duplicateDates: 0,
    ambiguousDates: 0, blankCells: 0, zeroCellsIgnored: 0, negativeCellsSkipped: 0, roundedCells: 0,
    totalColumnMismatches: 0, warningsTruncated: false,
  };

  // Columns
  const columns = [];            // {key, name, col}
  const byKey = new Map();
  let totalCol = 0;
  ws.getRow(headerRow).eachCell({ includeEmpty: false }, (cell, c) => {
    if (c === dateCol) return;
    const name = norm(plain(cell.value));
    if (!name) return;
    const key = keyOf(name);
    if (kind === 'filegate' && key === 'individual total') { totalCol = c; return; }
    if (byKey.has(key)) { note(`Duplicate column "${name}" (column ${c}) - its numbers are added to the first "${name}" column.`); byKey.get(key).cols.push(c); return; }
    const col = { key, name, cols: [c] };
    byKey.set(key, col); columns.push(col);
  });
  if (!columns.length) throw new ImportError('The header row has a "Date" column but no center/branch columns.');
  if (kind === 'branches') {
    const t = columns.find((c) => c.key === 'individual total' || c.key === 'total');
    if (t) note(`Column "${t.name}" will be imported as a branch. If it is a computed total, delete it from the Excel file first.`);
  }

  // Rows
  const dates = new Map();       // date -> Map(key -> number)
  const ctx = { ambiguous: 0 };
  const maxRow = ws.rowCount;
  for (let r = headerRow + 1; r <= maxRow; r++) {
    const row = ws.getRow(r);
    if (!row.hasValues) continue;
    stats.rowsScanned++;
    const rawDate = plain(row.getCell(dateCol).value);
    const date = D.parseCellDate(rawDate, ctx);
    if (!date) {
      stats.rowsSkipped++;
      const hasNumbers = columns.some((c) => c.cols.some((cc) => toNumber(plain(row.getCell(cc).value)).n !== undefined));
      note(`Row ${r}: ${rawDate == null || rawDate === '' ? 'no date' : 'unreadable date "' + norm(rawDate instanceof Date ? rawDate.toISOString() : rawDate) + '"'} - row skipped${hasNumbers ? ' (it contained numbers!)' : ''}.`);
      continue;
    }
    let cells = dates.get(date);
    if (cells) { stats.duplicateDates++; note(`Row ${r}: date ${date} appears more than once - the numbers are added together.`); }
    else { cells = new Map(); dates.set(date, cells); }

    let sum = 0;
    for (const col of columns) {
      for (const cc of col.cols) {
        const t = toNumber(plain(row.getCell(cc).value));
        if (t.blank) { stats.blankCells++; continue; }
        if (t.bad) { stats.blankCells++; note(`Row ${r}, column "${col.name}": "${norm(plain(row.getCell(cc).value))}" is not a number - ignored.`); continue; }
        let n = t.n;
        if (n < 0) { stats.negativeCellsSkipped++; note(`Row ${r}, column "${col.name}": negative value ${n} - ignored.`); continue; }
        if (!Number.isInteger(n)) { stats.roundedCells++; note(`Row ${r}, column "${col.name}": ${n} rounded to ${Math.round(n)}.`); n = Math.round(n); }
        sum += n;
        cells.set(col.key, (cells.get(col.key) || 0) + n);
      }
    }
    if (kind === 'filegate' && totalCol) {
      const t = toNumber(plain(row.getCell(totalCol).value));
      if (t.n !== undefined && Math.round(t.n) !== sum) {
        stats.totalColumnMismatches++;
        note(`Row ${r} (${date}): "Individual Total" in Excel is ${t.n} but the centers add up to ${sum}. The centers' numbers are used; the total is now always calculated.`);
      }
    }
  }
  stats.ambiguousDates = ctx.ambiguous;
  if (ctx.ambiguous) note(`${ctx.ambiguous} dates like 03/04/2025 were read as DAY/MONTH/YEAR. Check them in the preview if your file mixes formats.`);
  if (warnings.length >= MAX_NOTES) stats.warningsTruncated = true;

  // Drop zero cells for branches (a zero carries no information there; keeps the entries list clean).
  let totalFiles = 0, cellCount = 0;
  const colTotals = new Map(columns.map((c) => [c.key, 0]));
  for (const [date, cells] of dates) {
    if (kind === 'branches') {
      for (const [k, v] of [...cells]) if (v === 0) { cells.delete(k); stats.zeroCellsIgnored++; }
      if (cells.size === 0) { dates.delete(date); continue; }
    }
    for (const [k, v] of cells) { totalFiles += v; cellCount++; colTotals.set(k, colTotals.get(k) + v); }
  }
  stats.rowsImported = dates.size;
  const sorted = [...dates.keys()].sort();
  return {
    kind, columns: columns.map((c) => ({ key: c.key, name: c.name })), dates, stats, warnings,
    totalFiles, cellCount, colTotals, firstDate: sorted[0] || null, lastDate: sorted[sorted.length - 1] || null,
  };
}

function summarize(parsed) {
  const dates = [...parsed.dates.keys()].sort();
  const pick = dates.length <= 8 ? dates : dates.slice(0, 5).concat(dates.slice(-3));
  return {
    kind: parsed.kind,
    sheetName: parsed.stats.sheetName,
    columns: parsed.columns.map((c) => ({ name: c.name, total: parsed.colTotals.get(c.key) || 0 })),
    dateCount: dates.length, firstDate: parsed.firstDate, lastDate: parsed.lastDate,
    totalFiles: parsed.totalFiles, cellCount: parsed.cellCount,
    stats: parsed.stats, warnings: parsed.warnings,
    sample: pick.map((d) => ({ date: d, values: parsed.columns.map((c) => parsed.dates.get(d).get(c.key) || 0) })),
  };
}

// Writes the parsed workbook into SQLite inside ONE transaction (all or nothing).
// mode 'skip'      : only add what is missing; where the database already has a different number, keep the database.
// mode 'overwrite' : the Excel number replaces the database number for the same date + center/branch.
// Either way re-importing the same file never creates duplicates (date + center/branch is unique).
function commit(parsed, mode) {
  if (mode !== 'skip' && mode !== 'overwrite') throw new ImportError('Invalid import mode.');
  const isFG = parsed.kind === 'filegate';
  const T = isFG
    ? { ent: 'centers', data: 'center_files', fk: 'center_id' }
    : { ent: 'branches', data: 'branch_files', fk: 'branch_id' };

  const run = db.transaction(() => {
    const res = { columnsCreated: 0, columnsMatched: 0, inserted: 0, updated: 0, unchanged: 0, keptDifferent: 0, conflicts: [] };
    const existing = new Map(db.prepare(`SELECT id, name FROM ${T.ent}`).all().map((r) => [keyOf(r.name), r.id]));
    let nextOrder = isFG ? (db.prepare('SELECT COALESCE(MAX(sort_order),0) AS m FROM centers').get().m) : 0;
    const insEnt = isFG
      ? db.prepare('INSERT INTO centers(name, sort_order) VALUES (?,?)')
      : db.prepare('INSERT INTO branches(name) VALUES (?)');
    const ids = new Map();
    for (const c of parsed.columns) {
      let id = existing.get(c.key);
      if (id) res.columnsMatched++;
      else {
        id = isFG ? insEnt.run(c.name, ++nextOrder).lastInsertRowid : insEnt.run(c.name).lastInsertRowid;
        res.columnsCreated++;
      }
      ids.set(c.key, Number(id));
    }
    const sel = db.prepare(`SELECT count FROM ${T.data} WHERE date = ? AND ${T.fk} = ?`);
    const ins = db.prepare(`INSERT INTO ${T.data}(date, ${T.fk}, count) VALUES (?,?,?)`);
    const upd = db.prepare(`UPDATE ${T.data} SET count = ?${isFG ? '' : ", updated_at = datetime('now','localtime')"} WHERE date = ? AND ${T.fk} = ?`);
    const nameOf = new Map(parsed.columns.map((c) => [c.key, c.name]));
    for (const [date, cells] of parsed.dates) {
      for (const [key, val] of cells) {
        const id = ids.get(key);
        const cur = sel.get(date, id);
        if (!cur) { ins.run(date, id, val); res.inserted++; }
        else if (cur.count === val) res.unchanged++;
        else if (mode === 'overwrite') { upd.run(val, date, id); res.updated++; }
        else {
          res.keptDifferent++;
          if (res.conflicts.length < 25) res.conflicts.push({ date, name: nameOf.get(key), database: cur.count, excel: val });
        }
      }
    }
    return res;
  });
  return run();
}

module.exports = { parseWorkbook, summarize, commit, ImportError };
