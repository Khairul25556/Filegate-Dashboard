'use strict';
const crypto = require('crypto');

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
const asyncH = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

const requireAdmin = (req, res, next) =>
  (req.session && req.session.admin ? next() : next(new HttpError(401, 'Your admin session has expired. Please log in again.', { login: '/admin/login' })));
const requireSadmin = (req, res, next) =>
  (req.session && req.session.sadmin ? next() : next(new HttpError(401, 'Your session has expired. Please log in again.', { login: '/sadmin/login' })));

// CSRF defence for a cookie-session app: every state-changing request must carry a custom header,
// which a cross-site form or image cannot send (and a cross-origin fetch would need a CORS preflight we never grant).
function requireXHR(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (req.get('x-requested-with') !== 'fetch') return next(new HttpError(400, 'Missing request header.'));
  next();
}

// Login throttle: 8 wrong attempts per 10 minutes per client + realm.
const fails = new Map();
const WINDOW = 10 * 60 * 1000, MAX_FAILS = 8;
function throttleKey(req, realm) { return realm + '|' + (req.ip || 'x'); }
function throttleCheck(req, realm) {
  const e = fails.get(throttleKey(req, realm));
  if (e && e.n >= MAX_FAILS && Date.now() - e.t < WINDOW) {
    const mins = Math.ceil((WINDOW - (Date.now() - e.t)) / 60000);
    throw new HttpError(429, `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
  }
}
function throttleFail(req, realm) {
  const k = throttleKey(req, realm), e = fails.get(k);
  if (!e || Date.now() - e.t >= WINDOW) fails.set(k, { n: 1, t: Date.now() }); else { e.n++; e.t = Date.now(); }
}
function throttleOk(req, realm) { fails.delete(throttleKey(req, realm)); }

function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  if (res.headersSent) return next(err);
  let status = err.status || 500, message = err.message || 'Unexpected server error.', extra = err.extra;
  if (err.code === 'LIMIT_FILE_SIZE') { status = 413; message = 'The file is too large.'; }
  else if (err.name === 'MulterError') { status = 400; message = 'Upload failed: ' + err.message; }
  else if (err.type === 'entity.parse.failed') { status = 400; message = 'Malformed request.'; }
  else if (err.type === 'entity.too.large') { status = 413; message = 'Request too large.'; }
  else if (err.code && String(err.code).startsWith('SQLITE_CONSTRAINT')) { status = 409; message = 'That change conflicts with existing data.'; }
  if (status >= 500) console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`, err);
  const wantsJson = req.originalUrl.startsWith('/api/');
  if (wantsJson) return res.status(status).json(Object.assign({ success: false, error: status >= 500 ? 'Something went wrong on the server. Please try again.' : message }, extra || {}));
  res.status(status).type('text/plain').send(status >= 500 ? 'Server error' : message);
}

module.exports = { HttpError, asyncH, safeEqual, requireAdmin, requireSadmin, requireXHR, throttleCheck, throttleFail, throttleOk, errorHandler };
