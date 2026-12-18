'use strict';
// Browser test: seeds a temp DB through the real import flow, then loads every page at 1366x768.
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright');
const fixtures = require('./fixtures');
const PORT = 4100 + Math.floor(Math.random() * 80), BASE = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'sebplc-ui-'));
const OUT = path.join(__dirname, 'shots');
(async () => {
  const F = await fixtures.build();
  const proc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: Object.assign({}, process.env, { PORT, HOST: '127.0.0.1', DATA_DIR: DATA, SESSION_SECRET: 's' }), stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/health')).ok) break; } catch (_) {} await new Promise((r) => setTimeout(r, 150)); }
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
  const problems = [], external = [];
  const page = await ctx.newPage();
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`[console.${m.type()}] ${page.url()} ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`[pageerror] ${page.url()} ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`[requestfailed] ${r.url()} ${r.failure() && r.failure().errorText}`));
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('logo.png')) problems.push(`[http ${r.status()}] ${r.url()}`); });
  await ctx.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.hostname !== '127.0.0.1') { external.push(route.request().url()); return route.abort(); } route.continue(); });
  const shot = async (n) => { await page.waitForTimeout(700); await page.screenshot({ path: path.join(OUT, n + '.png') }); const o = await page.evaluate(() => ({ hs: document.documentElement.scrollWidth > window.innerWidth + 1, w: document.documentElement.scrollWidth })); if (o.hs) problems.push(`[h-scroll] ${n} scrollWidth ${o.w}`); };

  // empty state first
  for (const [n, u] of [['empty-fc-month', '/file-count'], ['empty-br-all', '/branch-file-counts']]) { await page.goto(BASE + u); await shot(n); }

  // seed through the real sadmin UI
  await page.goto(BASE + '/sadmin/login'); await page.fill('input[name=username], #username', 'admin'); await page.fill('input[type=password]', 'Sebplc@123'); await page.click('button[type=submit]'); await page.waitForURL('**/sadmin'); await shot('sadmin-empty');
  const fp = path.join(DATA, 'file_counts.xlsx'), bp = path.join(DATA, 'files.xlsx'); fs.writeFileSync(fp, F.file1); fs.writeFileSync(bp, F.file2);
  const inputs = await page.$$('input[type=file]'); console.log('file inputs on sadmin:', inputs.length);
  await inputs[0].setInputFiles(fp); await page.waitForTimeout(1500); await shot('sadmin-preview-fc');
  await inputs[1].setInputFiles(bp); await page.waitForTimeout(1500);
  const btns = await page.$$('button:has-text("Migrate"), button:has-text("Import"), button:has-text("Commit")'); console.log('commit buttons:', btns.length);
  for (const b of btns) { if (await b.isVisible()) { await b.click(); await page.waitForTimeout(1500); const ok = await page.$('.modal button.btn-primary, .modal .btn-primary'); if (ok) { await ok.click(); await page.waitForTimeout(1500); } } }
  await shot('sadmin-after-import');
  const api = await (await ctx.request.get(BASE + '/api/fc/all')).json(); console.log('after UI import, FileGate total:', api.grandTotal, 'expected', F.exp.centerTotal);
  const br = await (await ctx.request.get(BASE + '/api/bf/summary')).json(); console.log('after UI import, Branch total:', br.grandTotal, 'expected', F.exp.branchTotal);

  for (const [n, u] of [['fc-month', '/file-count?year=2026&month=11'], ['fc-all', '/file-count/monthly'], ['br-all', '/branch-file-counts'], ['br-month', '/branch-file-counts/monthly']]) {
    await page.goto(BASE + u); await page.waitForLoadState('networkidle'); await shot(n);
    const canvases = await page.$$eval('canvas', (cs) => cs.map((c) => c.width * c.height));
    console.log(n, 'canvases:', canvases.length, canvases.every((x) => x > 0) ? 'drawn' : 'EMPTY CANVAS');
  }
  // ranking order in DOM
  await page.goto(BASE + '/file-count?year=2026&month=11'); await page.waitForLoadState('networkidle');
  const rows = await page.$$eval('.rank-row, .rank-item, [data-rank]', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim().slice(0, 60)));
  console.log('ranking rows in DOM:', rows.length); rows.slice(0, 9).forEach((r) => console.log('  ', r));

  // export downloads through the UI
  for (const u of ['/file-count', '/branch-file-counts']) { await page.goto(BASE + u); await page.waitForLoadState('networkidle'); const b = page.locator('button:has-text("Export"), a:has-text("Export")').first(); if (await b.count()) { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }).catch(() => null), b.click()]); console.log('export on', u, '->', d ? d.suggestedFilename() : 'NO DOWNLOAD'); if (!d) problems.push('[export] no download on ' + u); } else problems.push('[export] no export button on ' + u); }

  // admin
  await page.goto(BASE + '/admin/login'); await page.fill('input[type=text], input[name=username]', 'SEBPLC'); await page.fill('input[type=password]', 'SEBPLC@123'); await page.click('button[type=submit]'); await page.waitForURL('**/admin'); await page.waitForLoadState('networkidle'); await shot('admin-overview');
  const tabs = await page.$$eval('[role=tab], .tab, .tabs button', (t) => t.map((x) => x.textContent.trim())); console.log('admin tabs:', tabs.join(' | '));
  for (let i = 0; i < tabs.length; i++) { await page.locator('[role=tab], .tab, .tabs button').nth(i).click(); await shot('admin-tab-' + i); }
  await page.goto(BASE + '/sadmin'); await shot('sadmin-loaded');

  console.log('\nexternal requests attempted:', external.length ? external : 'none');
  console.log('problems:', problems.length ? '\n' + problems.join('\n') : 'none');
  await browser.close(); proc.kill(); fs.rmSync(DATA, { recursive: true, force: true });
})().catch((e) => { console.error('UI TEST ERROR', e); process.exit(2); });
