(function () {
  'use strict';
  var U = window.UI, $ = U.$, $$ = U.$$, esc = U.esc, fmt = U.fmt;
  var A = '/api/admin';
  var today = U.todayStr();
  var branches = [], centers = [], loaded = {};
  var ent = { page: 1, pages: 1 }, fg = { rows: [], centers: [], dirty: false };

  // ------------------------------------------------------------ tabs
  var TABS = ['overview', 'branch-files', 'filegate', 'centers', 'branches'];
  function parseHash() { var h = location.hash.replace(/^#/, ''), p = h.split('?'); return { tab: TABS.indexOf(p[0]) >= 0 ? p[0] : 'overview', q: new URLSearchParams(p[1] || '') }; }
  function show(tab) {
    if (fg.dirty && tab !== 'filegate' && !confirm('You have unsaved FileGate changes. Leave without saving?')) { location.hash = 'filegate'; return; }
    if (tab !== 'filegate') fg.dirty = false;
    TABS.forEach(function (t) { $('#tab-' + t).hidden = t !== tab; });
    $$('.tab').forEach(function (b) { var on = b.dataset.tab === tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
    var q = parseHash().q;
    if (tab === 'overview') loadOverview();
    if (tab === 'branch-files') { initBranchFiles(q); }
    if (tab === 'filegate') { if (!loaded.fg) { loaded.fg = 1; loadFG(); } }
    if (tab === 'centers') loadCenters();
    if (tab === 'branches') loadBranches();
  }

  // ------------------------------------------------------------ overview
  function kpi(ic, label, value, note) {
    return '<div class="card kpi"><div class="kpi-ico">' + U.icon(ic) + '</div><div class="kpi-body"><div class="kpi-label">' + label + '</div><div class="kpi-value">' + esc(value) + '</div><div class="kpi-note">' + note + '</div></div></div>';
  }
  function loadOverview() {
    $('#ovKpis').innerHTML = U.skelRows(4, 'skeleton sk-card'); $('#ovLog').innerHTML = U.skelRows(4);
    U.api(A + '/overview').then(function (d) {
      var c = d.counts;
      $('#ovKpis').innerHTML = kpi('building', 'Total branches', fmt(c.branches), 'Listed in the system') +
        kpi('file', 'Branch files (all time)', fmt(c.branchFiles.files), fmt(c.branchFiles.days) + ' days recorded') +
        kpi('city', 'Centers', fmt(c.centers), 'FileGate centers') +
        kpi('chart-pie', 'FileGate files (all time)', fmt(c.centerFiles.files), fmt(c.centerFiles.days) + ' days recorded');
      var log = d.activity;
      $('#ovLog').innerHTML = log.length ? '<div class="log">' + log.map(function (r) {
        var det = ''; try { var o = JSON.parse(r.detail || '{}'); det = Object.keys(o).slice(0, 4).map(function (k) { var v = o[k]; return k + ': ' + (typeof v === 'object' ? JSON.stringify(v) : v); }).join(' | '); } catch (e) { det = r.detail || ''; }
        return '<div><time>' + esc(r.at.slice(5, 16)) + '</time><span><b>' + esc(r.action) + '</b> <span style="color:var(--muted)">' + esc(det) + '</span></span></div>';
      }).join('') + '</div>' : '<div class="empty"><p>No changes recorded yet.</p></div>';
    }).catch(function (e) { U.showError($('#ovLog'), e, loadOverview); $('#ovKpis').innerHTML = ''; });
  }

  // ------------------------------------------------------------ reference lists
  function fetchBranches() { return U.api(A + '/branches', { quiet: true }).then(function (d) { branches = d.items; return branches; }); }
  function fetchCenters() { return U.api(A + '/centers', { quiet: true }).then(function (d) { centers = d.items; return centers; }); }
  function fillBranchSelects() {
    var act = branches.filter(function (b) { return b.active; });
    var cur = $('#addBranch').value;
    $('#addBranch').innerHTML = '<option value="">-- Select Branch --</option>' + act.map(function (b) { return '<option value="' + b.id + '">' + esc(b.name) + '</option>'; }).join('');
    $('#addBranch').value = cur;
    var cf = $('#fBranch').value;
    $('#fBranch').innerHTML = '<option value="">All branches</option>' + branches.map(function (b) { return '<option value="' + b.id + '">' + esc(b.name) + (b.active ? '' : ' (inactive)') + '</option>'; }).join('');
    $('#fBranch').value = cf;
  }

  // ------------------------------------------------------------ branch files: add + list (edit / delete)
  var bfInit = false;
  function initBranchFiles(q) {
    if (!bfInit) {
      bfInit = true;
      $('#addDate').value = today; $('#addDate').max = today;
      $('#fFrom').value = U.ymd(new Date(Date.now() - 6 * 864e5)); $('#fTo').value = today;
      $('#addForm').addEventListener('submit', onAdd);
      ['fFrom', 'fTo', 'fBranch', 'fSort'].forEach(function (id) { $('#' + id).onchange = function () { ent.page = 1; loadEntries(); }; });
      $$('[data-preset]').forEach(function (b) {
        b.onclick = function () {
          var p = b.dataset.preset;
          if (p === '7') { $('#fFrom').value = U.ymd(new Date(Date.now() - 6 * 864e5)); $('#fTo').value = today; }
          else if (p === 'month') { $('#fFrom').value = today.slice(0, 8) + '01'; $('#fTo').value = today; }
          else { $('#fFrom').value = ''; $('#fTo').value = ''; }
          ent.page = 1; loadEntries();
        };
      });
      $('#entRefresh').onclick = function () { loadEntries(); };
      $('#entExport').onclick = function () { U.download(A + '/bf/entries/export?' + entQuery(true), this, 'Exporting...'); };
      $('#entExportAll').onclick = function () { U.download(A + '/bf/export-all', this, 'Exporting...'); };
      $('#entTable').addEventListener('click', onEntryAction);
    }
    var pre = q && q.get('branch');
    fetchBranches().then(function () {
      fillBranchSelects();
      if (pre) { $('#fBranch').value = pre; $('#fFrom').value = ''; $('#fTo').value = ''; }
      loadEntries();
    }).catch(function (e) { U.showError($('#entTable'), e, function () { initBranchFiles(q); }); });
  }
  function entQuery(noPage) {
    var p = new URLSearchParams();
    p.set('from', $('#fFrom').value); p.set('to', $('#fTo').value);       // empty string = no limit
    if ($('#fBranch').value) p.set('branchId', $('#fBranch').value);
    p.set('sort', $('#fSort').value);
    if (!noPage) { p.set('page', ent.page); p.set('pageSize', 25); }
    return p.toString();
  }
  function loadEntries(highlightId) {
    $('#entTable').innerHTML = U.skelRows(6);
    return U.api(A + '/bf/entries?' + entQuery()).then(function (d) {
      ent.page = d.page; ent.pages = d.pages;
      $('#entSummary').textContent = fmt(d.total) + ' entries, ' + fmt(d.files) + ' files';
      if (!d.rows.length) { U.showEmpty($('#entTable'), 'No entries in this range', 'Use Add Files above, or widen the date range (try "All time").', 'file'); $('#entPager').innerHTML = ''; return; }
      var h = '<div class="table-wrap" style="--tmax:380px"><table class="tbl"><thead><tr><th>Date</th><th>Branch</th><th class="r">Files</th><th>Last changed</th><th class="r">Actions</th></tr></thead><tbody>';
      d.rows.forEach(function (r) {
        h += '<tr data-id="' + r.id + '" id="ent' + r.id + '"><td>' + U.fmtDate(r.date) + '</td><td>' + esc(r.branch) + '</td><td class="r"><b>' + fmt(r.count) + '</b></td><td style="color:var(--muted)">' + esc((r.updatedAt || '').slice(0, 16)) + '</td>' +
          '<td><div class="act"><button class="btn btn-sm" data-act="edit" title="Edit this entry">' + U.icon('edit') + ' Edit</button><button class="btn btn-sm btn-danger" data-act="del" title="Delete this entry">' + U.icon('trash') + ' Delete</button></div></td></tr>';
      });
      $('#entTable').innerHTML = h + '</tbody></table></div>';
      $('#entTable')._rows = d.rows;
      $('#entPager').innerHTML = '<span>Page ' + d.page + ' of ' + d.pages + '</span><button class="btn btn-sm" id="pgPrev"' + (d.page <= 1 ? ' disabled' : '') + '>' + U.icon('chevron-left') + ' Prev</button><button class="btn btn-sm" id="pgNext"' + (d.page >= d.pages ? ' disabled' : '') + '>Next ' + U.icon('chevron-right') + '</button>';
      $('#pgPrev').onclick = function () { ent.page--; loadEntries(); };
      $('#pgNext').onclick = function () { ent.page++; loadEntries(); };
      if (highlightId) { var tr = $('#ent' + highlightId); if (tr) { tr.classList.add('highlight'); tr.scrollIntoView({ block: 'nearest' }); } }
    }).catch(function (e) { U.showError($('#entTable'), e, loadEntries); });
  }
  function onAdd(ev) {
    ev.preventDefault();
    var b = $('#addBranch').value, c = $('#addCount').value.trim(), d = $('#addDate').value, msg = $('#addMsg');
    msg.innerHTML = '';
    function bad(t) { msg.innerHTML = '<div class="notice bad">' + esc(t) + '</div>'; }
    if (!b) return bad('Please select a branch.');
    if (!/^\d+$/.test(c) || +c < 1) return bad('Enter a whole number of files (1 or more).');
    if (!d) return bad('Please select a date.');
    if (d > today) return bad('Cannot enter data for a future date.');
    var btn = $('#addBtn'); U.busy(btn, true, 'Adding...');
    U.api(A + '/bf/add', { method: 'POST', json: { branchId: +b, count: +c, date: d } }).then(function (r) {
      msg.innerHTML = '<div class="notice ok">' + U.icon('check-circle') + '<span>' + esc(r.message) + '</span></div>';
      $('#addCount').value = '';
      // show the entry that was just added/changed so it can be edited or deleted right away
      $('#fBranch').value = String(b);
      if ($('#fFrom').value && d < $('#fFrom').value) $('#fFrom').value = d;
      if ($('#fTo').value && d > $('#fTo').value) $('#fTo').value = d;
      ent.page = 1; $('#fSort').value = 'date';
      return loadEntries(r.id);
    }).catch(function (e) { bad(e.message); }).then(function () { U.busy(btn, false); });
  }
  function onEntryAction(ev) {
    var btn = ev.target.closest('[data-act]'); if (!btn) return;
    var tr = btn.closest('tr'), id = +tr.dataset.id, row = ($('#entTable')._rows || []).filter(function (r) { return r.id === id; })[0];
    if (!row) return;
    if (btn.dataset.act === 'del') {
      U.confirm('Delete this entry?', 'Delete <b>' + fmt(row.count) + ' files</b> for <b>' + esc(row.branch) + '</b> on <b>' + U.fmtDate(row.date) + '</b>? This cannot be undone.', 'Delete', true).then(function (yes) {
        if (!yes) return;
        U.api(A + '/bf/entries/' + id, { method: 'DELETE' }).then(function (r) { U.ok(r.message); loadEntries(); }).catch(function (e) { U.fail(e); loadEntries(); });
      });
    } else editEntry(row);
  }
  function editEntry(row) {
    var opts = branches.filter(function (b) { return b.active || b.id === row.branchId; }).map(function (b) { return '<option value="' + b.id + '"' + (b.id === row.branchId ? ' selected' : '') + '>' + esc(b.name) + '</option>'; }).join('');
    U.modal('<h3>Edit entry</h3><div class="stack"><div class="field"><label>Branch</label><select class="select" id="mBranch">' + opts + '</select></div>' +
      '<div class="field"><label>Date</label><input class="input" type="date" id="mDate" max="' + today + '" value="' + row.date + '"></div>' +
      '<div class="field"><label>Files (total for that branch and day)</label><input class="input num" type="number" id="mCount" min="1" step="1" value="' + row.count + '"></div>' +
      '<div id="mErr"></div></div><div class="actions"><button class="btn" data-no>Cancel</button><button class="btn btn-primary" data-yes>' + U.icon('save') + ' Save</button></div>', function (m, close) {
      m.querySelector('[data-no]').onclick = close;
      var save = m.querySelector('[data-yes]');
      save.onclick = function () {
        var cnt = m.querySelector('#mCount').value.trim();
        if (!/^\d+$/.test(cnt) || +cnt < 1) { m.querySelector('#mErr').innerHTML = '<div class="notice bad">Files must be a whole number of 1 or more. To remove the entry use Delete.</div>'; return; }
        U.busy(save, true, 'Saving...');
        U.api(A + '/bf/entries/' + row.id, { method: 'PUT', json: { count: +cnt, date: m.querySelector('#mDate').value, branchId: +m.querySelector('#mBranch').value } })
          .then(function (r) { close(); U.ok(r.message); loadEntries(row.id); })
          .catch(function (e) { U.busy(save, false); m.querySelector('#mErr').innerHTML = '<div class="notice bad">' + esc(e.message) + '</div>'; });
      };
    });
  }

  // ------------------------------------------------------------ FileGate grid
  var fgInit = false;
  function loadFG() {
    if (!fgInit) {
      fgInit = true;
      $('#gFrom').value = U.ymd(new Date(Date.now() - 6 * 864e5)); $('#gTo').value = today; $('#gFrom').max = $('#gTo').max = today;
      $('#gLoad').onclick = function () { guardLoad(loadFG); };
      $$('[data-gpreset]').forEach(function (b) { b.onclick = function () {
        if (b.dataset.gpreset === '7') { $('#gFrom').value = U.ymd(new Date(Date.now() - 6 * 864e5)); } else { $('#gFrom').value = today.slice(0, 8) + '01'; }
        $('#gTo').value = today; guardLoad(loadFG);
      }; });
      $('#gAdd').onclick = addFGRow;
      $('#gSave').onclick = saveFG;
      $('#fgTable').addEventListener('input', onFGInput);
      $('#fgTable').addEventListener('click', onFGClick);
      window.addEventListener('beforeunload', function (e) { if (fg.dirty) { e.preventDefault(); e.returnValue = ''; } });
    }
    $('#fgTable').innerHTML = U.skelRows(5);
    U.api(A + '/fc/rows?from=' + $('#gFrom').value + '&to=' + $('#gTo').value).then(function (d) {
      fg.centers = d.centers;
      fg.rows = d.rows.map(function (r) { var v = {}; d.centers.forEach(function (c) { v[c.id] = r.values[c.id] || 0; }); return { date: r.date, v: v, orig: Object.assign({}, v), isNew: false, removed: false }; });
      setDirty(false); renderFG();
    }).catch(function (e) { U.showError($('#fgTable'), e, loadFG); });
  }
  function guardLoad(fn) { if (fg.dirty && !confirm('Discard unsaved FileGate changes?')) return; fn(); }
  function setDirty(v) { fg.dirty = v; $('#gSave').disabled = !v; $('#fgDirty').hidden = !v; $('#fgDirty').className = 'badge ' + (v ? 'bad' : 'off'); }
  function rowTotal(r) { return fg.centers.reduce(function (s, c) { return s + (r.v[c.id] || 0); }, 0); }
  function renderFG() {
    if (!fg.centers.length) { U.showEmpty($('#fgTable'), 'No centers yet', 'Add centers in the Centers tab or import data in /sadmin first.', 'city'); return; }
    fg.rows.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var h = '<div class="table-wrap" style="--tmax:400px"><table class="tbl"><thead><tr><th class="stick">Date</th>';
    fg.centers.forEach(function (c) { h += '<th class="r">' + esc(c.name) + '</th>'; });
    h += '<th class="r">Individual Total</th><th class="r">Actions</th></tr></thead><tbody>';
    if (!fg.rows.length) h += '<tr><td colspan="' + (fg.centers.length + 3) + '" style="text-align:center;color:var(--muted);padding:18px">No rows in this range. Use "Add New Row" to enter a day.</td></tr>';
    fg.rows.forEach(function (r, i) {
      h += '<tr data-i="' + i + '" class="' + (r.removed ? 'removed ' : '') + (r.isNew ? 'newrow' : '') + '"><td class="stick">' + U.fmtDate(r.date) + ' <span style="color:var(--muted)">' + U.weekday(r.date) + '</span>' + (r.isNew ? ' <span class="tag">new</span>' : '') + '</td>';
      fg.centers.forEach(function (c) {
        var dirty = !r.isNew && r.v[c.id] !== r.orig[c.id];
        h += '<td class="r"><input class="cell' + (dirty || r.isNew ? ' dirty' : '') + '" type="text" inputmode="numeric" data-c="' + c.id + '" value="' + r.v[c.id] + '"' + (r.removed ? ' disabled' : '') + ' aria-label="' + esc(c.name) + ' ' + r.date + '"></td>';
      });
      h += '<td class="r"><b data-tot>' + fmt(rowTotal(r)) + '</b></td><td><div class="act"><button class="btn btn-sm ' + (r.removed ? '' : 'btn-danger') + '" data-act="rm">' + (r.removed ? U.icon('redo') + ' Undo' : U.icon('trash') + ' Delete') + '</button></div></td></tr>';
    });
    $('#fgTable').innerHTML = h + '</tbody></table></div>';
  }
  function onFGInput(ev) {
    var inp = ev.target.closest('input.cell'); if (!inp) return;
    var tr = inp.closest('tr'), r = fg.rows[+tr.dataset.i], cid = +inp.dataset.c;
    var raw = inp.value.replace(/[,\s]/g, '');
    var ok = /^\d{0,9}$/.test(raw);
    inp.style.borderColor = ok ? '' : 'var(--bad)';
    r.v[cid] = ok && raw !== '' ? +raw : 0;
    r.bad = !ok;
    inp.classList.toggle('dirty', r.isNew || r.v[cid] !== r.orig[cid]);
    tr.querySelector('[data-tot]').textContent = fmt(rowTotal(r));
    setDirty(true);
  }
  function onFGClick(ev) {
    var b = ev.target.closest('[data-act="rm"]'); if (!b) return;
    var r = fg.rows[+b.closest('tr').dataset.i];
    if (r.isNew) fg.rows.splice(fg.rows.indexOf(r), 1); else r.removed = !r.removed;
    setDirty(fg.rows.some(function (x) { return x.isNew || x.removed || fg.centers.some(function (c) { return x.v[c.id] !== x.orig[c.id]; }); }));
    renderFG();
  }
  function addFGRow() {
    U.modal('<h3>Add a new row</h3><div class="field"><label for="nrDate">Date</label><input class="input" type="date" id="nrDate" max="' + today + '" value="' + today + '"></div><div id="nrErr" style="margin-top:8px"></div>' +
      '<div class="actions"><button class="btn" data-no>Cancel</button><button class="btn btn-primary" data-yes>' + U.icon('plus') + ' Add row</button></div>', function (m, close) {
      m.querySelector('[data-no]').onclick = close;
      m.querySelector('[data-yes]').onclick = function () {
        var d = m.querySelector('#nrDate').value, err = m.querySelector('#nrErr');
        if (!d) { err.innerHTML = '<div class="notice bad">Choose a date.</div>'; return; }
        if (d > today) { err.innerHTML = '<div class="notice bad">Data can only be entered up to today.</div>'; return; }
        if (fg.rows.some(function (r) { return r.date === d && !r.removed; })) { err.innerHTML = '<div class="notice bad">That date is already in the table - edit its numbers directly.</div>'; return; }
        var v = {}; fg.centers.forEach(function (c) { v[c.id] = 0; });
        var ex = fg.rows.filter(function (r) { return r.date === d; })[0];
        if (ex) { ex.removed = false; } else fg.rows.push({ date: d, v: v, orig: {}, isNew: true, removed: false });
        if (d < $('#gFrom').value) $('#gFrom').value = d;
        close(); setDirty(true); renderFG(); U.toast('Row added - enter the numbers, then Save Changes.', 'info');
      };
    });
  }
  function saveFG() {
    if (fg.rows.some(function (r) { return r.bad; })) { U.toast('Some cells are not valid whole numbers. Fix the highlighted cells first.', 'err'); return; }
    var rows = [], del = [];
    fg.rows.forEach(function (r) {
      if (r.removed) { if (!r.isNew) del.push(r.date); return; }
      if (r.isNew || fg.centers.some(function (c) { return r.v[c.id] !== r.orig[c.id]; })) rows.push({ date: r.date, values: r.v });
    });
    if (!rows.length && !del.length) { setDirty(false); return; }
    var go = function () {
      var btn = $('#gSave'); U.busy(btn, true, 'Saving...');
      U.api(A + '/fc/rows', { method: 'PUT', json: { rows: rows, deleteDates: del } }).then(function (r) { U.ok(r.message); setDirty(false); loadFG(); })
        .catch(function (e) { U.fail(e); }).then(function () { U.busy(btn, false); btn.disabled = !fg.dirty; });
    };
    if (del.length) U.confirm('Delete ' + del.length + ' day' + (del.length > 1 ? 's' : '') + '?', 'All FileGate numbers for ' + del.map(U.fmtDate).join(', ') + ' will be removed.', 'Save and delete', true).then(function (y) { if (y) go(); });
    else go();
  }

  // ------------------------------------------------------------ centers
  function loadCenters() {
    $('#centerTable').innerHTML = U.skelRows(5);
    fetchCenters().then(renderCenters).catch(function (e) { U.showError($('#centerTable'), e, loadCenters); });
  }
  function renderCenters() {
    if (!centers.length) { U.showEmpty($('#centerTable'), 'No centers yet', 'Add your first center above, or import file_counts.xlsx in /sadmin.', 'city'); return; }
    var h = '<div class="table-wrap" style="--tmax:420px"><table class="tbl"><thead><tr><th>#</th><th>Center</th><th>Status</th><th class="r">Total files</th><th class="r">Days</th><th>Last entry</th><th class="r">Actions</th></tr></thead><tbody>';
    centers.forEach(function (c, i) {
      h += '<tr data-id="' + c.id + '"><td>' + (i + 1) + '</td><td><b>' + esc(c.name) + '</b></td><td><span class="badge ' + (c.active ? 'ok' : 'off') + '">' + (c.active ? 'Active' : 'Inactive') + '</span></td>' +
        '<td class="r">' + fmt(c.total) + '</td><td class="r">' + fmt(c.entries) + '</td><td>' + (c.last_date ? U.fmtDate(c.last_date) : '-') + '</td><td><div class="act">' +
        '<button class="btn btn-sm btn-icon" data-act="up" title="Move up"' + (i === 0 ? ' disabled' : '') + '>' + U.icon('arrow-up') + '</button>' +
        '<button class="btn btn-sm btn-icon" data-act="down" title="Move down"' + (i === centers.length - 1 ? ' disabled' : '') + '>' + U.icon('arrow-down') + '</button>' +
        '<button class="btn btn-sm" data-act="rename">' + U.icon('edit') + ' Rename</button>' +
        '<button class="btn btn-sm" data-act="toggle">' + (c.active ? U.icon('ban') + ' Deactivate' : U.icon('check') + ' Activate') + '</button>' +
        '<button class="btn btn-sm btn-danger" data-act="del" title="' + (c.entries ? 'Has data - deactivate instead' : 'Delete') + '"' + (c.entries ? ' disabled' : '') + '>' + U.icon('trash') + '</button></div></td></tr>';
    });
    $('#centerTable').innerHTML = h + '</tbody></table></div>';
  }
  function entityActions(kind, list, reload) {
    return function (ev) {
      var b = ev.target.closest('[data-act]'); if (!b || b.disabled) return;
      var id = +b.closest('tr').dataset.id, it = list().filter(function (x) { return x.id === id; })[0]; if (!it) return;
      var base = A + '/' + kind + '/' + id, act = b.dataset.act;
      var done = function (p) { return p.then(function (r) { if (r && r.message) U.ok(r.message); reload(); }).catch(function (e) { U.fail(e); reload(); }); };
      if (act === 'up' || act === 'down') done(U.api(base + '/move', { method: 'POST', json: { dir: act } }));
      else if (act === 'toggle') done(U.api(base, { method: 'PUT', json: { active: !it.active } }));
      else if (act === 'del') U.confirm('Delete "' + it.name + '"?', 'It has no saved data, so nothing else is affected.', 'Delete', true).then(function (y) { if (y) done(U.api(base, { method: 'DELETE' })); });
      else if (act === 'rename') {
        U.modal('<h3>Rename</h3><div class="field"><label>New name</label><input class="input" id="rnName" maxlength="80" value="' + esc(it.name) + '"></div><p class="sub" style="margin-top:8px;color:var(--muted)">All saved numbers stay attached to it.</p><div id="rnErr" style="margin-top:6px"></div>' +
          '<div class="actions"><button class="btn" data-no>Cancel</button><button class="btn btn-primary" data-yes>' + U.icon('save') + ' Save</button></div>', function (m, close) {
          var inp = m.querySelector('#rnName'); inp.select();
          m.querySelector('[data-no]').onclick = close;
          var save = function () {
            var nm = inp.value.trim(); if (!nm) { m.querySelector('#rnErr').innerHTML = '<div class="notice bad">Name is required.</div>'; return; }
            if (nm === it.name) { close(); return; }
            U.api(base, { method: 'PUT', json: { name: nm } }).then(function (r) { close(); U.ok(r.message); reload(); })
              .catch(function (e) { m.querySelector('#rnErr').innerHTML = '<div class="notice bad">' + esc(e.message) + '</div>'; });
          };
          m.querySelector('[data-yes]').onclick = save; inp.onkeydown = function (e) { if (e.key === 'Enter') save(); };
        });
      }
    };
  }
  function addEntity(kind, inputSel, reload) {
    return function (ev) {
      ev.preventDefault();
      var inp = $(inputSel), name = inp.value.trim(); if (!name) { U.toast('Please enter a name.', 'err'); inp.focus(); return; }
      var btn = ev.target.querySelector('button[type=submit]'); U.busy(btn, true, 'Adding...');
      U.api(A + '/' + kind, { method: 'POST', json: { name: name } }).then(function (r) { U.ok(r.message); inp.value = ''; reload(); })
        .catch(U.fail).then(function () { U.busy(btn, false); });
    };
  }

  // ------------------------------------------------------------ branches
  function loadBranches() {
    $('#branchTable').innerHTML = U.skelRows(6);
    fetchBranches().then(renderBranches).catch(function (e) { U.showError($('#branchTable'), e, loadBranches); });
  }
  function renderBranches() {
    var q = $('#brSearch').value.trim().toLowerCase();
    var list = branches.filter(function (b) { return !q || b.name.toLowerCase().indexOf(q) >= 0; });
    $('#brCount').textContent = list.length + ' of ' + branches.length + ' shown';
    if (!list.length) { U.showEmpty($('#branchTable'), branches.length ? 'No matching branches' : 'No branches yet', branches.length ? '' : 'Add one above, or import files.xlsx in /sadmin.', 'building'); return; }
    var h = '<div class="table-wrap" style="--tmax:420px"><table class="tbl"><thead><tr><th>Branch</th><th>Status</th><th class="r">Total files</th><th class="r">Days</th><th>Last entry</th><th class="r">Actions</th></tr></thead><tbody>';
    list.forEach(function (b) {
      h += '<tr data-id="' + b.id + '"><td><b>' + esc(b.name) + '</b></td><td><span class="badge ' + (b.active ? 'ok' : 'off') + '">' + (b.active ? 'Active' : 'Inactive') + '</span></td><td class="r">' + fmt(b.total) + '</td><td class="r">' + fmt(b.entries) + '</td><td>' + (b.last_date ? U.fmtDate(b.last_date) : '-') + '</td><td><div class="act">' +
        '<a class="btn btn-sm" href="#branch-files?branch=' + b.id + '">' + U.icon('list') + ' Entries</a>' +
        '<button class="btn btn-sm" data-act="rename">' + U.icon('edit') + ' Rename</button>' +
        '<button class="btn btn-sm" data-act="toggle">' + (b.active ? U.icon('ban') + ' Deactivate' : U.icon('check') + ' Activate') + '</button>' +
        '<button class="btn btn-sm btn-danger" data-act="del"' + (b.entries ? ' disabled title="Has data - deactivate instead"' : '') + '>' + U.icon('trash') + '</button></div></td></tr>';
    });
    $('#branchTable').innerHTML = h + '</tbody></table></div>';
  }

  // ------------------------------------------------------------ boot
  document.addEventListener('DOMContentLoaded', function () {
    U.api(A + '/me', { noRedirect: true }).then(function (m) {
      if (!m.authenticated) { location.href = '/admin/login'; return; }
      $('#adminUser b').textContent = m.user;
    }).catch(function () {});
    $('#logoutBtn').onclick = function () { U.api(A + '/logout', { method: 'POST', json: {} }).catch(function () {}).then(function () { location.href = '/admin/login'; }); };
    $$('.tab').forEach(function (b) { b.onclick = function () { location.hash = b.dataset.tab; }; });
    $$('[data-goto]').forEach(function (b) { b.onclick = function () { location.hash = b.dataset.goto; }; });
    window.addEventListener('hashchange', function () { show(parseHash().tab); });

    $('#centerForm').addEventListener('submit', addEntity('centers', '#centerName', loadCenters));
    $('#centerTable').addEventListener('click', entityActions('centers', function () { return centers; }, loadCenters));
    $('#branchForm').addEventListener('submit', addEntity('branches', '#branchName', loadBranches));
    $('#branchTable').addEventListener('click', entityActions('branches', function () { return branches; }, loadBranches));
    $('#brSearch').oninput = U.debounce(renderBranches, 120);
    show(parseHash().tab);
  });
})();
