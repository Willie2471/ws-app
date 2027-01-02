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
var NOTIFY_POLICY_URL = 'https://app.wslawncareservicesllc.com/policy/pet-waste-policy.pdf';   // Pet Waste & Property Readiness Policy (also attached to notice emails)
var NOTIFY_SHORT = 'https://app.wslawncareservicesllc.com';
var NOTIFY_ASK_URL = NOTIFY_SHORT + '/ask/';      // small page with Text / Call buttons (email apps like Gmail block sms: links)

// The email, laid out like the old crew-form email. d = {firstName, address, date, rep:{grass,height,dir,weed,hedges,perim,pet,note}, photoUrls:[...]}
function nPetLevel_(v) { return v === '1st Notice' ? 1 : v === '2nd Notice' ? 2 : v === 'Final Notice' ? 3 : 0; }
function nEmailHtml_(d) {
  var esc = function (x) { return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var r = d.rep || {}, G = '#21A348';
  var q = function (t) { return '<div style="color:' + G + ';font-weight:bold;font-size:13px;margin:14px 0 3px">' + esc(t) + '</div>'; };
  var ans = function (icon, t) { return '<div style="font-size:13px;margin:2px 0">' + icon + ' ' + esc(t) + '</div>'; };
  var link = function (u, t) { return u ? '<div style="font-size:12px;margin:3px 0">&#128073; <a href="' + u + '" style="color:#1a56c4">' + esc(t) + '</a></div>' : ''; };
  var yn = function (v) { return v === 'Yes' ? ans('&#10004;&#65039;', 'Yes') : v === 'Next Visit' ? ans('&#128284;', 'Next Visit') : v === 'N/A' ? ans('', 'N/A') : ''; };
  var sum = '';
  if (r.grass || r.height) sum += '<div style="color:' + G + ';font-weight:bold;font-size:13px">We Cut Your ' + esc(r.grass || 'Lawn') + (r.height ? ' at ' + esc(r.height) + ' inches' : '') + '</div>';
  var gl = function (t) { return '<div style="color:' + G + ';font-weight:bold;font-size:13px;margin-top:3px">' + t + '</div>'; };
  if (r.soil) sum += gl('Soil Temps ' + esc(r.soil) + '&deg;F');
  if (r.weather) sum += gl('Weather Conditions: ' + esc(r.weather));
  var crew = (d.crewNames || []).map(function (n) { n = String(n || '').trim(); return n.charAt(0).toUpperCase() + n.slice(1); }).filter(Boolean);
  if (crew.length) sum += gl('Your Crew Today Was ' + esc(crew.length > 1 ? crew.slice(0, -1).join(', ') + ' and ' + crew[crew.length - 1] : crew[0]));
  // weed control and hedges only show when they were done or are coming next visit (those are paid services); N/A and blank stay out
  if (r.weed === 'Yes' || r.weed === 'Next Visit') sum += q('Applied Weed Control?') + yn(r.weed) + link(NOTIFY_WEED_URL, 'Click Here For Estimate Price Weed Control');
  if (r.hedges === 'Yes' || r.hedges === 'Next Visit') sum += q('Trimmed Hedges/Limbs?') + yn(r.hedges) + link(NOTIFY_HEDGE_URL, 'Click Here For Estimate Price Hedges/Shrubs Trimming');
  if (r.perim) sum += q('Walked perimeter for leaks, vandalism, or anything unusual?') + (r.perim === 'Clear' ? ans('&#10004;&#65039;', 'Clear') : ans('&#10060;', 'Issue found') + (r.perimNote ? '<div style="font-size:13px;margin:2px 0 2px 22px">' + esc(r.perimNote).replace(/\n/g, '<br>') + '</div>' : ''));
  var pn = nPetLevel_(r.pet);
  if (pn) {
    var words = ['', '1st Notice. Please keep the yard clear of pet waste before our crew arrives.', '2nd Notice. Pet waste was found again. Please keep the yard clear before our crew arrives.',
      'FINAL NOTICE. If pet waste is present at our next visit, our crew will bypass the affected area or reschedule service, and a trip fee equal to your per-cut price may apply.'];
    sum += q('Pet waste on property?') + ans('&#9888;&#65039;', words[pn]) +
      '<div style="margin:8px 0"><a href="' + NOTIFY_POLICY_URL + '" style="background:#1e6b2e;color:#fff;padding:8px 16px;border-radius:4px;text-decoration:none;display:inline-block;font-size:12px;font-weight:bold">&#128062; View Our Pet Waste Policy</a></div>';
  }
  if (r.note) sum += '<div style="color:' + G + ';font-weight:bold;font-style:italic;font-size:14px;margin:16px 0 3px">Overall, need to communicate</div><div style="font-size:13px">&#128073; ' + esc(r.note).replace(/\n/g, '<br>') + '</div>';
  var hr = '<div style="border-top:2px solid ' + G + ';margin:16px 0"></div>';
  return '<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#222;background:#fff;padding:10px">' +
    (NOTIFY_LOGO_URL ? '<div style="text-align:center"><img src="' + NOTIFY_LOGO_URL + '" width="90" height="90" alt="WS Lawn Care Services" style="border-radius:12px"></div>' : '<h2 style="color:' + G + ';text-align:center">WS Lawn Care Services</h2>') +
    '<p style="font-size:14px">Hello ' + esc(d.firstName) + ',</p>' +
    '<p style="font-size:14px">We just completed work on your property' + (d.address ? ' at <b>' + esc(d.address) + '</b>' : '') + (d.date ? ' on ' + esc(d.date) : '') + '. Feel free to contact us with any questions or concerns.</p>' +
    (sum ? hr + '<div style="text-align:center;color:' + G + ';font-weight:bold;font-size:20px;margin-bottom:6px">Visit Summary</div>' + sum : '') +
    ((d.photoUrls || []).length && d.galleryKey ? '<p style="font-size:13px;margin-top:16px;text-align:center">&#128247; Photos from today\'s visit are ready to view.</p><p style="text-align:center;margin:10px 0"><a href="' + NOTIFY_SHORT + '/v/?k=' + d.galleryKey + '&c=e" style="background:#1e6b2e;color:#fff;padding:10px 20px;border-radius:4px;text-decoration:none;display:inline-block;font-size:13px;font-weight:bold">View Your Visit Photos</a></p>' : '') +
    hr + '<div style="color:' + G + ';font-weight:bold;font-size:14px">Anything You Need To Tell Us?</div>' +
    '<div style="font-size:12px;margin:3px 0 10px">Feel free to reach out to us here with any special request including additional services.</div>' +
    '<a href="' + NOTIFY_ASK_URL + (d.address ? '#' + String(d.address).split(',')[0].replace(/[^A-Za-z0-9 ]/g, '').split(' ').join('_') : '') + '" style="background:#1e6b2e;color:#fff;padding:10px 18px;border-radius:4px;text-decoration:none;display:inline-block;font-size:13px;font-weight:bold">Ask Us Here!</a>' +
    '<div style="margin:18px 0 8px"><img src="' + NOTIFY_SHORT + '/email/grass.png" width="560" alt="" style="width:100%;max-width:560px;height:auto;display:block"></div>' +
    '<p style="font-size:12px;color:#555">WS Lawn Care Services, LLC &middot; 321.209.0668 &middot; support@wslawncareservicesllc.com</p></div>';
}
// Test mode only: a unique time tag on email subjects so Gmail does not fold each test into an old conversation. In live mode this returns '' (customers see the plain subject), so nothing needs changing at go-live.
function nTestTag_() {
  if (String(PropertiesService.getScriptProperties().getProperty('NOTIFY_MODE') || 'off').toLowerCase() !== 'test') return '';
  return '[TEST ' + Utilities.formatDate(new Date(), 'America/New_York', 'h:mm:ss a') + '] ';
}
function nSendEmail_(to, d) {
  var attach = [];
  // Photos are no longer attached: the tracked 'View Your Visit Photos' button is how the customer sees them (and how the app knows).
  if (nPetLevel_((d.rep || {}).pet)) {
    try { var pr = UrlFetchApp.fetch(NOTIFY_POLICY_URL, { muteHttpExceptions: true }); if (pr.getResponseCode() === 200) attach.push(pr.getBlob().setName('WS Lawn Care Pet Waste Policy.pdf')); } catch (e) {}
  }
  MailApp.sendEmail({ to: to, subject: nTestTag_() + 'Your visit report from WS Lawn Care Services', htmlBody: nEmailHtml_(d),
    body: 'We just completed work on your property. Contact us at 321.209.0668.', name: 'WS Lawn Care Services',
    replyTo: 'support@wslawncareservicesllc.com', attachments: attach });
}
// Public photo page: the text links to NOTIFY_SHORT/v/?k=CODE. Doc id = random unguessable code; reused if the visit retries.
function nGallery_(visitId, first, photos, date, address) {
  if (!PropertiesService.getScriptProperties().getProperty('GALLERY_SALT')) PropertiesService.getScriptProperties().setProperty('GALLERY_SALT', Utilities.getUuid());
  var key = nGalKey_(visitId);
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

/* ---- Pet waste warning ticket (Sandra; Willie instead while NOTIFY_MODE is test). Needs api_, FS, users_ from Code.gs. ---- */
function pwFields_(o) {
  var f = {};
  Object.keys(o).forEach(function (k) {
    var v = o[k];
    f[k] = typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : v instanceof Date ? { timestampValue: v.toISOString() } :
      Array.isArray(v) ? { arrayValue: { values: v.map(function (x) { return { stringValue: String(x) }; }) } } : { stringValue: String(v) };
  });
  return { fields: f };
}
function pwUser_(first) {
  var users = users_(), re = new RegExp('^' + first, 'i'), hit = null;
  Object.keys(users).forEach(function (id) { if (!hit && re.test(String(users[id].name || users[id].displayName || '').trim())) hit = id; });
  return hit;
}
function nPetTicket_(visitId, v, r, isTest) {
  var lvl = nPetLevel_(r.pet), label = ['', '1st Notice', '2nd Notice', 'Final Notice'][lvl], client = String(v.client || '').trim();
  var base = FS.replace(/^https:\/\/firestore\.googleapis\.com\/v1\//, '');
  var c = api_(FS + ':commit', { method: 'post', payload: { writes: [{ transform: { document: base + '/counters/tickets', fieldTransforms: [{ fieldPath: 'n', increment: { integerValue: '1' } }] } }] } });
  if (c.code !== 200) throw new Error('ticket counter ' + c.code);
  var n = Number(JSON.parse(c.body).writeResults[0].transformResults[0].integerValue), code = 'WS-' + ('0000' + n).slice(-4), now = new Date();
  var owner = pwUser_('Sandra');
  var title = (isTest ? '(TEST) ' : '') + 'Pet Waste Warning - ' + label + ' - ' + client;
  var desc = ['Customer: ' + client, 'Address: ' + (v.address || ''), 'Notice sent: ' + label, 'Visit: ' + (v.date || '') + (v.byName ? ' (crew: ' + v.byName + ')' : ''),
    'Crew note: ' + (r.note || '(none)'), '',
    'The customer was emailed this notice with the Pet Waste & Property Readiness Policy attached.',
    lvl >= 3 ? 'NEXT STEP: this was the FINAL notice. Call the customer. If waste is present at the next visit the crew bypasses the area or reschedules, and a trip fee equal to the per-cut price may apply.'
      : 'NEXT STEP: nothing needed unless the customer calls. The next notice is allowed only after this one.'].join('\n');
  var t = api_(FS + '/tickets', { method: 'post', payload: pwFields_({ number: n, code: code, title: title, category: 'Field Issue', priority: lvl >= 3 ? 'high' : 'normal', status: 'open', description: desc, photos: [],
    createdBy: 'pet-waste-auto', createdByName: 'Pet Waste Warning (automatic)', assignedTo: owner || '', assignees: owner ? [owner] : [], source: 'petwaste', createdAt: now, updatedAt: now }) });
  if (t.code !== 200) throw new Error('ticket write ' + t.code + ' ' + String(t.body).slice(0, 200));
  var text = '\uD83C\uDFAB ' + code + ' opened by Pet Waste Warning (automatic): ' + title;
  api_(FS + '/conversations/tickets/messages', { method: 'post', payload: pwFields_({ uid: 'pet-waste-auto', name: 'Pet Waste Warning (automatic)', text: text, system: true, createdAt: now }) });
  api_(FS + '/conversations/tickets?updateMask.fieldPaths=lastMessageAt&updateMask.fieldPaths=lastMessageBy&updateMask.fieldPaths=lastMessageText',
    { method: 'patch', payload: pwFields_({ lastMessageAt: now, lastMessageBy: 'pet-waste-auto', lastMessageText: text.slice(0, 120) }) });
  return code;
}

var RPT_HOLD_MIN = 10;   // a finished visit's report waits this long before it goes out (the check runs every 5 minutes, so it leaves 10 to 15 minutes after Finish)
// Every 5 minutes: visits the crew marked "Send report to customer" (rep.status = ready) go out once.
function reportTick() {
  try { msgBounceCheck_(); } catch (e) { Logger.log('Bounce check: ' + e); }
  try { cnTick_(); } catch (e) { Logger.log('Customer notices: ' + e); }   // crew/office notices (WS-CustomerNotices.gs), rides this trigger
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
      var rdyMs = Date.parse(r.readyAt || ''); if (rdyMs && Date.now() - rdyMs < RPT_HOLD_MIN * 60000) return;   // held: the crew can still edit the report
      if (st === 'sent' || st === 'sent (test)') { nPatchRep_(id, { status: mode === 'test' ? 'tested' : 'sent' }); return; }
      var hit = nFind_(book, v.client, v.address) || (mode === 'test' ? { email: '', phone: '' } : null), client = String(v.client || '').trim();   // test mode still sends to YOU when the customer isn't matched
      if (!hit) { nLog_(logId, 'no contact', { client: client, address: v.address }); nPatchRep_(id, { status: 'nocontact' }); skipped++; return; }
      var after = client.indexOf(',') > -1 ? client.split(',')[1].trim() : '', biz = /^(llc|inc|co|corp|ltd|l\.l\.c)\b/i.test(after);
      var first = biz ? client.split(',')[0].trim() : after ? after.split(' ')[0] : client.split(' ')[0];
      var photos = (r.photos || []).filter(Boolean);
      var galleryKey = photos.length ? nGallery_(id, first, photos, nDate_(v.date) || Utilities.formatDate(today, SA_TZ, 'MM/dd/yyyy'), v.address) : '';
      var body = {
        jobId: id, client: client, firstName: first, address: String(v.address || ''), service: String(v.service || ''), crew: String(v.byName || ''), crewNames: Array.isArray(v.crewNames) && v.crewNames.length ? v.crewNames : (v.byName ? [String(v.byName)] : []),
        date: nDate_(v.date) || Utilities.formatDate(today, SA_TZ, 'MM/dd/yyyy'),
        phone: mode === 'test' ? testPhone : hit.phone, email: mode === 'test' ? testEmail : hit.email, mode: mode,
        rep: r, photoUrls: photos, petNotice: nPetLevel_(r.pet) ? r.pet : '',
        galleryKey: galleryKey,
        photoLine: galleryKey ? ('See your visit photos: ' + NOTIFY_SHORT + '/v/?k=' + galleryKey + '&c=t') : ''
      };
      if (!body.phone && !body.email) { nLog_(logId, 'no contact', { client: client, address: v.address }); nPatchRep_(id, { status: 'nocontact' }); skipped++; return; }
      if (body.email && st !== 'email sent') { nSendEmail_(body.email, body); nLog_(logId, 'email sent', { client: client, address: v.address }); }
      if (body.phone) {                                             // EveryChat: text only
        var res = UrlFetchApp.fetch(hook, { method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true });
        var code = res.getResponseCode();
        if (code < 200 || code >= 300) throw new Error('EveryChat webhook ' + code + ' ' + String(res.getContentText()).slice(0, 200));   // stays "ready", retries (email is not re-sent)
      }
      if (nPetLevel_(r.pet) && nState_('pw-' + id) !== 'ticket') {
        try { nPetTicket_(id, v, r, mode === 'test'); nLog_('pw-' + id, 'ticket', { client: client, address: v.address }); } catch (e) { Logger.log('Pet waste ticket failed: ' + e); }
      }
      nLog_(logId, mode === 'test' ? 'sent (test)' : 'sent', { client: client, address: v.address });
      var nowIso = new Date().toISOString();
      nPatchRep_(id, { status: mode === 'test' ? 'tested' : 'sent', sentAt: nowIso, galleryKey: galleryKey, emailStatus: body.email ? 'sent' : '', emailAt: body.email ? nowIso : '', emailTo: body.email || '', textStatus: body.phone ? 'sent' : '', textAt: body.phone ? nowIso : '', textTo: body.phone || '' });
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

/* ---- Message status: email "sent" -> "delivered" (no bounce after 30 min) or "bounced". Texts stay "sent" (EveryChat accepted it).
   "Viewed photos" is written by the customer photo page (v/index.html) onto galleries/{key}. Shown in Calendar > History. ---- */
function msgBounceCheck_() {
  var props = PropertiesService.getScriptProperties();
  if (Date.now() - (+props.getProperty('MSG_CHECK_AT') || 0) < 10 * 60000) return;
  props.setProperty('MSG_CHECK_AT', String(Date.now()));
  var qr = api_(FS + ':runQuery', { method: 'post', payload: { structuredQuery: { from: [{ collectionId: 'visits' }],
    where: { fieldFilter: { field: { fieldPath: 'rep.emailStatus' }, op: 'EQUAL', value: { stringValue: 'sent' } } }, limit: 50 } } });
  if (qr.code !== 200) return;
  var rows = qr.body; if (typeof rows === 'string') { try { rows = JSON.parse(rows); } catch (e) { rows = []; } }
  var docs = (Array.isArray(rows) ? rows : []).filter(function (x) { return x.document; }).map(function (x) { return x.document; });
  if (!docs.length) return;
  var bounced = '';
  GmailApp.search('from:(mailer-daemon OR postmaster) newer_than:4d', 0, 30).forEach(function (t) {
    t.getMessages().slice(0, 2).forEach(function (m) { bounced += ' ' + String(m.getPlainBody() || '').slice(0, 4000).toLowerCase(); });
  });
  docs.forEach(function (doc) {
    var id = doc.name.split('/').pop(), v = {};
    Object.keys(doc.fields || {}).forEach(function (k) { v[k] = nVal_(doc.fields[k]); });
    var r = v.rep || {}, to = String(r.emailTo || '').toLowerCase(), at = Date.parse(r.emailAt || '');
    if (!to || !at || Date.now() - at < 30 * 60000) return;
    nPatchRep_(id, { emailStatus: bounced.indexOf(to) > -1 ? 'bounced' : 'delivered' });
  });
}

/* ---- One-time backfill: reports sent before message status existed never saved their photo-page code on the visit.
   The code is derived from the visit id, so this recomputes it, keeps it only when that photo page really exists,
   and saves it as rep.galleryKey. Run msgBackfill by hand. Safe to run again. ---- */
function nGalKey_(visitId) {
  var salt = PropertiesService.getScriptProperties().getProperty('GALLERY_SALT'); if (!salt) return '';
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'gal|' + visitId + '|' + salt)).replace(/[^A-Za-z0-9]/g, '').slice(0, 10);
}
function msgBackfill() {
  var qr = api_(FS + ':runQuery', { method: 'post', payload: { structuredQuery: { from: [{ collectionId: 'visits' }],
    where: { fieldFilter: { field: { fieldPath: 'rep.status' }, op: 'IN', value: { arrayValue: { values: [{ stringValue: 'sent' }, { stringValue: 'tested' }] } } } }, limit: 200 } } });
  var rows = qr.body; if (typeof rows === 'string') { try { rows = JSON.parse(rows); } catch (e) { rows = []; } }
  if (!Array.isArray(rows)) return 'Query failed ' + qr.code;
  var fixed = 0, none = 0, had = 0;
  rows.forEach(function (x) {
    if (!x.document) return;
    var id = x.document.name.split('/').pop(), rep = (((x.document.fields || {}).rep || {}).mapValue || {}).fields || {};
    if (rep.galleryKey && rep.galleryKey.stringValue) { had++; return; }
    var key = nGalKey_(id); if (!key) return;
    var g = api_(FS + '/galleries/' + key);
    if (g.code !== 200) { none++; Logger.log('No photo page for ' + id.slice(0, 18) + ' (photos on visit: ' + ((((rep.photos || {}).arrayValue || {}).values || []).length) + ', lookup ' + g.code + ')'); return; }
    nPatchRep_(id, { galleryKey: key }); fixed++;
  });
  var msg = 'Backfill: ' + fixed + ' linked, ' + none + ' had no photo page, ' + had + ' already linked.';
  Logger.log(msg); return msg;
}
