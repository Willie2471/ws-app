/**
 * WS-TimeClock.gs  -  add as a FOURTH file in the "WS Push Relay" Apps Script project (name it WS-TimeClock).
 * Sends the clock-in and clock-out push reminders. Tapping a reminder opens the Time Clock page in the staff app.
 *
 * Everything is set in the app: Profile > Time clock (admin). Settings live in Firestore config/timeclock:
 *   url (wall clock link), remind (on/off), inTime, outTime ("HH:mm", Eastern), uids (who gets reminded).
 * Reminders go out only on days that have DISPATCHED jobs (jobs on the Daily Dispatch report, which arrives about
 * 3 AM, plus completed jobs). Jobs that are only Pending Dispatch do not count. SA cannot be read, so a reminder
 * is sent even if the person already punched.
 *
 * SETUP: pick  setupTimeClock  and Run once. Then  testClockReminder  sends a sample to the admin's phone.
 * Uses the relay's own FS, api_, doc_, users_ and send_ helpers. No new permissions.
 */
var CLK_TZ = 'America/New_York';
var CLK_PAGE = './?clock=1#tool/time-clock';   // a tapped reminder opens the app's Time Clock page
var CLK_WINDOW_MIN = 30;   // if a run is missed, still send up to this many minutes late, never later

function setupTimeClock() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'clockTick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('clockTick').timeBased().everyMinutes(5).create();
  var c = clkConfig_();
  Logger.log('Time clock reminders ready. ' + (c ? 'Settings found: in ' + c.inTime + ', out ' + c.outTime + ', ' + (c.uids || []).length + ' person(s).'
    : 'No settings yet: save them in the app under Profile > Time clock.') + ' Jobs today: ' + (clkHasJobs_(clkDay_(new Date())) ? 'yes' : 'no'));
}
function testClockReminder() {
  var c = clkConfig_();
  if (!c || !clkUrlOk_(c.url)) { Logger.log('Save the wall clock link in the app first (Profile > Time clock).'); return; }
  var users = users_(), n = 0;
  Object.keys(users).forEach(function (id) {
    if (users[id].role === 'admin') n += send_(users[id], { title: '⏰ Time to clock in (test)', body: 'Tap to open the time clock', tag: 'clock-test', url: CLK_PAGE }, id);
  });
  Logger.log('Sent to ' + n + ' device(s).');
}

function clockTick() {
  var now = new Date(), day = clkDay_(now);
  var mins = +Utilities.formatDate(now, CLK_TZ, 'H') * 60 + +Utilities.formatDate(now, CLK_TZ, 'm');
  var c = clkConfig_();
  if (!c || c.remind === false || !clkUrlOk_(c.url)) return;
  var props = PropertiesService.getScriptProperties();
  [['IN', c.inTime, '⏰ Time to clock in'], ['OUT', c.outTime, '⏰ Don\'t forget to clock out']].forEach(function (s) {
    var m = String(s[1] || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return;
    var late = mins - (+m[1] * 60 + +m[2]);
    if (late < 0 || late >= CLK_WINDOW_MIN || props.getProperty('CLOCK_' + s[0]) === day) return;
    if (!clkHasJobs_(day)) return;
    props.setProperty('CLOCK_' + s[0], day);   // mark first, so a failure can't repeat the alert every 5 minutes
    var users = users_();
    var st = clkPunchState_(day);                    // who has already clocked today (voided punches ignored)
    (c.uids || []).forEach(function (id) {
      if (!users[id]) return;
      var last = st[id];                             // 'in', 'out' or undefined (no punch today)
      if (s[0] === 'IN' && last) return;             // already clocked in (or in and out): no clock-in reminder
      if (s[0] === 'OUT' && last !== 'in') return;   // not clocked in right now: nothing to clock out of
      send_(users[id], { title: s[2], body: 'Tap to open the time clock', tag: 'clock-' + s[0].toLowerCase(), url: CLK_PAGE }, id);
    });
  });
}

function clkDay_(d) { return Utilities.formatDate(d, CLK_TZ, 'yyyy-MM-dd'); }
function clkUrlOk_(u) { return String(u || '').indexOf('https://my.serviceautopilot.com/') === 0; }
function clkConfig_() {
  var r = api_(FS + '/config/timeclock');
  if (r.code === 404) return null;
  if (r.code !== 200) throw new Error('timeclock settings ' + r.code + ' ' + r.body.slice(0, 200));
  return doc_(JSON.parse(r.body));
}
// A dispatched job today: one that came in on the Daily Dispatch report (or is already completed), or one added by hand in the app.
// Jobs that are only Pending Dispatch (the month-ahead list) do not count.
function clkDispatched_(j) {
  return j.source === 'Daily' || j.source === 'Completed' || j.done === 1 || /^dispatched/i.test(String(j.status || ''));
}
function clkHasJobs_(day) {
  var r = api_(FS + '/config/calendar');
  if (r.code === 200) {
    var jobs = JSON.parse(doc_(JSON.parse(r.body)).json || '[]');
    if (jobs.some(function (j) { return j.date === day && clkDispatched_(j) && j.flag !== 'Moved' && j.flag !== 'Dropped' && j.flag !== 'Cancelled'; })) return true;
  } else console.error('calendar read ' + r.code + ' ' + r.body.slice(0, 200));
  var q = api_(FS + ':runQuery', { method: 'post', payload: { structuredQuery: {
    from: [{ collectionId: 'calendarJobs' }],
    where: { fieldFilter: { field: { fieldPath: 'date' }, op: 'EQUAL', value: { stringValue: day } } } } } });
  if (q.code !== 200) { console.error('calendarJobs read ' + q.code + ' ' + q.body.slice(0, 200)); return false; }
  return JSON.parse(q.body).some(function (x) { return x.document && !doc_(x.document).cancelled; });
}

// uid -> type of the person's latest non-voided punch today ('in' or 'out'). Missing = no punch yet. Fails open (empty) so a read problem still sends the reminder.
function clkPunchState_(day) {
  var out = {};
  try {
    var q = api_(FS + ':runQuery', { method: 'post', payload: { structuredQuery: { from: [{ collectionId: 'punches' }],
      where: { fieldFilter: { field: { fieldPath: 'date' }, op: 'EQUAL', value: { stringValue: day } } } } } });
    if (q.code !== 200) { console.error('punches read ' + q.code); return out; }
    var at = {};
    JSON.parse(q.body).forEach(function (x) {
      if (!x.document) return;
      var f = x.document.fields || {}, sv = function (k) { return f[k] && f[k].stringValue; };
      if (f.voided && f.voided.booleanValue) return;
      var uid = sv('uid'), t = sv('type'), a = sv('at') || '';
      if (!uid || (t !== 'in' && t !== 'out')) return;
      if (!(uid in at) || a > at[uid]) { at[uid] = a; out[uid] = t; }
    });
  } catch (e) { console.error('punch state ' + e); }
  return out;
}
