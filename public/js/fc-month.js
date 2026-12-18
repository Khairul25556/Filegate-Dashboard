(function () {
  'use strict';
  var U = window.UI, $ = U.$;
  var data = null, reqId = 0;

  var ms = U.monthState(function (y, m) { sync(); load(); });
  function sync() {
    var s = ms.get();
    $('#monthLabel').textContent = U.monthName(s.y, s.m);
    $('#monthPick').value = s.y + '-' + U.pad(s.m);
    $('#monthPick').max = U.ymd(new Date()).slice(0, 7);
    $('#nextMonth').disabled = ms.isCurrent();
    $('#tableTitle').textContent = U.monthName(s.y, s.m);
  }

  function kpiHtml(ic, label, value, note, txt) {
    return '<div class="card kpi"><div class="kpi-ico">' + U.icon(ic) + '</div><div class="kpi-body"><div class="kpi-label">' + label + '</div>' +
      '<div class="kpi-value' + (txt ? ' txt' : '') + '" title="' + U.esc(value) + '">' + U.esc(value) + '</div><div class="kpi-note">' + note + '</div></div></div>';
  }

  function skeleton() {
    $('#kpis').innerHTML = U.skelRows(4, 'skeleton sk-card');
    $('#ranking').innerHTML = U.skelRows(7);
    $('#tableHolder').innerHTML = U.skelRows(5);
  }

  function renderKpis(d) {
    var top = d.ranking.length && d.ranking[0].total > 0 ? d.ranking[0] : null;
    var change = '';
    if (d.prevGrandTotal > 0) {
      var p = Math.round((d.grandTotal - d.prevGrandTotal) / d.prevGrandTotal * 1000) / 10;
      change = (p >= 0 ? '<span class="up">' + U.icon('arrow-up') + ' ' + p + '%</span>' : '<span class="down">' + U.icon('arrow-down') + ' ' + Math.abs(p) + '%</span>') + (d.prevPartial ? ' vs same days last month' : ' vs last month');
    } else change = 'All centers combined';
    $('#kpis').innerHTML =
      kpiHtml('file', 'Total monthly files', U.fmt(d.grandTotal), change) +
      kpiHtml('calendar-day', 'Records (days)', U.fmt(d.days), 'Days with data this month') +
      kpiHtml('chart-bar', 'Daily average', U.fmt(d.avgPerDay), 'Files per recorded day') +
      kpiHtml('trophy', 'Top center', top ? top.name : '-', top ? U.fmt(top.total) + ' files' : 'No data this month', true);
  }

  function renderTable(d) {
    var h = $('#tableHolder');
    if (!d.rows.length) { U.showEmpty(h, 'No data for ' + U.monthName(d.year, d.month), 'Use Previous / Next to look at another month.', 'calendar'); $('#tableInfo').textContent = ''; return; }
    var today = U.todayStr();
    var html = '<div class="table-wrap" style="--tmax:330px"><table class="tbl"><thead><tr><th class="stick">Date</th>';
    d.centers.forEach(function (c) { html += '<th class="r">' + U.esc(c.name) + '</th>'; });
    html += '<th class="r">Individual Total</th></tr></thead><tbody>';
    d.rows.forEach(function (r) {
      html += '<tr' + (r.date === today ? ' class="today"' : '') + '><td class="stick">' + U.fmtDate(r.date) + ' <span class="sub" style="color:var(--muted)">' + U.weekday(r.date) + '</span></td>';
      r.v.forEach(function (x) { html += '<td class="r' + (x ? '' : ' zero') + '">' + U.fmt(x) + '</td>'; });
      html += '<td class="r"><b>' + U.fmt(r.total) + '</b></td></tr>';
    });
    html += '</tbody><tfoot><tr><td class="stick">MONTHLY TOTAL</td>';
    d.totals.forEach(function (t) { html += '<td class="r">' + U.fmt(t) + '</td>'; });
    html += '<td class="r">' + U.fmt(d.grandTotal) + '</td></tr></tfoot></table></div>';
    h.innerHTML = html;
    $('#tableInfo').textContent = 'Total files: ' + U.fmt(d.grandTotal) + '  |  Records: ' + d.rows.length;
  }

  function renderChart() {
    var d = data; if (!d) return;
    var box = $('#chartBox');
    if (!d.rows.length) { U.showEmpty(box, 'Nothing to chart', 'No files were recorded in this month.', 'chart-line'); return; }
    if (!$('#chart')) box.innerHTML = '<canvas id="chart"></canvas>';
    var type = $('#chartType').value, P = U.PALETTE;
    var rows = d.rows.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    if (type === 'pie') {
      var idx = d.ranking.map(function (r) { return d.centers.findIndex(function (c) { return c.id === r.id; }); });
      U.drawChart('main', $('#chart'), { type: 'doughnut', data: { labels: d.ranking.map(function (r) { return r.name; }), datasets: [{ data: d.ranking.map(function (r) { return r.total; }), backgroundColor: idx.map(function (i) { return P[i % P.length]; }), borderColor: '#edf0f4', borderWidth: 2 }] },
        options: { cutout: '45%', plugins: { legend: { position: 'right' }, tooltip: { callbacks: { label: function (c) { var t = c.dataset.data.reduce(function (a, b) { return a + b; }, 0); return c.label + ': ' + U.fmt(c.raw) + ' (' + (t ? Math.round(c.raw / t * 100) : 0) + '%)'; } } } } } }, box);
      return;
    }
    var many = rows.length > 31;
    U.drawChart('main', $('#chart'), {
      type: type,
      data: { labels: rows.map(function (r) { return +r.date.slice(8); }), datasets: d.centers.map(function (c, i) {
        var col = P[i % P.length];
        return { label: c.name, data: rows.map(function (r) { return r.v[i]; }), backgroundColor: type === 'bar' ? col : col + '33', borderColor: col, borderWidth: 2, tension: .3, pointRadius: type === 'line' && !many ? 3 : 0, fill: false };
      }) },
      options: { animation: rows.length * d.centers.length > 400 ? false : { duration: 300 }, interaction: { mode: 'index', intersect: false },
        scales: { x: { stacked: type === 'bar', title: { display: true, text: 'Day of month' }, grid: { display: false } }, y: { stacked: type === 'bar', beginAtZero: true, ticks: { callback: function (v) { return v >= 1000 ? v / 1000 + 'k' : v; } } } },
        plugins: { legend: { position: 'bottom', labels: { boxWidth: 8, padding: 10 } } } }
    }, box);
  }

  function load() {
    var s = ms.get(), my = ++reqId;
    skeleton();
    U.api('/api/fc/month?year=' + s.y + '&month=' + s.m).then(function (d) {
      if (my !== reqId) return;
      data = d;
      renderKpis(d);
      U.renderRanking($('#ranking'), d.ranking, { showPrev: true, avgLabel: 'files/day' });
      $('#rankSub').textContent = d.ranking.length ? d.ranking.length + ' centers ranked by files' : '';
      renderTable(d);
      renderChart();
    }).catch(function (e) {
      if (my !== reqId) return;
      var retry = load;
      U.showError($('#kpis'), e, retry);
      $('#ranking').innerHTML = ''; $('#tableHolder').innerHTML = '';
      U.fail(e);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    $('#prevMonth').onclick = ms.prev; $('#nextMonth').onclick = ms.next; $('#thisMonth').onclick = ms.today;
    $('#refreshBtn').onclick = load;
    $('#monthPick').onchange = function () { var v = this.value.split('-'); if (v.length === 2 && +v[0] > 1989) ms.set(+v[0], +v[1]); };
    $('#chartType').onchange = renderChart;
    $('#exportBtn').onclick = function () { var s = ms.get(); U.download('/api/export/filegate?scope=month&year=' + s.y + '&month=' + s.m, this, 'Exporting...'); };
    sync(); load();
  });
})();
