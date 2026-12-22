/**
 * WS Sandbox  (lives in the WS Push Relay Apps Script project)
 *
 * A safe test client for walking a visit from start to finish before going live.
 *   Test client : "Arreola, Willie" at the made-up address SBX_ADDRESS (Work Calendar job added in the app, tagged sandbox:true)
 *   Messages    : stay in NOTIFY_MODE=test, so the email and text go only to your own test phone and email.
 *
 * sandboxSeed()      adds today's test job (run again with a date, e.g. sandboxSeed('2026-12-23'), for another day). Safe to repeat: one job per day.
 * sandboxPreview()   lists what the cleanup WOULD delete. Deletes nothing.
 * sandboxCleanup()   deletes the test data for a clean live start (see list below). Run sandboxPreview first.
 *
 * What cleanup removes: the tagged test jobs, their visit and dispatch records, the customer-report log and photo page,
 * feedback tickets for the test client, and the test rows in the WS Customer Feedback sheet.
 * What it does NOT touch: real jobs, real customers, and time punches. Clock punches and SA "Job Completed" test events made while
 * testing are not tagged, so check Crew Clock / Day Close for them and remove those by hand once testing is done.
 *
 * Needs from Code.gs: api_, FS. (Same helpers the other relay files use.)
 */
var SBX_CLIENT = 'Arreola, Willie';
var SBX_ADDRESS = '100 Sandbox Ln, Titusville, FL 32780';
var SBX_FEEDBACK_NAMES = ['willie arreola', 'test willie'];

function sbxToday_() { return Utilities.formatDate(new Date(), 'America/New_York', 'yyyy-MM-dd'); }
function sbxHash_(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
function sbxVid_(date, jobDocId) { return date + '_' + sbxHash_('m:' + jobDocId); }   // same id the Crew page gives the job's visit
function sbxStr_(v) { return { stringValue: String(v) }; }

/** Runs a structured query on one collection; returns [{name, fields}] (name = full document path). */
function sbxQuery_(coll, field, op, valueObj) {
  var r = api_(FS + ':runQuery', { method: 'post', payload: { structuredQuery: { from: [{ collectionId: coll }],
    where: { fieldFilter: { field: { fieldPath: field }, op: op, value: valueObj } }, limit: 500 } } });
  if (r.code !== 200) throw new Error('query ' + coll + ' ' + r.code + ' ' + String(r.body).slice(0, 200));
  var body = typeof r.body === 'string' ? JSON.parse(r.body) : r.body;
  return (body || []).filter(function (x) { return x.document; }).map(function (x) { return { name: x.document.name, fields: x.document.fields || {} }; });
}
function sbxDel_(name) {
  var r = api_('https://firestore.googleapis.com/v1/' + name, { method: 'delete' });
  if (r.code !== 200 && r.code !== 404) throw new Error('delete ' + name + ' ' + r.code + ' ' + String(r.body).slice(0, 160));
}
function sbxDocId_(name) { return name.split('/').pop(); }

function sandboxSeed(date) {
  date = date || sbxToday_();
  var have = sbxQuery_('calendarJobs', 'sandbox', 'EQUAL', { booleanValue: true }).filter(function (d) { return (d.fields.date || {}).stringValue === date; });
  if (have.length) return 'Test job already exists for ' + date + '.';
  var r = api_(FS + '/calendarJobs', { method: 'post', payload: { fields: {
    date: sbxStr_(date), client: sbxStr_(SBX_CLIENT), address: sbxStr_(SBX_ADDRESS), service: sbxStr_('TEST - Lawn Maintenance'),
    start: sbxStr_('09:00'), end: sbxStr_('10:00'), phone: sbxStr_(''), note: sbxStr_('Sandbox test visit. Safe to delete.'),
    cancelled: { booleanValue: false }, sandbox: { booleanValue: true },
    createdBy: sbxStr_('sandbox'), createdByName: sbxStr_('Sandbox (test)'), createdAt: { timestampValue: new Date().toISOString() } } } });
  if (r.code !== 200) throw new Error('seed ' + r.code + ' ' + String(r.body).slice(0, 200));
  Logger.log('Test job added for ' + date + ': ' + SBX_CLIENT + ', ' + SBX_ADDRESS);
  return 'Added test job for ' + date;
}

/** Everything cleanup would remove, as [{kind, label, name?, row?}] */
function sbxFind_() {
  var out = [], jobs = sbxQuery_('calendarJobs', 'sandbox', 'EQUAL', { booleanValue: true });
  jobs.forEach(function (j) {
    var date = (j.fields.date || {}).stringValue, id = sbxDocId_(j.name), vid = sbxVid_(date, id);
    out.push({ kind: 'job', label: 'Work Calendar job ' + date, name: j.name });
    ['visits', 'dispatch', 'notifyLog'].forEach(function (c) {
      var r = api_(FS + '/' + c + '/' + encodeURIComponent(vid));
      if (r.code === 200) out.push({ kind: c, label: c + ' record ' + vid, name: FS.replace('https://firestore.googleapis.com/v1/', '') + '/' + c + '/' + vid });
    });
  });
  sbxQuery_('galleries', 'address', 'EQUAL', { stringValue: SBX_ADDRESS }).forEach(function (g) { out.push({ kind: 'gallery', label: 'photo page ' + sbxDocId_(g.name), name: g.name }); });
  sbxQuery_('tickets', 'createdBy', 'EQUAL', { stringValue: 'feedback-auto' }).forEach(function (t) {
    var title = ((t.fields.title || {}).stringValue || '').toLowerCase();
    if (SBX_FEEDBACK_NAMES.some(function (n) { return title.indexOf(n) >= 0; })) out.push({ kind: 'ticket', label: 'ticket ' + ((t.fields.code || {}).stringValue || '') + ' ' + (t.fields.title || {}).stringValue, name: t.name });
  });
  var sh = SpreadsheetApp.openById(FB_SHEET_ID).getSheetByName(FB_TAB), last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, 3).getValues().forEach(function (row, i) {
    if (SBX_FEEDBACK_NAMES.indexOf(String(row[2]).trim().toLowerCase()) >= 0) out.push({ kind: 'feedbackRow', label: 'feedback sheet row ' + (i + 2) + ' (' + row[2] + ')', row: i + 2 });
  });
  return out;
}

function sandboxPreview() {
  var f = sbxFind_();
  Logger.log(f.length ? 'Cleanup would delete ' + f.length + ' item(s):\n- ' + f.map(function (x) { return x.label; }).join('\n- ') : 'Nothing to clean up.');
  return f.length;
}

/** Deletes exactly what sandboxPreview lists. */
function sandboxCleanup() {
  var lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) return 'busy';
  try {
    var f = sbxFind_(), rows = [], n = 0;
    f.forEach(function (x) { if (x.kind === 'feedbackRow') rows.push(x.row); else { sbxDel_(x.name); n++; } });
    rows.sort(function (a, b) { return b - a; });
    var sh = SpreadsheetApp.openById(FB_SHEET_ID).getSheetByName(FB_TAB);
    rows.forEach(function (r) { sh.deleteRow(r); n++; });
    Logger.log('Deleted ' + n + ' test item(s).');
    return 'Deleted ' + n;
  } finally { lock.releaseLock(); }
}
