// Who should be told about ticket activity. A new ticket: the person assigned. Every update after that: the
// assignee and the admin. Unassigned goes to admin. Assigned to everyone reaches everyone.
// The push relay follows the same rule (it also buzzes an assignee's phone for their own update).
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
        var who = seen[code], opening = String(m.text || '').indexOf('🎫') === 0;
        mine = who.indexOf(me) >= 0 || (admin && (!who.length || !opening || who.indexOf(m.uid) >= 0));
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
