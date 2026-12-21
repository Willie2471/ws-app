/**
 * WS-PayrollClock.gs  -  add as a file in the "WS Push Relay" Apps Script project (next to WS-Payroll.gs). No setup to run.
 * WS-Payroll's payAdd_ calls payAdjust_ (below) for each new Completed Report, so the Payroll tab uses the app instead of SA's defaults:
 *   WHO:   if Dispatch (the app's Dispatch board) has crew for that day, the dispatch crew is who worked, not SA's "Assigned Resources".
 *          A person with an approved (or unflagged) Crew Clock punch that day is added too.
 *          If nothing was dispatched in the app for that day, it falls back to the report's names, exactly as before.
 *   HOURS: a complete clock-in / clock-out day is paid as clocked, rounded to the nearest quarter hour. No punches, or a punch left open
 *          (clocked in, never out), gets the usual PAY_HOURS (8) and the Source says so. Voided punches and flagged punches that were
 *          never approved are ignored.
 * The Source column on the Payroll tab says which rule made each row: "Report <date>" (old behaviour), "Dispatch",
 * "Dispatch + Clock", "Report <date> + Clock", or "... (clock incomplete)". The tab is still yours to edit.
 * Names must match: the dispatch and clock names come from each person's name on their Staff Hub profile.
 */
var PAYC_ROUND_H = 0.25;
var PAYC_MAX_H = 16;

function payFsVal_(f) {
  if (!f) return null;
  if ('stringValue' in f) return f.stringValue;
  if ('booleanValue' in f) return f.booleanValue;
  if ('integerValue' in f) return Number(f.integerValue);
  if ('arrayValue' in f) return (f.arrayValue.values || []).map(payFsVal_);
  return null;
}
function payFsDay_(coll, day) {
  var q = api_(FS + ':runQuery', { method: 'post', payload: { structuredQuery: {
    from: [{ collectionId: coll }],
    where: { fieldFilter: { field: { fieldPath: 'date' }, op: 'EQUAL', value: { stringValue: day } } } } } });
  if (q.code !== 200) throw new Error(coll + ' read ' + q.code + ' ' + String(q.body).slice(0, 200));
  return JSON.parse(q.body).filter(function (x) { return x.document; }).map(function (x) { return x.document.fields || {}; });
}
// list: [{type:'in'|'out', at:ISO}]  ->  hours (rounded) or null if there is no complete in/out pair or a punch is left open
function payClockHours_(list) {
  list = list.slice().sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
  var open = null, ms = 0, pairs = 0;
  list.forEach(function (p) {
    if (p.type === 'in') { if (open === null) open = p.at; }
    else if (p.type === 'out' && open !== null) { ms += new Date(p.at) - new Date(open); open = null; pairs++; }
  });
  if (open !== null || !pairs) return null;
  var h = Math.round(ms / 3600000 / PAYC_ROUND_H) * PAYC_ROUND_H;
  return Math.min(PAYC_MAX_H, Math.max(0, h));
}
// pairs: [[date, name, reportDate], ...]  ->  [[date, name, reportDate, hours, source], ...]
function payAdjust_(pairs) {
  var days = {}, out = [];
  pairs.forEach(function (p) { (days[p[0]] = days[p[0]] || []).push(p); });
  Object.keys(days).forEach(function (d) {
    var rep = days[d][0][2], disp = payFsDay_('dispatch', d), pun = payFsDay_('punches', d), crew = {}, by = {}, hrs = {}, names = {};
    disp.forEach(function (f) { (payFsVal_(f.crew) || []).forEach(function (n) { crew[cmpNorm_(n)] = n; }); });
    pun.forEach(function (f) {
      if (payFsVal_(f.voided) || (payFsVal_(f.flag) && !payFsVal_(f.approved))) return;
      var n = payFsVal_(f.name), k = cmpNorm_(n); if (!k) return;
      (by[k] = by[k] || { name: n, list: [] }).list.push({ type: payFsVal_(f.type), at: payFsVal_(f.at) });
    });
    Object.keys(by).forEach(function (k) { hrs[k] = payClockHours_(by[k].list); });
    if (disp.length) {
      Object.keys(crew).forEach(function (k) { names[k] = crew[k]; });
      Object.keys(by).forEach(function (k) { if (hrs[k] !== null && !names[k]) names[k] = by[k].name; });   // approved punch with no dispatch entry
    } else days[d].forEach(function (p) { names[cmpNorm_(p[1])] = p[1]; });
    Object.keys(names).forEach(function (k) {
      var h = hrs[k] === undefined ? null : hrs[k];
      out.push([d, names[k], rep, h !== null ? h : PAY_HOURS,
        (disp.length ? 'Dispatch' : 'Report ' + rep) + (h !== null ? ' + Clock' : (by[k] ? ' (clock incomplete)' : ''))]);
    });
  });
  return out;
}
