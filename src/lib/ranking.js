'use strict';
// Ranks every item 1..n by total (highest first). Equal totals share a rank (1,2,2,4 - "competition ranking")
// and keep the configured display order among themselves, so the list is always shown in ranking order.
function rankItems(items) {
  const grand = items.reduce((s, i) => s + i.total, 0);
  const sorted = items.slice().sort((a, b) => (b.total - a.total) || (a.order - b.order));
  let rank = 0, last = null;
  sorted.forEach((it, i) => {
    if (it.total !== last) { rank = i + 1; last = it.total; }
    it.rank = rank;
  });
  const sizes = {};
  sorted.forEach((it) => { sizes[it.rank] = (sizes[it.rank] || 0) + 1; });
  return sorted.map((it) => {
    let delta = null;                                   // % change vs previous period; null = not comparable
    if (it.prevTotal > 0) delta = Math.round(((it.total - it.prevTotal) / it.prevTotal) * 1000) / 10;
    return {
      rank: it.rank,
      tied: sizes[it.rank] > 1 && it.total > 0,
      id: it.id,
      name: it.name,
      total: it.total,
      share: grand > 0 ? Math.round((it.total / grand) * 1000) / 10 : 0,
      avg: it.days > 0 ? Math.round((it.total / it.days) * 10) / 10 : 0,
      prevTotal: it.prevTotal,
      delta,
    };
  });
}
module.exports = { rankItems };
