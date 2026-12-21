/**
 * WS-CompletedNotify.gs  -  add as a file in the "WS Push Relay" Apps Script project (next to WS-SAEvents.gs).
 * When SA reports a job as completed (rows the WS SA receiver logs in the "WS-SA Events Log" sheet), this finds the
 * customer's phone and email in the "WS Master Job List" sheet, then (1) sends the customer the visit-report EMAIL
 * itself from this Google account (so it can carry the after photos as real attachments) and (2) POSTs one small
 * JSON message to an EveryChat "Webhook Received" automation, which sends the TEXT. It replaces the old Zapier step.
 * The EveryChat automation must therefore have a Send Text step only (no Send Email step), or customers get two emails.
 *
 * SAFE BY DEFAULT: nothing is sent until you choose a mode.
 *   NOTIFY_MODE = off   (default)  does nothing.
 *   NOTIFY_MODE = test            sends every message to YOUR phone/email only (NOTIFY_TEST_PHONE / NOTIFY_TEST_EMAIL).
 *   NOTIFY_MODE = live            sends to the real customer.
 * The webhook address is a secret: it lives only in Script properties (EVERYCHAT_WEBHOOK), never in the repo.
 *
 * SETUP (Project Settings > Script properties): EVERYCHAT_WEBHOOK, NOTIFY_MODE=test, NOTIFY_TEST_PHONE, NOTIFY_TEST_EMAIL.
 * Then pick  setupCompletedNotify  and Run once. It starts from the newest event, so old completions never send.
 * Each job is sent at most once (record: Firestore notifyLog/{JobID}). Customers it cannot match are logged as
 * "no contact" there, never guessed.
 */
var NOTIFY_JOBS_SHEET_ID = '1lrpevxZVOID322cxLzQzxuV-A5lJ12MsfGPO045ALDY';   // WS Master Job List (tab "Jobs")
var NOTIFY_MAX_AGE_DAYS = 3;                                                   // ignore completions older than this
var NOTIFY_REVIEW_URL = 'https://www.wslawncareservicesllc.com/customerexperience';

function setupCompletedNotify() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'notifyTick') ScriptApp.deleteTrigger(t); });
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('NOTIFY_ROW')) {        // first time: start after the newest existing row
    var t = SpreadsheetApp.openById(SA_EVENTS_SHEET_ID).getSheetByName('Events');
    props.setProperty('NOTIFY_ROW', String(t ? t.getLastRow() : 1));
  }
  if (!props.getProperty('NOTIFY_MODE')) props.setProperty('NOTIFY_MODE', 'off');
  ScriptApp.newTrigger('notifyTick').timeBased().everyMinutes(5).create();
  Logger.log('Mode: ' + props.getProperty('NOTIFY_MODE') + '. ' + notifyTick());
}

function nNorm_(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
function nStreet_(s) { return nNorm_(String(s || '').split(',')[0]); }        // "5780 Palm St, Titusville" -> "5780palmst"
function nPhone_(s) {                                                          // -> +1XXXXXXXXXX or ''
  var d = String(s || '').replace(/\D/g, '');
  if (d.length === 11 && d.charAt(0) === '1') d = d.slice(1);
  return d.length === 10 ? '+1' + d : '';
}
function nDate_(iso) { var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[2] + '/' + m[3] + '/' + m[1] : ''; }

// Master Job List rows -> { byKey: 'client|street' -> {email, phone}, byName: client -> [{email, phone, street}] }
function nContacts_() {
  var sh = SpreadsheetApp.openById(NOTIFY_JOBS_SHEET_ID).getSheetByName('Jobs');
  var v = sh.getDataRange().getValues(), h = v[0], ix = function (n) { return h.indexOf(n); };
  var c = ix('Client'), e = ix('Email'), p = ix('Phone'), a = ix('Address 1');
  var byKey = {}, byName = {};
  for (var i = 1; i < v.length; i++) {
    var name = nNorm_(v[i][c]); if (!name) continue;
    var rec = { email: String(v[i][e] || '').trim(), phone: nPhone_(v[i][p]), street: nStreet_(v[i][a]) };
    if (!rec.email && !rec.phone) continue;
    var k = name + '|' + rec.street;
    if (!byKey[k] || (!byKey[k].phone && rec.phone) || (!byKey[k].email && rec.email)) byKey[k] = { email: rec.email || (byKey[k] || {}).email || '', phone: rec.phone || (byKey[k] || {}).phone || '' };
    (byName[name] = byName[name] || []).push(rec);
  }
  return { byKey: byKey, byName: byName };
}
function nFind_(book, client, address) {
  var name = nNorm_(client), street = nStreet_(address);
  if (book.byKey[name + '|' + street]) return book.byKey[name + '|' + street];
  var list = book.byName[name] || [], streets = {};
  list.forEach(function (r) { streets[r.street] = 1; });
  if (list.length && Object.keys(streets).length === 1) return { email: list[0].email, phone: list[0].phone };   // one address only for that name
  return null;
}

function nLog_(id, status, extra) {
  var f = function (s) { return { stringValue: String(s == null ? '' : s) }; };
  var fields = { jobId: f(id), status: f(status), at: f(new Date().toISOString()) };
  Object.keys(extra || {}).forEach(function (k) { fields[k] = f(extra[k]); });
  api_(FS + '/notifyLog/' + encodeURIComponent(id), { method: 'patch', payload: { fields: fields } });
}
function nState_(id) {                                    // '' = never seen, else the logged status ('email sent', 'sent', ...)
  var r = api_(FS + '/notifyLog/' + encodeURIComponent(id));
  if (r.code !== 200) return '';
  try { return String(r.body.fields.status.stringValue || 'seen'); } catch (e) { return 'seen'; }
}

// The email. d = {firstName, address, date, summary:[ 'We cut your Zoysia at 2.00 inches', ... ], note, photoUrls:[...]}
function nEmailHtml_(d) {
  var esc = function (x) { return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var rows = (d.summary || []).map(function (l) { return '<li style="margin:4px 0">' + esc(l) + '</li>'; }).join('');
  return '<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#222">' +
    '<h2 style="color:#21A348;margin:0 0 8px">WS Lawn Care Services</h2>' +
    '<p>Hello ' + esc(d.firstName) + ',</p>' +
    '<p>We just completed work on your property' + (d.address ? ' at <b>' + esc(d.address) + '</b>' : '') + (d.date ? ' on ' + esc(d.date) : '') +
    '. Feel free to contact us with any questions or concerns.</p>' +
    '<p><a href="' + NOTIFY_REVIEW_URL + '" style="background:#21A348;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block">How Did We Do?</a></p>' +
    (rows || d.note ? '<div style="background:#eef8f0;border-left:4px solid #21A348;padding:10px 14px;margin:16px 0"><b>Visit Summary</b>' +
      (rows ? '<ul style="margin:8px 0;padding-left:20px">' + rows + '</ul>' : '') + (d.note ? '<p style="margin:6px 0">' + esc(d.note) + '</p>' : '') + '</div>' : '') +
    ((d.photoUrls || []).length ? '<p>Photos from today\'s visit are attached.</p>' : '') +
    '<p>Thank you for your business!<br>WS Lawn Care Services<br>321.209.0668 &middot; support@wslawncareservicesllc.com</p></div>';
}
function nSendEmail_(to, d) {
  var attach = [];
  (d.photoUrls || []).forEach(function (u, i) {
    try { var r = UrlFetchApp.fetch(u, { muteHttpExceptions: true }); if (r.getResponseCode() === 200) attach.push(r.getBlob().setName('WS-visit-photo-' + (i + 1) + '.jpg')); } catch (e) {}
  });
  MailApp.sendEmail({ to: to, subject: 'Your visit report from WS Lawn Care Services', htmlBody: nEmailHtml_(d),
    body: 'We just completed work on your property. Contact us at 321.209.0668.', name: 'WS Lawn Care Services',
    replyTo: 'support@wslawncareservicesllc.com', attachments: attach });
}

function notifyTick() {
  var props = PropertiesService.getScriptProperties(), mode = String(props.getProperty('NOTIFY_MODE') || 'off').toLowerCase();
  if (mode !== 'test' && mode !== 'live') return 'Notify is off.';
  var hook = props.getProperty('EVERYCHAT_WEBHOOK'); if (!hook) return 'No EVERYCHAT_WEBHOOK property.';
  var lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) return 'Busy.';
  try {
    var t = SpreadsheetApp.openById(SA_EVENTS_SHEET_ID).getSheetByName('Events');
    if (!t) return 'No Events tab.';
    var last = t.getLastRow(), from = Number(props.getProperty('NOTIFY_ROW') || last);
    if (last <= from) return 'No new events.';
    var v = t.getRange(from + 1, 1, last - from, 13).getValues(), book = null, sent = 0, skipped = 0, today = new Date();
    var testPhone = nPhone_(props.getProperty('NOTIFY_TEST_PHONE')), testEmail = String(props.getProperty('NOTIFY_TEST_EMAIL') || '').trim();
    if (mode === 'test' && !testPhone && !testEmail) return 'Test mode needs NOTIFY_TEST_PHONE or NOTIFY_TEST_EMAIL.';
    for (var i = 0; i < v.length; i++) {
      var r = v[i], status = String(r[1]).trim(), id = String(r[2]).trim();
      if (!/^complete/i.test(status) || !id) continue;
      var st = nState_(id);
      if (st && st !== 'email sent') continue;                    // finished already; 'email sent' = email went, text still to do
      var done = saIso_(r[8]) || saIso_(r[7]);
      if (done && (today - new Date(done + 'T12:00:00')) / 86400000 > NOTIFY_MAX_AGE_DAYS) { nLog_(id, 'too old', { client: r[3] }); skipped++; continue; }
      book = book || nContacts_();
      var hit = nFind_(book, r[3], r[4]), client = String(r[3] || '').trim();
      if (!hit) { nLog_(id, 'no contact', { client: client, address: r[4] }); skipped++; continue; }
      var first = client.indexOf(',') > -1 ? client.split(',')[1].trim().split(' ')[0] : client.split(' ')[0];
      var body = {
        jobId: id, client: client, firstName: first, address: String(r[4] || ''), service: String(r[5] || ''), crew: String(r[6] || ''),
        date: nDate_(done) || Utilities.formatDate(today, SA_TZ, 'MM/dd/yyyy'),
        phone: mode === 'test' ? testPhone : hit.phone, email: mode === 'test' ? testEmail : hit.email, mode: mode
      };
      if (!body.phone && !body.email) { nLog_(id, 'no contact', { client: client, address: r[4] }); skipped++; continue; }
      if (body.email && st !== 'email sent') { nSendEmail_(body.email, body); nLog_(id, 'email sent', { client: client, address: r[4] }); }
      if (body.phone || body.email) {                                 // EveryChat: text only (matches the contact by phone or email)
        var res = UrlFetchApp.fetch(hook, { method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true });
        var code = res.getResponseCode();
        if (code < 200 || code >= 300) throw new Error('EveryChat webhook ' + code + ' ' + String(res.getContentText()).slice(0, 200));   // row stays unread, retries (email is not re-sent)
      }
      nLog_(id, mode === 'test' ? 'sent (test)' : 'sent', { client: client, address: r[4] });
      sent++;
    }
    props.setProperty('NOTIFY_ROW', String(last));
    return 'Sent ' + sent + ', skipped ' + skipped + ' of ' + v.length + ' new event row(s).';
  } finally { lock.releaseLock(); }
}
