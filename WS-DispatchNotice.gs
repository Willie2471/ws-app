/**
 * WS-DispatchNotice.gs  -  add as a file in the "WS Push Relay" Apps Script project (needs WS-CompletedNotify.gs,
 * WS-Customers.gs, WS-Calendar.gs and WS-FeedbackTickets.gs in the same project).
 *
 * WHAT IT DOES: when Sandra sets jobs to Dispatched on the app's Dispatch board, the customer gets a notice (email + text)
 * within about 15 minutes of dispatch (10-minute hold, 15-minute check). Nothing goes out from 8 PM to 8 AM; it waits until 8 AM.
 * Dispatches are normally finished by 6 PM. A job dispatched more than a day ahead waits until the day before. It replaces SA's Pending -> Dispatched automation, which must be switched off.
 *   - ONE notice per customer per visit day: properties with the same phone/email (e.g. the Sisson buildings) are combined.
 *   - A job dispatched after its group's notice already went out gets a short "we will also be at ..." notice (auto).
 *   - Before sending, the job is re-checked against SA's latest data. If SA moved or dropped it, nothing is sent; the job's
 *     crew/time carry over to the new date as Pending, and if the customer had already been told the old date a ticket asks Sandra to call them.
 *   - No cell/email found: it keeps retrying every check. If the visit is within a day, a ticket tells Sandra.
 *   - Each job's result is saved on its dispatch/{id} doc as notice {status, at, window, to}; the board shows it.
 * SAFE BY DEFAULT (same switch as the visit report): NOTIFY_MODE = off | test | live. In test mode every message goes only to
 * NOTIFY_TEST_PHONE / NOTIFY_TEST_EMAIL. The text webhook is a secret: Script property EVERYCHAT_DISPATCH_WEBHOOK (a new EveryChat
 * "Webhook Received" automation with ONE Send Text step whose message is the webhook's  message  field).
 * SETUP: pick  setupDispatchNotice  and Run once. Use  dispatchNoticePreview  to see what WOULD be sent without sending anything.
 */
var DN_TZ = 'America/New_York';
var DN_RUNS = [2, 6, 7, 8, 9, 10, 11, 12, 13, 16, 17];   // hours (New York) SA's Pending report is scheduled to run
var DN_GRACE_MIN = 75;   // a run counts as missed if its report has not arrived this long after the scheduled time (SA is not exact: Dec 24 its 9 AM report came at 9:55)
var DN_QUIET_TO = 8, DN_QUIET_FROM = 20, DN_HOLD_MIN = 10;   // no notices from 8 PM to 8 AM; a 10-minute hold after dispatch so a slip can be undone
var DN_FROM_NAME = 'WS Lawn Care Services';
var DN_GONE = { 'Moved': 1, 'Dropped': 1, 'Cancelled': 1, 'Left Pending': 1 };

function setupDispatchNotice() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'dnTick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('dnTick').timeBased().everyMinutes(15).create();
  Logger.log('Mode: ' + (PropertiesService.getScriptProperties().getProperty('NOTIFY_MODE') || 'off') + '. ' + dispatchNoticePreview());
}
function dispatchNoticePreview() { var r = dnTick(true); Logger.log(r); return r; }

function dnBody_(r) { var b = r && r.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) {} } return b; }
function dnHash_(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
function dnVid_(date, key) { return date + '_' + dnHash_(String(key)); }       // same id the Crew page, Day Close and Dispatch use
function dnT12_(t) { if (!t) return ''; var p = String(t).split(':'), h = +p[0], m = +p[1]; return ((h % 12) || 12) + ':' + ('0' + m).slice(-2) + ' ' + (h < 12 ? 'AM' : 'PM'); }
function dnWin_(d) { return d.start ? dnT12_(d.start) + (d.end ? ' - ' + dnT12_(d.end) : '') : ''; }
function dnDay_(iso) { return Utilities.formatDate(new Date(iso + 'T12:00:00-05:00'), DN_TZ, 'EEEE, MMMM d'); }
function dnDayShort_(iso) { return Utilities.formatDate(new Date(iso + 'T12:00:00-05:00'), DN_TZ, 'EEE, MMM d'); }
function dnPrev_(iso) { var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); }
function dnStreet_(a) { return String(a || '').split(',')[0].trim(); }

// Customers tab -> lookups. Matches on the service address first, then the client name.
function dnBook_() {
  var book = { byStreet: {}, byName: {} };
  try {
    var sh = SpreadsheetApp.openById(NOTIFY_JOBS_SHEET_ID).getSheetByName(CUST_TAB);
    if (sh && sh.getLastRow() > 1) {
      var v = sh.getDataRange().getValues(), H = {}; v[0].forEach(function (n, i) { H[String(n).trim()] = i; });
      v.slice(1).forEach(function (r) {
        var rec = { name: String(r[H['Client Name']] || '').trim(), phone: nPhone_(r[H['Cell Phone']]) || nPhone_(r[H['Other Phone']]) || nPhone_(r[H['Home Phone']]),
          email: String(r[H['Email']] || '').trim(), kind: String(r[H['Account Type']] || '').trim() };
        if (!rec.name || (!rec.phone && !rec.email)) return;
        var st = nStreet_(r[H['Service Address 1']]); if (st && !book.byStreet[st]) book.byStreet[st] = rec;
        var nm = nNorm_(rec.name); if (nm) (book.byName[nm] = book.byName[nm] || []).push(rec);
      });
    }
  } catch (e) { Logger.log('Customers tab not read: ' + e); }
  try { book.legacy = nContacts_(); } catch (e) { book.legacy = null; }
  return book;
}
function dnFind_(book, client, address) {
  var hit = book.byStreet[nStreet_(address)];
  if (hit) return hit;
  var list = book.byName[nNorm_(client)] || [];
  if (list.length === 1) return list[0];
  if (book.legacy) { var o = nFind_(book.legacy, client, address); if (o) return { name: client, phone: o.phone, email: o.email, kind: '' }; }
  return null;
}
function dnGreeting_(rec) {
  var n = String((rec && rec.name) || '');
  if (!n || /commercial/i.test((rec && rec.kind) || '') || /\d/.test(n)) return 'Hello';
  var first = n.indexOf(',') > -1 ? n.split(',')[1].trim().split(' ')[0] : n.split(' ')[0];
  return first ? 'Dear ' + first : 'Hello';
}

function dnTicket_(title, category, priority, lines) {
  var n = fbNextTicket_(), code = 'WS-' + ('0000' + n).slice(-4), now = new Date(), sandra = fbFindUser_(FB_ASSIGNEE);
  var r = api_(FS + '/tickets', { method: 'post', payload: fbFields_({ number: n, code: code, title: title, category: category, priority: priority, status: 'open',
    description: lines.join('\n'), photos: [], createdBy: 'dispatch-auto', createdByName: 'Dispatch (automatic)', assignedTo: sandra || '',
    assignees: sandra ? [sandra] : [], source: 'dispatch', createdAt: now, updatedAt: now }) });
  if (r.code !== 200) throw new Error('ticket write ' + r.code + ' ' + String(r.body).slice(0, 200));
  var text = '🎫 ' + code + ' opened by Dispatch (automatic): ' + title;
  api_(FS + '/conversations/tickets/messages', { method: 'post', payload: fbFields_({ uid: 'dispatch-auto', name: 'Dispatch (automatic)', text: text, system: true, createdAt: now }) });
  api_(FS + '/conversations/tickets?updateMask.fieldPaths=lastMessageAt&updateMask.fieldPaths=lastMessageBy&updateMask.fieldPaths=lastMessageText',
    { method: 'patch', payload: fbFields_({ lastMessageAt: now, lastMessageBy: 'dispatch-auto', lastMessageText: text.slice(0, 120) }) });
  return code;
}

function dnPatchNotice_(id, n) {
  var f = {}; Object.keys(n).forEach(function (k) { f[k] = { stringValue: String(n[k] == null ? '' : n[k]) }; });
  api_(FS + '/dispatch/' + encodeURIComponent(id) + '?updateMask.fieldPaths=notice', { method: 'patch', payload: { fields: { notice: { mapValue: { fields: f } } } } });
}
function dnPatchFields_(id, o) {
  var mask = Object.keys(o).map(function (k) { return 'updateMask.fieldPaths=' + k; }).join('&'), f = {};
  Object.keys(o).forEach(function (k) { f[k] = { stringValue: String(o[k]) }; });
  api_(FS + '/dispatch/' + encodeURIComponent(id) + '?' + mask, { method: 'patch', payload: { fields: f } });
}

// Crew photos: each person's avatar (users/{uid}.avatar, a small data-URL picture) goes into the email as an inline image.
function dnCrew_(jobs) {
  var seen = {}, list = [], images = {};
  jobs.forEach(function (d) { (d.crewIds || []).forEach(function (uid) {
    if (!uid || seen[uid]) return; seen[uid] = 1;
    try {
      var r = api_(FS + '/users/' + encodeURIComponent(uid)); if (r.code !== 200) return;
      var f = (dnBody_(r) || {}).fields || {}, name = String(nVal_(f.name) || '').trim().split(' ')[0], av = String(nVal_(f.avatar) || ''), cid = '', m = av.match(/^data:(image\/[a-z+]+);base64,(.+)$/i);
      if (m) { cid = 'crew' + list.length; images[cid] = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], cid + '.jpg'); }
      if (name) list.push({ name: name, cid: cid });
    } catch (e) { Logger.log('crew photo skipped: ' + e); }
  }); });
  return { list: list, images: images };
}
function dnCrewHtml_(crew) {
  if (!crew || !crew.length) return '';
  var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); };
  return '<p style="margin:14px 0 4px"><b>Your crew:</b></p><table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:6px"><tr>' + crew.map(function (c) {
    return '<td style="text-align:center;padding-right:16px">' + (c.cid ? '<img src="cid:' + c.cid + '" width="64" height="64" alt="" style="width:64px;height:64px;border-radius:50%;object-fit:cover;display:block;margin:0 auto 4px">'
      : '<div style="width:64px;height:64px;border-radius:50%;background:#E6EBE4;color:#14702F;font-weight:bold;font-size:26px;line-height:64px;margin:0 auto 4px">' + esc(c.name.charAt(0)) + '</div>') + '<span style="font-size:13px">' + esc(c.name) + '</span></td>';
  }).join('') + '</tr></table>';
}

function dnMessage_(jobs, late, greet, crewList) {
  var date = dnDayShort_(jobs[0].date), wins = {}; jobs.forEach(function (j) { wins[dnWin_(j)] = 1; });
  var one = Object.keys(wins).length === 1, multi = jobs.length > 1;
  var where = jobs.map(function (j) { return dnStreet_(j.address) + ' at ' + dnT12_(j.start); }).join(', ');
  if (late) return 'WS Lawn Care Services, LLC will also be at ' + (multi ? where : dnStreet_(jobs[0].address) + ' at ' + dnT12_(jobs[0].start)) + ' on ' + date + '. We will see you soon!';
  var when = (!multi || one) ? 'on ' + date + ', ' + dnWin_(jobs[0]) : 'on ' + date + ': ' + where;
  var names = (crewList || []).map(function (c) { return c.name; }).join(' & ');
  // This text channel cuts messages off at about 200 characters, so build the fullest version that fits and drop extras in order.
  var nm = String(greet || '').replace(/^(Dear|Hello)\s*/, ''), hi = nm ? 'Hi ' + nm : 'Hello';
  var crewTxt = names ? ' Crew: ' + names + '.' : '', ph = ' Questions? Call/text 321.209.0668';
  var opts = [
    hi + ', we wanted to remind you that WS Lawn Care will be coming ' + when + '.' + crewTxt + ' Please open the back gate and move vehicles from the mowers\' path.' + ph,
    hi + ', reminder: WS Lawn Care will be coming ' + when + '.' + crewTxt + ' Please open the back gate and move vehicles.' + ph,
    hi + ', reminder: WS Lawn Care will be coming ' + when + '.' + crewTxt + ph,
    hi + ', WS Lawn Care is coming ' + when + '.' + ph
  ];
  for (var k = 0; k < opts.length; k++) if (opts[k].length <= 195) return opts[k];
  return opts[opts.length - 1];
}
function dnEmailHtml_(greet, jobs, late, crew) {
  var G = '#21A348', esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var day = dnDay_(jobs[0].date);
  var rows = jobs.map(function (j) {
    return '<li style="margin:4px 0"><b>' + esc(day) + ', ' + esc(dnWin_(j)) + '</b>' + (j.service ? ' &mdash; ' + esc(j.service) : '') + (jobs.length > 1 ? '<br><span style="color:#555">' + esc(dnStreet_(j.address)) + '</span>' : '') + '</li>';
  }).join('');
  var intro = late ? 'We have also added a visit to your schedule. WS Lawn Care Services, LLC will be coming:' : 'WS Lawn Care Services, LLC will be coming to work on your property:';
  var tips = ['If applicable, please leave the back gate open.', 'If applicable, please have pet waste picked up.', 'Please store patio furniture and kids\' toys away.',
    'Please turn sprinklers off during the hours of your appointment.',
    'Please move any vehicle in the direct line of the mowers. We will not string trim or mow within 5 feet of vehicles parked on the grass or near driveway edges, to protect against glass breakage and clippings.'];
  return '<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;color:#222;font-size:15px;line-height:1.45">' +
    '<div style="text-align:center;padding:10px 0"><img src="' + NOTIFY_LOGO_URL + '" width="84" alt="WS Lawn Care Services" style="border-radius:12px"></div>' +
    '<p>' + esc(greet) + ',</p><p>' + intro + '</p><ul style="padding-left:20px">' + rows + '</ul>' +
    dnCrewHtml_(crew) +
    (late ? '' : '<p style="margin-bottom:4px"><b>A few reminders to help us do our best work:</b></p><ul style="padding-left:20px;margin-top:4px">' +
      tips.map(function (t) { return '<li style="margin:4px 0">' + t + '</li>'; }).join('') + '</ul>') +
    '<p>If you have any questions or need to make changes, please call or text us at <b>321.209.0668</b> or reply to this email.</p>' +
    '<p style="color:' + G + ';font-weight:bold">We will see you soon!<br>WS Lawn Care Services, LLC</p>' +
    '<div style="margin:18px 0 8px"><img src="' + NOTIFY_SHORT + '/email/grass.png" width="560" alt="" style="width:100%;max-width:560px;height:auto;display:block"></div></div>';
}

/** One check. dry=true only reports what it would do. */

// Most recent scheduled SA Pending report run (ms), looking back across yesterday.
function dnLastRun_() {
  var best = 0, now = Date.now();
  for (var back = 0; back <= 1; back++) {
    var day = Utilities.formatDate(new Date(now - back * 864e5), DN_TZ, 'yyyy-MM-dd');
    DN_RUNS.forEach(function (h) { var t = Utilities.parseDate(day + 'T' + (h < 10 ? '0' : '') + h + ':00', DN_TZ, "yyyy-MM-dd'T'HH:mm").getTime(); if (t <= now && t > best) best = t; });
  }
  return best;
}

function dnTick(dry) {
  dry = (dry === true);   // time-driven triggers pass an event object here, which used to make every scheduled run a dry run
  try { leadsTick(dry); } catch (e) { Logger.log('leadsTick: ' + e); } // website-form lead alerts (no free trigger slot)
  var props = PropertiesService.getScriptProperties(), mode = String(props.getProperty('NOTIFY_MODE') || 'off').toLowerCase();
  if (!dry && mode !== 'test' && mode !== 'live') return 'Dispatch notices are off (NOTIFY_MODE).';
  var testPhone = nPhone_(props.getProperty('NOTIFY_TEST_PHONE')), testEmail = String(props.getProperty('NOTIFY_TEST_EMAIL') || '').trim();
  if (!dry && mode === 'test' && !testPhone && !testEmail) return 'Test mode needs NOTIFY_TEST_PHONE or NOTIFY_TEST_EMAIL.';
  var hook = props.getProperty('EVERYCHAT_DISPATCH_WEBHOOK') || props.getProperty('EVERYCHAT_WEBHOOK_DISPATCH') || '';
  var lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) return 'Busy.';
  var report = [];
  try {
    var now = new Date(), today = Utilities.formatDate(now, DN_TZ, 'yyyy-MM-dd'), nowHM = Utilities.formatDate(now, DN_TZ, 'HH:mm'), hour = +nowHM.slice(0, 2);
    // current SA job list (published by WS-Calendar)
    var cal = api_(FS + '/config/calendar'); if (cal.code !== 200) return 'Could not read config/calendar (' + cal.code + ').';
    var jobs = []; try { jobs = JSON.parse(dnBody_(cal).fields.json.stringValue || '[]'); } catch (e) { return 'Job list unreadable: ' + e + ' ' + String(cal.body).slice(0, 120); }
    var seen = String((((dnBody_(cal) || {}).fields || {}).saSeen || {}).stringValue || '');
    if (seen && !dry) {
      var seenMs = 0; try { seenMs = Utilities.parseDate(seen, DN_TZ, "yyyy-MM-dd'T'HH:mm").getTime(); } catch (e) {}
      var lastRun = dnLastRun_();
      if (mode === 'test' && seenMs && lastRun && seenMs < lastRun && Date.now() - lastRun > DN_GRACE_MIN * 6e4) Logger.log('SA Pending report late (last ' + seen + '); test mode keeps going.');
      if (mode === 'live' && seenMs && lastRun && seenMs < lastRun && Date.now() - lastRun > DN_GRACE_MIN * 6e4) return 'Paused: SA\'s Pending report did not arrive at its scheduled time (last report ' + seen + '). Notices resume after the next SA Pending report.';
    }
    var byId = {}, byKey = {};
    var ident = function (j) { return nNorm_(j.client) + '|' + nStreet_(j.address) + '|' + nNorm_(j.service); };   // SA keys include the date, so a moved job is found by client + address + service
    jobs.forEach(function (j) { byId[dnVid_(j.date, j.key)] = j; (byKey[ident(j)] = byKey[ident(j)] || []).push(j); });
    // dispatched docs from today on
    var q = api_(FS + ':runQuery', { method: 'post', payload: { structuredQuery: { from: [{ collectionId: 'dispatch' }],
      where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'dispatched' } } }, limit: 400 } } });
    if (q.code !== 200) return 'Dispatch query failed ' + q.code;
    var qb = dnBody_(q), rows = Array.isArray(qb) ? qb : [], docs = [];
    rows.forEach(function (x) { if (!x.document) return; var d = {}, f = x.document.fields || {}; Object.keys(f).forEach(function (k) { d[k] = nVal_(f[k]); }); d.id = x.document.name.split('/').pop(); if (String(d.date) >= today) docs.push(d); });
    if (!docs.length) return 'Nothing dispatched from today on.';
    var book = dnBook_(), active = [];
    // A job missing from SA's list is only trusted as gone after proof: absent for 3+ hours AND a newer SA report still lacks it.
    // If half or more of a day's dispatched jobs vanish at once, that is a half-written sync, never a real cancellation. (Dec 29: 15 jobs were wrongly marked gone at 2:47 AM.)
    var missN = {}, totN = {}, seenAtMs = 0;
    try { if (seen) seenAtMs = Utilities.parseDate(seen, DN_TZ, "yyyy-MM-dd'T'HH:mm").getTime(); } catch (e) {}
    docs.forEach(function (d) { if (String(d.key).indexOf('m:') === 0) return; totN[d.date] = (totN[d.date] || 0) + 1; if (!byId[d.id]) missN[d.date] = (missN[d.date] || 0) + 1; });

    docs.forEach(function (d) {
      var manual = String(d.key).indexOf('m:') === 0, job = byId[d.id], gone = false;
      if (manual) { var mj = api_(FS + '/calendarJobs/' + encodeURIComponent(String(d.key).slice(2))), mf = (dnBody_(mj) || {}).fields || {}; gone = mj.code !== 200 || (mf.cancelled && mf.cancelled.booleanValue === true); }
      else gone = !job || !!DN_GONE[job.flag];
      if (gone && !manual && !job && !(byKey[ident(d)] || []).some(function (j) { return j.date >= today && j.date !== d.date && !DN_GONE[j.flag]; })) {
        var bulk = (missN[d.date] || 0) >= 3 && missN[d.date] >= totN[d.date] * 0.5, firstMs = d.missAt ? new Date(String(d.missAt)).getTime() : 0;
        if (bulk || !firstMs || Date.now() - firstMs < 3 * 36e5 || !(seenAtMs > firstMs)) {
          report.push('MISSING, holding (not marked gone): ' + d.client + ' ' + d.date + (bulk ? ' (bulk loss, looks like a bad sync)' : !firstMs ? ' (first sighting)' : ' (waiting for proof)'));
          if (!dry && !bulk && !firstMs) dnPatchFields_(d.id, { missAt: new Date().toISOString() });
          return;
        }
      }
      if (!gone) { if (d.missAt && !dry) dnPatchFields_(d.id, { missAt: '' }); active.push(d); return; }
      // SA moved or dropped it: carry crew/time to the new date as Pending, tell Sandra only if the customer was already told
      var told = d.notice && d.notice.status && d.notice.status !== 'no contact', to = null;
      (byKey[ident(d)] || []).forEach(function (j) { if (j.date >= today && j.date !== d.date && !DN_GONE[j.flag] && !to) to = j; });
      report.push('GONE ' + d.client + ' ' + d.date + (to ? ' -> moved to ' + to.date : ' -> no longer in SA') + (told ? ' (customer was told: ticket)' : ''));
      if (dry) return;
      if (to) {
        var nid = dnVid_(to.date, to.key), ex = api_(FS + '/dispatch/' + nid);
        if (ex.code !== 200) {
          var nf = { date: { stringValue: to.date }, key: { stringValue: String(to.key) }, client: { stringValue: d.client || '' }, address: { stringValue: d.address || '' }, service: { stringValue: d.service || '' },
            status: { stringValue: 'pending' }, start: { stringValue: d.start || '' }, end: { stringValue: d.end || '' }, movedFrom: { stringValue: d.date }, updatedAt: { stringValue: new Date().toISOString() },
            crewIds: { arrayValue: { values: (d.crewIds || []).map(function (x) { return { stringValue: x }; }) } }, crew: { arrayValue: { values: (d.crew || []).map(function (x) { return { stringValue: x }; }) } } };
          api_(FS + '/dispatch/' + nid, { method: 'patch', payload: { fields: nf } });
        }
      }
      dnPatchFields_(d.id, { status: to ? 'moved' : 'gone' });
      if (told) dnTicket_('Customer was notified for a visit that moved: ' + d.client, 'Dispatch', 'high', ['Customer: ' + d.client, 'Address: ' + d.address, 'Told: ' + dnDay_(d.date) + ', ' + dnWin_(d),
        to ? 'SA now shows it on ' + dnDay_(to.date) + '. It is Pending on the Dispatch board for that day; set the time and dispatch it again.' : 'SA no longer shows this visit (cancelled or dropped).',
        '', 'NEXT STEP: call or text the customer so they are not expecting us on the old date.']);
    });

    // group active jobs by contact + day
    var groups = {}, nocontact = [];
    active.forEach(function (d) {
      var rec = dnFind_(book, d.client, d.address);
      var sandbox = /^Mock, /.test(String(d.client)) || String(d.client) === 'Arreola, Willie';
      if (!rec && sandbox) { var nm = String(d.client).split(', '); rec = { name: nm[1] + ' ' + nm[0], phone: testPhone, email: testEmail, kind: 'Residential' }; }   // sandbox test clients: always go to the test phone/email
      d._rec = rec;
      var ck = rec && (rec.phone || rec.email.toLowerCase()) + (sandbox ? '|' + d.client : '');   // each sandbox client gets its own notice
      if (!ck) { nocontact.push(d); return; }
      var g = ck + '|' + d.date; (groups[g] = groups[g] || []).push(d);
    });
    if (dry) report.push('Test mode sends to phone ending ' + String(testPhone || '').slice(-4) + ' and ' + (testEmail ? testEmail.replace(/^(.).*@/, '$1***@') : 'no email'));
    var sent = 0, held = 0;
    nocontact.forEach(function (d) {
      if (!d.start) return;
      var near = String(d.date) <= Utilities.formatDate(new Date(now.getTime() + 24 * 3600e3), DN_TZ, 'yyyy-MM-dd');
      report.push('NO CONTACT ' + d.client + ' ' + d.date);
      if (dry) return;
      dnPatchNotice_(d.id, { status: 'no contact', at: now.toISOString() });
      if (near && nState_('dn-nc-' + d.id) === '') { dnTicket_('No phone or email to send the dispatch notice: ' + d.client, 'Dispatch', 'high', ['Customer: ' + d.client, 'Address: ' + d.address, 'Visit: ' + dnDay_(d.date) + ', ' + dnWin_(d),
        '', 'NEXT STEP: add a cell phone or email for this customer in SA (the customer report refreshes the app four times a day), or call them yourself.']); nLog_('dn-nc-' + d.id, 'ticket'); }
    });

    Object.keys(groups).forEach(function (g) {
      var all = groups[g].filter(function (d) { return d.start; }).sort(function (a, b) { return a.start < b.start ? -1 : 1; });
      var isDone = function (d) { return d.notice && d.notice.status && d.notice.status !== 'no contact'; };
      var pend = all.filter(function (d) { return !isDone(d); });
      if (!pend.length) return;
      var date = pend[0].date, dueDay = dnPrev_(date), due = today >= dueDay && hour >= DN_QUIET_TO && hour < DN_QUIET_FROM;
      if (!due) return;
      var newest = 0; pend.forEach(function (d) { var t = Date.parse(d.dispatchedAt || ''); if (t > newest) newest = t; });
      if (newest && now.getTime() - newest < DN_HOLD_MIN * 60000) return;
      pend = pend.filter(function (d) { var vr = api_(FS + '/visits/' + encodeURIComponent(d.id)), vf = vr.code === 200 ? ((dnBody_(vr) || {}).fields || {}) : {}; return !(vf.status && vf.status.stringValue === 'skipped'); });   // visit already skipped: no "we will be there" notice
      if (!pend.length) return;
      if (today === date) pend = pend.filter(function (d) { return d.start > nowHM; });          // same-day jobs whose window already started are not texted
      if (!pend.length) return;
      var late = all.some(isDone), rec = pend[0]._rec, greet = dnGreeting_(rec), crew = dnCrew_(pend), msg = dnMessage_(pend, late, greet, crew.list);
      report.push((dry ? 'WOULD SEND ' : 'SEND ') + (late ? 'LATE ' : '') + rec.name + ' (' + pend.length + ' job' + (pend.length > 1 ? 's' : '') + ' on ' + date + '): ' + msg);
      if (dry) return;
      try {
        var toEmail = mode === 'test' ? testEmail : rec.email, toPhone = mode === 'test' ? testPhone : rec.phone;
        var logId = 'dn-' + dnHash_(pend.map(function (d) { return d.id; }).sort().join('|')), st = nState_(logId);
        if (toEmail && st.indexOf('email sent') !== 0 && st !== 'sent') {
          MailApp.sendEmail({ to: toEmail, subject: nTestTag_() + (late ? 'Added to your WS Lawn Care visit on ' + dnDayShort_(date) : 'WS Lawn Care Services: we will be there ' + dnDayShort_(date)),
            htmlBody: dnEmailHtml_(greet, pend, late, crew.list), inlineImages: crew.images, body: msg + ' Questions? Call or text 321.209.0668.', name: DN_FROM_NAME, replyTo: 'support@wslawncareservicesllc.com' });
          nLog_(logId, 'email sent');
        }
        var how = toEmail ? 'email' : '';
        if (toPhone && hook) {
          var res = UrlFetchApp.fetch(hook, { method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify({
            kind: 'dispatch', firstName: greet.replace(/^(Dear|Hello)\s*/, ''), phone: toPhone, email: toEmail, message: msg, date: date, mode: mode,
            jobs: pend.map(function (d) { return { client: d.client, address: d.address, service: d.service, window: dnWin_(d) }; }) }) });
          if (res.getResponseCode() < 200 || res.getResponseCode() >= 300) throw new Error('EveryChat webhook ' + res.getResponseCode() + ' ' + String(res.getContentText()).slice(0, 160));
          how += (how ? ' + ' : '') + 'text';
        } else if (toPhone && !hook) report.push('  (no EVERYCHAT_DISPATCH_WEBHOOK yet: email only)');
        nLog_(logId, 'sent', { client: rec.name });
        pend.forEach(function (d) { dnPatchNotice_(d.id, { status: mode === 'test' ? 'test' : 'sent', at: new Date().toISOString(), window: dnWin_(d), to: how, logId: logId, late: late ? 'yes' : '' }); });
        sent += pend.length;
      } catch (e) { held++; report.push('ERROR ' + rec.name + ': ' + e); }
    });
    return (dry ? 'DRY RUN. ' : '') + 'Dispatched jobs checked: ' + docs.length + '. Notified: ' + sent + (held ? ', errors: ' + held : '') + '.\n' + report.join('\n');
  } finally { lock.releaseLock(); }
}

/** Clears the test client's notice records so the same sandbox job can be tested again. */
function dispatchNoticeResetTest() {
  var q = api_(FS + ':runQuery', { method: 'post', payload: { structuredQuery: { from: [{ collectionId: 'dispatch' }],
    where: { fieldFilter: { field: { fieldPath: 'client' }, op: 'EQUAL', value: { stringValue: 'Arreola, Willie' } } }, limit: 100 } } });
  var n = 0;
  (Array.isArray(dnBody_(q)) ? dnBody_(q) : []).forEach(function (x) {
    if (!x.document) return; var id = x.document.name.split('/').pop(), f = x.document.fields || {};
    try { var lid = nVal_(f.notice).logId; if (lid) api_(FS + '/notifyLog/' + encodeURIComponent(lid), { method: 'delete' }); } catch (e) {}
    api_(FS + '/dispatch/' + encodeURIComponent(id) + '?updateMask.fieldPaths=notice', { method: 'patch', payload: { fields: {} } }); n++;
  });
  return 'Reset ' + n + ' sandbox notice record(s).';
}
