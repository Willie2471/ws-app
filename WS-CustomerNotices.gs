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
  today:     { skip: false, label: 'Added to today\'s lineup' }
};

// subject + heading + paragraphs (plain text, escaped when built). {a} = street address.
function cnTemplate_(kind, d) {
  var a = d.street ? ' at ' + d.street : '';
  switch (kind) {
    case 'rain': return { subject: '\uD83C\uDF27 Rain delay: your mowing visit', title: 'Rain Delay', paras: [
      'Because of rain and wet ground, we held off mowing your property' + a + ' today. We will come back at our next opportunity, as soon as the ground is firm enough.',
      'Why we wait: mowing wet turf compacts the soil and leaves ruts, tears the grass blades instead of cutting them cleanly (which invites fungus and disease), and leaves wet clumps that smother the grass underneath. A short delay protects the lawn you have invested in.',
      'If you are on an every-other-week schedule, a weekly schedule in the rainy season means a rained-out visit only pushes you back one week instead of two. Call or text us at 321.209.0668 if you would like to switch.'] };
    case 'pet': return { subject: 'Pet waste in the work area: we could not mow today', title: 'Pet Waste Notice', paras: [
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
    (t.link ? '<p style="text-align:center"><a href="' + t.link.url + '" style="background:#1e6b2e;color:#fff;padding:10px 20px;border-radius:4px;text-decoration:none;display:inline-block;font-size:13px;font-weight:bold">' + esc(t.link.text) + '</a></p>' : '') +
    '<p style="font-size:14px">Questions? Reply to this email or call or text 321.209.0668.</p>' +
    '<p style="font-size:14px">Thank you,<br>WS Lawn Care Services, LLC<br><i style="color:#555">"You Grow It, We Mow It!\u00AE"</i></p>' +
    '<div style="margin:18px 0 8px"><img src="' + NOTIFY_SHORT + '/email/grass.png" width="560" alt="" style="width:100%;max-width:560px;height:auto;display:block"></div>' +
    '<p style="font-size:12px;color:#555">WS Lawn Care Services, LLC &middot; 321.209.0668 &middot; support@wslawncareservicesllc.com</p></div>';
}

function cnPatch_(id, kind, fields, pending) {
  var f = {}, mask = [];
  Object.keys(fields).forEach(function (k) { f[k] = { stringValue: String(fields[k]) }; });
  Object.keys(fields).forEach(function (k) { mask.push('updateMask.fieldPaths=cn.' + kind + '.' + k); });
  var body = { fields: { cn: { mapValue: { fields: {} } } } }; body.fields.cn.mapValue.fields[kind] = { mapValue: { fields: f } };
  if (pending === false) { mask.push('updateMask.fieldPaths=cnPending'); body.fields.cnPending = { booleanValue: false }; }
  api_(FS + '/visits/' + encodeURIComponent(id) + '?' + mask.join('&'), { method: 'patch', payload: body });
}

// Called from reportTick every 5 minutes. Returns a short status string (also logged).
function cnTick_() {
  var props = PropertiesService.getScriptProperties(), mode = String(props.getProperty('NOTIFY_MODE') || 'off').toLowerCase();
  if (mode !== 'test' && mode !== 'live') return 'Notify is off.';
  var testEmail = String(props.getProperty('NOTIFY_TEST_EMAIL') || '').trim();
  if (mode === 'test' && !testEmail) return 'Test mode needs NOTIFY_TEST_EMAIL.';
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
        var t = cnTemplate_(kind, { street: String(v.address || '').split(',')[0].trim() });
        var attach = [];
        MailApp.sendEmail({ to: to, subject: (mode === 'test' ? '[TEST] ' : '') + t.subject, htmlBody: cnHtml_(t, { firstName: first }),
          body: t.title + '. Questions? Call or text 321.209.0668.', name: 'WS Lawn Care Services', replyTo: 'support@wslawncareservicesllc.com' });
        nLog_(logId, mode === 'test' ? 'sent (test)' : 'sent', { client: client, kind: kind });
        cnPatch_(id, kind, { status: mode === 'test' ? 'tested' : 'sent', sentAt: new Date().toISOString(), emailTo: to }, last ? false : undefined);
        sent++;
      });
    });
    return 'Customer notices sent: ' + sent + '.';
  } finally { lock.releaseLock(); }
}

// One-click preview: emails all eight notices to NOTIFY_TEST_EMAIL only (never a customer). Run from the editor.
function cnPreviewAll() {
  var testEmail = String(PropertiesService.getScriptProperties().getProperty('NOTIFY_TEST_EMAIL') || '').trim();
  if (!testEmail) throw new Error('Set NOTIFY_TEST_EMAIL first.');
  Object.keys(CN_KINDS).forEach(function (k) {
    var t = cnTemplate_(k, { street: '301 Mockingbird Ln' });
    MailApp.sendEmail({ to: testEmail, subject: '[PREVIEW] ' + t.subject, htmlBody: cnHtml_(t, { firstName: 'Willie' }), body: t.title, name: 'WS Lawn Care Services', replyTo: 'support@wslawncareservicesllc.com' });
  });
  Logger.log('Sent 8 previews to the test email.');
}
