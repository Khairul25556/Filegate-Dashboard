/* Shared helpers for every page. No external resources, no frameworks. */
(function () {
  'use strict';
  var W = window;

  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  };
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var nf = new Intl.NumberFormat('en-US');
  var fmt = function (n) { return nf.format(Math.round(Number(n) || 0)); };
  var icon = function (n, cls) { return '<svg class="i ' + (cls || '') + '" aria-hidden="true"><use href="/vendor/icons.svg#' + n + '"/></svg>'; };
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var pad = function (n) { return String(n).padStart(2, '0'); };

  // Local-time dates (toISOString() is UTC and shows "yesterday" early in the morning in Bangladesh)
  var ymd = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  var todayStr = function () { return ymd(new Date()); };
  var fmtDate = function (s) { if (!s) return ''; var p = s.split('-'); return p[2] + ' ' + MONTHS[+p[1] - 1].slice(0, 3) + ' ' + p[0]; };
  var fmtDateShort = function (s) { var p = s.split('-'); return p[2] + ' ' + MONTHS[+p[1] - 1].slice(0, 3); };
  var weekday = function (s) { var p = s.split('-'); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(+p[0], +p[1] - 1, +p[2]).getDay()]; };
  var monthName = function (y, m) { return MONTHS[m - 1] + ' ' + y; };

  // ---------- top progress bar + server status ----------
  var barEl, pending = 0;
  function bar(on) {
    if (!barEl) { barEl = document.createElement('div'); barEl.className = 'loading-top'; document.body.appendChild(barEl); }
    pending += on ? 1 : -1; if (pending < 0) pending = 0;
    if (pending > 0) { barEl.classList.add('on'); barEl.style.width = '70%'; }
    else { barEl.style.width = '100%'; setTimeout(function () { if (!pending) { barEl.classList.remove('on'); barEl.style.width = '0'; } }, 250); }
  }
  function setStatus(state) {
    var el = $('#serverStatus'); if (!el) return;
    el.className = 'status' + (state === 'down' ? ' down' : state === 'busy' ? ' busy' : '');
    el.querySelector('b').textContent = state === 'down' ? 'Server unreachable' : state === 'busy' ? 'Loading...' : 'Connected';
  }

  // ---------- API ----------
  function ApiError(message, status, data) { this.name = 'ApiError'; this.message = message; this.status = status; this.data = data; }
  ApiError.prototype = Object.create(Error.prototype);

  function api(path, opts) {
    opts = opts || {};
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, opts.timeout || 30000);
    var init = { method: opts.method || 'GET', credentials: 'same-origin', signal: ctl.signal, headers: { 'X-Requested-With': 'fetch', 'Accept': 'application/json' } };
    if (opts.json !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.json); }
    if (opts.form) init.body = opts.form;
    if (!opts.quiet) bar(true);
    return fetch(path, init).then(function (res) {
      return res.text().then(function (txt) {
        var data = null; try { data = txt ? JSON.parse(txt) : null; } catch (e) { /* not json */ }
        if (!res.ok || (data && data.success === false)) {
          var msg = (data && (data.error || data.message)) || ('Server returned ' + res.status + '.');
          if (res.status === 401 && data && data.login && !opts.noRedirect) { location.href = data.login; }
          throw new ApiError(msg, res.status, data);
        }
        setStatus('ok');
        return data;
      });
    }).catch(function (e) {
      if (e instanceof ApiError) throw e;
      setStatus('down');
      throw new ApiError(e.name === 'AbortError' ? 'The server took too long to answer. Please try again.' : 'Cannot reach the server. Check the network connection and try again.', 0);
    }).then(function (v) { clearTimeout(timer); if (!opts.quiet) bar(false); return v; },
      function (e) { clearTimeout(timer); if (!opts.quiet) bar(false); throw e; });
  }

  // ---------- toasts ----------
  function toast(msg, type, ms) {
    var box = $('.toasts'); if (!box) { box = document.createElement('div'); box.className = 'toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
    var t = document.createElement('div'); t.className = 'toast ' + (type || 'info');
    t.innerHTML = icon(type === 'err' ? 'warning' : type === 'ok' ? 'check-circle' : 'info') + '<span>' + esc(msg) + '</span><button aria-label="Dismiss">&times;</button>';
    t.querySelector('button').onclick = function () { t.remove(); };
    box.appendChild(t);
    setTimeout(function () { t.remove(); }, ms || (type === 'err' ? 8000 : 4500));
  }
  var ok = function (m) { toast(m, 'ok'); }, fail = function (e) { toast(e && e.message ? e.message : String(e), 'err'); };

  // ---------- loading / error / empty states ----------
  function skelRows(n, cls) { var h = ''; for (var i = 0; i < n; i++) h += '<div class="skeleton ' + (cls || 'sk-row') + '"></div>'; return h; }
  function showError(el, err, retry) {
    el.innerHTML = '<div class="errbox" role="alert">' + icon('warning') + '<h3>Could not load this section</h3><p>' + esc(err && err.message || err) + '</p>' +
      (retry ? '<button class="btn btn-primary" data-retry>' + icon('redo') + ' Try again</button>' : '') + '</div>';
    if (retry) el.querySelector('[data-retry]').onclick = retry;
  }
  function showEmpty(el, title, text, ic) { el.innerHTML = '<div class="empty">' + icon(ic || 'folder') + '<h3>' + esc(title) + '</h3><p>' + esc(text || '') + '</p></div>'; }
  function busy(btn, on, label) {
    if (!btn) return;
    if (on) { btn._html = btn.innerHTML; btn.disabled = true; btn.classList.add('is-loading'); btn.innerHTML = '<span class="spin"></span> ' + esc(label || 'Please wait...'); }
    else { btn.disabled = false; btn.classList.remove('is-loading'); if (btn._html != null) btn.innerHTML = btn._html; }
  }

  // ---------- modal ----------
  function modal(html, onMount) {
    var back = document.createElement('div'); back.className = 'modal-back';
    back.innerHTML = '<div class="modal" role="dialog" aria-modal="true">' + html + '</div>';
    document.body.appendChild(back);
    var close = function () { back.remove(); document.removeEventListener('keydown', onKey); };
    var onKey = function (e) { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    back.addEventListener('mousedown', function (e) { if (e.target === back) close(); });
    if (onMount) onMount(back.firstChild, close);
    var f = back.querySelector('input,select,button.btn-primary'); if (f) f.focus();
    return close;
  }
  function confirmBox(title, text, okLabel, danger) {
    return new Promise(function (resolve) {
      modal('<h3>' + esc(title) + '</h3><p>' + text + '</p><div class="actions"><button class="btn" data-no>Cancel</button><button class="btn ' + (danger ? 'btn-danger' : 'btn-primary') + '" data-yes>' + esc(okLabel || 'OK') + '</button></div>', function (m, close) {
        m.querySelector('[data-no]').onclick = function () { close(); resolve(false); };
        m.querySelector('[data-yes]').onclick = function () { close(); resolve(true); };
      });
    });
  }

  // ---------- file download via fetch (so errors are shown instead of a blank tab) ----------
  function download(url, btn, label) {
    busy(btn, true, label || 'Preparing...');
    bar(true);
    return fetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' } }).then(function (res) {
      if (!res.ok) return res.json().catch(function () { return {}; }).then(function (d) { throw new ApiError(d.error || 'Export failed (' + res.status + ').', res.status); });
      var cd = res.headers.get('Content-Disposition') || '', m = /filename="?([^";]+)"?/.exec(cd);
      return res.blob().then(function (b) { return { blob: b, name: m ? m[1] : 'export.xlsx' }; });
    }).then(function (r) {
      var a = document.createElement('a'); a.href = URL.createObjectURL(r.blob); a.download = r.name; document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      ok('Downloaded ' + r.name);
    }).catch(function (e) { fail(e instanceof ApiError ? e : new ApiError('Export failed. Is the server running?')); })
      .then(function () { bar(false); busy(btn, false); });
  }

  // ---------- charts (Chart.js is bundled in /vendor, works offline) ----------
  var PALETTE = ['#2a4d7a', '#a8802f', '#2d7658', '#a23f3c', '#6b5b95', '#2f6a8f', '#8f5a34', '#5d7a3a', '#8a4f7d', '#4f7f86', '#7d8896', '#b0653c'];
  function chartReady() {
    if (!W.Chart) return false;
    var C = W.Chart.defaults;
    C.font.family = "'Segoe UI',Tahoma,Arial,sans-serif"; C.font.size = 12; C.color = '#3b4a5c';
    C.borderColor = 'rgba(90,106,126,.22)';
    C.plugins.tooltip.backgroundColor = '#1d3858'; C.plugins.tooltip.titleColor = '#e9eef5'; C.plugins.tooltip.bodyColor = '#e9eef5';
    C.plugins.tooltip.padding = 9; C.plugins.tooltip.cornerRadius = 6;
    C.plugins.legend.labels.usePointStyle = true; C.plugins.legend.labels.boxWidth = 8;
    return true;
  }
  var charts = {};
  function drawChart(key, canvas, cfg, holder) {
    if (charts[key]) { charts[key].destroy(); delete charts[key]; }
    if (!chartReady()) { if (holder) holder.innerHTML = '<div class="errbox">' + icon('warning') + '<h3>Chart library missing</h3><p>/vendor/chart.umd.min.js could not be loaded.</p></div>'; return null; }
    cfg.options = cfg.options || {};
    cfg.options.responsive = true; cfg.options.maintainAspectRatio = false;
    if (cfg.options.animation === undefined) cfg.options.animation = { duration: 350 };
    charts[key] = new W.Chart(canvas, cfg);
    return charts[key];
  }

  // ---------- page chrome ----------
  function chrome() {
    var d = new Date();
    var t = $('#todayText'); if (t) t.textContent = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    var y = $('#currentYear'); if (y) y.textContent = d.getFullYear();
    // light heartbeat so the "Connected" pill is honest
    setInterval(function () { api('/api/health', { quiet: true, timeout: 8000 }).catch(function () {}); }, 60000);
  }
  document.addEventListener('DOMContentLoaded', chrome);
  W.addEventListener('error', function (e) { if (e && e.message && !/ResizeObserver/.test(e.message)) console.error(e.error || e.message); });
  W.addEventListener('unhandledrejection', function (e) { console.error(e.reason); });
  W.addEventListener('offline', function () { setStatus('down'); });
  W.addEventListener('online', function () { setStatus('ok'); });

  // month navigation shared by monthly pages
  function monthState(onChange) {
    var n = new Date(), s = { y: n.getFullYear(), m: n.getMonth() + 1 };
    var cur = { y: s.y, m: s.m };
    var api2 = {
      get: function () { return { y: s.y, m: s.m }; },
      isCurrent: function () { return s.y === cur.y && s.m === cur.m; },
      set: function (y, m) { s.y = y; s.m = m; onChange(s.y, s.m); },
      prev: function () { var m = s.m - 1, y = s.y; if (m < 1) { m = 12; y--; } api2.set(y, m); },
      next: function () { if (api2.isCurrent()) return; var m = s.m + 1, y = s.y; if (m > 12) { m = 1; y++; } api2.set(y, m); },
      today: function () { api2.set(cur.y, cur.m); },
      ym: function () { return s.y + '-' + pad(s.m); },
    };
    return api2;
  }

  // debounce
  var debounce = function (fn, ms) { var t; return function () { var a = arguments, c = this; clearTimeout(t); t = setTimeout(function () { fn.apply(c, a); }, ms || 180); }; };

  W.UI = { $: $, $$: $$, esc: esc, fmt: fmt, icon: icon, MONTHS: MONTHS, pad: pad, ymd: ymd, todayStr: todayStr, fmtDate: fmtDate, fmtDateShort: fmtDateShort, weekday: weekday,
    monthName: monthName, api: api, ApiError: ApiError, toast: toast, ok: ok, fail: fail, skelRows: skelRows, showError: showError, showEmpty: showEmpty, busy: busy,
    modal: modal, confirm: confirmBox, download: download, PALETTE: PALETTE, drawChart: drawChart, monthState: monthState, debounce: debounce, setStatus: setStatus, charts: charts };
})();
