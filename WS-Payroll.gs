/**
 * WS-Payroll.gs  -  add as a FIFTH file in the "WS Push Relay" Apps Script project (next to WS-Calendar, which it needs).
 *
 * WHAT IT DOES
 *  1. Every Completed Report (SA, emailed ~9 PM) now lists "Assigned Resources" for the day's jobs. WS-Calendar reads it, and for each
 *     person on a day that had at least one completed job, this file adds one row to the "Payroll" tab of the WS Master Job List
 *     sheet: Date, Name, 8 hours. (A person on several jobs that day is still one row.)
 *  2. Pay periods are two weeks, Monday to Sunday, starting Mon Dec 7, 2026 (Dec 7-20, Dec 21 - Jan 3, ...).
 *  3. On the Monday after a period ends, about 5 AM, it:
 *       - makes a printable PDF (pay period, each person's days and hours, day by day detail, a sign-off line),
 *       - saves it in the Drive folder "WS Payroll Records" (the permanent record) and logs the period on the "Payroll Periods" tab,
 *       - opens a Support Ticket in the app, category Schedule / Payroll, assigned to Sandra, with the totals and the PDF link.
 *         The ticket also goes through the ticket feed, so the relay's usual alert reaches Sandra's phone.
 *
 * THE "PAYROLL" TAB IS YOURS TO EDIT. The script only ever ADDS rows (from reports it has not read before). Fix a day, add someone,
 * or delete a row (sick day, no work) and it stays that way. Add a row by hand: Date (yyyy-mm-dd), Name, 8, Source "Manual".
 * Days before this feature started (Dec 7-10) have no Assigned Resources on the report, so add those rows by hand.
 *
 * SETUP: pick  setupPayroll  and Run once (approve if asked). It creates the two tabs and the 5 AM daily check.
 * CHECK:  payPreview  builds the PDF for the period that is in progress right now (no ticket) and logs its link.
 * REDO:   payRun with a start date, e.g. payRunFor('2026-12-07'), rebuilds a finished period and opens a new ticket for it.
 *
 * Uses the relay's own FS, api_, doc_ and users_ helpers. Needs the Drive scope that WS-Calendar already uses.
 */
var PAY_ANCHOR = '2026-12-07';      // first Monday of the first pay period
var PAY_DAYS = 14;                  // two weeks
var PAY_HOURS = 8;                  // hours credited per person per day worked
var PAY_TAB = 'Payroll';
var PAY_COLS = ['Date', 'Name', 'Hours', 'Source', 'Added'];
var PAY_PER_TAB = 'Payroll Periods';
var PAY_PER_COLS = ['Period Start', 'Period End', 'Generated', 'Ticket', 'PDF Link', 'Totals'];
var PAY_FOLDER = 'WS Payroll Records';
var PAY_CATEGORY = 'Schedule / Payroll';
var PAY_ASSIGNEE = 'Sandra';        // matched to the name on her Staff Hub profile

/* ---------- dates (all plain yyyy-mm-dd text, Eastern) ---------- */
function payDayNum_(s) { var p = String(s).split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 864e5; }
function payAddDays_(s, n) { return new Date((payDayNum_(s) + n) * 864e5).toISOString().slice(0, 10); }
function payPeriodFor_(day) {
  var k = Math.floor((payDayNum_(day) - payDayNum_(PAY_ANCHOR)) / PAY_DAYS), start = payAddDays_(PAY_ANCHOR, k * PAY_DAYS);
  return { start: start, end: payAddDays_(start, PAY_DAYS - 1) };
}
var PAY_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var PAY_DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function payNice_(s, withYear) { var p = String(s).split('-'); return PAY_MON[+p[1] - 1] + ' ' + (+p[2]) + (withYear ? ', ' + p[0] : ''); }
function payDow_(s) { return PAY_DOW[new Date(payDayNum_(s) * 864e5).getUTCDay()]; }
function payLabel_(per) { return payNice_(per.start) + ' - ' + payNice_(per.end, true); }
function payToday_() { return Utilities.formatDate(new Date(), CAL_TZ, 'yyyy-MM-dd'); }

/* ---------- setup / tabs ---------- */
function setupPayroll() {
  var ss = SpreadsheetApp.openById(CAL_SHEET_ID);
  payTab_(ss); payPerTab_(ss);
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'payTick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('payTick').timeBased().everyDays(1).atHour(5).inTimezone(CAL_TZ).create();
  var cur = payPeriodFor_(payToday_());
  Logger.log('Payroll ready. Current period: ' + payLabel_(cur) + '. The next ticket goes out the Monday after it ends (' + payAddDays_(cur.end, 1) + ') at about 5 AM.');
}
function payTab_(ss) {
  var t = ss.getSheetByName(PAY_TAB);
  if (!t) {
    t = ss.insertSheet(PAY_TAB);
    t.getRange(1, 1, 1, PAY_COLS.length).setValues([PAY_COLS]).setFontWeight('bold'); t.setFrozenRows(1);
    t.getRange(1, 1, 3000, 1).setNumberFormat('@'); t.getRange(1, 5, 3000, 1).setNumberFormat('@');   // dates stay plain text
  }
  return t;
}
function payPerTab_(ss) {
  var t = ss.getSheetByName(PAY_PER_TAB);
  if (!t) {
    t = ss.insertSheet(PAY_PER_TAB);
    t.getRange(1, 1, 1, PAY_PER_COLS.length).setValues([PAY_PER_COLS]).setFontWeight('bold'); t.setFrozenRows(1);
    t.getRange(1, 1, 500, 3).setNumberFormat('@');
  }
  return t;
}

/* ---------- 1. record the day's crew (called by WS-Calendar for each new Completed Report) ---------- */
// pairs: [[date, name, reportDate], ...]. Adds a row only if that person has none yet for that date.
function payAdd_(ss, pairs) {
  if (!pairs || !pairs.length) return '';
  try { pairs = payAdjust_(pairs); } catch (e) { console.error('payAdjust ' + e); }   // WS-PayrollClock.gs: dispatch crew + Crew Clock hours (falls back to the report if unavailable)
  var t = payTab_(ss), have = {};
  if (t.getLastRow() > 1) t.getRange(2, 1, t.getLastRow() - 1, 2).getValues().forEach(function (r) { have[String(r[0]) + '|' + cmpNorm_(r[1])] = 1; });
  var add = [], stamp = Utilities.formatDate(new Date(), CAL_TZ, 'yyyy-MM-dd HH:mm');
  pairs.forEach(function (p) {
    var k = p[0] + '|' + cmpNorm_(p[1]);
    if (have[k] || p[0] < PAY_ANCHOR) return;
    have[k] = 1; add.push([p[0], p[1], p[3] || PAY_HOURS, p[4] || ('Report ' + p[2]), stamp]);
  });
  if (!add.length) return '';
  add.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1].localeCompare(b[1]); });
  t.getRange(t.getLastRow() + 1, 1, add.length, PAY_COLS.length).setValues(add);
  return ' Payroll: ' + add.length + ' day(s) recorded.';
}

/* ---------- 2. totals for a period ---------- */
// rows: [[date, name, hours], ...]  completedDays: dates that had completed jobs (from the Completed tab)
function payTotals_(per, rows, completedDays) {
  var people = {}, order = [], byDay = {}, seen = {};
  rows.forEach(function (r) {
    var d = String(r[0]), nm = String(r[1]).trim(), h = Number(r[2]) || 0;
    if (d < per.start || d > per.end || !nm || !h) return;
    var k = d + '|' + cmpNorm_(nm); if (seen[k]) return; seen[k] = 1;   // a person counts once per day
    var key = cmpNorm_(nm);
    if (!people[key]) { people[key] = { name: nm, days: [], hours: 0 }; order.push(key); }
    people[key].days.push(d); people[key].hours += h;
    (byDay[d] = byDay[d] || []).push({ name: nm, hours: h });
  });
  var list = order.map(function (k) { return people[k]; }).sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });
  list.forEach(function (p) { p.days.sort(); });
  var days = Object.keys(byDay).sort().map(function (d) {
    return { date: d, people: byDay[d].sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; }) };
  });
  var missing = (completedDays || []).filter(function (d) { return d >= per.start && d <= per.end && !byDay[d]; }).sort();
  return { people: list, days: days, missing: missing, total: list.reduce(function (s, p) { return s + p.hours; }, 0) };
}
function payRows_(ss, per) {
  var t = ss.getSheetByName(PAY_TAB);
  return !t || t.getLastRow() < 2 ? [] : t.getRange(2, 1, t.getLastRow() - 1, 3).getValues().map(function (r) {
    return [r[0] instanceof Date ? Utilities.formatDate(r[0], CAL_TZ, 'yyyy-MM-dd') : String(r[0]).slice(0, 10), r[1], r[2]];   // a date Sheets turned into a real date still works
  });
}
function payCompletedDays_(ss) {
  var t = ss.getSheetByName(CMP_TAB), s = {};
  if (t && t.getLastRow() > 1) t.getRange(2, 2, t.getLastRow() - 1, 13).getValues().forEach(function (r) { if (/^complete/i.test(String(r[12]))) s[String(r[0])] = 1; });
  return Object.keys(s);
}

/* ---------- 3. the printable sheet ---------- */
function payEsc_(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function payHtml_(per, tot, generated, draft) {
  var h = [];
  h.push('<html><head><meta charset="utf-8"><style>',
    '@page { size: letter; margin: 0.6in; }',
    'body { font-family: Arial, Helvetica, sans-serif; color: #1c2b21; font-size: 12px; }',
    'h1 { color: #21A348; font-size: 22px; margin: 0 0 2px; } h2 { font-size: 14px; margin: 22px 0 6px; border-bottom: 2px solid #21A348; padding-bottom: 3px; }',
    '.sub { color: #55655a; margin: 0 0 14px; } .box { background: #f1f7f3; border: 1px solid #cfe3d5; padding: 10px 14px; margin: 10px 0; }',
    '.box b { font-size: 16px; } table { border-collapse: collapse; width: 100%; } th { text-align: left; background: #21A348; color: #fff; padding: 6px 8px; }',
    'td { padding: 6px 8px; border-bottom: 1px solid #dde7e0; } td.n, th.n { text-align: right; } tr.tot td { font-weight: bold; border-top: 2px solid #1c2b21; border-bottom: none; }',
    '.warn { background: #fff4e0; border: 1px solid #f0c987; padding: 8px 12px; margin: 10px 0; } .sig { margin-top: 36px; } .sig td { border: none; padding: 18px 8px 0; }',
    '.line { border-top: 1px solid #1c2b21; padding-top: 3px; font-size: 11px; color: #55655a; } .foot { margin-top: 24px; color: #55655a; font-size: 10px; }',
    '</style></head><body>');
  h.push('<h1>WS Lawn Care Services, LLC</h1><p class="sub">Payroll hours' + (draft ? ' &mdash; PREVIEW (period still open)' : '') + '</p>');
  h.push('<div class="box"><div>Pay period</div><b>' + payEsc_(payLabel_(per)) + '</b> &nbsp;(' + payDow_(per.start) + ' to ' + payDow_(per.end) + ', 2 weeks)<br>' +
    'Prepared for: Sandra (office) &nbsp;&middot;&nbsp; Generated: ' + payEsc_(generated) + '</div>');
  h.push('<h2>Hours by person</h2><table><tr><th>Name</th><th class="n">Days worked</th><th class="n">Hours</th></tr>');
  tot.people.forEach(function (p) { h.push('<tr><td>' + payEsc_(p.name) + '</td><td class="n">' + p.days.length + '</td><td class="n">' + p.hours + '</td></tr>'); });
  if (!tot.people.length) h.push('<tr><td colspan="3">No hours recorded for this period.</td></tr>');
  h.push('<tr class="tot"><td>Total</td><td class="n">' + tot.people.reduce(function (s, p) { return s + p.days.length; }, 0) + '</td><td class="n">' + tot.total + '</td></tr></table>');
  if (tot.missing.length) h.push('<div class="warn"><b>Check these days:</b> completed jobs were recorded on ' + payEsc_(tot.missing.map(function (d) { return payDow_(d) + ' ' + payNice_(d); }).join(', ')) +
    ' but no crew was listed, so no hours were added. Add them on the Payroll tab if people worked.</div>');
  h.push('<h2>Day by day</h2><table><tr><th>Date</th><th>Day</th><th>Name</th><th class="n">Hours</th></tr>');
  tot.days.forEach(function (d) {
    d.people.forEach(function (p, i) {
      h.push('<tr><td>' + (i ? '' : payEsc_(payNice_(d.date))) + '</td><td>' + (i ? '' : payDow_(d.date)) + '</td><td>' + payEsc_(p.name) + '</td><td class="n">' + p.hours + '</td></tr>');
    });
  });
  if (!tot.days.length) h.push('<tr><td colspan="4">Nothing recorded.</td></tr>');
  h.push('</table>');
  h.push('<table class="sig"><tr><td style="width:55%"><div class="line">Reviewed by</div></td><td><div class="line">Date</div></td></tr></table>');
  h.push('<div class="foot">Hours are credited as ' + PAY_HOURS + ' per person for each day they were assigned to completed jobs (from the Service Autopilot Completed Report). ' +
    'Record kept in the WS Master Job List sheet, Payroll tab.</div></body></html>');
  return h.join('');
}
function payFolder_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('PAY_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var it = DriveApp.getFoldersByName(PAY_FOLDER), f = it.hasNext() ? it.next() : DriveApp.createFolder(PAY_FOLDER);
  props.setProperty('PAY_FOLDER_ID', f.getId());
  return f;
}
function payPdf_(per, tot, draft) {
  var generated = Utilities.formatDate(new Date(), CAL_TZ, "EEE MMM d, yyyy 'at' h:mm a"), html = payHtml_(per, tot, generated, draft);
  var name = (draft ? 'PREVIEW ' : '') + 'Payroll Hours ' + per.start + ' to ' + per.end + '.pdf';
  var blob = Utilities.newBlob(html, 'text/html', 'payroll.html').getAs('application/pdf').setName(name);
  var f = payFolder_().createFile(blob);
  try { f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { Logger.log('PDF link sharing not allowed: ' + e); }
  return { url: f.getUrl(), name: name };
}

/* ---------- 4. the support ticket ---------- */
function payFsv_(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Math.floor(v) === v ? { integerValue: String(v) } : { doubleValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(payFsv_) } };
  return { stringValue: String(v) };
}
function payFields_(o) { var f = {}; Object.keys(o).forEach(function (k) { f[k] = payFsv_(o[k]); }); return { fields: f }; }
function payNextTicket_() {   // atomic +1 on counters/tickets, same counter the app uses for WS-0001, WS-0002 ...
  var base = FS.replace(/^https:\/\/firestore\.googleapis\.com\/v1\//, '');
  var r = api_(FS + ':commit', { method: 'post', payload: { writes: [{ transform: { document: base + '/counters/tickets',
    fieldTransforms: [{ fieldPath: 'n', increment: { integerValue: '1' } }] } }] } });
  if (r.code !== 200) throw new Error('ticket counter ' + r.code + ' ' + String(r.body).slice(0, 200));
  return Number(JSON.parse(r.body).writeResults[0].transformResults[0].integerValue);
}
function payFindUser_(first) {
  var users = users_(), re = new RegExp('^' + first, 'i'), hit = null;
  Object.keys(users).forEach(function (id) { if (!hit && re.test(String(users[id].name || users[id].displayName || '').trim())) hit = id; });
  return hit;
}
function payTicketText_(per, tot, pdfUrl) {
  var L = ['Payroll hours for ' + payLabel_(per), ''];
  L.push('Hours are credited as ' + PAY_HOURS + ' per person for each day they were assigned to completed jobs.', '', 'HOURS BY PERSON');
  tot.people.forEach(function (p) { L.push('- ' + p.name + ': ' + p.hours + ' hours (' + p.days.length + ' day' + (p.days.length === 1 ? '' : 's') + ')'); });
  if (!tot.people.length) L.push('- Nothing recorded for this period.');
  L.push('Total: ' + tot.total + ' hours', '', 'DAY BY DAY');
  tot.days.forEach(function (d) { L.push('- ' + payDow_(d.date) + ' ' + payNice_(d.date) + ': ' + d.people.map(function (p) { return p.name; }).join(', ')); });
  if (tot.missing.length) L.push('', 'CHECK: completed jobs on ' + tot.missing.map(function (d) { return payNice_(d); }).join(', ') + ' had no crew listed, so no hours were added. Add them on the Payroll tab if people worked.');
  L.push('', 'Printable PDF (opens in Google Drive, tap or click Print): ' + pdfUrl);
  L.push('Record: WS Master Job List sheet, Payroll tab. PDF copies are kept in the Drive folder "' + PAY_FOLDER + '".');
  return L.join('\n');
}
function payMakeTicket_(per, tot, pdfUrl) {
  var n = payNextTicket_(), code = 'WS-' + ('0000' + n).slice(-4), uid = payFindUser_(PAY_ASSIGNEE), now = new Date();
  var title = 'Payroll hours for ' + payLabel_(per);
  var r = api_(FS + '/tickets', { method: 'post', payload: payFields_({
    number: n, code: code, title: title, category: PAY_CATEGORY, priority: 'normal', status: 'open', description: payTicketText_(per, tot, pdfUrl), photos: [],
    createdBy: 'payroll-auto', createdByName: 'WS Payroll (automatic)', assignedTo: uid || '', assignees: uid ? [uid] : [], createdAt: now, updatedAt: now }) });
  if (r.code !== 200) throw new Error('ticket write ' + r.code + ' ' + String(r.body).slice(0, 200));
  // ticket feed note: this is what alerts the assignee (same wording the app uses)
  var text = '🎫 ' + code + ' opened by WS Payroll (automatic): ' + title + ' (' + PAY_CATEGORY + ' · Normal)';
  var m = api_(FS + '/conversations/tickets/messages', { method: 'post', payload: payFields_({ uid: 'payroll-auto', name: 'WS Payroll (automatic)', text: text, system: true, createdAt: now }) });
  if (m.code !== 200) Logger.log('ticket feed note ' + m.code + ' ' + String(m.body).slice(0, 200));
  var u = api_(FS + '/conversations/tickets?updateMask.fieldPaths=lastMessageAt&updateMask.fieldPaths=lastMessageBy&updateMask.fieldPaths=lastMessageText',
    { method: 'patch', payload: payFields_({ lastMessageAt: now, lastMessageBy: 'payroll-auto', lastMessageText: text.slice(0, 120) }) });
  if (u.code !== 200) Logger.log('ticket feed update ' + u.code + ' ' + String(u.body).slice(0, 200));
  return { code: code, assigned: !!uid };
}

/* ---------- 5. run ---------- */
// Runs every day at 5 AM. Acts only when a finished period has not been reported yet (catches up if a day was missed).
function payTick() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return 'busy';
  try {
    var cur = payPeriodFor_(payToday_()), prev = { start: payAddDays_(cur.start, -PAY_DAYS), end: payAddDays_(cur.start, -1) };
    if (prev.start < PAY_ANCHOR) return 'Nothing due yet.';
    return payReport_(prev, false);
  } finally { lock.releaseLock(); }
}
function payRunFor(start) {   // rebuild a finished period by hand, e.g. payRunFor('2026-12-07'); opens a NEW ticket
  var per = payPeriodFor_(String(start)); Logger.log(payReport_(per, true));
}
function payPreview() {       // current period so far: PDF only, no ticket
  var ss = SpreadsheetApp.openById(CAL_SHEET_ID), per = payPeriodFor_(payToday_());
  var tot = payTotals_(per, payRows_(ss, per), payCompletedDays_(ss)), pdf = payPdf_(per, tot, true);
  Logger.log('Preview for ' + payLabel_(per) + ': ' + tot.total + ' hours so far. ' + pdf.url);
}
function payReport_(per, force) {
  var props = PropertiesService.getScriptProperties(), ss = SpreadsheetApp.openById(CAL_SHEET_ID);
  if (!force && props.getProperty('PAY_DONE_' + per.start)) return 'Already reported ' + payLabel_(per) + '.';
  var tot = payTotals_(per, payRows_(ss, per), payCompletedDays_(ss));
  var pdfUrl = (!force && props.getProperty('PAY_PDF_' + per.start)) || '';
  if (!pdfUrl) { pdfUrl = payPdf_(per, tot, false).url; if (!force) props.setProperty('PAY_PDF_' + per.start, pdfUrl); }
  var tk = (!force && props.getProperty('PAY_TICKET_' + per.start)) || '';
  if (!tk) { tk = payMakeTicket_(per, tot, pdfUrl).code; if (!force) props.setProperty('PAY_TICKET_' + per.start, tk); }
  var t = payPerTab_(ss);
  t.getRange(t.getLastRow() + 1, 1, 1, PAY_PER_COLS.length).setValues([[per.start, per.end, Utilities.formatDate(new Date(), CAL_TZ, 'yyyy-MM-dd HH:mm'), tk, pdfUrl,
    tot.people.map(function (p) { return p.name + ' ' + p.hours + 'h'; }).join(', ') + ' (total ' + tot.total + 'h)']]);
  if (!force) props.setProperty('PAY_DONE_' + per.start, '1');
  return 'Reported ' + payLabel_(per) + ': ' + tot.total + ' hours, ticket ' + tk + '. ' + pdfUrl;
}
