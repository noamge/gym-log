/**
 * Sync endpoint for the gym-log app.
 * Paste into Extensions > Apps Script of the workout Google Sheet,
 * set TOKEN to the access code, then Deploy > New deployment > Web app
 * (Execute as: Me, Who has access: Anyone).
 */
const TOKEN = 'CHANGE_ME';
const HEAD = ['id','date','variant','workout','workoutName','bodyWeight','updatedAt','deleted','json'];

function doGet() { return out({ok: true, app: 'gym-log'}); }

function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return out({ok:false, error:'bad json'}); }
  if (body.token !== TOKEN) return out({ok:false, error:'token'});
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = sheet_(ss, 'sessions', HEAD);
    const values = sh.getDataRange().getValues();
    const rowOf = {};
    for (let i = 1; i < values.length; i++) rowOf[values[i][0]] = i + 1;
    let changed = false;
    (body.sessions || []).forEach(s => {
      if (!s || !s.id) return;
      const row = [s.id, s.date || '', s.variant || 'gym', s.workout || '', s.workoutName || '',
                   typeof s.bodyWeight === 'number' ? s.bodyWeight : '', s.updatedAt || 0, !!s.deleted, JSON.stringify(s)];
      const r = rowOf[s.id];
      if (r) {
        if (Number(sh.getRange(r, 7).getValue()) >= Number(s.updatedAt || 0)) return;
        sh.getRange(r, 1, 1, HEAD.length).setValues([row]);
      } else {
        sh.appendRow(row);
        rowOf[s.id] = sh.getLastRow();
      }
      changed = true;
    });
    const all = sh.getDataRange().getValues().slice(1).map(r => { try { return JSON.parse(r[8]); } catch (err) { return null; } }).filter(Boolean);
    if (changed) rebuildSets_(ss, all);
    return out({ok:true, sessions: all, notes: readNotes_(ss)});
  } finally {
    lock.releaseLock();
  }
}

/* One row per set, for analysis. Rebuilt from the sessions sheet. */
function rebuildSets_(ss, all) {
  const sh = sheet_(ss, 'sets', ['date','workout','variant','exercise','exerciseName','set','weight','reps','sessionId']);
  const rows = [];
  all.filter(s => !s.deleted).sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach(s => {
    (s.entries || []).forEach(en => (en.sets || []).forEach((st, i) => {
      rows.push([s.date, s.workout, s.variant || 'gym', en.id, en.name || '', i + 1, st.w == null ? '' : st.w, st.r, s.id]);
    }));
  });
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 9).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, 9).setValues(rows);
}

/* Notes shown in the app: scope = global | workout | exercise, key = workout id or exercise id. */
function readNotes_(ss) {
  const sh = sheet_(ss, 'notes', ['scope','key','text']);
  return sh.getDataRange().getValues().slice(1).filter(r => r[2]).map(r => ({scope: String(r[0]), key: String(r[1]), text: String(r[2])}));
}

function sheet_(ss, name, head) {
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); }
  if (sh.getLastRow() === 0) { sh.appendRow(head); sh.getRange(1, 1, 1, head.length).setFontWeight('bold'); sh.getRange('A:B').setNumberFormat('@'); }
  return sh;
}

function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
