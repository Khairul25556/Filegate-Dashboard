'use strict';
// All dates in the app are plain 'YYYY-MM-DD' strings in the SERVER'S LOCAL time zone.
// (The old code used toISOString(), which is UTC and gave "yesterday" between 00:00 and 06:00 in Bangladesh.)

const pad = (n) => String(n).padStart(2, '0');

function ymd(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function todayLocal() { return ymd(new Date()); }

function isValidYmd(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (y < 1990 || y > 2100) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

function addDays(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(y, m - 1, d + n);
  return ymd(t);
}

// [start, endExclusive) for a month; month is 1..12
function monthRange(year, month) {
  const start = `${year}-${pad(month)}-01`;
  const ny = month === 12 ? year + 1 : year;
  const nm = month === 12 ? 1 : month + 1;
  return [start, `${ny}-${pad(nm)}-01`];
}
function prevMonth(year, month) { return month === 1 ? [year - 1, 12] : [year, month - 1]; }
function currentYM() { const n = new Date(); return [n.getFullYear(), n.getMonth() + 1]; }

function parseYM(s) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const y = +m[1], mo = +m[2];
  if (mo < 1 || mo > 12 || y < 1990 || y > 2100) return null;
  return [y, mo];
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// Parse whatever an Excel cell may hold into 'YYYY-MM-DD' (or null). ctx.ambiguous counts d/m vs m/d guesses.
function parseCellDate(v, ctx) {
  if (v == null || v === '') return null;
  if (v instanceof Date) {
    if (isNaN(v)) return null;
    const s = `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`; // ExcelJS builds dates in UTC
    return isValidYmd(s) ? s : null;
  }
  if (typeof v === 'number') {
    if (v < 20000 || v > 80000) return null;               // Excel serial date window (1954..2118)
    const t = new Date(Math.round((Math.floor(v) - 25569) * 86400000));
    const s = `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
    return isValidYmd(s) ? s : null;
  }
  const str = String(v).trim();
  let m;
  if ((m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?:[T\s].*)?$/.exec(str))) {
    const s = `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`; return isValidYmd(s) ? s : null;
  }
  if ((m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/.exec(str))) {
    let a = +m[1], b = +m[2]; const y = +m[3];
    let d = a, mo = b;                                      // Bangladesh convention: day first
    if (a <= 12 && b <= 12 && a !== b) { if (ctx) ctx.ambiguous = (ctx.ambiguous || 0) + 1; }
    if (b > 12 && a <= 12) { d = b; mo = a; }               // clearly month/day/year
    const s = `${y}-${pad(mo)}-${pad(d)}`; return isValidYmd(s) ? s : null;
  }
  if ((m = /^(\d{1,2})[\s\-\/,.]*([A-Za-z]{3,9})[\s\-\/,.]*(\d{4})$/.exec(str))) {
    const mo = MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mo) { const s = `${m[3]}-${pad(mo)}-${pad(+m[1])}`; return isValidYmd(s) ? s : null; }
  }
  if (/^\d{5}(\.\d+)?$/.test(str)) return parseCellDate(Number(str), ctx);
  return null;
}

module.exports = { pad, ymd, todayLocal, isValidYmd, addDays, monthRange, prevMonth, currentYM, parseYM, parseCellDate };
