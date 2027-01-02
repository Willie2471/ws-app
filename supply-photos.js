// Supply order photos and automatic order numbers, shared by Maintenance and Quick Add.
// The maintenance script only keeps the fields it knows, so each photo is a short "[photo:name.jpg]"
// mark in the item's notes. The picture itself goes to Firebase Storage. Needs firebase-config.js first.
(function () {
  'use strict';
  var V = 'https://www.gstatic.com/firebasejs/10.14.1/', DIR = 'attachments/field/';
  var MARK = /\s*\[photo:(sup_[a-z0-9_]+\.jpg)\]/g, MAX = 3;

  // Worked out from the item's id, so two phones can never give one item two different numbers.
  function orderNo(id, day) {
    var h = 0, s = String(id);
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    var d = day ? new Date(day + 'T12:00:00') : new Date();
    var ymd = String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    return 'SO-' + ymd + '-' + ('000' + (h % 46656).toString(36)).slice(-3).toUpperCase();
  }
  function split(notes) {
    var pics = [];
    var text = String(notes || '').replace(MARK, function (m, n) { pics.push(n); return ''; }).trim();
    return { text: text, pics: pics };
  }
  function join(text, pics) {
    return [String(text || '').trim()].concat((pics || []).map(function (n) { return '[photo:' + n + ']'; })).filter(Boolean).join('\n');
  }

  /* photos wait on the phone until they upload, so a weak signal never loses one */
  var dbP = null;
  function db() {
    if (!dbP) dbP = new Promise(function (res, rej) {
      var q = indexedDB.open('ws_supply_photos', 1);
      q.onupgradeneeded = function () { q.result.createObjectStore('p'); };
      q.onsuccess = function () { res(q.result); };
      q.onerror = function () { dbP = null; rej(q.error); };
    });
    return dbP;
  }
  function run(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var tx = d.transaction('p', mode), out = fn(tx.objectStore('p'));
        tx.oncomplete = function () { res(out && out.result); };
        tx.onerror = tx.onabort = function () { rej(tx.error); };
      });
    });
  }
  function shrink(file) {
    return new Promise(function (res, rej) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var sc = Math.min(1, 1280 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.round(im.naturalWidth * sc); c.height = Math.round(im.naturalHeight * sc);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u);
        c.toBlob(function (b) { b ? res(b) : rej(new Error('encode')); }, 'image/jpeg', 0.72);
      };
      im.onerror = function () { URL.revokeObjectURL(u); rej(new Error('not a photo')); };
      im.src = u;
    });
  }

  var fb = null;
  function firebase() {
    if (!fb) {
      fb = Promise.all([import(V + 'firebase-app.js'), import(V + 'firebase-auth.js'), import(V + 'firebase-storage.js')]).then(function (m) {
        var app = m[0].getApps().length ? m[0].getApp() : m[0].initializeApp(window.FIREBASE_CONFIG);
        var auth = m[1].getAuth(app);
        return auth.authStateReady().then(function () { return { S: m[2], storage: m[2].getStorage(app), auth: auth }; });
      });
      fb.catch(function () { fb = null; });
    }
    return fb;
  }

  var flushing = false, again = false;
  function flush() {
    if (flushing) { again = true; return; }
    if (navigator.onLine === false) return;
    flushing = true;
    run('readonly', function (s) { return s.getAllKeys(); }).then(function (keys) {
      if (!keys || !keys.length) return;
      return firebase().then(function (F) {
        if (!F.auth.currentUser) return;
        return keys.reduce(function (chain, name) {
          return chain.then(function () {
            return run('readonly', function (s) { return s.get(name); }).then(function (blob) {
              if (!blob) return;
              return F.S.uploadBytes(F.S.ref(F.storage, DIR + name), blob, { contentType: 'image/jpeg' })
                .then(function () { return run('readwrite', function (s) { return s.delete(name); }); });
            });
          });
        }, Promise.resolve());
      });
    }).catch(function (e) { console.warn('Supply photo upload will retry:', e); }).then(function () {
      flushing = false;
      if (again) { again = false; flush(); }
    });
  }

  function add(file) {
    var name = 'sup_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8) + '.jpg';
    return shrink(file).then(function (blob) {
      return run('readwrite', function (s) { return s.put(blob, name); });
    }).then(function () { flush(); return name; });
  }

  var urls = {};
  function url(name) {
    if (urls[name]) return Promise.resolve(urls[name]);
    return run('readonly', function (s) { return s.get(name); }).catch(function () { return null; }).then(function (blob) {
      if (blob) return URL.createObjectURL(blob);   // still waiting to upload (this phone only)
      return firebase().then(function (F) { return F.S.getDownloadURL(F.S.ref(F.storage, DIR + name)); });
    }).then(function (u) { urls[name] = u; return u; });
  }
  function thumbs(pics, removable) {
    return (pics || []).map(function (n) {
      return '<span class="supic"><img data-supic="' + n + '" alt="Supply photo">' + (removable ? '<button type="button" data-suprm="' + n + '" aria-label="Remove photo">&times;</button>' : '') + '</span>';
    }).join('');
  }
  function hydrate(box) {
    Array.prototype.forEach.call(box.querySelectorAll('img[data-supic]:not([src])'), function (im) {
      url(im.getAttribute('data-supic')).then(function (u) { im.src = u; }, function () { im.alt = 'Photo not uploaded yet'; });
    });
  }

  var css = document.createElement('style');
  css.textContent = '.supics{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}.supic{position:relative;display:inline-block}'
    + '.supic img{width:72px;height:72px;object-fit:cover;border-radius:8px;border:1px solid #ccc;display:block;cursor:zoom-in;font-size:10px}'
    + '.supic button{position:absolute;top:-6px;right:-6px;width:24px;height:24px;border:0;border-radius:12px;background:#222;color:#fff;font-size:15px;line-height:1;cursor:pointer}'
    + '.supic-lb{position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.9);display:grid;place-items:center}.supic-lb img{max-width:96vw;max-height:92vh}';
  document.head.appendChild(css);
  document.addEventListener('click', function (e) {
    var im = e.target;
    if (!im.getAttribute || !im.getAttribute('data-supic') || !im.src) return;
    var lb = document.createElement('div'), big = document.createElement('img');
    lb.className = 'supic-lb'; big.src = im.src; big.alt = 'Supply photo'; lb.appendChild(big);
    lb.onclick = function () { lb.remove(); };
    document.body.appendChild(lb);
  });
  window.addEventListener('online', flush);
  setInterval(flush, 30000);
  setTimeout(flush, 1500);

  window.WSSupply = { MAX: MAX, orderNo: orderNo, split: split, join: join, add: add, thumbs: thumbs, hydrate: hydrate };
})();
