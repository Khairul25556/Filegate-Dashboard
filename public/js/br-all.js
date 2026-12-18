(function () {
  'use strict';
  var U = window.UI, $ = U.$;
  var data = null, shown = 0, PAGE = 60, isAdmin = false;

  function kpi(ic, label, value, note) {
    return '<div class="card kpi"><div class="kpi-ico">' + U.icon(ic) + '</div><div class="kpi-body"><div class="kpi-label">' + label + '</div><div class="kpi-value">' + U.esc(value) + '</div><div class="kpi-note">' + note + '</div></div></div>';
  }

  function visible() {
    var q = $('#search').value.trim().toLowerCase(), sel = $('#filter').value;
    return data.branches.filter(function (b) {
      return b.total > 0 && (!q || b.name.toLowerCase().indexOf(q) >= 0) && (!sel || String(b.id) === sel);
    });
  }

  function cardHtml(b) {
    return '<div class="bcard"><h4 title="' + U.esc(b.name) + '">' + U.icon('building') + '<span>' + U.esc(b.name) + '</span></h4>' +
      '<div class="big">' + U.fmt(b.total) + '</div>' +
      '<div class="meta"><span>Total files</span><span>' + U.icon('calendar') + ' ' + (b.lastDate ? U.fmtDate(b.lastDate) : 'No updates yet') + '</span></div>' +
      (isAdmin ? '<div class="mini"><a class="btn btn-sm" href="/admin#branch-files?branch=' + b.id + '">' + U.icon('edit') + ' Edit / delete entries</a></div>' : '') + '</div>';
  }

  function renderCards(reset) {
    var list = visible(), box = $('#cards');
    if (reset) shown = 0;
    if (!list.length) {
      U.showEmpty(box, data.totalBranches ? 'No matching branches' : 'No data available yet', data.totalBranches ? 'Try a different search or press Reset.' : 'Ask the administrator to import the Excel data in /sadmin or add branches in the Admin panel.', 'search');
      box.style.display = 'block'; $('#moreBtn').hidden = true; $('#cardCount').textContent = ''; return;
    }
    box.style.display = '';
    shown = Math.min(list.length, shown + PAGE);
    box.innerHTML = list.slice(0, shown).map(cardHtml).join('');
    $('#moreBtn').hidden = shown >= list.length;
    $('#moreBtn').textContent = 'Show more branches (' + (list.length - shown) + ' left)';
    $('#cardCount').textContent = '(' + list.length + ' with files, highest first)';
  }

  function renderList() {
    $('#allList').innerHTML = '<div class="chips">' + data.branches.map(function (b) {
      return '<div class="chip' + (b.total > 0 ? '' : ' off') + '">' + U.icon('building') + '<span title="' + U.esc(b.name) + '">' + U.esc(b.name) + '</span><b>' + U.fmt(b.total) + '</b></div>';
    }).join('') + '</div>';
  }

  function load() {
    $('#kpis').innerHTML = U.skelRows(3, 'skeleton sk-card');
    $('#cards').innerHTML = U.skelRows(8, 'skeleton sk-card');
    U.api('/api/bf/summary').then(function (d) {
      data = d;
      $('#kpis').innerHTML = kpi('file', 'Total files (all branches)', U.fmt(d.grandTotal), 'Sum of all branch files') +
        kpi('building', 'Branches with files', U.fmt(d.activeBranches), 'Have at least one file recorded') +
        kpi('layer', 'Total branches', U.fmt(d.totalBranches), 'Listed in the system');
      var cur = $('#filter').value;
      $('#filter').innerHTML = '<option value="">All Branches</option>' + d.branches.slice().sort(function (a, b) { return a.name.localeCompare(b.name); })
        .map(function (b) { return '<option value="' + b.id + '">' + U.esc(b.name) + '</option>'; }).join('');
      $('#filter').value = cur;
      renderCards(true); renderList();
    }).catch(function (e) { U.showError($('#cards'), e, load); $('#kpis').innerHTML = ''; U.fail(e); });
  }

  document.addEventListener('DOMContentLoaded', function () {
    $('#search').oninput = U.debounce(function () { if (data) renderCards(true); }, 150);
    $('#filter').onchange = function () { if (data) renderCards(true); };
    $('#resetBtn').onclick = function () { $('#search').value = ''; $('#filter').value = ''; if (data) renderCards(true); };
    $('#refreshBtn').onclick = load;
    $('#moreBtn').onclick = function () { renderCards(false); };
    $('#toggleList').onclick = function () {
      var el = $('#allList'); el.hidden = !el.hidden;
      this.innerHTML = el.hidden ? U.icon('chevron-down') + ' Expand' : U.icon('chevron-up') + ' Collapse';
    };
    $('#exportBtn').onclick = function () { U.download('/api/export/branches?scope=all', this, 'Exporting...'); };
    U.api('/api/admin/me', { quiet: true, noRedirect: true }).then(function (m) { isAdmin = !!m.authenticated; if (data) renderCards(true); }).catch(function () {});
    load();
  });
})();
