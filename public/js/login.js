(function () {
  'use strict';
  var U = window.UI, $ = U.$;
  var realm = location.pathname.indexOf('/sadmin') === 0 ? 'sadmin' : 'admin';
  document.addEventListener('DOMContentLoaded', function () {
    if (realm === 'sadmin') {
      $('#loginTitle').innerHTML = U.icon('database') + ' Super Admin Login';
      $('#loginLead').textContent = 'Data migration and system tools. Restricted access.';
      document.title = 'Super Admin Login | Southeast Bank';
    }
    $('#loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var u = $('#username').value.trim(), p = $('#password').value, msg = $('#msg'), btn = $('#loginBtn');
      msg.innerHTML = '';
      if (!u || !p) { msg.innerHTML = '<div class="notice bad">Please enter both username and password.</div>'; return; }
      U.busy(btn, true, 'Logging in...');
      U.api('/api/' + realm + '/login', { method: 'POST', json: { username: u, password: p }, noRedirect: true }).then(function (r) {
        msg.innerHTML = '<div class="notice ok">Login successful. Redirecting...</div>';
        location.href = r.redirect || ('/' + realm);
      }).catch(function (err) {
        U.busy(btn, false); msg.innerHTML = '<div class="notice bad">' + U.esc(err.message) + '</div>'; $('#password').select();
      });
    });
  });
})();
