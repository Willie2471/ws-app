/**
 * WS Feedback Tickets  (lives in the WS Push Relay Apps Script project)
 *
 * Every rating a customer leaves on the review page (Bad, OK or Good) lands in the sheet "WS Customer Feedback".
 * Every 5 minutes this opens ONE ticket per rating, titled "You Got Some Customer Feedback", in the app:
 *   Bad  -> category Complaint,          priority High,   assigned to Sandra AND Willie
 *   OK   -> category Customer Feedback,  priority Normal, assigned to Sandra
 *   Good -> category Customer Feedback,  priority Low,    assigned to Sandra
 * The ticket also goes through the ticket feed, so the relay's usual alert reaches the phones.
 * The sheet's column L ("Ticket") holds the ticket code, which is how a rating is never ticketed twice.
 * A rating waits FB_WAIT_MIN minutes first so a comment typed right after tapping the rating is included.
 *
 * Needs from Code.gs: api_, FS, users_ (same helpers WS-Payroll.gs uses).
 * Setup: run setupFeedbackTickets once (creates the 5-minute trigger). Test: run feedbackTick by hand.
 */
var FB_SHEET_ID = '1CcpoXg2Fx29jibKYN_bKwnq5_7g0ru2nl5dJ6VtSMeI';
var FB_TAB = 'Customer Feedback';
var FB_TICKET_COL = 12;              // column L
var FB_WAIT_MIN = 10;
var FB_TITLE = 'You Got Some Customer Feedback';
var FB_ASSIGNEE = 'Sandra';
var FB_ALSO_ON_BAD = 'Will';         // matched to the start of his Staff Hub profile name

function setupFeedbackTickets() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'feedbackTick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('feedbackTick').timeBased().everyMinutes(5).create();
  Logger.log('Feedback ticket trigger installed (every 5 minutes).');
}

function fbFsv_(v) {
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Math.floor(v) === v ? { integerValue: String(v) } : { doubleValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(fbFsv_) } };
  return { stringValue: String(v) };
}
function fbFields_(o) { var f = {}; Object.keys(o).forEach(function (k) { f[k] = fbFsv_(o[k]); }); return { fields: f }; }

function fbNextTicket_() {
  var base = FS.replace(/^https:\/\/firestore\.googleapis\.com\/v1\//, '');
  var r = api_(FS + ':commit', { method: 'post', payload: { writes: [{ transform: { document: base + '/counters/tickets',
    fieldTransforms: [{ fieldPath: 'n', increment: { integerValue: '1' } }] } }] } });
  if (r.code !== 200) throw new Error('ticket counter ' + r.code + ' ' + String(r.body).slice(0, 200));
  return Number(JSON.parse(r.body).writeResults[0].transformResults[0].integerValue);
}
function fbFindUser_(first) {
  var users = users_(), re = new RegExp('^' + first, 'i'), hit = null;
  Object.keys(users).forEach(function (id) { if (!hit && re.test(String(users[id].name || users[id].displayName || '').trim())) hit = id; });
  return hit;
}
/** "12/21/2026 17:51:49" (sheet text, New York time) or a Date -> milliseconds, or 0 if unreadable. */
function fbWhen_(v) {
  if (v instanceof Date) return v.getTime();
  var m = String(v).match(/(\d+)\/(\d+)\/(\d{4})[ ,]+(\d+):(\d+)(?::(\d+))?/);
  if (!m) return 0;
  var s = m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2) + ' ' + ('0' + m[4]).slice(-2) + ':' + m[5] + ':' + (m[6] || '00');
  return Utilities.parseDate(s, 'America/New_York', 'yyyy-MM-dd HH:mm:ss').getTime();
}

function fbMakeTicket_(row) {
  var id = row[0], received = row[1], name = String(row[2] || '').trim() || 'A customer', rating = String(row[3] || '').toLowerCase();
  var comments = String(row[4] || '').trim(), contact = String(row[5] || '').trim();
  var kind = rating === 'bad' ? { label: 'Bad', icon: '😞', cat: 'Complaint', pri: 'high' }
    : rating === 'ok' ? { label: 'OK', icon: '😐', cat: 'Customer Feedback', pri: 'normal' }
    : { label: 'Good', icon: '😊', cat: 'Customer Feedback', pri: 'low' };
  var n = fbNextTicket_(), code = 'WS-' + ('0000' + n).slice(-4), now = new Date();
  var sandra = fbFindUser_(FB_ASSIGNEE), willie = kind.pri === 'high' ? fbFindUser_(FB_ALSO_ON_BAD) : null;
  var owners = [sandra].concat(willie && willie !== sandra ? [willie] : []).filter(Boolean);
  var title = FB_TITLE + ' - ' + kind.icon + ' ' + kind.label + ' - ' + name;
  var L = ['Customer: ' + name, 'Rating: ' + kind.icon + ' ' + kind.label, 'Received: ' + (received instanceof Date ? Utilities.formatDate(received, 'America/New_York', 'M/d/yyyy h:mm a') : received)];
  L.push('Comments: ' + (comments || '(none left)'), 'Contact: ' + (contact || 'Not provided'), '');
  if (rating === 'bad') L.push('NEXT STEP: reach out to this customer today if they left contact info, apologize, find out what happened, and note the fix here.');
  else if (rating === 'ok') L.push('NEXT STEP: they said we could do better. Follow up if they left contact info and note what we learn.');
  else L.push('NEXT STEP: a thank-you goes a long way. Reply if they left contact info. Google review tap and "already reviewed" are tracked in the feedback sheet.');
  L.push('Record: WS Customer Feedback sheet (row id ' + id + ').');
  var r = api_(FS + '/tickets', { method: 'post', payload: fbFields_({
    number: n, code: code, title: title, category: kind.cat, priority: kind.pri, status: 'open', description: L.join('\n'), photos: [],
    createdBy: 'feedback-auto', createdByName: 'Customer Feedback (automatic)', assignedTo: sandra || '', assignees: owners, source: 'feedback',
    createdAt: now, updatedAt: now }) });
  if (r.code !== 200) throw new Error('ticket write ' + r.code + ' ' + String(r.body).slice(0, 200));
  var text = '🎫 ' + code + ' opened by Customer Feedback (automatic): ' + title + ' (' + kind.cat + ' · ' + { high: 'High', normal: 'Normal', low: 'Low' }[kind.pri] + ')';
  var m = api_(FS + '/conversations/tickets/messages', { method: 'post', payload: fbFields_({ uid: 'feedback-auto', name: 'Customer Feedback (automatic)', text: text, system: true, createdAt: now }) });
  if (m.code !== 200) Logger.log('ticket feed note ' + m.code + ' ' + String(m.body).slice(0, 200));
  var u = api_(FS + '/conversations/tickets?updateMask.fieldPaths=lastMessageAt&updateMask.fieldPaths=lastMessageBy&updateMask.fieldPaths=lastMessageText',
    { method: 'patch', payload: fbFields_({ lastMessageAt: now, lastMessageBy: 'feedback-auto', lastMessageText: text.slice(0, 120) }) });
  if (u.code !== 200) Logger.log('ticket feed update ' + u.code + ' ' + String(u.body).slice(0, 200));
  return code;
}

function feedbackTick() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return 'busy';
  try {
    var sh = SpreadsheetApp.openById(FB_SHEET_ID).getSheetByName(FB_TAB);
    if (!sh) return 'no tab';
    var last = sh.getLastRow(); if (last < 2) return 'empty';
    if (sh.getRange(1, FB_TICKET_COL).getValue() !== 'Ticket') sh.getRange(1, FB_TICKET_COL).setValue('Ticket');
    var vals = sh.getRange(2, 1, last - 1, FB_TICKET_COL).getValues(), made = [];
    for (var i = 0; i < vals.length; i++) {
      var row = vals[i];
      if (!row[0] || row[FB_TICKET_COL - 1]) continue;                                   // blank or already ticketed
      var t = fbWhen_(row[1]);
      if (!t) { sh.getRange(i + 2, FB_TICKET_COL).setValue('check date'); continue; }
      if (Date.now() - t < FB_WAIT_MIN * 60000) continue;                                // give a late comment time to arrive
      var code = fbMakeTicket_(row);
      sh.getRange(i + 2, FB_TICKET_COL).setValue(code);
      made.push(code);
    }
    return made.length ? 'Opened ' + made.join(', ') : 'Nothing new.';
  } finally { lock.releaseLock(); }
}
