/**
 * WS-CompletedNotify.gs  -  add as a file in the "WS Push Relay" Apps Script project (next to WS-SAEvents.gs).
 * When the crew taps "Send report to customer" on the Crew page (the visit gets rep.status = "ready"), this finds the
 * customer's phone and email in the "WS Master Job List" sheet, then (1) sends the customer the visit-report EMAIL
 * itself from this Google account (so it can carry the after photos as real attachments) and (2) POSTs one small
 * JSON message to an EveryChat "Webhook Received" automation, which sends the TEXT. It replaces the old Zapier step.
 * The EveryChat automation must have a Send Text step only (no Send Email step), or customers get two emails, and
 * "Prevent duplicate enrollments" must be OFF there (the same customer is texted after every visit).
 *
 * SAFE BY DEFAULT: nothing is sent until you choose a mode.
 *   NOTIFY_MODE = off   (default)  does nothing.
 *   NOTIFY_MODE = test            sends every message to YOUR phone/email only (NOTIFY_TEST_PHONE / NOTIFY_TEST_EMAIL).
 *   NOTIFY_MODE = live            sends to the real customer.
 * The webhook address is a secret: it lives only in Script properties (EVERYCHAT_WEBHOOK), never in the repo.
 *
 * SETUP (Project Settings > Script properties): EVERYCHAT_WEBHOOK, NOTIFY_MODE=test, NOTIFY_TEST_PHONE, NOTIFY_TEST_EMAIL.
 * Then pick  setupCompletedNotify  and Run once (it starts a 5-minute check). Each visit is sent at most once
 * (record: Firestore notifyLog/v-{visitId}). Customers it cannot match are marked "nocontact" on the visit, never guessed.
 */
var NOTIFY_JOBS_SHEET_ID = '1lrpevxZVOID322cxLzQzxuV-A5lJ12MsfGPO045ALDY';   // WS Master Job List (tab "Jobs")
var NOTIFY_REVIEW_URL = 'https://www.wslawncareservicesllc.com/customerexperience';

function setupCompletedNotify() {
  ScriptApp.getProjectTriggers().forEach(function (t) { var h = t.getHandlerFunction(); if (h === 'notifyTick' || h === 'reportTick') ScriptApp.deleteTrigger(t); });
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('NOTIFY_MODE')) props.setProperty('NOTIFY_MODE', 'off');
  ScriptApp.newTrigger('reportTick').timeBased().everyMinutes(5).create();
  Logger.log('Mode: ' + props.getProperty('NOTIFY_MODE') + '. ' + reportTick());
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

// Firestore REST value -> plain JS
function nVal_(v) {
  if (!v) return '';
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(nVal_);
  if ('mapValue' in v) { var o = {}, f = v.mapValue.fields || {}; Object.keys(f).forEach(function (k) { o[k] = nVal_(f[k]); }); return o; }
  return '';
}

// Links in the email. Leave '' to hide a link.
var NOTIFY_LOGO_URL = 'https://app.wslawncareservicesllc.com/icons/icon-192.png';
var NOTIFY_WEED_URL = '';                      // estimate links are hidden until they have a new home
var NOTIFY_HEDGE_URL = '';
var NOTIFY_ASK_URL = 'sms:+13212090668';        // opens the customer's text app to our business number
var NOTIFY_SHORT = 'https://app.wslawncareservicesllc.com';

// The email, laid out like the old crew-form email. d = {firstName, address, date, rep:{grass,height,dir,weed,hedges,perim,pet,note}, photoUrls:[...]}
function nEmailHtml_(d) {
  var esc = function (x) { return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var r = d.rep || {}, G = '#21A348';
  var q = function (t) { return '<div style="color:' + G + ';font-weight:bold;font-size:13px;margin:14px 0 3px">' + esc(t) + '</div>'; };
  var ans = function (icon, t) { return '<div style="font-size:13px;margin:2px 0">' + icon + ' ' + esc(t) + '</div>'; };
  var link = function (u, t) { return u ? '<div style="font-size:12px;margin:3px 0">&#128073; <a href="' + u + '" style="color:#1a56c4">' + esc(t) + '</a></div>' : ''; };
  var yn = function (v) { return v === 'Yes' ? ans('&#10004;&#65039;', 'Yes') : v === 'Next Visit' ? ans('&#128284;', 'Next Visit') : v === 'N/A' ? ans('', 'N/A') : ''; };
  var sum = '';
  if (r.grass || r.height) sum += '<div style="color:' + G + ';font-weight:bold;font-size:13px">We Cut Your ' + esc(r.grass || 'Lawn') + (r.height ? ' at ' + esc(r.height) + ' inches' : '') + '</div>';
  if (r.soil) sum += '<div style="font-size:13px;margin-top:3px">Soil Temps ' + esc(r.soil) + '&deg;F</div>';
  if (r.dir) sum += '<div style="font-size:13px;margin-top:3px">Mowing direction: ' + esc(r.dir) + '</div>';
  if (r.weed) sum += q('Applied Weed Control?') + yn(r.weed) + (r.weed !== 'N/A' ? link(NOTIFY_WEED_URL, 'Click Here For Estimate Price Weed Control') : '');
  if (r.hedges) sum += q('Trimmed Hedges/Limbs?') + yn(r.hedges) + (r.hedges !== 'N/A' ? link(NOTIFY_HEDGE_URL, 'Click Here For Estimate Price Hedges/Shrubs Trimming') : '');
  if (r.perim) sum += q('Walked perimeter for leaks, vandalism, or anything unusual?') + (r.perim === 'Clear' ? ans('&#10004;&#65039;', 'Clear') : ans('&#10060;', 'Issue found'));
  if (r.pet === '1st Notice') sum += q('Pet waste on property?') + ans('&#9888;&#65039;', '1st Notice. Please keep the yard clear for our crew.');
  if (r.note) sum += '<div style="color:' + G + ';font-weight:bold;font-style:italic;font-size:14px;margin:16px 0 3px">Overall, need to communicate</div><div style="font-size:13px">&#128073; ' + esc(r.note).replace(/\n/g, '<br>') + '</div>';
  var hr = '<div style="border-top:2px solid ' + G + ';margin:16px 0"></div>';
  return '<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#222;background:#fff;padding:10px">' +
    (NOTIFY_LOGO_URL ? '<div style="text-align:center"><img src="' + NOTIFY_LOGO_URL + '" width="90" height="90" alt="WS Lawn Care Services" style="border-radius:12px"></div>' : '<h2 style="color:' + G + ';text-align:center">WS Lawn Care Services</h2>') +
    '<p style="font-size:14px">Hello ' + esc(d.firstName) + ',</p>' +
    '<p style="font-size:14px">We just completed work on your property' + (d.address ? ' at <b>' + esc(d.address) + '</b>' : '') + (d.date ? ' on ' + esc(d.date) : '') + '. Feel free to contact us with any questions or concerns.</p>' +
    '<p style="text-align:center"><a href="' + NOTIFY_REVIEW_URL + '" style="background:#1e6b2e;color:#fff;padding:10px 20px;border-radius:4px;text-decoration:none;display:inline-block;font-size:13px;font-weight:bold">How Did We Do?</a></p>' +
    (sum ? hr + '<div style="text-align:center;color:' + G + ';font-weight:bold;font-size:20px;margin-bottom:6px">Visit Summary</div>' + sum : '') +
    ((d.photoUrls || []).length ? '<p style="font-size:13px;margin-top:16px">&#128247; Photos from today\'s visit are attached.</p>' : '') +
    hr + '<div style="color:' + G + ';font-weight:bold;font-size:14px">Anything You Need To Tell Us?</div>' +
    '<div style="font-size:12px;margin:3px 0 10px">Feel free to reach out to us here with any special request including additional services.</div>' +
    '<a href="' + NOTIFY_ASK_URL + '" style="background:#1e6b2e;color:#fff;padding:10px 18px;border-radius:4px;text-decoration:none;display:inline-block;font-size:13px;font-weight:bold">Ask Us Here!</a>' +
    '<div style="margin:18px 0 8px"><img src="' + NOTIFY_SHORT + '/email/grass.png" width="560" alt="" style="width:100%;max-width:560px;height:auto;display:block"></div>' +
    '<p style="font-size:12px;color:#555">WS Lawn Care Services, LLC &middot; 321.209.0668 &middot; support@wslawncareservicesllc.com</p></div>';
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
// Public photo page: the text links to NOTIFY_SHORT/v/?k=CODE. Doc id = random unguessable code; reused if the visit retries.
function nGallery_(visitId, first, photos, date, address) {
  var key = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'gal|' + visitId + '|' + PROJECT_ID + '|' + (PropertiesService.getScriptProperties().getProperty('GALLERY_SALT') || (function () { var s = Utilities.getUuid(); PropertiesService.getScriptProperties().setProperty('GALLERY_SALT', s); return s; })()))).replace(/[^A-Za-z0-9]/g, '').slice(0, 10);
  var f = function (x) { return { stringValue: String(x == null ? '' : x) }; };
  api_(FS + '/galleries/' + key, { method: 'patch', payload: { fields: { first: f(first), date: f(date), address: f(String(address || '').split(',')[0]),
    photos: { arrayValue: { values: photos.map(f) } }, at: f(new Date().toISOString()) } } });
  return key;
}
function nPatchRep_(id, fields) {                          // change only some keys inside visits/{id}.rep
  var mask = Object.keys(fields).map(function (k) { return 'updateMask.fieldPaths=rep.' + k; }).join('&'), f = {};
  Object.keys(fields).forEach(function (k) { f[k] = { stringValue: String(fields[k]) }; });
  api_(FS + '/visits/' + encodeURIComponent(id) + '?' + mask, { method: 'patch', payload: { fields: { rep: { mapValue: { fields: f } } } } });
}

// Every 5 minutes: visits the crew marked "Send report to customer" (rep.status = ready) go out once.
function reportTick() {
  var props = PropertiesService.getScriptProperties(), mode = String(props.getProperty('NOTIFY_MODE') || 'off').toLowerCase();
  if (mode !== 'test' && mode !== 'live') return 'Notify is off.';
  var hook = props.getProperty('EVERYCHAT_WEBHOOK'); if (!hook) return 'No EVERYCHAT_WEBHOOK property.';
  var testPhone = nPhone_(props.getProperty('NOTIFY_TEST_PHONE')), testEmail = String(props.getProperty('NOTIFY_TEST_EMAIL') || '').trim();
  if (mode === 'test' && !testPhone && !testEmail) return 'Test mode needs NOTIFY_TEST_PHONE or NOTIFY_TEST_EMAIL.';
  var lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) return 'Busy.';
  try {
    var qr = api_(FS + ':runQuery', { method: 'post', payload: { structuredQuery: { from: [{ collectionId: 'visits' }],
      where: { fieldFilter: { field: { fieldPath: 'rep.status' }, op: 'EQUAL', value: { stringValue: 'ready' } } }, limit: 25 } } });
    if (qr.code !== 200) return 'Query failed ' + qr.code;
    var rows = qr.body; if (typeof rows === 'string') { try { rows = JSON.parse(rows); } catch (e) { rows = []; } } if (!Array.isArray(rows)) rows = rows && rows.error ? (function () { throw new Error('Query error: ' + JSON.stringify(rows.error).slice(0, 200)); })() : [];
    var docs = rows.filter(function (x) { return x.document; }).map(function (x) { return x.document; });
    if (!docs.length) return 'No reports waiting.';
    var book = nContacts_(), sent = 0, skipped = 0, today = new Date();
    docs.forEach(function (doc) {
      var id = doc.name.split('/').pop(), v = {};
      Object.keys(doc.fields || {}).forEach(function (k) { v[k] = nVal_(doc.fields[k]); });
      var r = v.rep || {}, logId = 'v-' + id, st = nState_(logId);
      if (st === 'sent' || st === 'sent (test)') { nPatchRep_(id, { status: mode === 'test' ? 'tested' : 'sent' }); return; }
      var hit = nFind_(book, v.client, v.address) || (mode === 'test' ? { email: '', phone: '' } : null), client = String(v.client || '').trim();   // test mode still sends to YOU when the customer isn't matched
      if (!hit) { nLog_(logId, 'no contact', { client: client, address: v.address }); nPatchRep_(id, { status: 'nocontact' }); skipped++; return; }
      var after = client.indexOf(',') > -1 ? client.split(',')[1].trim() : '', biz = /^(llc|inc|co|corp|ltd|l\.l\.c)\b/i.test(after);
      var first = biz ? client.split(',')[0].trim() : after ? after.split(' ')[0] : client.split(' ')[0];
      var photos = (r.photos || []).filter(Boolean);
      var galleryKey = photos.length ? nGallery_(id, first, photos, nDate_(v.date) || Utilities.formatDate(today, SA_TZ, 'MM/dd/yyyy'), v.address) : '';
      var body = {
        jobId: id, client: client, firstName: first, address: String(v.address || ''), service: String(v.service || ''), crew: String(v.byName || ''),
        date: nDate_(v.date) || Utilities.formatDate(today, SA_TZ, 'MM/dd/yyyy'),
        phone: mode === 'test' ? testPhone : hit.phone, email: mode === 'test' ? testEmail : hit.email, mode: mode,
        rep: r, photoUrls: photos,
        photoLine: galleryKey ? ('See your visit photos: ' + NOTIFY_SHORT + '/v/?k=' + galleryKey) : ''
      };
      if (!body.phone && !body.email) { nLog_(logId, 'no contact', { client: client, address: v.address }); nPatchRep_(id, { status: 'nocontact' }); skipped++; return; }
      if (body.email && st !== 'email sent') { nSendEmail_(body.email, body); nLog_(logId, 'email sent', { client: client, address: v.address }); }
      if (body.phone) {                                             // EveryChat: text only
        var res = UrlFetchApp.fetch(hook, { method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true });
        var code = res.getResponseCode();
        if (code < 200 || code >= 300) throw new Error('EveryChat webhook ' + code + ' ' + String(res.getContentText()).slice(0, 200));   // stays "ready", retries (email is not re-sent)
      }
      nLog_(logId, mode === 'test' ? 'sent (test)' : 'sent', { client: client, address: v.address });
      nPatchRep_(id, { status: mode === 'test' ? 'tested' : 'sent', sentAt: new Date().toISOString() });
      sent++;
    });
    return 'Sent ' + sent + ', skipped ' + skipped + ' of ' + docs.length + ' waiting report(s).';
  } finally { lock.releaseLock(); }
}

// One-click test: sends a sample visit report to NOTIFY_TEST_EMAIL and a sample webhook (text) to NOTIFY_TEST_PHONE only. Never touches customers.
function testCompletedNotify() {
  var props = PropertiesService.getScriptProperties(), hook = props.getProperty('EVERYCHAT_WEBHOOK');
  var phone = nPhone_(props.getProperty('NOTIFY_TEST_PHONE')), email = String(props.getProperty('NOTIFY_TEST_EMAIL') || '').trim();
  if (!hook) throw new Error('Set the EVERYCHAT_WEBHOOK script property first.');
  if (!phone && !email) throw new Error('Set NOTIFY_TEST_PHONE and/or NOTIFY_TEST_EMAIL first.');
  var d = { jobId: 'TEST-' + Date.now(), client: 'Test Customer', firstName: 'Willie', address: '123 Test St, Titusville', service: 'Lawn Maintenance',
    crew: 'Test', date: Utilities.formatDate(new Date(), SA_TZ, 'MM/dd/yyyy'), phone: phone, email: email, mode: 'test',
    rep: { grass: 'Bahia', height: '3.00', soil: 64, dir: '12 to 6', weed: 'Yes', hedges: 'Next Visit', perim: 'Clear', pet: 'Clear', note: 'This is a test message.' }, photoUrls: [], photoLine: '' };
  if (email) nSendEmail_(email, d);
  var res = UrlFetchApp.fetch(hook, { method: 'post', contentType: 'application/json', payload: JSON.stringify(d), muteHttpExceptions: true });
  Logger.log('Email ' + (email ? 'sent' : 'skipped') + '; webhook HTTP ' + res.getResponseCode() + ' ' + String(res.getContentText()).slice(0, 200));
}
