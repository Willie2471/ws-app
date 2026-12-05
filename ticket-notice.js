// Who should be told about ticket activity: only the person the ticket is assigned to.
// An unassigned ticket goes to admin so it is not missed. The push relay follows the same rule.
// Used by the start page (badge + chirp) and the Staff Hub (dot + pop-up).
(function () {
  var ms = function (v) { return (v && v.toMillis) ? v.toMillis() : (v ? +v : 0); };

  // Newest ticket-feed note after `since`, from someone else, that is meant for me. Resolves to {at, text} or null.
  async function latestForMe(F, db, me, admin, since) {
    var snap = await F.getDocs(F.query(F.collection(db, 'conversations', 'tickets', 'messages'), F.orderBy('createdAt', 'desc'), F.limit(30)));
    var list = snap.docs.map(function (d) { return d.data(); }), seen = {};
    for (var i = 0; i < list.length; i++) {
      var m = list[i], at = ms(m.createdAt);
      if (!at || at <= since) break;
      if (m.uid === me) continue;
      var code = (String(m.text || '').match(/\bWS-\d+\b/) || [])[0];
      var mine;
      if (!code) mine = m.system ? admin : true;          // something typed into the feed is an ordinary chat message
      else {
        if (!(code in seen)) seen[code] = await owners(F, db, code);
        mine = seen[code].length ? seen[code].indexOf(me) >= 0 : admin;
      }
      if (mine) return { at: at, text: m.text || 'New message' };
    }
    return null;
  }

  async function owners(F, db, code) {
    var snap = await F.getDocs(F.query(F.collection(db, 'tickets'), F.where('code', '==', code)));
    var t = snap.docs.map(function (d) { return d.data(); }).sort(function (a, b) { return ms(b.createdAt) - ms(a.createdAt); })[0];
    return t ? (t.assignees || []).concat(t.assignedTo).filter(Boolean) : [];
  }

  window.WSTicketNotice = { latestForMe: latestForMe };
})();
