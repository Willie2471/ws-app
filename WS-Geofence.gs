/**
 * WS-Geofence.gs  (WS Push Relay project)
 *
 * Yard geofence pings from the crew phones (MacroDroid or similar): "left the yard" and "back at the yard".
 * The phone calls this script's web address with a private key; nothing else can write here.
 * A "leave" ping is kept only when that person is clocked in today AND has dispatched jobs today.
 * It is saved in Firestore geo/{date}_{uid} as leftAt / arrivedAt, and the Crew page uses it as the start of
 * the first drive of the day (and the drive back at the end). With no ping, drive time falls back to clock-in.
 *
 * SETUP (once):
 *   1. Add this file to the relay project.
 *   2. Run setupGeofence. It makes the private key (kept in Script properties) and writes the link to fill in to the log.
 *   3. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Copy the Web app URL.
 *   4. Run geofenceYard to see the yard's latitude/longitude for the phone's circle (about 150 m radius).
 * The key and the web address are secrets: type them on the phones yourself, never into chat or the repo.
 * Check any time with geofenceStatus().
 */
var GEO_TZ = 'America/New_York';
var GEO_YARD_ADDRESS = '5780 Palm St, Mims, FL 32754';

function setupGeofence() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('GEO_KEY')) props.setProperty('GEO_KEY', Utilities.getUuid().replace(/-/g, ''));
  Logger.log('Key is saved. Phone links look like:  <WEB APP URL>?key=<GEO_KEY from Project Settings > Script properties>&who=Willie&ev=leave   and   ...&ev=arrive');
  Logger.log('Web app URL (after you deploy): ' + (ScriptApp.getService().getUrl() || 'not deployed yet'));
}
function geofenceYard() {
  var r = Maps.newGeocoder().geocode(GEO_YARD_ADDRESS), p = r.results && r.results[0];
  Logger.log(p ? 'Yard: ' + p.geometry.location.lat + ', ' + p.geometry.location.lng + '  (use a circle of about 150 m)' : 'Could not find ' + GEO_YARD_ADDRESS);
}

function geoOut_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function geoVal_(f) {   // Firestore value -> plain
  if (!f) return null;
  if ('stringValue' in f) return f.stringValue; if ('booleanValue' in f) return f.booleanValue; if ('integerValue' in f) return Number(f.integerValue);
  if ('timestampValue' in f) return f.timestampValue;
  if (f.arrayValue) return (f.arrayValue.values || []).map(geoVal_);
  return null;
}
function geoDay_(coll, day) {
  var q = api_(FS + ':runQuery', { method: 'post', payload: { structuredQuery: { from: [{ collectionId: coll }],
    where: { fieldFilter: { field: { fieldPath: 'date' }, op: 'EQUAL', value: { stringValue: day } } } } } });
  if (q.code !== 200) throw new Error(coll + ' read ' + q.code);
  return (dnBody_(q) || []).filter(function (x) { return x.document; }).map(function (x) { return x.document.fields || {}; });
}

function doGet(e) {
  var p = (e && e.parameter) || {}, key = PropertiesService.getScriptProperties().getProperty('GEO_KEY');
  if (!key || String(p.key || '') !== key) return geoOut_({ ok: false, msg: 'not allowed' });
  try { return geoOut_(geoPing_(String(p.who || '').trim(), p.ev === 'arrive' ? 'arrive' : 'leave')); }
  catch (err) { return geoOut_({ ok: false, msg: String(err).slice(0, 160) }); }
}

function geoPing_(who, ev) {
  var uid = who ? fbFindUser_(who) : '';
  if (!uid) return { ok: false, msg: 'unknown person' };
  var now = new Date(), day = Utilities.formatDate(now, GEO_TZ, 'yyyy-MM-dd');
  var punches = geoDay_('punches', day).filter(function (f) { return geoVal_(f.uid) === uid && !geoVal_(f.voided); })
    .map(function (f) { return { type: geoVal_(f.type), at: geoVal_(f.at) }; }).sort(function (a, b) { return a.at < b.at ? -1 : 1; });
  var clockedIn = punches.length && punches[punches.length - 1].type === 'in';
  var hasJobs = geoDay_('dispatch', day).some(function (f) { return (geoVal_(f.crewIds) || []).indexOf(uid) >= 0; });
  if (!clockedIn) return { ok: true, kept: false, msg: 'not clocked in' };
  if (!hasJobs) return { ok: true, kept: false, msg: 'no dispatched jobs' };
  var field = ev === 'arrive' ? 'arrivedAt' : 'leftAt', iso = now.toISOString();
  var r = api_(FS + '/geo/' + day + '_' + encodeURIComponent(uid) + '?updateMask.fieldPaths=' + field + '&updateMask.fieldPaths=uid&updateMask.fieldPaths=date',
    { method: 'patch', payload: fbFields_((function () { var o = { uid: uid, date: day }; o[field] = iso; return o; })()) });
  if (r.code !== 200) return { ok: false, msg: 'save failed ' + r.code };
  return { ok: true, kept: true, ev: ev, at: iso };
}

function geofenceStatus() {
  var day = Utilities.formatDate(new Date(), GEO_TZ, 'yyyy-MM-dd'), q = api_(FS + ':runQuery', { method: 'post', payload: { structuredQuery: { from: [{ collectionId: 'geo' }],
    where: { fieldFilter: { field: { fieldPath: 'date' }, op: 'EQUAL', value: { stringValue: day } } } } } });
  var rows = (dnBody_(q) || []).filter(function (x) { return x.document; });
  var out = 'Key set: ' + !!PropertiesService.getScriptProperties().getProperty('GEO_KEY') + '. Pings today: ' + rows.length + '. ' +
    rows.map(function (x) { var f = x.document.fields; return geoVal_(f.uid) + ' left ' + geoVal_(f.leftAt) + ' back ' + geoVal_(f.arrivedAt); }).join(' | ');
  Logger.log(out); return out;
}
