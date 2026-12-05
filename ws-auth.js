// Sends the signed-in person's Firebase ID token with every call to the maintenance Apps Script,
// so the script can refuse anyone who isn't WS staff. Needs firebase-config.js loaded first.
(function () {
  var V = 'https://www.gstatic.com/firebasejs/10.14.1/', ready = null;
  function load() {
    if (!ready) {
      ready = Promise.all([import(V + 'firebase-app.js'), import(V + 'firebase-auth.js')]).then(function (m) {
        var app = m[0].getApps().length ? m[0].getApp() : m[0].initializeApp(window.FIREBASE_CONFIG);
        var auth = m[1].getAuth(app);
        return auth.authStateReady().then(function () { return auth; });
      });
      ready.catch(function () { ready = null; });
    }
    return ready;
  }
  window.wsToken = function () {
    return load().then(function (a) { return a.currentUser ? a.currentUser.getIdToken() : ''; }).catch(function () { return ''; });
  };
  // The token only ever goes to Google Apps Script, and in the request body, never in the address.
  function allowed(url) { return String(url).indexOf('https://script.google.com/macros/') === 0; }

  // Form-style POST: the script reads these exactly like address parameters.
  window.wsCall = function (url, params, signal) {
    return (allowed(url) ? window.wsToken() : Promise.resolve('')).then(function (tok) {
      var body = new URLSearchParams(params);
      if (tok) body.set('idToken', tok);
      return fetch(url, { method: 'POST', redirect: 'follow', body: body, signal: signal });
    });
  };
  // JSON POST (photos and the email summary).
  window.wsSend = function (url, data, signal) {
    return (allowed(url) ? window.wsToken() : Promise.resolve('')).then(function (tok) {
      var body = Object.assign({}, data);
      if (tok) body.idToken = tok;
      return fetch(url, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: signal });
    });
  };
})();
