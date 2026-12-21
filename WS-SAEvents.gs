/**
 * WS-SAEvents.gs  -  add as a file in the "WS Push Relay" Apps Script project (next to WS-Calendar.gs).
 * Copies SA's "Job Completed" events (logged by the WS SA receiver into the "WS-SA Events Log" Google Sheet) into
 * Firestore saDone/{SA JobID}, so the app's Day Close page can show which jobs Sandra has already completed in SA.
 * Uses the relay's own FS and api_ helpers and the spreadsheets scope WS-Calendar already needs.
 * SETUP: pick  setupSAEvents  and Run once. It checks every 5 minutes and only reads rows it has not seen.
 * To redo everything from the start:  saResync()
 */
var SA_EVENTS_SHEET_ID = '1bE5tetO2R9jmP3H1UoFtMtFCf16HRsqCK22XxaGY6jg';   // WS-SA Events Log
var SA_TZ = 'America/New_York';

function setupSAEvents() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'saTick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('saTick').timeBased().everyMinutes(5).create();
  Logger.log(saTick());
}
function saResync() { PropertiesService.getScriptProperties().deleteProperty('SA_ROW'); Logger.log(saTick()); }

function saIso_(v) {                       // Date cell or "M/D/YYYY" text  ->  yyyy-MM-dd
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, SA_TZ, 'yyyy-MM-dd');
  var m = String(v || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2);
  m = String(v || '').match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

function saTick() {
  var lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) return 'Busy.';
  try {
    var props = PropertiesService.getScriptProperties();
    var t = SpreadsheetApp.openById(SA_EVENTS_SHEET_ID).getSheetByName('Events');
    if (!t) return 'No Events tab yet.';
    var last = t.getLastRow(), from = Number(props.getProperty('SA_ROW') || 1);
    if (last <= from) return 'No new events.';
    var v = t.getRange(from + 1, 1, last - from, 13).getValues(), n = 0, now = new Date().toISOString();
    for (var i = 0; i < v.length; i++) {
      var r = v[i], status = String(r[1]).trim(), id = String(r[2]).trim();
      if (!/^complete/i.test(status) || !id) continue;
      var f = function (s) { return { stringValue: String(s == null ? '' : s) }; };
      var res = api_(FS + '/saDone/' + encodeURIComponent(id), { method: 'patch', payload: { fields: {
        jobId: f(id), client: f(r[3]), address: f(r[4]), service: f(r[5]), assigned: f(r[6]),
        jobDate: f(saIso_(r[7])), completedDate: f(saIso_(r[8])), amount: f(r[9]), receivedAt: f(r[0] instanceof Date ? r[0].toISOString() : r[0]), syncedAt: f(now) } } });
      if (res.code !== 200) throw new Error('saDone write ' + res.code + ' ' + String(res.body).slice(0, 200));   // row not marked read, so it retries
      n++;
    }
    props.setProperty('SA_ROW', String(last));
    return 'Saved ' + n + ' completed job(s) from ' + v.length + ' new event row(s).';
  } finally { lock.releaseLock(); }
}
