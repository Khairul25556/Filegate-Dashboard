(function () {
  'use strict';
  var U = window.UI, $ = U.$, data = null;

  function kpi(ic, label, value, note) {
    return '<div class="card kpi"><div class="kpi-ico">' + U.icon(ic) + '</div><div class="kpi-body"><div class="kpi-label">' + label + '</div><div class="kpi-value">' + U.esc(value) + '</div><div class="kpi-note">' + note + '</div></div></div>';
  }

  // Group daily rows into months so a multi-year trend stays readable and fast
  function grouped(d, gran) {
    var rows = d.rows.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    if (gran === 'day') return { labels: rows.map(function (r) { return U.fmtDateShort(r.date); }), series: rows.map(function (r) { return r.v; }) };
    var map = new Map();
    rows.forEach(function (r) {
      var k = r.date.slice(0, 7), a = map.get(k);
      if (!a) { a = new Array(d.centers.length).fill(0); map.set(k, a); }
      r.v.forEach(function (x, i) { a[i] += x; });
    });
    var keys = Array.from(map.keys());
    return { labels: keys.map(function (k) { return U.MONTHS[+k.slice(5) - 1].slice(0, 3) + ' ' + k.slice(2, 4); }), series: keys.map(function (k) { return map.get(k); }) };
  }

  function renderChart() {
    var d = data; if (!d) return;
    var box = $('#chartBox');
    if (!d.rows.length) { U.showEmpty(box, 'Nothing to chart', 'No files have been recorded yet.', 'chart-line'); return; }
    if (!$('#chart')) box.innerHTML = '<canvas id="chart"></canvas>';
    var type = $('#chartType').value, P = U.PALETTE;
    if (type === 'pie') {
      var idx = d.ranking.map(function (r) { return d.centers.findIndex(function (c) { return c.id === r.id; }); });
      U.drawChart('main', $('#chart'), { type: 'doughnut', data: { labels: d.ranking.map(function (r) { return r.name; }), datasets: [{ data: d.ranking.map(function (r) { return r.total; }), backgroundColor: idx.map(function (i) { return P[i % P.length]; }), borderColor: '#edf0f4', borderWidth: 2 }] },
        options: { cutout: '45%', plugins: { legend: { position: 'right' }, tooltip: { callbacks: { label: function (c) { var t = c.dataset.data.reduce(function (a, b) { return a + b; }, 0); return c.label + ': ' + U.fmt(c.raw) + ' (' + (t ? Math.round(c.raw / t * 100) : 0) + '%)'; } } } } } }, box);
      return;
    }
    var g = grouped(d, $('#gran').value), pts = g.labels.length * d.centers.length;
    U.drawChart('main', $('#chart'), {
      type: type,
      data: { labels: g.labels, datasets: d.centers.map(function (c, i) {
        var col = P[i % P.length];
        return { label: c.name, data: g.series.map(function (a) { return a[i]; }), backgroundColor: type === 'bar' ? col : col + '33', borderColor: col, borderWidth: 2, tension: .3, pointRadius: g.labels.length > 40 ? 0 : 3, fill: false };
      }) },
      options: { animation: pts > 600 ? false : { duration: 300 }, interaction: { mode: 'index', intersect: false },
        scales: { x: { stacked: type === 'bar', grid: { display: false }, ticks: { maxRotation: 50, autoSkip: true, maxTicksLimit: 24 } }, y: { stacked: type === 'bar', beginAtZero: true, ticks: { callback: function (v) { return v >= 1000 ? v / 1000 + 'k' : v; } } } },
        plugins: { legend: { position: 'bottom' } } }
    }, box);
  }

  function load() {
    $('#kpis').innerHTML = U.skelRows(3, 'skeleton sk-card'); $('#ranking').innerHTML = U.skelRows(7);
    U.api('/api/fc/all').then(function (d) {
      data = d;
      var top = d.ranking.length && d.ranking[0].total > 0 ? d.ranking[0] : null;
      $('#rangeText').textContent = d.firstDate ? '(' + U.fmtDate(d.firstDate) + ' - till today)' : '';
      $('#kpis').innerHTML = kpi('chart-pie', 'Total files (all time)', U.fmt(d.grandTotal), 'All centers combined') +
        kpi('calendar-day', 'Days recorded', U.fmt(d.days), d.firstDate ? 'Since ' + U.fmtDate(d.firstDate) : 'No data yet') +
        kpi('trophy', 'Leading center', top ? top.name : '-', top ? U.fmt(top.total) + ' files' : '');
      U.renderRanking($('#ranking'), d.ranking, { avgLabel: 'files/day' });
      $('#rankSub').textContent = d.ranking.length ? d.ranking.length + ' centers ranked' : '';
      $('#gran').value = d.days > 62 ? 'month' : 'day';
      renderChart();
    }).catch(function (e) { U.showError($('#kpis'), e, load); $('#ranking').innerHTML = ''; U.fail(e); });
  }

  document.addEventListener('DOMContentLoaded', function () {
    $('#refreshBtn').onclick = load;
    $('#chartType').onchange = renderChart; $('#gran').onchange = renderChart;
    $('#exportBtn').onclick = function () { U.download('/api/export/filegate?scope=all', this, 'Exporting...'); };
    load();
  });
})();
