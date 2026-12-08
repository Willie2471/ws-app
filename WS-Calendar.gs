/**
 * WS-Calendar.gs  -  add as a THIRD file in the "WS Push Relay" Apps Script project (next to WS-Lineup.gs).
 * Publishes the "WS Master Job List" Google Sheet (built by the "WS Dispatch Calendar Sync" project) to the app:
 *   Firestore config/calendar       -> job list for the Work Calendar (no prices)
 *   Firestore config/calendarMoney  -> prices, office roles only (rules enforce it)
 * Uses the relay's own FS and api_ helpers, the same way lineupTick does.
 *
 * Needs the https://www.googleapis.com/auth/spreadsheets scope in appsscript.json (to read the master sheet).
 * SETUP: pick  setupCalendar  and Run (approve once). It publishes right away, then checks every 15 minutes
 * and only writes when something changed. Check View > Logs.
 */
var CAL_SHEET_ID = '1lrpevxZVOID322cxLzQzxuV-A5lJ12MsfGPO045ALDY';   // WS Master Job List
var CAL_TZ = 'America/New_York';
var CAL_KEEP_DAYS = 7;   // jobs older than this many days stay in the sheet but are not sent to the app

function setupCalendar() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'calTick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('calTick').timeBased().everyMinutes(15).create();
  Logger.log('Calendar ready. ' + calTick(true));
}
function testCalendar() { Logger.log(calTick(true)); }   // re-publishes right now

function calTick(force) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return 'busy';
  try {
    var sh = SpreadsheetApp.openById(CAL_SHEET_ID).getSheetByName('Jobs');
    if (!sh || sh.getLastRow() < 2) return 'Master sheet has no jobs yet.';
    var v = sh.getDataRange().getValues(), H = {};
    v[0].forEach(function (n, i) { H[String(n).trim()] = i; });
    function g(r, n) { var x = r[H[n]]; return x === undefined || x === null ? '' : x; }
    var cutoff = Utilities.formatDate(new Date(Date.now() - CAL_KEEP_DAYS * 864e5), CAL_TZ, 'yyyy-MM-dd');
    var jobs = [], money = {};
    // Match the latest reports. Every job on the newest Pending report was stamped with the same "Last Seen" time,
    // so a Pending job with an older stamp has since left that report (deleted, moved or dispatched) and is not sent.
    // Dispatched jobs that came in on a Daily report (Source "Daily") are kept. The sheet itself keeps every row.
    var latest = v.slice(1).reduce(function (m, r) {
      var t = String(g(r, 'Last Seen'));
      return g(r, 'Source') === 'Pending' && t > m ? t : m;
    }, '');
    v.slice(1).forEach(function (r) {
      var d = g(r, 'Job Date');
      if (d instanceof Date) d = Utilities.formatDate(d, CAL_TZ, 'yyyy-MM-dd');
      d = String(d);
      if (!d || d < cutoff || !g(r, 'Key')) return;
      if (g(r, 'Source') === 'Pending' && String(g(r, 'Last Seen')) < latest) return;
      var addr = [g(r, 'Address 1'), g(r, 'Address 2')].filter(String).join(' ');
      var city = [g(r, 'City'), [g(r, 'State'), g(r, 'Zip')].filter(String).join(' ')].filter(String).join(', ');
      var key = String(g(r, 'Key'));
      jobs.push({
        key: key, date: d, client: String(g(r, 'Client')), start: String(g(r, 'Start')), end: String(g(r, 'End')),
        service: String(g(r, 'Service')), type: String(g(r, 'Type')), hours: Number(g(r, 'Hours')) || 0,
        address: [addr, city].filter(String).join(', '), phone: String(g(r, 'Phone')),
        status: String(g(r, 'Status')), source: String(g(r, 'Source')), flag: String(g(r, 'Flag')), note: String(g(r, 'Note'))
      });
      var amt = Number(g(r, 'Amount')) || 0;
      if (amt) money[key] = amt;
    });
    var jobsJson = JSON.stringify(jobs), moneyJson = JSON.stringify(money);
    var sig = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, jobsJson + '|' + moneyJson));
    var props = PropertiesService.getScriptProperties();
    if (!force && props.getProperty('CAL_SIG') === sig) return 'No change.';
    var now = new Date().toISOString();
    var r1 = api_(FS + '/config/calendar', { method: 'patch', payload: { fields: {
      syncedAt: { stringValue: now }, count: { integerValue: String(jobs.length) }, json: { stringValue: jobsJson } } } });
    if (r1.code !== 200) throw new Error('calendar write ' + r1.code + ' ' + String(r1.body).slice(0, 200));
    var r2 = api_(FS + '/config/calendarMoney', { method: 'patch', payload: { fields: {
      syncedAt: { stringValue: now }, json: { stringValue: moneyJson } } } });
    if (r2.code !== 200) throw new Error('calendarMoney write ' + r2.code + ' ' + String(r2.body).slice(0, 200));
    props.setProperty('CAL_SIG', sig);
    return 'Published ' + jobs.length + ' job(s).';
  } finally { lock.releaseLock(); }
}
