/**
 * WS-Leads.gs  (WS Push Relay project)
 *
 * Estimate requests from our own website form (estimate/index.html) land in Firestore `leads`.
 * Every 15 minutes this checks for new ones, opens one ticket per request (assigned to the people in
 * LEADS_NOTIFY_NAMES, default Sandra and Willie) and stamps the lead so it is only announced once.
 * The ticket's first message is what sends the app push, the same way Dispatch tickets do.
 * Staff only. Nothing here ever texts or emails a customer.
 *
 * Needs the helpers already in the relay: api_, FS, fbNextTicket_, fbFindUser_, fbFields_.
 * Setup: run setupLeadsWatch() once. Check with leadsPreview() (a dry run that changes nothing).
 */
var LEADS_DEFAULT_NAMES = 'Sandra,Willie';

function setupLeadsWatch() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'leadsTick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('leadsTick').timeBased().everyMinutes(15).create();
  Logger.log(leadsPreview());
}
function leadsPreview() { var r = leadsTick(true); Logger.log(r); return r; }

function leadsPeople_() {
  var names = (PropertiesService.getScriptProperties().getProperty('LEADS_NOTIFY_NAMES') || LEADS_DEFAULT_NAMES).split(',');
  var ids = [], seen = {};
  names.forEach(function (n) { n = n.trim(); if (!n) return; var id = fbFindUser_(n); if (id && !seen[id]) { seen[id] = 1; ids.push(id); } });
  return { names: names, ids: ids };
}
function leadStr_(f, k) { return (f[k] && f[k].stringValue) || ''; }
function leadList_(f, k) { var v = f[k] && f[k].arrayValue && f[k].arrayValue.values; return (v || []).map(function (x) { return x.stringValue || ''; }).filter(String).join(', '); }

function leadsTick(dry) {
  var q = api_(FS + ':runQuery', { method: 'post', payload: { structuredQuery: { from: [{ collectionId: 'leads' }],
    where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'new' } } }, limit: 50 } } });
  if (q.code !== 200) return 'Leads query failed ' + q.code + ' ' + String(q.body).slice(0, 160);
  var rows = (dnBody_(q) || []).filter(function (r) { return r.document; });
  var people = leadsPeople_(), made = [], skipped = 0;
  rows.forEach(function (r) {
    var doc = r.document, f = doc.fields || {};
    if (f.notifiedAt) { skipped++; return; }
    var id = doc.name.split('/').pop(), test = !!(f.test && f.test.booleanValue);
    var name = (leadStr_(f, 'firstName') + ' ' + leadStr_(f, 'lastName')).trim();
    var lines = [
      'New estimate request from the website form' + (test ? ' (TEST)' : ''), '',
      'Name: ' + name, 'Phone: ' + leadStr_(f, 'phone'), 'Email: ' + leadStr_(f, 'email'),
      'Address: ' + leadStr_(f, 'address') + ', ' + leadStr_(f, 'city') + ' ' + leadStr_(f, 'zip'),
      'Service: ' + leadStr_(f, 'service'), 'Property: ' + leadStr_(f, 'propertyType'), 'How often: ' + leadStr_(f, 'frequency')
    ];
    if (leadList_(f, 'areas')) lines.push('Areas: ' + leadList_(f, 'areas'));
    if (leadStr_(f, 'spigot')) lines.push('Water spigot: ' + leadStr_(f, 'spigot'));
    if (leadList_(f, 'stains')) lines.push('Stains: ' + leadList_(f, 'stains'));
    if (leadStr_(f, 'areaCovered')) lines.push('Area covered: ' + leadStr_(f, 'areaCovered'));
    if (leadList_(f, 'addOns')) lines.push('Add-ons: ' + leadList_(f, 'addOns'));
    if (leadStr_(f, 'scope')) lines.push('Scope: ' + leadStr_(f, 'scope'));
    if (leadStr_(f, 'notes')) lines.push('Notes: ' + leadStr_(f, 'notes'));
    lines.push('Heard about us: ' + leadStr_(f, 'heardFrom'), '', 'Open the Leads tool in the app to work it.');
    var title = (test ? 'TEST lead: ' : 'New lead: ') + name + ' (' + leadStr_(f, 'service') + ')';
    if (dry) { made.push(title + ' -> would notify ' + people.ids.length + ' of ' + people.names.join('/')); return; }
    var code = leadsTicket_(title, lines, people.ids);
    var now = new Date().toISOString();
    api_(FS + '/leads/' + encodeURIComponent(id) + '?updateMask.fieldPaths=notifiedAt&updateMask.fieldPaths=ticket',
      { method: 'patch', payload: { fields: { notifiedAt: { stringValue: now }, ticket: { stringValue: code } } } });
    made.push(code + ' ' + title);
  });
  return 'Leads checked: ' + rows.length + '. New: ' + made.length + ' (' + skipped + ' already announced). People found: ' + people.ids.length + ' of ' + people.names.join('/') +
    (made.length ? '. ' + made.join(' | ') : '');
}

function leadsTicket_(title, lines, assignees) {
  var n = fbNextTicket_(), code = 'WS-' + ('0000' + n).slice(-4), now = new Date();
  var r = api_(FS + '/tickets', { method: 'post', payload: fbFields_({ number: n, code: code, title: title, category: 'Leads', priority: 'high', status: 'open',
    description: lines.join('\n'), photos: [], createdBy: 'leads-auto', createdByName: 'Website form (automatic)', assignedTo: assignees[0] || '',
    assignees: assignees, source: 'leads', createdAt: now, updatedAt: now }) });
  if (r.code !== 200) throw new Error('lead ticket write ' + r.code + ' ' + String(r.body).slice(0, 200));
  var text = '🎫 ' + code + ' opened by the website form (automatic): ' + title;
  api_(FS + '/conversations/tickets/messages', { method: 'post', payload: fbFields_({ uid: 'leads-auto', name: 'Website form (automatic)', text: text, system: true, createdAt: now }) });
  api_(FS + '/conversations/tickets?updateMask.fieldPaths=lastMessageAt&updateMask.fieldPaths=lastMessageBy&updateMask.fieldPaths=lastMessageText',
    { method: 'patch', payload: fbFields_({ lastMessageAt: now, lastMessageBy: 'leads-auto', lastMessageText: text.slice(0, 120) }) });
  return code;
}
