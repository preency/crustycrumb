/* CrustyCrumb notifications: header bell with unread badge and a dropdown of
   announcements fetched from the API. Unread state is stored per visitor. */
(function () {
  'use strict';

  var KEY = 'crustycrumb_notif_seen';

  function seen() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (_) { return []; }
  }
  function markSeen(ids) {
    try {
      var cur = seen();
      ids.forEach(function (id) { if (cur.indexOf(id) === -1) cur.push(id); });
      localStorage.setItem(KEY, JSON.stringify(cur.slice(-60)));
    } catch (_) { /* storage blocked */ }
  }
  function whenLabel(when) {
    if (!when) return '';
    var d = new Date(when.replace(' ', 'T') + 'Z');
    if (isNaN(d)) return when;
    var mins = Math.round((Date.now() - d.getTime()) / 60000);
    if (mins < 60) return Math.max(1, mins) + ' min ago';
    if (mins < 1440) return Math.floor(mins / 60) + 'h ago';
    return Math.floor(mins / 1440) + 'd ago';
  }

  var state = { items: [], open: false, loaded: false };

  function els() {
    return {
      btn: document.getElementById('notifBtn'),
      badge: document.getElementById('notifBadge'),
      panel: document.getElementById('notifPanel'),
      list: document.getElementById('notifList')
    };
  }

  function unread() {
    var s = seen();
    return state.items.filter(function (i) { return s.indexOf(i.id) === -1; });
  }

  function renderBadge() {
    var e = els();
    if (!e.badge) return;
    var n = unread().length;
    e.badge.textContent = n > 9 ? '9+' : String(n);
    e.badge.hidden = n === 0;
    if (e.btn) e.btn.setAttribute('aria-label', n ? 'Notifications (' + n + ' unread)' : 'Notifications');
  }

  function renderList() {
    var e = els();
    if (!e.list) return;
    e.list.innerHTML = '';
    if (!state.items.length) {
      var empty = document.createElement('p');
      empty.className = 'notif-empty';
      empty.textContent = 'No notifications right now.';
      e.list.appendChild(empty);
      return;
    }
    state.items.forEach(function (item) {
      var row = document.createElement('div');
      row.className = 'notif-item';
      var dot = document.createElement('span');
      dot.className = 'notif-dot ' + (item.type || 'note');
      var body = document.createElement('div');
      var title = document.createElement('b');
      title.textContent = item.title || '';
      body.appendChild(title);
      if (item.text) {
        var text = document.createElement('span');
        text.textContent = item.text;
        body.appendChild(text);
      }
      if (item.when) {
        var when = document.createElement('span');
        when.className = 'notif-when';
        when.textContent = whenLabel(item.when);
        body.appendChild(when);
      }
      row.append(dot, body);
      e.list.appendChild(row);
    });
  }

  function setOpen(open) {
    var e = els();
    state.open = open;
    if (e.btn) e.btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (e.panel) e.panel.hidden = !open;
    if (open) {
      renderList();
      markSeen(state.items.map(function (i) { return i.id; }));
      renderBadge();
    }
  }

  function load() {
    fetch('api/notifications').then(function (r) { return r.json(); }).then(
      function (res) {
        if (res && res.ok && Array.isArray(res.data)) {
          state.items = res.data;
          state.loaded = true;
          renderBadge();
        }
      },
      function () { /* offline or server down: keep the badge hidden */ }
    );
  }

  document.addEventListener('click', function (ev) {
    var e = els();
    var btn = ev.target && ev.target.closest ? ev.target.closest('#notifBtn') : null;
    if (btn) { setOpen(!state.open); return; }
    var clear = ev.target && ev.target.closest ? ev.target.closest('#notifClear') : null;
    if (clear) {
      markSeen(state.items.map(function (i) { return i.id; }));
      renderBadge();
      return;
    }
    if (state.open && e.panel && !ev.target.closest('#notif')) setOpen(false);
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && state.open) setOpen(false);
  });

  load();
})();