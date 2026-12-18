/**
 * Band Desk backend: lets the app read and write the tracker without Google sign-in.
 *
 * Lives in the Bronco Forte Tracker sheet's Apps Script project, as a second file
 * next to brief-email.gs (Extensions > Apps Script > + > Script, name it band-desk-api).
 * Deployed as a web app that runs as you, so the app never needs a Google pass.
 * Every request must carry the secret key kept in this script's properties;
 * anything without it gets "bad_key" and touches nothing.
 *
 * What the app can do through it, and nothing more:
 *   read   Entries A:O, Tags A:J, Resources A:P (as displayed in the sheet)
 *   write  cells in those same columns of those three tabs, never Entries column M
 * Other tabs (Brief, Inbox, Goals, Batches, Key) are out of reach.
 *
 * Setup, once:
 *   1. Paste this in as a new file and save.
 *   2. Deploy > New deployment > type Web app. Execute as: Me. Who has access: Anyone.
 *      Deploy, approve Google's prompt, and copy the Web app URL (it ends in /exec).
 *   3. Paste that URL between the quotes of BD_WEB_APP_URL below and save.
 *   4. Choose bandDeskSetup in the function menu and press Run. The Execution log
 *      shows a setup link. Open it on your phone and the app connects.
 * To change the key later (say, if the link leaked): run bandDeskNewKey, then open
 * the new link. Old keys stop working at once.
 * After editing this file: Deploy > Manage deployments > edit (pencil) > Version: New version.
 * That keeps the same URL.
 */

var BD_WEB_APP_URL = '';
var BD_DESK = 'https://christianklepac.github.io/band-desk/';
// Tabs the app may touch, with the last column it uses.
var BD_TABS = { Entries: 15, Tags: 10, Resources: 16 };
var BD_NO_WRITE = { Entries: [13] }; // Entries M (Days left) is a formula

function bandDeskSetup() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('BAND_DESK_KEY')) props.setProperty('BAND_DESK_KEY', bdMakeKey_());
  bdLogLink_();
}

function bandDeskNewKey() {
  PropertiesService.getScriptProperties().setProperty('BAND_DESK_KEY', bdMakeKey_());
  bdLogLink_();
}

function bdMakeKey_() {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid() + Date.now());
  return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('').slice(0, 40);
}

function bdLogLink_() {
  var key = PropertiesService.getScriptProperties().getProperty('BAND_DESK_KEY');
  var url = String(BD_WEB_APP_URL || '').trim();
  if (!url) { try { var u = ScriptApp.getService().getUrl() || ''; if (/\/exec$/.test(u)) url = u; } catch (e) {} }
  Logger.log('Key: ' + key);
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) {
    Logger.log('No web app URL yet. Deploy as a web app, paste the URL into BD_WEB_APP_URL, save, and run this again.');
    return;
  }
  Logger.log('Web app URL: ' + url);
  Logger.log('Setup link (open it on your phone; keep it private, it holds the key):');
  Logger.log(BD_DESK + '#bdconn&u=' + encodeURIComponent(url) + '&k=' + key);
}

function doGet() {
  return ContentService.createTextOutput('Band Desk backend is running. The app connects with its key.');
}

function doPost(e) {
  var out;
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var key = PropertiesService.getScriptProperties().getProperty('BAND_DESK_KEY');
    if (!key) out = { ok: false, error: 'no_key', message: 'Run bandDeskSetup in the script first.' };
    else if (!bdSame_(String(req.key || ''), key)) out = { ok: false, error: 'bad_key' };
    else if (req.action === 'ping') out = { ok: true, account: bdAccount_() };
    else if (req.action === 'get') out = { ok: true, account: bdAccount_(), valueRanges: (req.ranges || []).map(bdRead_) };
    else if (req.action === 'put') out = bdWrite_(req.range, req.values);
    else out = { ok: false, error: 'bad_action', message: 'Unknown action.' };
  } catch (err) {
    out = { ok: false, error: err && err.bd ? err.bd : 'server', message: String((err && err.message) || err).slice(0, 300) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function bdAccount_() { try { return Session.getEffectiveUser().getEmail(); } catch (e) { return ''; } }

// Compares without stopping at the first difference.
function bdSame_(a, b) {
  if (a.length !== b.length) return false;
  var d = 0;
  for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function bdFail_(code, msg) { var e = new Error(msg); e.bd = code; return e; }

function bdCol_(letters) {
  var n = 0;
  for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
  return n;
}

// "Tab!A:O", "Tab!A5:E5", "Tab!B5" -> {sheet, tab, c1, r1, c2, r2}. Rows are null for whole columns.
function bdParse_(a1) {
  var m = /^([A-Za-z]+)!([A-Z]{1,2})(\d+)?(?::([A-Z]{1,2})(\d+)?)?$/.exec(String(a1 || ''));
  if (!m || !BD_TABS[m[1]]) throw bdFail_('bad_range', 'Range not allowed: ' + a1);
  var p = { tab: m[1], c1: bdCol_(m[2]), r1: m[3] ? +m[3] : null, c2: bdCol_(m[4] || m[2]), r2: m[5] ? +m[5] : (m[4] ? null : (m[3] ? +m[3] : null)) };
  if (p.c2 < p.c1 || p.c2 > BD_TABS[p.tab] || (p.r1 !== null && p.r1 < 1)) throw bdFail_('bad_range', 'Range not allowed: ' + a1);
  p.sheet = SpreadsheetApp.getActive().getSheetByName(p.tab);
  if (!p.sheet) throw bdFail_('bad_range', 'No tab named ' + p.tab);
  return p;
}

// Same shape as the Sheets API: displayed text, trailing empty cells and rows left off.
function bdRead_(a1) {
  var p = bdParse_(a1);
  var r1 = p.r1 || 1, last = p.sheet.getLastRow();
  var r2 = p.r2 ? Math.min(p.r2, last) : last;
  if (r2 < r1) return { range: a1, values: [] };
  var vals = p.sheet.getRange(r1, p.c1, r2 - r1 + 1, p.c2 - p.c1 + 1).getDisplayValues();
  var out = vals.map(function (row) {
    var n = row.length;
    while (n && row[n - 1] === '') n--;
    return row.slice(0, n);
  });
  while (out.length && !out[out.length - 1].length) out.pop();
  return { range: a1, values: out };
}

// Writes values from the range's top-left cell, like the Sheets API with USER_ENTERED.
// A null cell is left as it is.
function bdWrite_(a1, values) {
  var p = bdParse_(a1);
  if (!p.r1) throw bdFail_('bad_range', 'Writes need a row: ' + a1);
  if (!Array.isArray(values) || !values.length) throw bdFail_('bad_values', 'Nothing to write.');
  var blocked = BD_NO_WRITE[p.tab] || [];
  values.forEach(function (row) {
    if (!Array.isArray(row)) throw bdFail_('bad_values', 'Each row must be a list.');
    if (p.c1 + row.length - 1 > BD_TABS[p.tab]) throw bdFail_('bad_range', 'Values run past the allowed columns.');
    row.forEach(function (v, j) {
      if (v !== null && blocked.indexOf(p.c1 + j) >= 0) throw bdFail_('bad_range', p.tab + ' column M is a formula and is never written.');
      if (v !== null && typeof v === 'object') throw bdFail_('bad_values', 'Cells must be text or numbers.');
    });
  });
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw bdFail_('busy', 'The sheet is busy. Try again.');
  try {
    values.forEach(function (row, i) {
      var j = 0;
      while (j < row.length) {
        if (row[j] === null || row[j] === undefined) { j++; continue; }
        var k = j;
        while (k < row.length && row[k] !== null && row[k] !== undefined) k++;
        p.sheet.getRange(p.r1 + i, p.c1 + j, 1, k - j).setValues([row.slice(j, k)]);
        j = k;
      }
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return { ok: true, updatedRange: a1 };
}
