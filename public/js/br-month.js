(function () {
  'use strict';
  var U = window.UI, $ = U.$;
  var data = null, shown = 0, PAGE = 60, reqId = 0;

  var ms = U.monthState(function () { sync(); load(); });
  function sync() {
    var s = ms.get(), name = U.monthName(s.y, s.m);
    $('#monthLabel').textContent = name; $('#tableMonth').textContent = name;
    $('#nextMonth').disabled = ms.isCurrent();
  }
  function kpi(ic, label, value, note) {
    return '<div class="card kpi"><div class="kpi-ico">' + U.icon(ic) + '</div><div class="kpi-body"><div class="kpi-label">' + label + '</div><div class="kpi-value">' + U.esc(value) + '</div><div class="kpi-note">' + note + '</div></div></div>';
  }
  function visible() {
    var q = $('#search').value.trim().toLowerCase(), sel = $('#filter').value;
    return data.branches.filter(function (b) { return (!q || b.name.toLowerCase().indexOf(q) >= 0) && (!sel || String(b.id) === sel); });
  }

  function renderCards(reset) {
    var list = visible(), box = $('#cards'), s = ms.get();
    if (reset) shown = 0;
    if (!list.length) {
      U.showEmpty(box, data.branches.length ? 'No matching branches' : U.monthName(s.y, s.m), data.branches.length ? 'Try a different search term or press Reset.' : 'No branch files were recorded in this month. Try another month.', 'calendar');
      box.style.display = 'block'; $('#moreBtn').hidden = true; $('#cardCount').textContent = ''; return;
    }
    box.style.display = '';
    shown = Math.min(list.length, shown + PAGE);
    box.innerHTML = list.slice(0, shown).map(function (b) {
      return '<div class="bcard"><h4 title="' + U.esc(b.name) + '">' + U.icon('building') + '<span>' + U.esc(b.name) + '</span></h4><div class="big">' + U.fmt(b.total) + '</div>' +
        '<div class="meta"><span>' + U.icon('calendar-day') + ' ' + b.days + ' day' + (b.days === 1 ? '' : 's') + '</span><span>' + U.icon('chart-line') + ' avg ' + U.fmt(b.avg) + '/day</span></div></div>';
    }).join('');
    $('#moreBtn').hidden = shown >= list.length;
    $('#moreBtn').textContent = 'Show more (' + (list.length - shown) + ' left)';
    $('#cardCount').textContent = '(' + list.length + ' active, highest first)';
  }

  function renderChart() {
    var d = data, box = $('#chartBox');
    if (!d.rows.length || !d.branches.length) { U.showEmpty(box, 'No data available for chart', 'Add file data for ' + U.monthName(d.year, d.month) + ' to see trends.', 'chart-line'); return; }
    if (!$('#chart')) box.innerHTML = '<canvas id="chart"></canvas>';
    var rows = d.rows.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }), P = U.PALETTE;
    U.drawChart('main', $('#chart'), {
      type: 'line',
      data: { labels: rows.map(function (r) { return +r.date.slice(8); }), datasets: d.branches.slice(0, 5).map(function (b, i) {
        return { label: b.name, data: rows.map(function (r) { return r.v[i]; }), borderColor: P[i], backgroundColor: P[i] + '33', borderWidth: 2, tension: .25, pointRadius: 3, fill: false };
      }) },
      options: { interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'top' } },
        scales: { x: { title: { display: true, text: 'Day of month' }, grid: { display: false } }, y: { beginAtZero: true, title: { display: true, text: 'Number of files' } } } }
    }, box);
  }

  function renderTable() {
    var d = data, h = $('#tableHolder');
    if (!d.rows.length) { U.showEmpty(h, 'No daily records', 'Nothing was recorded in this month.', 'table'); $('#tableInfo').textContent = ''; return; }
    var today = U.todayStr();
    var html = '<div class="table-wrap" style="--tmax:360px"><table class="tbl"><thead><tr><th class="stick">Date</th>';
    d.branches.forEach(function (b) { html += '<th class="r" title="' + U.esc(b.name) + '">' + U.esc(b.name) + '</th>'; });
    html += '<th class="r">Daily Total</th></tr></thead><tbody>';
    d.rows.forEach(function (r) {
      html += '<tr' + (r.date === today ? ' class="today"' : '') + '><td class="stick">' + U.fmtDate(r.date) + '</td>';
      r.v.forEach(function (x) { html += '<td class="r' + (x ? '' : ' zero') + '">' + (x ? U.fmt(x) : '0') + '</td>'; });
      html += '<td class="r"><b>' + U.fmt(r.total) + '</b></td></tr>';
    });
    html += '</tbody><tfoot><tr><td class="stick">MONTHLY TOTAL</td>';
    d.branches.forEach(function (b) { html += '<td class="r">' + U.fmt(b.total) + '</td>'; });
    html += '<td class="r">' + U.fmt(d.grandTotal) + '</td></tr></tfoot></table></div>';
    h.innerHTML = html;
    $('#tableInfo').textContent = d.rows.length + ' days  |  ' + d.branches.length + ' branches with files';
  }

  function load() {
    var s = ms.get(), my = ++reqId;
    $('#kpis').innerHTML = U.skelRows(3, 'skeleton sk-card'); $('#cards').innerHTML = U.skelRows(8, 'skeleton sk-card'); $('#tableHolder').innerHTML = U.skelRows(4);
    U.api('/api/bf/month?year=' + s.y + '&month=' + s.m).then(function (d) {
      if (my !== reqId) return;
      data = d;
      $('#kpis').innerHTML = kpi('file', 'Monthly total files', U.fmt(d.grandTotal), 'Current month, all branches') +
        kpi('calendar-day', 'Days with records', U.fmt(d.days), U.monthName(d.year, d.month)) +
        kpi('building', 'Active branches', U.fmt(d.branches.length), 'of ' + U.fmt(d.totalBranches) + ' branches');
      var cur = $('#filter').value;
      $('#filter').innerHTML = '<option value="">All Branches</option>' + d.branches.map(function (b) { return '<option value="' + b.id + '">' + U.esc(b.name) + '</option>'; }).join('');
      $('#filter').value = d.branches.some(function (b) { return String(b.id) === cur; }) ? cur : '';
      renderCards(true); renderChart(); renderTable();
    }).catch(function (e) {
      if (my !== reqId) return;
      U.showError($('#cards'), e, load); $('#kpis').innerHTML = ''; $('#tableHolder').innerHTML = ''; U.fail(e);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    $('#prevMonth').onclick = ms.prev; $('#nextMonth').onclick = ms.next; $('#thisMonth').onclick = ms.today;
    $('#search').oninput = U.debounce(function () { if (data) renderCards(true); }, 150);
    $('#filter').onchange = function () { if (data) renderCards(true); };
    $('#resetBtn').onclick = function () { $('#search').value = ''; $('#filter').value = ''; if (data) renderCards(true); };
    $('#moreBtn').onclick = function () { renderCards(false); };
    $('#exportBtn').onclick = function () { var s = ms.get(); U.download('/api/export/branches?scope=month&year=' + s.y + '&month=' + s.m, this, 'Exporting...'); };
    sync(); load();
  });
})();
