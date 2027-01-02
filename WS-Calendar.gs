/**
 * WS-Calendar.gs  -  add as a THIRD file in the "WS Push Relay" Apps Script project (next to WS-Lineup.gs).
 * Publishes the "WS Master Job List" Google Sheet (built by the "WS Dispatch Calendar Sync" project) to the app:
 *   Firestore config/calendar       -> job list for the Work Calendar (no prices)
 *   Firestore config/calendarMoney  -> prices, office roles only (rules enforce it)
 *   Firestore config/efficiency     -> daily budget vs. full-day hours from the Completed Report (Home's efficiency card)
 *   Firestore config/punchDays      -> per day, the first clock-in and last clock-out of that day's crew (the working day for efficiency)
 * Uses the relay's own FS and api_ helpers, the same way lineupTick does.
 *
 * COMPLETED JOBS: SA's "Completed Report" (emailed ~9 PM, label NEED TO SEE/Completed Jobs) is read on every run.
 * Each completed visit is saved on the "Completed" tab of the master sheet (a permanent record), matched to the job on
 * the calendar (same date + client + address) and shown there as Completed with the real start/end times.
 * Needs the Gmail scope and the Drive API (v3) advanced service, the same two the Lineup script already uses.
 *
 * Needs the https://www.googleapis.com/auth/spreadsheets scope in appsscript.json (to read the master sheet).
 * SETUP: pick  setupCalendar  and Run (approve once). It publishes right away, then checks every 15 minutes
 * and only writes when something changed. Check View > Logs.
 */
var CAL_SHEET_ID = '1lrpevxZVOID322cxLzQzxuV-A5lJ12MsfGPO045ALDY';   // WS Master Job List
var CAL_TZ = 'America/New_York';
var CAL_KEEP_DAYS = 31;  // jobs older than this many days stay in the sheet but are not sent to the app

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
    var ss = SpreadsheetApp.openById(CAL_SHEET_ID), sh = ss.getSheetByName('Jobs');
    if (!sh || sh.getLastRow() < 2) return 'Master sheet has no jobs yet.';
    var props = PropertiesService.getScriptProperties(), cmpNote = '';
    try { cmpNote = cmpIngest_(ss, props); } catch (e) { cmpNote = 'Completed Report not read: ' + e; Logger.log(cmpNote); }   // never blocks the calendar
    try { cmpPublishPunchDays_(props); } catch (e) { Logger.log('Punch days not published: ' + e); }   // nor does this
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
    var visits = cmpLoad_(ss, cutoff), covered = cmpCovered_(props, visits);
    cmpApply_(jobs, money, visits);
    var jobsJson = JSON.stringify(jobs), moneyJson = JSON.stringify(money), coveredJson = JSON.stringify(covered);
    var effJson = JSON.stringify(cmpEfficiency_(visits));
    var sig = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, jobsJson + '|' + moneyJson + '|' + coveredJson + '|' + effJson));
    // When SA's newest Pending report arrived. The board shows it, and notices pause if it gets old. Stored even when no job changed.
    var seenNow = String(latest || '');
    if (!force && props.getProperty('CAL_SIG') === sig) {
      if (seenNow && props.getProperty('CAL_SEEN') !== seenNow) {
        var rs = api_(FS + '/config/calendar?updateMask.fieldPaths=saSeen', { method: 'patch', payload: { fields: { saSeen: { stringValue: seenNow } } } });
        if (rs.code === 200) props.setProperty('CAL_SEEN', seenNow);
      }
      return 'No change.';
    }
    var now = new Date().toISOString();
    var r1 = api_(FS + '/config/calendar', { method: 'patch', payload: { fields: {
      syncedAt: { stringValue: now }, count: { integerValue: String(jobs.length) }, json: { stringValue: jobsJson },
      covered: { stringValue: coveredJson }, saSeen: { stringValue: seenNow } } } });
    if (r1.code !== 200) throw new Error('calendar write ' + r1.code + ' ' + String(r1.body).slice(0, 200));
    var r2 = api_(FS + '/config/calendarMoney', { method: 'patch', payload: { fields: {
      syncedAt: { stringValue: now }, json: { stringValue: moneyJson } } } });
    if (r2.code !== 200) throw new Error('calendarMoney write ' + r2.code + ' ' + String(r2.body).slice(0, 200));
    var r3 = api_(FS + '/config/efficiency', { method: 'patch', payload: { fields: {
      syncedAt: { stringValue: now }, json: { stringValue: effJson } } } });
    if (r3.code !== 200) throw new Error('efficiency write ' + r3.code + ' ' + String(r3.body).slice(0, 200));
    props.setProperty('CAL_SIG', sig); props.setProperty('CAL_SEEN', seenNow);
    return 'Published ' + jobs.length + ' job(s), ' + visits.length + ' completed visit(s).' + (cmpNote ? ' ' + cmpNote : '');
  } finally { lock.releaseLock(); }
}

/* ===================== Completed Report (SA, emailed ~9 PM) =====================
 * Columns: Date, Client Name, Service Address 1, Budgeted Hours, Job Amount, Start Time, End Time, Clocked Time,
 *          Job Status, Job Type, Work Type, Number of Men, Billable Hours, Efficiency Rate.
 * SA lists a 2-man job on two rows (one per man), so rows are merged into one visit.
 * SA has no service column, so a completed visit is matched to the calendar by date + client + address.
 */
var CMP_LABEL = 'NEED TO SEE/Completed Jobs';
var CMP_TAB = 'Completed';
var CMP_COLS = ['Key', 'Date', 'Client', 'Address', 'Budget', 'Amount', 'Start', 'End', 'Clocked', 'Men', 'Billable', 'SA Rate', 'Type', 'Status', 'Report', 'Resources'];

function cmpNorm_(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, ''); }
function cmpAddr_(s) {
  var t = String(s == null ? '' : s).toLowerCase();
  [['avenue', 'ave'], ['street', 'st'], ['drive', 'dr'], ['road', 'rd'], ['lane', 'ln'], ['court', 'ct'], ['boulevard', 'blvd'],
   ['place', 'pl'], ['trail', 'trl'], ['circle', 'cir'], ['terrace', 'ter'], ['parkway', 'pkwy'], ['highway', 'hwy']]
    .forEach(function (p) { t = t.replace(new RegExp('\\b' + p[0] + '\\b', 'g'), p[1]); });
  return cmpNorm_(t);
}
function cmpR_(x, n) { var f = Math.pow(10, n || 3); return Math.round((Number(x) || 0) * f) / f; }

// 2D values (header row somewhere in the first rows) -> one object per visit.
// fd(Date) -> 'yyyy-MM-dd', ft(Date) -> 'HH:mm' are passed in so this can be tested outside Apps Script.
function cmpParse_(values, fd, ft) {
  var hi = -1;
  for (var i = 0; i < values.length; i++) { if (String(values[i][0]).trim() === 'Date') { hi = i; break; } }
  if (hi < 0) return [];
  var H = {}; values[hi].forEach(function (n, k) { H[String(n).trim()] = k; });
  var rows = [], group = [];
  values.slice(hi + 1).forEach(function (r) {
    function g(n) { var v = r[H[n]]; return v === undefined || v === null ? '' : v; }
    var d = g('Date');
    // SA groups the report by "Assigned Resources": a line with only that column filled (e.g. "William, Willie") starts a group,
    // and the job rows under it belong to those people. A job row that carries its own value uses that instead.
    if (!(d instanceof Date)) { var gr = cmpNames_(g('Assigned Resources')); if (gr.length) group = gr; return; }
    var wt = String(g('Work Type')).trim();
    if (wt && !/^work$/i.test(wt)) return;                       // only on-site work counts
    rows.push({
      date: fd(d), client: String(g('Client Name')).replace(/\s+,/g, ',').replace(/\s+/g, ' ').trim(), address: String(g('Service Address 1')).trim(),
      budget: Number(g('Budgeted Hours')) || 0, amount: Number(g('Job Amount')) || 0, start: g('Start Time') instanceof Date ? ft(g('Start Time')) : '',
      end: g('End Time') instanceof Date ? ft(g('End Time')) : '', clocked: Number(g('Clocked Time')) || 0, men: Number(g('Number of Men')) || 1,
      billable: Number(g('Billable Hours')) || 0, rate: Number(g('Efficiency Rate')) || 0, type: String(g('Job Type')).trim(), status: String(g('Job Status')).trim(),
      resources: cmpNames_(g('Assigned Resources')).length ? cmpNames_(g('Assigned Resources')) : group.slice()
    });
  });
  return cmpDedupe_(rows);
}
// "William, Willie" -> ['William', 'Willie'] (trimmed, no repeats, A-Z)
function cmpNames_(s) {
  var seen = {}, out = [];
  String(s == null ? '' : s).split(/[,;\n]+/).forEach(function (n) {
    n = n.replace(/\s+/g, ' ').trim();
    if (n && !seen[n.toLowerCase()]) { seen[n.toLowerCase()] = 1; out.push(n); }
  });
  return out.sort(function (a, b) { return a.toLowerCase() < b.toLowerCase() ? -1 : 1; });
}
function cmpDedupe_(rows) {
  var groups = {}, order = [], out = [];
  rows.forEach(function (r) {
    var g = r.date + '|' + cmpNorm_(r.client) + '|' + cmpAddr_(r.address);
    if (!groups[g]) { groups[g] = []; order.push(g); }
    groups[g].push(r);
  });
  order.forEach(function (g) {
    var list = groups[g], men = Math.max.apply(null, list.map(function (r) { return r.men; })), clusters = {};
    if (list.length <= men) clusters.all = list;                 // one row per man = one visit
    else list.forEach(function (r) { (clusters[r.start] = clusters[r.start] || []).push(r); });   // same client twice in a day
    Object.keys(clusters).forEach(function (k) {
      var c = clusters[k], v = {};
      for (var p in c[0]) v[p] = c[0][p];
      v.start = c.map(function (x) { return x.start; }).filter(String).sort()[0] || '';
      v.end = c.map(function (x) { return x.end; }).filter(String).sort().pop() || '';
      v.resources = cmpNames_(c.map(function (x) { return (x.resources || []).join(','); }).join(','));
      v.key = g + '|' + v.start;
      out.push(v);
    });
  });
  return out;
}

function cmpSheetValues_(blob) {
  var f = Drive.Files.create({ name: 'tmp-completed-' + Date.now(), mimeType: MimeType.GOOGLE_SHEETS }, blob);
  try { return SpreadsheetApp.openById(f.id).getSheets()[0].getDataRange().getValues(); }
  finally { DriveApp.getFileById(f.id).setTrashed(true); }
}
function cmpTab_(ss) {
  var t = ss.getSheetByName(CMP_TAB);
  if (!t) {
    t = ss.insertSheet(CMP_TAB);
    t.getRange(1, 1, 1, CMP_COLS.length).setValues([CMP_COLS]).setFontWeight('bold'); t.setFrozenRows(1);
    [1, 2, 3, 4, 7, 8].forEach(function (c) { t.getRange(1, c, 3000, 1).setNumberFormat('@'); });   // keep dates / times as plain text
  }
  return t;
}

// Reads every report under the label that has not been read yet. Safe to run again: visits are upserted by key.
function cmpIngest_(ss, props) {
  var label = GmailApp.getUserLabelByName(CMP_LABEL);
  if (!label) return 'Gmail label not found: ' + CMP_LABEL;
  var done = {}; try { JSON.parse(props.getProperty('CMP_DONE') || '[]').forEach(function (id) { done[id] = 1; }); } catch (e) {}
  var fresh = [];
  label.getThreads(0, 60).forEach(function (t) {
    t.getMessages().forEach(function (m) {
      if (done[m.getId()]) return;
      m.getAttachments().forEach(function (a) { if (/\.xlsx?$/i.test(a.getName())) fresh.push({ msg: m, blob: a.copyBlob() }); });
    });
  });
  if (!fresh.length) return '';
  fresh.sort(function (a, b) { return a.msg.getDate() - b.msg.getDate(); });
  var fd = function (d) { return Utilities.formatDate(d, CAL_TZ, 'yyyy-MM-dd'); }, ft = function (d) { return Utilities.formatDate(d, CAL_TZ, 'HH:mm'); };
  var tab = cmpTab_(ss), have = {}, rows = [], pairs = [];
  tab.getRange(1, 1, 1, CMP_COLS.length).setValues([CMP_COLS]).setFontWeight('bold');   // picks up columns added later (Resources)
  if (tab.getLastRow() > 1) tab.getRange(2, 1, tab.getLastRow() - 1, CMP_COLS.length).getValues().forEach(function (r) { if (r[0]) { have[r[0]] = rows.length; rows.push(r); } });
  var days = []; try { days = JSON.parse(props.getProperty('CMP_DAYS') || '[]'); } catch (e) {}
  var n = 0, ids = Object.keys(done);
  fresh.forEach(function (f) {
    var visits = cmpParse_(cmpSheetValues_(f.blob), fd, ft), rep = fd(f.msg.getDate()), lo = rep, hi = rep;
    visits.forEach(function (v) {
      if (v.date < lo) lo = v.date; if (v.date > hi) hi = v.date;
      var row = [v.key, v.date, v.client, v.address, cmpR_(v.budget), v.amount, v.start, v.end, cmpR_(v.clocked, 4), v.men, cmpR_(v.billable), cmpR_(v.rate, 4), v.type, v.status, rep, (v.resources || []).join(', ')];
      if (/^complete/i.test(v.status)) (v.resources || []).forEach(function (nm) { pairs.push([v.date, nm, rep]); });
      if (v.key in have) rows[have[v.key]] = row; else { have[v.key] = rows.length; rows.push(row); }
      n++;
    });
    // a report covers every day from its first to its last date (an empty day inside a range is still a day we know about)
    for (var d = lo; d <= hi; d = fd(new Date(new Date(d + 'T12:00:00Z').getTime() + 864e5))) if (days.indexOf(d) < 0) days.push(d);
    if (ids.indexOf(f.msg.getId()) < 0) ids.push(f.msg.getId());
  });
  rows.sort(function (a, b) { return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : String(a[2]).localeCompare(String(b[2])); });
  tab.getRange(2, 1, Math.max(tab.getLastRow(), 2), CMP_COLS.length).clearContent();
  if (rows.length) tab.getRange(2, 1, rows.length, CMP_COLS.length).setValues(rows);
  var payNote = '';
  try { if (typeof payAdd_ === 'function') payNote = payAdd_(ss, pairs); } catch (e) { payNote = ' Payroll not updated: ' + e; Logger.log(payNote); }   // never blocks the calendar
  props.setProperty('CMP_DONE', JSON.stringify(ids.slice(-150)));
  props.setProperty('CMP_DAYS', JSON.stringify(days.sort().slice(-300)));
  return 'Read ' + fresh.length + ' completed report(s), ' + n + ' visit(s).' + payNote;
}

function cmpLoad_(ss, cutoff) {
  var t = ss.getSheetByName(CMP_TAB);
  if (!t || t.getLastRow() < 2) return [];
  return t.getRange(2, 1, t.getLastRow() - 1, CMP_COLS.length).getValues().filter(function (r) { return r[0] && String(r[1]) >= cutoff; }).map(function (r) {
    return { key: String(r[0]), date: String(r[1]), client: String(r[2]), address: String(r[3]), budget: Number(r[4]) || 0, amount: Number(r[5]) || 0, start: String(r[6]), end: String(r[7]),
      clocked: Number(r[8]) || 0, men: Number(r[9]) || 1, billable: Number(r[10]) || 0, rate: Number(r[11]) || 0, type: String(r[12]), status: String(r[13]) };
  });
}
// Days we hold a Completed Report for: past days from here with no completed record mean "not completed".
function cmpCovered_(props, visits) {
  var s = {}; try { JSON.parse(props.getProperty('CMP_DAYS') || '[]').forEach(function (d) { s[d] = 1; }); } catch (e) {}
  visits.forEach(function (v) { s[v.date] = 1; });
  return Object.keys(s).sort();
}

// Match each completed visit to a calendar job (or add it), and mark that job Completed with the real times.
function cmpApply_(jobs, money, visits) {
  var byDay = {};
  jobs.forEach(function (j) { (byDay[j.date] = byDay[j.date] || []).push(j); });
  visits.forEach(function (v) {
    if (!/^complete/i.test(v.status)) return;
    var cand = (byDay[v.date] || []).filter(function (j) { return !j.done; }), nc = cmpNorm_(v.client), na = cmpAddr_(v.address);
    var m = cand.filter(function (j) { return cmpNorm_(j.client) === nc && na && cmpAddr_(j.address).indexOf(na) === 0; })[0];
    if (!m) { var same = cand.filter(function (j) { return cmpNorm_(j.client) === nc; }); if (same.length === 1) m = same[0]; }
    if (!m) {
      m = { key: 'c:' + v.key, date: v.date, client: v.client, start: '', end: '', service: '', type: v.type, hours: v.budget, address: v.address, phone: '', status: '', source: 'Completed', flag: '', note: '' };
      jobs.push(m); (byDay[v.date] = byDay[v.date] || []).push(m);
    }
    m.done = 1; m.status = 'Completed'; m.flag = ''; m.source = m.source === 'Completed' ? m.source : 'Daily';
    if (v.start) m.start = v.start; if (v.end) m.end = v.end;
    if (!(m.hours > 0)) m.hours = v.budget;
    m.clocked = cmpR_(v.clocked, 2); m.men = v.men;
    if (v.amount && !money[m.key]) money[m.key] = v.amount;
  });
}

// Per day totals for Home. The day is measured from CMP_PAD_HOURS before the first job's clock-in to CMP_PAD_HOURS after the last
// job's clock-out, so drive time between stops (and loading up / cleaning up) counts against the budgeted hours.
var CMP_PAD_HOURS = 1;
function cmpHM_(t) { var p = String(t).split(':'); return p.length < 2 ? NaN : (+p[0]) + (+p[1]) / 60; }
function cmpEfficiency_(visits) {
  var by = {};
  visits.forEach(function (v) {
    if (!/^complete/i.test(v.status) || !(v.clocked > 0)) return;
    var d = by[v.date] || (by[v.date] = { date: v.date, jobs: 0, budget: 0, clocked: 0, first: '', last: '', v: [] });
    d.jobs++; d.budget += v.budget; d.clocked += v.clocked;
    if (v.start && (!d.first || v.start < d.first)) d.first = v.start;
    if (v.end && v.end > d.last) d.last = v.end;
    d.v.push([v.client, cmpR_(v.budget), cmpR_(v.clocked), v.men]);
  });
  return Object.keys(by).sort().slice(-14).map(function (k) {
    var d = by[k], span = cmpHM_(d.last) - cmpHM_(d.first);
    if (!(span > 0)) span = d.clocked;                       // no usable times: fall back to the clocked time
    d.budget = cmpR_(d.budget); d.clocked = cmpR_(d.clocked); d.shift = cmpR_(span + 2 * CMP_PAD_HOURS);
    return d;
  });
}


/* ===================== Working day from real clock punches =====================
 * Staff cannot read each other's punches (Firestore rules), so the relay summarizes them for Home's efficiency card.
 * For each of the last 14 days: the crew is whoever Dispatch put on that day's jobs (all punchers if Dispatch has no crew).
 * Voided punches and flagged punches nobody approved are ignored. The day is usable only when every crew member who punched
 * ended on a clock-out; a punch left open means no clock day (Home then falls back to job times plus 1 h at each end).
 * Writes config/punchDays {json: {"2027-01-02": {first:"07:31", last:"16:58", n:2}}} only when it changed. */
function cmpFsv_(f) {
  if (!f) return null;
  if ('stringValue' in f) return f.stringValue;
  if ('booleanValue' in f) return f.booleanValue;
  if ('integerValue' in f) return Number(f.integerValue);
  if ('arrayValue' in f) return (f.arrayValue.values || []).map(cmpFsv_);
  return null;
}
function cmpQueryFrom_(coll, from) {
  var q = api_(FS + ':runQuery', { method: 'post', payload: { structuredQuery: {
    from: [{ collectionId: coll }],
    where: { fieldFilter: { field: { fieldPath: 'date' }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: from } } } } } });
  if (q.code !== 200) throw new Error(coll + ' read ' + q.code + ' ' + String(q.body).slice(0, 200));
  return JSON.parse(q.body).filter(function (x) { return x.document; }).map(function (x) { return x.document.fields || {}; });
}
function cmpPunchDays_(punches, dispatch, tz) {
  var crew = {}, by = {}, out = {};
  dispatch.forEach(function (f) {
    var d = cmpFsv_(f.date); (cmpFsv_(f.crewIds) || []).forEach(function (u) { (crew[d] = crew[d] || {})[u] = 1; });
  });
  punches.forEach(function (f) {
    if (cmpFsv_(f.voided) || (cmpFsv_(f.flag) && !cmpFsv_(f.approved))) return;
    var d = cmpFsv_(f.date), u = cmpFsv_(f.uid), t = cmpFsv_(f.type), at = cmpFsv_(f.at);
    if (!d || !u || !at || (t !== 'in' && t !== 'out')) return;
    if (crew[d] && !crew[d][u]) return;
    ((by[d] = by[d] || {})[u] = by[d][u] || []).push({ t: t, at: at });
  });
  Object.keys(by).forEach(function (d) {
    var first = '', last = '', n = 0, ok = true;
    Object.keys(by[d]).forEach(function (u) {
      var list = by[d][u].sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; }), open = null, pairs = 0;
      list.forEach(function (p) {
        if (p.t === 'in') { if (open === null) open = p.at; if (!first || p.at < first) first = p.at; }
        else if (open !== null) { if (p.at > last) last = p.at; open = null; pairs++; }
      });
      if (open !== null) ok = false;
      if (pairs) n++;
    });
    if (ok && n && first && last && last > first) out[d] = {
      first: Utilities.formatDate(new Date(first), tz, 'HH:mm'), last: Utilities.formatDate(new Date(last), tz, 'HH:mm'), n: n };
  });
  return out;
}
function cmpPublishPunchDays_(props) {
  var from = Utilities.formatDate(new Date(Date.now() - 14 * 864e5), CAL_TZ, 'yyyy-MM-dd');
  var json = JSON.stringify(cmpPunchDays_(cmpQueryFrom_('punches', from), cmpQueryFrom_('dispatch', from), CAL_TZ));
  if (props.getProperty('CAL_PSIG') === json) return;
  var r = api_(FS + '/config/punchDays', { method: 'patch', payload: { fields: {
    syncedAt: { stringValue: new Date().toISOString() }, json: { stringValue: json } } } });
  if (r.code !== 200) throw new Error('punchDays write ' + r.code + ' ' + String(r.body).slice(0, 200));
  props.setProperty('CAL_PSIG', json);
}
