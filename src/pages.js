'use strict';
// Tiny server-side templating: one shared header + footer for every page, filled in once at startup.
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'views');

const NAV = [
  { id: 'fc-month', href: '/file-count', label: 'Monthly View', icon: 'calendar', group: 'FileGate' },
  { id: 'fc-all', href: '/file-count/monthly', label: 'All Files', icon: 'file', group: 'FileGate' },
  { id: 'br-all', href: '/branch-file-counts', label: 'All Branches', icon: 'building', group: 'Branches' },
  { id: 'br-month', href: '/branch-file-counts/monthly', label: 'Branches Monthly', icon: 'chart-line', group: 'Branches' },
];

const ico = (n, cls) => `<svg class="i ${cls || ''}" aria-hidden="true"><use href="/vendor/icons.svg#${n}"/></svg>`;

function header(active, opts) {
  opts = opts || {};
  let nav = '';
  if (!opts.bare) {
    let lastGroup = '';
    NAV.forEach((n) => {
      if (n.group !== lastGroup) { nav += `<span class="nav-group">${n.group}</span>`; lastGroup = n.group; }
      nav += `<a class="nav-link${n.id === active ? ' active' : ''}" href="${n.href}">${ico(n.icon)}<span>${n.label}</span></a>`;
    });
    nav += `<a class="nav-link nav-admin${active === 'admin' ? ' active' : ''}" href="/admin">${ico('user-cog')}<span>Admin</span></a>`;
  }
  return `<header class="topbar">
  <div class="brand">
    <img class="brand-logo" src="/images/logo.png" alt="">
    <div class="brand-text"><strong>Southeast Bank PLC.</strong><span>${opts.subtitle || 'Card Division'}</span></div>
  </div>
  <nav class="nav" aria-label="Main">${nav}</nav>
  <div class="topbar-right">
    <span class="today" id="todayText"></span>
    ${opts.right || ''}
    <span class="status" id="serverStatus" title="Server connection"><i class="dot"></i><b>Connected</b></span>
  </div>
</header>`;
}

function footer() {
  return `<footer class="footer">
  <div class="footer-main">
    <span>Southeast Bank PLC. &ndash; Card Division &copy; <span id="currentYear"></span></span>
  </div>
  <div class="footer-credit" aria-label="Credits">
    <span class="fc-item"><b>Created By:</b> Md. Khairul Islam</span>
    <span class="fc-item"><b>Portfolio:</b> <a href="https://ki.testlife.lol/" target="_blank" rel="noopener noreferrer" title="https://ki.testlife.lol/">Open Portfolio</a></span>
    <span class="fc-item"><b>GitHub:</b> <a href="https://github.com/Khairul25556" target="_blank" rel="noopener noreferrer" title="https://github.com/Khairul25556">Open GitHub</a></span>
    <span class="fc-item"><b>LinkedIn:</b> <a href="https://www.linkedin.com/in/md-khairul-dev" target="_blank" rel="noopener noreferrer" title="https://www.linkedin.com/in/md-khairul-dev">Open LinkedIn</a></span>
  </div>
</footer>`;
}

const cache = new Map();
function render(name, opts) {
  opts = opts || {};
  const key = name;
  if (cache.has(key)) return cache.get(key);
  let html = fs.readFileSync(path.join(dir, name + '.html'), 'utf8');
  html = html
    .replace('{{HEADER}}', header(opts.active || name, opts))
    .replace('{{FOOTER}}', footer())
    .replace(/\{\{TITLE\}\}/g, opts.title || 'Southeast Bank - Card Division')
    .replace(/\{\{ICON:([a-z-]+)\}\}/g, (_, n) => ico(n));
  cache.set(key, html);
  return html;
}

const PAGES = {
  'fc-month': { title: 'Monthly View - FileGate | Southeast Bank', subtitle: 'Card Division &middot; Monthly FileGate Dashboard' },
  'fc-all': { title: 'All Files - FileGate | Southeast Bank', subtitle: 'Card Division &middot; All Files Dashboard' },
  'br-all': { title: 'All Branches Files | Southeast Bank', subtitle: 'Card Division &middot; Branches FileGate Dashboard' },
  'br-month': { title: 'Branches Monthly View | Southeast Bank', subtitle: 'Card Division &middot; Monthly Branches Dashboard' },
  'admin': { title: 'Admin Panel | Southeast Bank', subtitle: 'Card Division &middot; Admin Panel', active: 'admin',
    right: '<span class="status" id="adminUser"><b>Admin</b></span><button class="btn btn-sm" id="logoutBtn">' + ico('sign-out') + ' Logout</button>' },
  'login': { title: 'Login | Southeast Bank', subtitle: 'Card Division', bare: true },
  'sadmin': { title: 'Super Admin - Data Migration | Southeast Bank', subtitle: 'Card Division &middot; Super Admin', bare: true,
    right: '<a class="btn btn-sm" href="/file-count">' + ico('home') + ' Dashboards</a><button class="btn btn-sm" id="logoutBtn">' + ico('sign-out') + ' Logout</button>' },
};
const page = (name) => render(name, PAGES[name]);
module.exports = { page, PAGES };
