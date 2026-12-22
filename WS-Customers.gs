/**
 * WS-Customers.gs  -  add as a file in the "WS Push Relay" Apps Script project (next to WS-Calendar.gs).
 * Keeps a "Customers" tab in the WS Master Job List sheet fresh from SA's "Active Client Details" report
 * (Excel, emailed 6 AM, 10 AM, 2 PM and 6 PM, Gmail label NEED TO SEE/Active Client Details).
 * The dispatch-notice sender (WS-DispatchNotice.gs) looks customers up here: cell phone, email, service address.
 * Each run reads only the newest report that has not been read yet, and replaces the tab. It refuses to replace the
 * tab with a report that has less than half the rows already there (a broken or filtered report never wipes it).
 * Needs the same Gmail + Drive (v3) services WS-Calendar already uses.
 * SETUP: pick  setupCustomers  and Run once (approve if asked). Check View > Logs.
 */
var CUST_LABEL = 'NEED TO SEE/Active Client Details';
var CUST_TAB = 'Customers';
var CUST_COLS = ['Client Name', 'Client Since', 'Account Number', 'Account Type', 'Cell Phone', 'Email', 'Home Phone', 'Other Phone',
  'Preferred Contact Method', 'Service Address 1', 'Service City', 'Service Postal Code', 'Service State', 'Type'];

function setupCustomers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'custTick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('custTick').timeBased().everyMinutes(30).create();
  Logger.log(custTick());
}

function custTick() {
  var lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) return 'busy';
  try {
    var label = GmailApp.getUserLabelByName(CUST_LABEL);
    if (!label) return 'Gmail label not found: ' + CUST_LABEL;
    var props = PropertiesService.getScriptProperties(), best = null;
    label.getThreads(0, 10).forEach(function (t) {
      t.getMessages().forEach(function (m) {
        m.getAttachments().forEach(function (a) {
          if (/\.xlsx?$/i.test(a.getName()) && (!best || m.getDate() > best.msg.getDate())) best = { msg: m, blob: a.copyBlob() };
        });
      });
    });
    if (!best) return 'No customer report found under the label.';
    if (props.getProperty('CUST_LAST') === best.msg.getId()) return 'No new customer report.';
    var values = cmpSheetValues_(best.blob), hi = -1;
    for (var i = 0; i < values.length; i++) { if (String(values[i][0]).trim() === 'Client Name') { hi = i; break; } }
    if (hi < 0) return 'Customer report has no "Client Name" header row.';
    var H = {}; values[hi].forEach(function (n, k) { H[String(n).trim()] = k; });
    var rows = [];
    values.slice(hi + 1).forEach(function (r) {
      if (!String(r[H['Client Name']] || '').trim()) return;
      rows.push(CUST_COLS.map(function (c) {
        var v = H[c] === undefined ? '' : r[H[c]];
        if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, 'America/New_York', 'yyyy-MM-dd');
        return v === null || v === undefined ? '' : String(v).trim();
      }));
    });
    if (rows.length < 5) return 'Customer report looks empty (' + rows.length + ' rows). Kept the old list.';
    var ss = SpreadsheetApp.openById(NOTIFY_JOBS_SHEET_ID), tab = ss.getSheetByName(CUST_TAB);
    if (!tab) tab = ss.insertSheet(CUST_TAB);
    var had = Math.max(0, tab.getLastRow() - 1);
    if (had > 10 && rows.length < had / 2) return 'New report has ' + rows.length + ' rows, the sheet has ' + had + '. Kept the old list.';
    tab.clear();
    tab.getRange(1, 1, 1, CUST_COLS.length).setValues([CUST_COLS]).setFontWeight('bold'); tab.setFrozenRows(1);
    tab.getRange(2, 1, rows.length, CUST_COLS.length).setNumberFormat('@').setValues(rows);
    props.setProperty('CUST_LAST', best.msg.getId());
    return 'Customers: ' + rows.length + ' rows from the report of ' + Utilities.formatDate(best.msg.getDate(), 'America/New_York', 'M/d h:mm a') + '.';
  } finally { lock.releaseLock(); }
}
