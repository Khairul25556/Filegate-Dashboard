'use strict';
const path = require('path');
const os = require('os');
const express = require('express');
const compression = require('compression');
const session = require('express-session');

const cfg = require('./src/config');
const { db } = require('./src/db');
const SqliteStore = require('./src/sessionStore');
const M = require('./src/middleware');
const pages = require('./src/pages');
const sadminRoutes = require('./src/routes/sadmin');

const app = express();
app.disable('x-powered-by');
if (cfg.trustProxy) app.set('trust proxy', 1);

// ---- security headers. The CSP also guarantees nothing is ever loaded from the internet.
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(compression({ threshold: 1024 }));
app.use(express.json({ limit: '1mb' }));

// ---- slow request log
app.use((req, res, next) => {
  const t = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - t) / 1e6;
    if (ms > 800 && !req.path.startsWith('/vendor')) console.warn(`[slow] ${req.method} ${req.originalUrl} ${Math.round(ms)}ms`);
  });
  next();
});

// ---- sessions (persisted in SQLite)
app.use(session({
  name: 'sebplc.sid',
  secret: cfg.sessionSecret,
  store: new SqliteStore(db),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly: true, sameSite: 'lax', secure: false, maxAge: cfg.sessionHours * 3600 * 1000 },
}));

// ---- static assets: fingerprint-free, so revalidate app code every time (ETag => cheap 304), cache vendor files for a day
// Bank logo: use public/images/logo.png when present, otherwise the built-in fallback (no 404, no inline script).
app.get('/images/logo.png', (req, res) => {
  const real = path.join(__dirname, 'public', 'images', 'logo.png');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(require('fs').existsSync(real) ? real : path.join(__dirname, 'public', 'images', 'logo-fallback.svg'));
});
app.use(express.static(path.join(__dirname, 'public'), {
  index: false, etag: true, lastModified: true,
  setHeaders(res, file) {
    res.setHeader('Cache-Control', /[\\/]vendor[\\/]|[\\/]images[\\/]/.test(file) ? 'public, max-age=86400' : 'no-cache');
  },
}));

// ---- API
app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-cache'); next(); });
app.use('/api', M.requireXHR);
app.use('/api', require('./src/routes/public'));
app.use('/api/admin', require('./src/routes/admin'));
app.use('/api/sadmin', sadminRoutes);
app.get('/health', (req, res) => { db.prepare('SELECT 1').get(); res.json({ status: 'ok', time: new Date().toISOString() }); });
app.use('/api', (req, res, next) => next(new M.HttpError(404, 'Unknown API endpoint.')));

// ---- pages
const html = (name) => (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.type('html').send(pages.page(name)); };
const secure = (flag, name, loginPath) => (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!(req.session && req.session[flag])) return res.redirect(loginPath);
  res.type('html').send(pages.page(name));
};
const login = (flag, home) => (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.session && req.session[flag]) return res.redirect(home);
  res.type('html').send(pages.page('login'));
};

app.get(['/', '/file-count'], html('fc-month'));
app.get('/file-count/monthly', html('fc-all'));
app.get('/branch-file-counts', html('br-all'));
app.get('/branch-file-counts/monthly', html('br-month'));
app.get('/admin', secure('admin', 'admin', '/admin/login'));
app.get('/admin/login', login('admin', '/admin'));
app.get('/sadmin', secure('sadmin', 'sadmin', '/sadmin/login'));
app.get('/sadmin/login', login('sadmin', '/sadmin'));

// Old bookmarks keep working (the two old admin panels are now one)
app.get(['/file-count/admin', '/branch-file-counts/admin'], (req, res) => res.redirect('/admin'));
app.get(['/file-count/admin-login', '/branch-file-counts/admin-login', '/admin-login'], (req, res) => res.redirect('/admin/login'));
app.get('/all-files', (req, res) => res.redirect('/file-count/monthly'));
app.get('/branch-files', (req, res) => res.redirect('/branch-file-counts'));

// ---- 404 + errors
app.use((req, res) => {
  res.status(404).type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Page not found</title><link rel="stylesheet" href="/css/theme.css"></head>
<body class="plain"><div class="notfound card"><h1>404 &ndash; Page not found</h1><p>The page you asked for does not exist.</p>
<p><a class="btn btn-primary" href="/file-count">FileGate</a> <a class="btn" href="/branch-file-counts">Branches</a></p></div></body></html>`);
});
app.use(M.errorHandler);

process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));
process.on('uncaughtException', (e) => console.error('[uncaughtException]', e));

function localIP() {
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) return a.address;
  return 'localhost';
}

const server = app.listen(cfg.port, cfg.host, () => {
  console.log(`
  Southeast Bank - Card Division dashboard
  ----------------------------------------
  Local   : http://localhost:${cfg.port}
  Network : http://${localIP()}:${cfg.port}
  Database: ${cfg.dbPath}
  `);
  // Daily safety copy: one automatic backup at startup if the newest one is older than 24 h
  (async () => {
    try {
      if (!sadminRoutes.hasData()) return;
      const fs = require('fs');
      const newest = fs.readdirSync(cfg.backupDir).filter((f) => f.endsWith('.db')).map((f) => fs.statSync(path.join(cfg.backupDir, f)).mtimeMs).sort().pop() || 0;
      if (Date.now() - newest > 24 * 3600 * 1000) console.log('Auto-backup created:', await sadminRoutes.createBackup('auto'));
    } catch (e) { console.warn('Auto-backup skipped:', e.message); }
  })();
});
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${cfg.port} is already in use.` : e); process.exit(1); });

function shutdown() { server.close(() => { try { db.close(); } catch (_) {} process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); }
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);

module.exports = { app, server };
