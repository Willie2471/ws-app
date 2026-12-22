/**
 * WS-Geocode.gs  -  add as a file in the "WS Push Relay" Apps Script project (next to WS-Calendar.gs).
 * Finds the map position of each upcoming job address (and the shop) using Google's Maps service built into Apps Script
 * (no key needed) and saves them in Firestore config/geo, which the Dispatch board's route map reads.
 * Only addresses not saved yet are looked up (at most 40 a run), so it is cheap. Positions never change, so they are kept.
 * SETUP: pick  setupGeocode  and Run (approve if asked). It runs every 10 minutes after that.
 */
var GEO_SHOP = '5780 Palm St, Mims, FL 32754';
var GEO_DAYS = 21;       // look this many days ahead
function geoKey_(a) { return String(a || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }   // same key the board uses
function setupGeocode() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'geoTick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('geoTick').timeBased().everyMinutes(10).create();
  Logger.log(geoTick());
}
function geoTick() {
  var lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) return 'busy';
  try {
    var cal = api_(FS + '/config/calendar'); if (cal.code !== 200) return 'Could not read config/calendar (' + cal.code + ').';
    var cb = typeof cal.body === 'string' ? JSON.parse(cal.body) : cal.body, jobs = [];
    try { jobs = JSON.parse(cb.fields.json.stringValue || '[]'); } catch (e) { return 'Job list unreadable.'; }
    var today = Utilities.formatDate(new Date(), 'America/New_York', 'yyyy-MM-dd'), last = Utilities.formatDate(new Date(Date.now() + GEO_DAYS * 864e5), 'America/New_York', 'yyyy-MM-dd');
    var want = {}; want[geoKey_(GEO_SHOP)] = GEO_SHOP;
    jobs.forEach(function (j) { if (j.address && j.date >= today && j.date <= last) want[geoKey_(j.address)] = j.address; });
    var gr = api_(FS + '/config/geo'), have = {};
    if (gr.code === 200) { var gb = typeof gr.body === 'string' ? JSON.parse(gr.body) : gr.body; try { have = JSON.parse(gb.fields.json.stringValue || '{}'); } catch (e) { have = {}; } }
    var todo = Object.keys(want).filter(function (k) { return !have[k]; }).slice(0, 40), n = 0, bad = 0;
    todo.forEach(function (k) {
      try {
        var r = Maps.newGeocoder().setRegion('us').geocode(want[k]);
        if (r.status === 'OK' && r.results.length) { var l = r.results[0].geometry.location; have[k] = { lat: l.lat, lng: l.lng }; n++; }
        else { have[k] = { f: 1 }; bad++; }
      } catch (e) { bad++; }
    });
    if (!n && !bad) return 'Nothing new to place.';
    var w = api_(FS + '/config/geo', { method: 'patch', payload: { fields: { json: { stringValue: JSON.stringify(have) }, updatedAt: { stringValue: new Date().toISOString() } } } });
    return 'Placed ' + n + ' address(es), ' + bad + ' not found. Saved ' + w.code + '.';
  } finally { lock.releaseLock(); }
}
