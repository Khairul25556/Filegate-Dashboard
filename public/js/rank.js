/* Ranking board: EVERY center is listed, always in rank order (1st .. last), with its file count. */
(function () {
  'use strict';
  var U = window.UI;
  var ord = function (n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

  function deltaHtml(r, showPrev) {
    if (!showPrev) return '';
    if (r.delta === null || r.delta === undefined) {
      return r.total > 0 && r.prevTotal === 0 ? '<span class="flat" title="No files last month">new</span>' : '<span class="flat">&ndash;</span>';
    }
    if (r.delta > 0) return '<span class="up" title="vs last month (' + U.fmt(r.prevTotal) + ')">' + U.icon('arrow-up') + ' ' + r.delta + '%</span>';
    if (r.delta < 0) return '<span class="down" title="vs last month (' + U.fmt(r.prevTotal) + ')">' + U.icon('arrow-down') + ' ' + Math.abs(r.delta) + '%</span>';
    return '<span class="flat" title="Same as last month">0%</span>';
  }

  function render(el, ranking, opts) {
    opts = opts || {};
    if (!ranking || !ranking.length) { U.showEmpty(el, 'No centers yet', 'Centers appear here once data is imported or a center is added in the Admin panel.', 'building'); return; }
    var max = Math.max.apply(null, ranking.map(function (r) { return r.total; })) || 1;
    var html = '<ol class="rank-list">';
    ranking.forEach(function (r) {
      var w = r.total > 0 ? Math.max(2, Math.round(r.total / max * 100)) : 0;
      html += '<li class="rank-row rank-' + (r.total > 0 && r.rank <= 3 ? r.rank : 'n') + (r.total === 0 ? ' zero' : '') + '" data-rank="' + r.rank + '">' +
        '<span class="rank-badge" title="' + ord(r.rank) + ' place">' + r.rank + '</span>' +
        '<div class="rank-main"><div class="rank-name">' + U.esc(r.name) +
        (r.rank === 1 && r.total > 0 ? ' <span class="tag crown">' + U.icon('trophy') + ' Top</span>' : '') +
        (r.tied ? ' <span class="tag tie" title="Same file count as another center">tied</span>' : '') + '</div>' +
        '<div class="rank-meta"><span>' + ord(r.rank) + '</span><span>' + r.share + '% of total</span>' +
        (opts.avgLabel ? '<span>' + U.fmt(r.avg) + ' ' + opts.avgLabel + '</span>' : '') + '</div>' +
        '<div class="rank-bar"><i style="width:' + w + '%"></i></div></div>' +
        '<div class="rank-num">' + U.fmt(r.total) + '<small>' + deltaHtml(r, opts.showPrev) + '</small></div></li>';
    });
    el.innerHTML = html + '</ol>';
  }
  U.renderRanking = render;
  U.ordinal = ord;
})();
