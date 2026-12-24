/**
 * WS-CustomerNotices.gs  -  file in the "WS Push Relay" Apps Script project.
 * Crew-triggered customer emails that are NOT the visit report: skip reasons (rain, pet waste, cold weather,
 * mowing not needed, need to reschedule) and heads-ups (running late, weather watch, coming today).
 *
 * How it works: the Crew page writes visits/{id}.cn.{kind} = {status:'ready', ...} and cnPending = true.
 * cnTick_() (called at the top of reportTick, every 5 minutes, so no new trigger) sends each one once, then marks it.
 * NOTIFY_MODE rules are the same as the visit report: off = nothing sent, test = only NOTIFY_TEST_EMAIL, live = the customer.
 * Needs from the other relay files: api_, FS, nContacts_, nFind_, nLog_, nState_, nVal_, NOTIFY_LOGO_URL, NOTIFY_SHORT, NOTIFY_POLICY_URL.
 * Email only for now (no text), so no EveryChat automation is needed.
 */

var CN_KINDS = {
  rain:      { skip: true,  label: 'Rain delay / wet turf' },
  pet:       { skip: true,  label: 'Pet waste' },
  cold:      { skip: true,  label: 'Cold weather' },
  notneeded: { skip: true,  label: 'Mowing not needed' },
  resched:   { skip: true,  label: 'Need to reschedule' },
  late:      { skip: false, label: 'Running late' },
  wx:        { skip: false, label: 'Weather watch' },
  today:     { skip: false, label: 'Added to today\'s lineup' },
  notHome:   { skip: true,  label: 'Customer not home / gate locked' },
  ready:     { skip: true,  label: 'Items in the yard' },
  dogs:      { skip: true,  label: 'Dog or animal in the yard' },
  storm:     { skip: true,  label: 'Storm / severe weather closure' },
  tall:      { skip: false, label: 'Grass taller than normal' },
  resDate:   { skip: false, label: 'New service date confirmed' }
};

// subject + heading + paragraphs (plain text, escaped when built). {a} = street address.
function cnTemplate_(kind, d) {
  var a = d.street ? ' at ' + d.street : '';
  switch (kind) {
    case 'rain': return { subject: '\uD83C\uDF27 Rain delay: your mowing visit', title: 'Rain Delay', stockPhoto: 'rain-ruts.jpg', stockCaption: 'This is what wet-weather mowing can do to a lawn.', paras: [
      'Because of rain and wet ground, we held off mowing your property' + a + ' today. We will come back at our next opportunity, as soon as the ground is firm enough.',
      'Why we wait: mowing wet turf compacts the soil and leaves ruts, tears the grass blades instead of cutting them cleanly (which invites fungus and disease), and leaves wet clumps that smother the grass underneath. A short delay protects the lawn you have invested in.',
      'If you are on an every-other-week schedule, a weekly schedule in the rainy season means a rained-out visit only pushes you back one week instead of two. Call or text us at 321.209.0668 if you would like to switch.'] };
    case 'pet': return { subject: 'Pet waste in the work area: we could not mow today', title: 'Pet Waste Notice', photoCaption: true, paras: [
      'Our crew could not mow your property' + a + ' today because pet waste was in the work area. For safety and sanitation our crew never mows over or around it.',
      'Please clear the yard before our next visit. If pet waste is still present at the next visit, the affected area may be bypassed or the service rescheduled, and a trip fee may apply as described in our policy.'],
      link: { url: NOTIFY_POLICY_URL, text: '\uD83D\uDC3E View Our Pet Waste Policy' } };
    case 'cold': return { subject: '\u2744\uFE0F Cold weather: we skipped mowing today', title: 'Cold Weather Mowing Notice', paras: [
      'Your yard was scheduled for mowing' + a + ', but temperatures were too cold, so we skipped it this visit. We will try again at our next scheduled appointment. If you would like us to cut anyway, reply to this email or call 321.209.0668 and we will schedule you sooner.',
      'Why we skip in the cold: cold, brittle grass tears or shreds instead of cutting cleanly, which leaves rough edges that are open to disease and pests. Cold, wet or partly frozen soil compacts under the mower, and mowing on frosted grass damages the blades. Waiting protects your lawn.'] };
    case 'notneeded': return { subject: 'Your yard did not need mowing today', title: 'Yard Did Not Need Mowing', paras: [
      'Your yard was scheduled for mowing' + a + ', but we determined the grass has not grown enough, so we will skip your yard this visit.',
      'We will try again at our next scheduled appointment. If you would like us to cut anyway, let us know by replying to this email and we will schedule you sooner.'] };
    case 'resched': return { subject: 'We will need to reschedule your visit', title: 'We Need to Reschedule', paras: [
      'Due to circumstances outside our control we will not make it to your property' + a + ' today.',
      'We will send you a new scheduled arrival time. Thank you in advance for your patience.'] };
    case 'late': return { subject: 'Running late, but we are on our way', title: 'Running Late', paras: [
      'We are running behind schedule today, but we still plan on making it to your property' + a + '. Thank you in advance for your patience.'] };
    case 'wx': return { subject: '\uD83C\uDF27 It is raining: we will be out as soon as we can', title: 'Weather Watch', paras: [
      'Because of the weather, we may have to reschedule your visit today. We will make every effort to service your property today, but this may mean waiting until your next scheduled appointment, weather permitting.',
      'Please make any adjustments you need as you would for your usual visit day. Thank you in advance for your patience.'] };
    case 'notHome': return { subject: 'We could not reach your yard today', title: 'We Could Not Get to Your Yard', photoCaption: true, paras: [
      'Our crew arrived at your property' + a + ' today but could not service it because the gate was locked or the work area was blocked.',
      'We will notify you when we can reschedule your visit. If you would like us back sooner, reply to this email or call or text 321.209.0668 and let us know how to get in, such as a gate code or a note on where the key is.'] };
    case 'dogs': return { subject: 'We could not mow today: a pet was in the yard', title: 'Pet in the Work Area', paras: [
      'For safety, our crew cannot mow while a dog or other animal is loose in the work area, and we did not want to risk your pet getting hurt or scared.',
      'Please keep pets inside or secured on our next visit day. We will notify you when we can reschedule, or we will see you at your next scheduled visit.'] };
    case 'ready': return { subject: 'Items in your yard kept us from mowing today', title: 'Please Clear the Yard', photoCaption: true, paras: [
      'Our crew could not safely mow your property' + a + ' today because toys, hoses, furniture or other items were in the work area. Mowing over them can damage your belongings and our equipment and can throw objects.',
      'Please clear the yard before our next visit. We will notify you when we can reschedule, or we will see you at your next scheduled visit.'] };
    case 'storm': return { subject: 'Severe weather: we are holding service today', title: 'Severe Weather Delay', paras: [
      'Because of severe weather in our area, we are not working today for the safety of our crew. Your visit' + a + ' will be made up as soon as conditions are safe.',
      'We will notify you when your new date is set. Thank you for your understanding.'] };
    case 'tall': return { subject: 'Heads up: your grass is taller than normal', title: 'Taller Than Normal Grass', photoCaption: true, paras: [
      'When we mowed your property' + a + ' today the grass was much taller than usual, which takes extra time and can leave clumps. To keep your lawn looking its best we recommend a weekly schedule during the growing season. Call or text 321.209.0668 if you would like to switch.'] };
    case 'resDate': return { subject: 'Your new service date: ' + (d.dateText || 'see inside'), title: 'Your New Service Date', paras: [
      'Thank you for your patience. We have rescheduled your visit' + a + ' for ' + (d.dateText || 'the date we will confirm') + '. No need to do anything.',
      'If that day does not work, reply to this email or call or text 321.209.0668 and we will find a better one.'] };
    case 'today': return { subject: 'Schedule change: we are heading your way today!', title: 'We Are Coming Today!', paras: [
      'Good news! We have added your property' + a + ' to today\'s lineup, so our crew will be servicing it today.',
      'No need to do anything. See you soon!'] };
  }
  return null;
}

function cnHtml_(t, d) {
  var esc = function (x) { return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var G = '#21A348';
  return '<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#222;background:#fff;padding:10px">' +
    '<div style="text-align:center"><img src="' + NOTIFY_LOGO_URL + '" width="90" height="90" alt="WS Lawn Care Services" style="border-radius:12px"></div>' +
    '<h2 style="color:' + G + ';text-align:center;margin:12px 0">' + esc(t.title) + '</h2>' +
    '<p style="font-size:14px">Hi ' + esc(d.firstName) + ',</p>' +
    t.paras.map(function (p) { return '<p style="font-size:14px;line-height:1.45">' + esc(p) + '</p>'; }).join('') +
    (t.stockPhoto ? '<img src="' + NOTIFY_SHORT + '/email/' + t.stockPhoto + '" alt="" style="width:100%;max-width:560px;height:auto;display:block;margin:10px auto 4px;border-radius:6px"><p style="font-size:12px;color:#555;margin:0 0 10px">' + esc(t.stockCaption) + '</p>' : '') +
    (d.photo ? '<img src="' + esc(cnPhotoSrc_(d.photo)) + '" alt="Photo from today\'s visit" style="width:100%;max-width:560px;height:auto;display:block;margin:10px auto 4px;border-radius:6px"><p style="font-size:12px;color:#555;margin:0 0 10px">Photo from today\'s visit' + (d.street ? ' at ' + esc(d.street) : '') + '. <a href="' + esc(d.photo) + '" style="color:#555">Open full size</a></p>' : '') +
    (d.seeUrl ? '<p style="text-align:center"><a href="' + esc(d.seeUrl) + '" style="background:#21A348;color:#fff;padding:12px 26px;border-radius:4px;text-decoration:none;display:inline-block;font-size:14px;font-weight:bold">What We Saw</a></p>' : '') +
    (t.link ? '<p style="text-align:center"><a href="' + t.link.url + '" style="background:#1e6b2e;color:#fff;padding:10px 20px;border-radius:4px;text-decoration:none;display:inline-block;font-size:13px;font-weight:bold">' + esc(t.link.text) + '</a></p>' : '') +
    '<p style="font-size:14px">Questions? Reply to this email or call or text 321.209.0668.</p>' +
    '<p style="font-size:14px">Thank you,<br>WS Lawn Care Services, LLC<br><i style="color:#555">"You Grow It, We Mow It!\u00AE"</i></p>' +
    '<div style="margin:18px 0 8px"><img src="' + NOTIFY_SHORT + '/email/grass.png" width="560" alt="" style="width:100%;max-width:560px;height:auto;display:block"></div>' +
    '<p style="font-size:12px;color:#555">WS Lawn Care Services, LLC &middot; 321.209.0668 &middot; support@wslawncareservicesllc.com</p></div>';
}

// Photos from the crew are Drive files; the thumbnail address works in an email without signing in (same one the visit photo page uses).
function cnPhotoSrc_(u) {
  var m = String(u || '').match(/[?&]id=([\w-]+)|\/d\/([\w-]+)/), id = m && (m[1] || m[2]);
  return id ? 'https://lh3.googleusercontent.com/d/' + id + '=w900' : String(u || '');
}
function cnDateText_(iso) {
  var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return '';
  return Utilities.formatDate(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12), 'America/New_York', 'EEEE, MMMM d');
}
function cnPatch_(id, kind, fields, pending, watch) {
  var f = {}, mask = [];
  Object.keys(fields).forEach(function (k) { f[k] = { stringValue: String(fields[k]) }; });
  Object.keys(fields).forEach(function (k) { mask.push('updateMask.fieldPaths=cn.' + kind + '.' + k); });
  var body = { fields: { cn: { mapValue: { fields: {} } } } }; body.fields.cn.mapValue.fields[kind] = { mapValue: { fields: f } };
  if (pending === false) { mask.push('updateMask.fieldPaths=cnPending'); body.fields.cnPending = { booleanValue: false }; }
  if (watch === true) { mask.push('updateMask.fieldPaths=cnWatch'); body.fields.cnWatch = { booleanValue: true }; }   // bounce check looks at visits flagged cnWatch
  api_(FS + '/visits/' + encodeURIComponent(id) + '?' + mask.join('&'), { method: 'patch', payload: body });
}

// "What We Saw": the photo page the customer opens from the email. Same page and view tracking as the visit report photos (v/index.html, galleries/{key}).
function cnGallery_(id, kind, first, street, c) {
  var key = nGalKey_(id + '-' + kind); if (!key) return '';
  var f = function (x) { return { stringValue: String(x == null ? '' : x) }; };
  var when = c.photoAt || c.requestedAt || new Date().toISOString();
  api_(FS + '/galleries/' + key, { method: 'patch', payload: { fields: { first: f(first), date: f(Utilities.formatDate(new Date(when), 'America/New_York', 'MM/dd/yyyy')), address: f(street),
    photos: { arrayValue: { values: [f(c.photo)] } }, at: f(new Date().toISOString()), head: f('What We Saw'), takenAt: f(when) } } });
  return key;
}
// Every 10 minutes: notice emails sent 30+ minutes ago become "delivered", or "bounced" when a mail-delivery failure names the address.
function cnBounceCheck_() {
  var props = PropertiesService.getScriptProperties();
  if (Date.now() - (+props.getProperty('CN_CHECK_AT') || 0) < 10 * 60000) return;
  props.setProperty('CN_CHECK_AT', String(Date.now()));
  var qr = api_(FS + ':runQuery', { method: 'post', payload: { structuredQuery: { from: [{ collectionId: 'visits' }],
    where: { fieldFilter: { field: { fieldPath: 'cnWatch' }, op: 'EQUAL', value: { booleanValue: true } } }, limit: 50 } } });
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
    var cn = v.cn || {}, open = 0;
    Object.keys(cn).forEach(function (k) {
      var c = cn[k] || {};
      if (c.emailStatus !== 'sent') return;
      var to = String(c.emailTo || '').toLowerCase(), at = Date.parse(c.sentAt || '');
      if (!to || !at) return;
      if (Date.now() - at < 30 * 60000) { open++; return; }
      cnPatch_(id, k, { emailStatus: bounced.indexOf(to) > -1 ? 'bounced' : 'delivered' });
    });
    if (!open) api_(FS + '/visits/' + encodeURIComponent(id) + '?updateMask.fieldPaths=cnWatch', { method: 'patch', payload: { fields: { cnWatch: { booleanValue: false } } } });
  });
}

// Called from reportTick every 5 minutes. Returns a short status string (also logged).
function cnTick_() {
  var props = PropertiesService.getScriptProperties(), mode = String(props.getProperty('NOTIFY_MODE') || 'off').toLowerCase();
  if (mode !== 'test' && mode !== 'live') return 'Notify is off.';
  var testEmail = String(props.getProperty('NOTIFY_TEST_EMAIL') || '').trim();
  if (mode === 'test' && !testEmail) return 'Test mode needs NOTIFY_TEST_EMAIL.';
  try { cnBounceCheck_(); } catch (e) { Logger.log('Notice bounce check: ' + e); }
  var lock = LockService.getScriptLock(); if (!lock.tryLock(15000)) return 'Busy.';
  try {
    var qr = api_(FS + ':runQuery', { method: 'post', payload: { structuredQuery: { from: [{ collectionId: 'visits' }],
      where: { fieldFilter: { field: { fieldPath: 'cnPending' }, op: 'EQUAL', value: { booleanValue: true } } }, limit: 25 } } });
    if (qr.code !== 200) return 'cn query failed ' + qr.code;
    var rows = qr.body; if (typeof rows === 'string') { try { rows = JSON.parse(rows); } catch (e) { rows = []; } }
    if (!Array.isArray(rows)) return 'cn query error';
    var docs = rows.filter(function (x) { return x.document; }).map(function (x) { return x.document; });
    if (!docs.length) return 'No customer notices waiting.';
    var book = nContacts_(), sent = 0;
    docs.forEach(function (doc) {
      var id = doc.name.split('/').pop(), v = {};
      Object.keys(doc.fields || {}).forEach(function (k) { v[k] = nVal_(doc.fields[k]); });
      var cn = v.cn || {}, kinds = Object.keys(cn).filter(function (k) { return cn[k] && cn[k].status === 'ready' && CN_KINDS[k]; });
      if (!kinds.length) { api_(FS + '/visits/' + encodeURIComponent(id) + '?updateMask.fieldPaths=cnPending', { method: 'patch', payload: { fields: { cnPending: { booleanValue: false } } } }); return; }
      var client = String(v.client || '').trim(), after = client.indexOf(',') > -1 ? client.split(',')[1].trim() : '';
      var biz = /^(llc|inc|co|corp|ltd|l\.l\.c)\b/i.test(after);
      var first = biz ? client.split(',')[0].trim() : after ? after.split(' ')[0] : client.split(' ')[0];
      var hit = nFind_(book, client, v.address) || (mode === 'test' ? { email: '' } : null);
      kinds.forEach(function (kind, i) {
        var last = i === kinds.length - 1, logId = 'cn-' + id + '-' + kind, st = nState_(logId);
        if (st.indexOf('sent') === 0) { cnPatch_(id, kind, { status: mode === 'test' ? 'tested' : 'sent' }, last ? false : undefined); return; }
        var to = mode === 'test' ? testEmail : (hit && hit.email) || '';
        if (!to) { nLog_(logId, 'no contact', { client: client }); cnPatch_(id, kind, { status: 'nocontact' }, last ? false : undefined); return; }
        var street = String(v.address || '').split(',')[0].trim(), c = cn[kind] || {};
        var t = cnTemplate_(kind, { street: street, dateText: cnDateText_(c.date) });
        var gkey = '', seeUrl = '';
        if (c.photo) { try { gkey = cnGallery_(id, kind, first, street, c); if (gkey) seeUrl = NOTIFY_SHORT + '/v/?k=' + gkey + '&c=e'; } catch (e) { Logger.log('Notice photo page: ' + e); } }
        MailApp.sendEmail({ to: to, subject: (mode === 'test' ? '[TEST] ' : '') + t.subject, htmlBody: cnHtml_(t, { firstName: first, street: street, photo: String(c.photo || ''), seeUrl: seeUrl }),
          body: t.title + '. Questions? Call or text 321.209.0668.', name: 'WS Lawn Care Services', replyTo: 'support@wslawncareservicesllc.com' });
        nLog_(logId, mode === 'test' ? 'sent (test)' : 'sent', { client: client, kind: kind });
        cnPatch_(id, kind, { status: mode === 'test' ? 'tested' : 'sent', sentAt: new Date().toISOString(), emailTo: to, emailStatus: 'sent', galleryKey: gkey }, last ? false : undefined, true);
        sent++;
      });
    });
    return 'Customer notices sent: ' + sent + '.';
  } finally { lock.releaseLock(); }
}

// One-click preview: emails every notice to NOTIFY_TEST_EMAIL only (never a customer). Run from the editor.
function cnPreviewAll() {
  var testEmail = String(PropertiesService.getScriptProperties().getProperty('NOTIFY_TEST_EMAIL') || '').trim();
  if (!testEmail) throw new Error('Set NOTIFY_TEST_EMAIL first.');
  Object.keys(CN_KINDS).forEach(function (k) {
    var t = cnTemplate_(k, { street: '301 Mockingbird Ln', dateText: 'Monday, December 28' });
    MailApp.sendEmail({ to: testEmail, subject: '[PREVIEW] ' + t.subject, htmlBody: cnHtml_(t, { firstName: 'Willie', street: '301 Mockingbird Ln' }), body: t.title, name: 'WS Lawn Care Services', replyTo: 'support@wslawncareservicesllc.com' });
  });
  Logger.log('Sent previews to the test email.');
}
