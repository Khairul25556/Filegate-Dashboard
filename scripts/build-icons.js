// Builds public/vendor/icons.svg (an inline-able SVG sprite) from Font Awesome Free SVG files.
// Run only when you want to add icons (needs "@fortawesome/fontawesome-free" installed somewhere):
//   node scripts/build-icons.js /path/to/node_modules/@fortawesome/fontawesome-free/svgs
// The generated sprite is committed, so the deployed app needs NOTHING from the internet.
const fs = require('fs'), path = require('path');
const src = process.argv[2];
if (!src) { console.error('usage: node scripts/build-icons.js <fontawesome svgs dir>'); process.exit(1); }
const ICONS = {
  // name: [style, faName]
  'chart-bar': ['solid', 'chart-column'], 'calendar': ['solid', 'calendar-days'], 'calendar-day': ['solid', 'calendar-day'],
  'calendar-check': ['solid', 'calendar-check'], 'file': ['solid', 'file-lines'], 'file-excel': ['solid', 'file-excel'],
  'building': ['solid', 'building'], 'city': ['solid', 'city'], 'user-cog': ['solid', 'user-gear'], 'user': ['solid', 'user'],
  'key': ['solid', 'key'], 'lock': ['solid', 'lock'], 'sign-in': ['solid', 'right-to-bracket'], 'sign-out': ['solid', 'right-from-bracket'],
  'search': ['solid', 'magnifying-glass'], 'redo': ['solid', 'rotate-right'], 'sync': ['solid', 'rotate'], 'download': ['solid', 'download'],
  'upload': ['solid', 'upload'], 'trash': ['solid', 'trash-can'], 'edit': ['solid', 'pen-to-square'], 'save': ['solid', 'floppy-disk'],
  'plus': ['solid', 'plus'], 'plus-circle': ['solid', 'circle-plus'], 'check': ['solid', 'check'], 'check-circle': ['solid', 'circle-check'],
  'times': ['solid', 'xmark'], 'warning': ['solid', 'triangle-exclamation'], 'info': ['solid', 'circle-info'], 'chevron-left': ['solid', 'chevron-left'],
  'chevron-right': ['solid', 'chevron-right'], 'chevron-down': ['solid', 'chevron-down'], 'chevron-up': ['solid', 'chevron-up'],
  'arrow-up': ['solid', 'arrow-up'], 'arrow-down': ['solid', 'arrow-down'], 'trophy': ['solid', 'trophy'], 'medal': ['solid', 'medal'],
  'chart-line': ['solid', 'chart-line'], 'chart-pie': ['solid', 'chart-pie'], 'table': ['solid', 'table'], 'database': ['solid', 'database'],
  'shield': ['solid', 'shield-halved'], 'users': ['solid', 'users'], 'layer': ['solid', 'layer-group'], 'list': ['solid', 'list-ul'],
  'home': ['solid', 'house'], 'clock': ['regular', 'clock'], 'history': ['solid', 'clock-rotate-left'], 'folder': ['solid', 'folder-open'],
  'gear': ['solid', 'gear'], 'link': ['solid', 'link'], 'github': ['brands', 'github'], 'linkedin': ['brands', 'linkedin'], 'globe': ['solid', 'globe'],
  'eye': ['solid', 'eye'], 'ban': ['solid', 'ban'], 'sort': ['solid', 'sort'], 'hdd': ['solid', 'hard-drive'], 'server': ['solid', 'server'],
  'file-import': ['solid', 'file-import'], 'copy': ['solid', 'copy'], 'cloud-off': ['solid', 'plug-circle-xmark'], 'bolt': ['solid', 'bolt'],
};
let out = '<svg xmlns="http://www.w3.org/2000/svg" style="display:none">\n';
const missing = [];
for (const [id, [style, fa]] of Object.entries(ICONS)) {
  const f = path.join(src, style, fa + '.svg');
  if (!fs.existsSync(f)) { missing.push(id + ' (' + style + '/' + fa + ')'); continue; }
  const svg = fs.readFileSync(f, 'utf8');
  const vb = (svg.match(/viewBox="([^"]+)"/) || [])[1];
  const d = [...svg.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map(m => m[1]);
  if (!vb || !d.length) { missing.push(id + ' (unparsable)'); continue; }
  out += `<symbol id="${id}" viewBox="${vb}">${d.map(x => `<path d="${x}"/>`).join('')}</symbol>\n`;
}
out += '</svg>\n';
fs.writeFileSync(path.join(__dirname, '..', 'public', 'vendor', 'icons.svg'), out);
console.log('icons written:', Object.keys(ICONS).length - missing.length, 'missing:', missing);
