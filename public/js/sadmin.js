(function () {
  'use strict';
  var U = window.UI, $ = U.$, esc = U.esc, fmt = U.fmt;
  var S = '/api/sadmin';
  var TITLES = {
    filegate: { h: 'FileGate centers', file: 'file_counts.xlsx', icon: 'city', hint: 'Date column + one column per center (and an "Individual Total" column).' },
    branches: { h: 'Branch files', file: 'files.xlsx', icon: 'building', hint: 'Date column + one column per branch.' },
  };

  function size(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
  function kpi(ic, label, value, note) {
    return '<div class="card kpi"><div class="kpi-ico">' + U.icon(ic) + '</div><div class="kpi-body"><div class="kpi-label">' + label + '</div><div class="kpi-value">' + esc(value) + '</div><div class="kpi-note">' + note + '</div></div></div>';
  }

  // ------------------------------------------------------------ status
  function loadStatus() {
    return U.api(S + '/status').then(function (d) {
      var c = d.counts;
      $('#kpis').innerHTML = kpi('database', 'Database size', size(d.db.bytes), esc(d.db.path)) +
        kpi('city', 'Centers / records', fmt(c.centers) + ' / ' + fmt(c.centerFiles.n), c.centerFiles.first ? U.fmtDate(c.centerFiles.first) + ' - ' + U.fmtDate(c.centerFiles.last) : 'Empty') +
        kpi('building', 'Branches / records', fmt(c.branches) + ' / ' + fmt(c.branchFiles.n), c.branchFiles.first ? U.fmtDate(c.branchFiles.first) + ' - ' + U.fmtDate(c.branchFiles.last) : 'Empty') +
        kpi('file', 'Files recorded', fmt(c.centerFiles.files) + ' | ' + fmt(c.branchFiles.files), 'FileGate | Branches');
      renderBackups(d.backups); renderHistory(d.imports);
    }).catch(function (e) { U.showError($('#kpis'), e, loadStatus); });
  }
  function renderBackups(list) {
    if (!list.length) { $('#backups').innerHTML = '<div class="empty"><p>No backups yet. One is created automatically before every import.</p></div>'; return; }
    $('#backups').innerHTML = '<div class="table-wrap" style="--tmax:200px"><table class="tbl"><thead><tr><th>Backup</th><th class="r">Size</th><th></th></tr></thead><tbody>' + list.map(function (b) {
      return '<tr><td>' + esc(b.name) + '</td><td class="r">' + size(b.size) + '</td><td><a class="btn btn-sm" href="' + S + '/backups/' + encodeURIComponent(b.name) + '">' + U.icon('download') + '</a></td></tr>';
    }).join('') + '</tbody></table></div>';
  }
  function renderHistory(list) {
    if (!list.length) { $('#history').innerHTML = '<div class="empty"><p>No imports yet.</p></div>'; return; }
    $('#history').innerHTML = '<div class="table-wrap" style="--tmax:240px"><table class="tbl"><thead><tr><th>When</th><th>File</th><th>Mode</th><th class="r">Added</th><th class="r">Updated</th><th class="r">Unchanged</th></tr></thead><tbody>' + list.map(function (r) {
      var s = r.summary || {};
      return '<tr><td>' + esc(r.at.slice(0, 16)) + '</td><td title="' + esc(r.filename) + '">' + esc(r.filename || r.kind) + '</td><td>' + esc(r.mode) + '</td><td class="r">' + fmt(s.inserted) + '</td><td class="r">' + fmt(s.updated) + '</td><td class="r">' + fmt(s.unchanged) + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  }

  // ------------------------------------------------------------ import card
  function ImportCard(root) {
    var kind = root.dataset.kind, T = TITLES[kind], token = null;
    root.innerHTML =
      '<div class="card-head"><h3>' + U.icon(T.icon) + ' ' + T.h + ' <span class="sub">(' + T.file + ')</span></h3></div>' +
      '<p class="sub" style="color:var(--muted);margin-bottom:8px">' + T.hint + '</p>' +
      '<label class="drop" data-drop><input type="file" accept=".xlsx" hidden data-file>' + U.icon('upload') + '<div><b>Choose ' + T.file + '</b> or drop it here</div><div class="sub" style="color:var(--muted)" data-fname>.xlsx only</div></label>' +
      '<div class="row" style="margin-top:10px"><label class="check"><input type="checkbox" data-auto> Migrate immediately after upload (skip the preview step)</label></div>' +
      '<div data-out style="margin-top:10px"></div>';
    var out = $('[data-out]', root), file = $('[data-file]', root), drop = $('[data-drop]', root);

    function reset() { token = null; out.innerHTML = ''; file.value = ''; $('[data-fname]', root).textContent = '.xlsx only'; }
    drop.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', function () { drop.classList.remove('over'); });
    drop.addEventListener('drop', function (e) { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) { file.files = e.dataTransfer.files; upload(); } });
    file.onchange = upload;

    function upload() {
      var f = file.files[0]; if (!f) return;
      $('[data-fname]', root).textContent = f.name + ' (' + size(f.size) + ')';
      if (!/\.xlsx$/i.test(f.name)) { out.innerHTML = '<div class="notice bad">Please choose an .xlsx file.</div>'; return; }
      var fd = new FormData(); fd.append('kind', kind); fd.append('file', f);
      out.innerHTML = '<div class="row"><span class="spin"></span> Reading the workbook...</div>' + U.skelRows(3);
      U.api(S + '/import/preview', { method: 'POST', form: fd, timeout: 120000 }).then(function (r) {
        token = r.token; showPreview(r);
        if ($('[data-auto]', root).checked && !r.summary.blockers.length) commit('skip');
      }).catch(function (e) { out.innerHTML = '<div class="notice bad">' + U.icon('warning') + '<span>' + esc(e.message) + '</span></div>'; });
    }

    function showPreview(r) {
      var s = r.summary, st = s.stats, h = '';
      s.blockers.forEach(function (b) { h += '<div class="notice bad" style="margin-bottom:6px">' + U.icon('warning') + '<span>' + esc(b) + '</span></div>'; });
      h += '<dl class="kv"><dt>Sheet</dt><dd>' + esc(s.sheetName) + '</dd><dt>' + (kind === 'filegate' ? 'Centers' : 'Branches') + ' found</dt><dd>' + fmt(s.columns.length) + '</dd>' +
        '<dt>Dates (rows)</dt><dd>' + fmt(s.dateCount) + '</dd><dt>Date range</dt><dd>' + (s.firstDate ? U.fmtDate(s.firstDate) + ' - ' + U.fmtDate(s.lastDate) : '-') + '</dd>' +
        '<dt>Total files in Excel</dt><dd>' + fmt(s.totalFiles) + '</dd><dt>Values to import</dt><dd>' + fmt(s.cellCount) + '</dd>' +
        (st.rowsSkipped ? '<dt>Rows skipped</dt><dd class="down">' + st.rowsSkipped + '</dd>' : '') +
        (st.duplicateDates ? '<dt>Repeated dates (added together)</dt><dd class="down">' + st.duplicateDates + '</dd>' : '') +
        (st.zeroCellsIgnored ? '<dt>Zero cells (not stored)</dt><dd>' + fmt(st.zeroCellsIgnored) + '</dd>' : '') +
        (st.totalColumnMismatches ? '<dt>"Individual Total" mismatches</dt><dd class="down">' + st.totalColumnMismatches + '</dd>' : '') + '</dl>';
      h += '<div class="chips" style="margin-top:8px;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));max-height:110px;overflow:auto">' + s.columns.map(function (c) { return '<div class="chip"><span title="' + esc(c.name) + '">' + esc(c.name) + '</span><b>' + fmt(c.total) + '</b></div>'; }).join('') + '</div>';
      if (s.warnings.length) h += '<details style="margin-top:8px" open><summary><b>' + s.warnings.length + (st.warningsTruncated ? '+' : '') + ' notes to review</b></summary><ul class="warnlist">' + s.warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul></details>';
      if (r.databaseHasData) h += '<div class="notice warn" style="margin-top:8px">' + U.icon('info') + '<span>The database already holds <b>' + fmt(r.existingRecords) + '</b> records of this type. Choose how to treat numbers that differ:</span></div>';
      h += '<div class="stack" style="margin-top:8px"><label class="check"><input type="radio" name="mode-' + kind + '" value="skip" checked> <span><b>Add missing only</b> - keep numbers already in the database (safest)</span></label>' +
        '<label class="check"><input type="radio" name="mode-' + kind + '" value="overwrite"> <span><b>Replace with Excel</b> - Excel numbers overwrite matching dates</span></label></div>';
      if (s.blockers.length) h += '<label class="check" style="margin-top:8px"><input type="checkbox" data-ack> I checked: this really is the correct file</label>';
      h += '<div class="row" style="margin-top:10px"><button class="btn btn-ok" data-go' + (s.blockers.length ? ' disabled' : '') + '>' + U.icon('file-import') + ' Confirm &amp; Migrate</button><button class="btn" data-cancel>Cancel</button></div>';
      out.innerHTML = h;
      var ack = $('[data-ack]', out), go = $('[data-go]', out);
      if (ack) ack.onchange = function () { go.disabled = !ack.checked; };
      go.onclick = function () { commit($('input[name="mode-' + kind + '"]:checked', out).value); };
      $('[data-cancel]', out).onclick = function () { U.api(S + '/import/preview/' + token, { method: 'DELETE', quiet: true }).catch(function () {}); reset(); };
    }

    function commit(mode) {
      var go = $('[data-go]', out);
      if (go) U.busy(go, true, 'Migrating...'); else out.innerHTML = '<div class="row"><span class="spin"></span> Migrating...</div>';
      U.api(S + '/import/commit', { method: 'POST', json: { token: token, mode: mode }, timeout: 180000 }).then(function (r) {
        var x = r.result;
        out.innerHTML = '<div class="notice ok">' + U.icon('check-circle') + '<span><b>Migration complete.</b></span></div><dl class="kv" style="margin-top:8px">' +
          '<dt>' + (kind === 'filegate' ? 'Centers' : 'Branches') + ' created / matched</dt><dd>' + x.columnsCreated + ' / ' + x.columnsMatched + '</dd>' +
          '<dt>Records added</dt><dd>' + fmt(x.inserted) + '</dd><dt>Records updated</dt><dd>' + fmt(x.updated) + '</dd><dt>Already identical (skipped)</dt><dd>' + fmt(x.unchanged) + '</dd>' +
          (x.keptDifferent ? '<dt>Differed - database value kept</dt><dd class="down">' + fmt(x.keptDifferent) + '</dd>' : '') + '<dt>Safety backup</dt><dd>' + esc(x.backup || 'not needed (empty database)') + '</dd></dl>' +
          (x.conflicts && x.conflicts.length ? '<details style="margin-top:6px"><summary>Show differences (first ' + x.conflicts.length + ')</summary><ul class="warnlist">' + x.conflicts.map(function (c) { return '<li>' + c.date + ' ' + esc(c.name) + ': database ' + fmt(c.database) + ', Excel ' + fmt(c.excel) + '</li>'; }).join('') + '</ul></details>' : '') +
          '<div class="row" style="margin-top:8px"><button class="btn btn-sm" data-again>Import another file</button></div>';
        $('[data-again]', out).onclick = reset; token = null;
        U.ok('Migration complete.'); loadStatus();
      }).catch(function (e) { if (go) U.busy(go, false); U.fail(e); if (e.status === 410) reset(); });
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    U.api(S + '/me', { noRedirect: true }).then(function (m) { if (!m.authenticated) location.href = '/sadmin/login'; }).catch(function () {});
    $('#logoutBtn').onclick = function () { U.api(S + '/logout', { method: 'POST', json: {} }).catch(function () {}).then(function () { location.href = '/sadmin/login'; }); };
    U.$$('[data-kind]').forEach(ImportCard);
    $('#backupBtn').onclick = function () { var b = this; U.busy(b, true, 'Backing up...'); U.api(S + '/backups', { method: 'POST', json: {} }).then(function (r) { U.ok(r.message); loadStatus(); }).catch(U.fail).then(function () { U.busy(b, false); }); };
    $('#expFg').onclick = function () { U.download(S + '/export/original/filegate', this); };
    $('#expBr').onclick = function () { U.download(S + '/export/original/branches', this); };
    loadStatus();
  });
})();
