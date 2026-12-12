/* Install-app prompt: reveals the footer button when the browser offers a PWA
   install (Android/Chrome/Edge) and guides iOS users to Share -> Add to Home
   Screen. */
(function () {
  'use strict';

  var deferred = null;
  var btn = document.getElementById('installApp');
  if (!btn) return;
  var label = document.getElementById('installAppLabel');

  function standalone() {
    return !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  }
  if (standalone() || window.navigator.standalone) return; // already an app

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    btn.style.display = 'inline-block';
  });

  btn.addEventListener('click', function (e) {
    e.preventDefault();
    if (deferred) {
      deferred.prompt();
      var done = function () { deferred = null; btn.style.display = 'none'; };
      if (deferred.userChoice && deferred.userChoice.then) {
        deferred.userChoice.then(done, done);
      } else { done(); }
      return;
    }
    if (label) {
      label.textContent = 'Share, then Add to Home Screen';
      setTimeout(function () { label.textContent = 'Install app'; }, 2800);
    }
  });

  window.addEventListener('appinstalled', function () { btn.style.display = 'none'; });
})();