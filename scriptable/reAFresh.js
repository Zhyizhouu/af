// reAFresh Scriptable widget and in-app launcher.
// Install: paste into a new Scriptable script named reAFresh, run it once to sign in, then add a
// Scriptable widget to the Home Screen and choose this script. Read only: it never writes to Firestore.
// Public Firebase web API key, already present in the reAFresh frontend repo.
const API_KEY = 'AIzaSyAa2WiZEIfbnvoCK8SXTqJQ6B4Qw7T5X1M';
const PROJECT = 'af-main';
const SITE = 'https://af-dashboard-iota.vercel.app';
const TOKEN_KEY = 'reafresh.refreshToken';
const CACHE_FILE = 'reafresh-widget.json';

const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const NOMINAL_MS = 30 * 60 * 1000;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const DEFAULT_TONES = { other: 0, study: 1, work: 2, university: 3, self: 4, health: 5, social: 6 };
const TONES = [
  ['#3b49ff', '#5d69ff'], ['#2f8f4e', '#4fbf74'], ['#c2621c', '#e8883f'],
  ['#a37a00', '#e0b830'], ['#64748b', '#8b918e'], ['#c02b5b', '#f06a94'],
  ['#6d28d9', '#a78bfa'], ['#0f766e', '#2dd4bf'], ['#0369a1', '#38bdf8'],
  ['#7c4a21', '#c08552'],
];
const THEME = {
  bg: ['#ffffff', '#181c19'],
  ink: ['#16191a', '#e7ebe8'],
  ink2: ['#4a5250', '#a9b3ad'],
  quiet: ['#646d6a', '#8a958f'],
  line: ['#e1e4df', '#252b27'],
  accent: ['#3d6b57', '#8fc2a8'],
};

const pad2 = (n) => (n < 10 ? '0' + n : String(n));
const jDate = (ms) => new Date(ms + JAKARTA_OFFSET_MS);
const jakartaDayKey = (ms) => { const d = jDate(ms); return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`; };
const jakartaDayStartMs = (ms) => { const d = jDate(ms); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - JAKARTA_OFFSET_MS; };
const jakartaDateLabel = (ms) => { const d = jDate(ms); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
const jakartaClockLabel = (ms) => { const d = jDate(ms); return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`; };
const jakartaDayMonthLabel = (ms) => { const d = jDate(ms); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };

function decodeValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v || 'doubleValue' in v) return Number(v.integerValue ?? v.doubleValue);
  if ('timestampValue' in v) return Date.parse(v.timestampValue) || 0;
  return null;
}

function decodeDocument(doc) {
  const name = String(doc && doc.name ? doc.name : '');
  const out = { id: name ? name.split('/').pop() : '' };
  const fields = (doc && doc.fields) || {};
  for (const key of Object.keys(fields)) out[key] = decodeValue(fields[key]);
  return out;
}

function clampTone(idx) {
  const n = Number(idx);
  return Number.isFinite(n) ? Math.max(0, Math.min(TONES.length - 1, Math.trunc(n))) : 0;
}

function firstLine(notes) {
  for (const line of String(notes || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed) return trimmed;
  }
  return '';
}

function toEntries(eventDocs, sessionDocs, categoryDocs) {
  const customTones = {};
  for (const doc of categoryDocs || []) {
    const d = decodeDocument(doc);
    if (d.deleted !== true && d.id) customTones[d.id] = clampTone(d.toneIndex ?? 0);
  }
  const entries = [];
  for (const doc of eventDocs || []) {
    const d = decodeDocument(doc);
    if (d.deleted === true) continue;
    const start = Number(d.start) || 0;
    const rawEnd = Number(d.end) || 0;
    const allDay = Boolean(d.allDay);
    const end = allDay ? Math.max(rawEnd, jakartaDayStartMs(start) + DAY_MS) : rawEnd;
    const slug = String(d.category ?? '');
    const toneIdx = slug in customTones ? customTones[slug] : (DEFAULT_TONES[slug] ?? 0);
    entries.push({
      kind: 'event', id: d.id, title: String(d.title ?? ''), subtitle: firstLine(d.notes),
      start, end, allDay, color: TONES[clampTone(toneIdx)],
    });
  }
  for (const doc of sessionDocs || []) {
    const d = decodeDocument(doc);
    if (d.deleted === true) continue;
    const dt = Number(d.dateTime) || 0;
    const subtitle = [d.courseCode, d.courseName, d.courseClass].map((s) => String(s ?? '').trim()).filter(Boolean).join(' · ');
    entries.push({
      kind: 'session', id: d.id, title: `${String(d.type ?? '')} · Room ${String(d.room ?? '')}`,
      subtitle, start: dt, end: dt, allDay: false, color: ['#fb923c', '#fb923c'],
    });
  }
  return entries;
}

function toTodos(todoDocs) {
  const todos = [];
  for (const doc of todoDocs || []) {
    const d = decodeDocument(doc);
    if (d.deleted === true) continue;
    todos.push({
      id: d.id, text: String(d.text ?? ''), day: String(d.day ?? ''), checked: Boolean(d.checked),
      sortOrder: Number(d.sortOrder ?? 0), time: typeof d.time === 'string' && d.time ? d.time : null,
      createdAt: Number(d.createdAt ?? 0),
    });
  }
  return todos;
}

const entryEnd = (e) => Math.max(e.end, e.start + NOMINAL_MS);

function buildModel({ entries = [], todos = [], savedAt = 0, stale = false }, now) {
  const dayKey = jakartaDayKey(now);
  const todayStart = jakartaDayStartMs(now);
  const tomorrowStart = todayStart + DAY_MS;
  const dayAfterTomorrow = tomorrowStart + DAY_MS;

  const timed = entries.filter((e) => !e.allDay);
  const current = timed.filter((e) => e.start <= now && now < entryEnd(e)).sort((a, b) => a.start - b.start);
  const upcoming = timed.filter((e) => e.start > now && e.start < tomorrowStart).sort((a, b) => a.start - b.start);
  const allDay = entries.filter((e) => e.allDay && e.start < tomorrowStart && e.end > todayStart);
  const remaining = [...allDay, ...current, ...upcoming];
  const hadToday = entries.some((e) => e.start < tomorrowStart && entryEnd(e) > todayStart);
  const tomorrowFirst = timed.filter((e) => e.start >= tomorrowStart && e.start < dayAfterTomorrow).sort((a, b) => a.start - b.start)[0] || null;
  const hero = current[0] || upcoming[0] || null;

  const todayTodos = todos.filter((t) => t.day === dayKey);
  const open = todayTodos.filter((t) => !t.checked);
  const timedTodos = open.filter((t) => t.time).sort((a, b) => a.time.localeCompare(b.time) || a.createdAt - b.createdAt);
  const untimedTodos = open.filter((t) => !t.time).sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt);
  const todosOpen = [...timedTodos, ...untimedTodos];

  const candidates = [now + 15 * 60 * 1000, tomorrowStart];
  for (const e of timed) {
    if (e.start > now && e.start < tomorrowStart) candidates.push(e.start);
    const end = entryEnd(e);
    if (end > now && e.start < tomorrowStart && end > todayStart) candidates.push(end);
  }
  const refreshAt = Math.max(now + 60 * 1000, Math.min(...candidates));
  const staleLabel = !stale ? null : (jakartaDayKey(savedAt) === dayKey ? `Saved ${jakartaClockLabel(savedAt)}` : `Saved ${jakartaDayMonthLabel(savedAt)}`);

  return {
    dayKey, dateLabel: jakartaDateLabel(now), current, upcoming, allDay, remaining, hadToday,
    tomorrowFirst, hero, todosOpen, todosTotal: todayTodos.length,
    todosDone: todayTodos.filter((t) => t.checked).length, refreshAt, staleLabel,
  };
}

const dynColor = (pair) => Color.dynamic(new Color(pair[0]), new Color(pair[1]));

function addTxt(parent, str, font, colorPair, opts = {}) {
  const t = parent.addText(str);
  t.font = font;
  t.textColor = dynColor(colorPair);
  t.lineLimit = opts.lines || 1;
  if (opts.minScale) t.minimumScaleFactor = opts.minScale;
  return t;
}

function scheduleTimeText(entry, isCurrent) {
  if (entry.allDay) return 'all day';
  if (isCurrent) return entry.kind === 'session' ? `from ${jakartaClockLabel(entry.start)}` : `until ${jakartaClockLabel(entryEnd(entry))}`;
  return jakartaClockLabel(entry.start);
}

const emptyScheduleText = (m) => (m.hadToday ? 'Nothing left today' : 'Nothing scheduled today');
const emptyTodoText = (m) => (m.todosTotal > 0 ? 'All done' : 'Nothing on the list');

function addOverflowOrItems(items, limit, renderItem, renderOverflow) {
  if (items.length <= limit) { items.forEach(renderItem); return; }
  for (let i = 0; i < limit - 1; i++) renderItem(items[i]);
  renderOverflow(items.length - (limit - 1));
}

function addScheduleRowMedium(col, entry, isCurrent) {
  const row = col.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  const bar = row.addStack();
  bar.size = new Size(3, 24);
  bar.backgroundColor = dynColor(entry.color);
  bar.cornerRadius = 1.5;
  row.addSpacer(6);
  const info = row.addStack();
  info.layoutVertically();
  addTxt(info, entry.title, Font.systemFont(13), THEME.ink);
  addTxt(info, scheduleTimeText(entry, isCurrent), Font.regularMonospacedSystemFont(11), isCurrent ? THEME.accent : THEME.quiet);
}

function addScheduleRowLarge(col, entry, isCurrent) {
  const row = col.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  const timeBox = row.addStack();
  timeBox.size = new Size(80, 0);
  addTxt(timeBox, scheduleTimeText(entry, isCurrent), Font.regularMonospacedSystemFont(11), isCurrent ? THEME.accent : THEME.quiet);
  timeBox.addSpacer(); // a fixed-size stack centres its content otherwise
  const bar = row.addStack();
  bar.size = new Size(3, 26);
  bar.backgroundColor = dynColor(entry.color);
  bar.cornerRadius = 1.5;
  row.addSpacer(8);
  const info = row.addStack();
  info.layoutVertically();
  addTxt(info, entry.title, Font.systemFont(13), THEME.ink);
  if (entry.subtitle) addTxt(info, entry.subtitle, Font.systemFont(11), THEME.quiet);
}

function addTodoRow(col, todo) {
  const row = col.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  const box = row.addStack();
  box.size = new Size(12, 12);
  box.borderWidth = 1.5;
  box.borderColor = dynColor(THEME.quiet);
  box.cornerRadius = 3;
  row.addSpacer(6);
  if (todo.time) {
    const timeBox = row.addStack();
    timeBox.size = new Size(36, 0); // fixed, so a long to-do cannot squeeze it
    addTxt(timeBox, todo.time, Font.regularMonospacedSystemFont(11), THEME.quiet);
    row.addSpacer(5);
  }
  addTxt(row, todo.text, Font.systemFont(13), THEME.ink);
}

function buildSmall(w, model) {
  const currentSet = new Set(model.current);
  if (model.hero) {
    const isCurrent = currentSet.has(model.hero);
    const lbl = w.addStack();
    lbl.layoutHorizontally();
    lbl.centerAlignContent();
    addTxt(lbl, isCurrent ? 'NOW' : 'NEXT', Font.boldSystemFont(11), THEME.accent);
    lbl.addSpacer(6);
    addTxt(lbl, scheduleTimeText(model.hero, isCurrent), Font.mediumMonospacedSystemFont(11), THEME.ink2);
    w.addSpacer(4);
    addTxt(w, model.hero.title, Font.semiboldSystemFont(17), THEME.ink, { lines: 2, minScale: 0.8 });
    if (model.hero.subtitle) { w.addSpacer(2); addTxt(w, model.hero.subtitle, Font.systemFont(12), THEME.quiet); }
  } else {
    addTxt(w, emptyScheduleText(model), Font.semiboldSystemFont(17), THEME.ink, { lines: 2, minScale: 0.8 });
    if (model.tomorrowFirst) {
      w.addSpacer(4);
      addTxt(w, `Tomorrow ${jakartaClockLabel(model.tomorrowFirst.start)}`, Font.mediumMonospacedSystemFont(11), THEME.accent);
      addTxt(w, model.tomorrowFirst.title, Font.systemFont(12), THEME.quiet);
    }
  }
  w.addSpacer();
  const n = model.todosOpen.length;
  const base = n > 0 ? (n === 1 ? '1 to-do left' : `${n} to-dos left`) : emptyTodoText(model);
  addTxt(w, base, Font.systemFont(12), THEME.quiet);
  if (model.staleLabel) addTxt(w, model.staleLabel, Font.systemFont(10), THEME.quiet);
}

function buildScheduleBlock(parent, model, maxRows, large) {
  const hdr = parent.addStack();
  hdr.layoutHorizontally();
  hdr.centerAlignContent();
  addTxt(hdr, 'Today', Font.semiboldSystemFont(13), THEME.ink);
  hdr.addSpacer();
  addTxt(hdr, model.staleLabel || model.dateLabel, Font.systemFont(11), THEME.quiet);
  parent.addSpacer(6);
  if (model.remaining.length === 0) {
    addTxt(parent, emptyScheduleText(model), Font.systemFont(12), THEME.quiet);
    if (model.tomorrowFirst) {
      parent.addSpacer(4);
      addTxt(parent, `Tomorrow ${jakartaClockLabel(model.tomorrowFirst.start)}`, Font.regularMonospacedSystemFont(11), THEME.accent);
      addTxt(parent, model.tomorrowFirst.title, Font.systemFont(12), THEME.ink2);
    }
    return;
  }
  const currentSet = new Set(model.current);
  let first = true;
  addOverflowOrItems(
    model.remaining,
    maxRows,
    (entry) => {
      if (!first) parent.addSpacer(large ? 6 : 5);
      first = false;
      if (large) addScheduleRowLarge(parent, entry, currentSet.has(entry));
      else addScheduleRowMedium(parent, entry, currentSet.has(entry));
    },
    (more) => {
      if (!first) parent.addSpacer(large ? 6 : 5);
      addTxt(parent, `+${more} more`, Font.systemFont(12), THEME.quiet);
    },
  );
}

function buildTodoBlock(parent, model, maxRows) {
  const hdr = parent.addStack();
  hdr.layoutHorizontally();
  hdr.centerAlignContent();
  addTxt(hdr, 'To-do', Font.semiboldSystemFont(13), THEME.ink);
  hdr.addSpacer();
  addTxt(hdr, String(model.todosOpen.length), Font.regularMonospacedSystemFont(11), THEME.quiet);
  parent.addSpacer(6);
  if (model.todosOpen.length === 0) { addTxt(parent, emptyTodoText(model), Font.systemFont(12), THEME.quiet); return; }
  let first = true;
  addOverflowOrItems(
    model.todosOpen,
    maxRows,
    (todo) => { if (!first) parent.addSpacer(5); first = false; addTodoRow(parent, todo); },
    (more) => { if (!first) parent.addSpacer(5); addTxt(parent, `+${more} more`, Font.systemFont(12), THEME.quiet); },
  );
}

function buildWidget(state, family) {
  const w = new ListWidget();
  w.backgroundColor = dynColor(THEME.bg);
  w.setPadding(16, 16, 16, 16);
  w.url = `${SITE}/calendar`;
  if (state.status === 'signedOut' || state.status === 'error') {
    w.addSpacer();
    const msg = state.status === 'signedOut' ? 'Open Scriptable and run reAFresh to sign in.' : 'Could not load. Trying again soon.';
    addTxt(w, msg, Font.systemFont(13), THEME.ink2, { lines: 2 });
    w.addSpacer();
    if (state.status === 'error') w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
    return w;
  }
  const model = state.model;
  w.refreshAfterDate = new Date(model.refreshAt);
  const kind = family === 'extraLarge' ? 'large' : (family || 'medium');
  if (kind === 'small') { buildSmall(w, model); return w; }
  if (kind === 'large') {
    const top = w.addStack(); top.layoutVertically(); top.url = `${SITE}/calendar`;
    buildScheduleBlock(top, model, 4, true);
    w.addSpacer(10);
    const sep = w.addStack(); sep.size = new Size(0, 1); sep.addSpacer(); sep.backgroundColor = dynColor(THEME.line);
    w.addSpacer(10);
    const bot = w.addStack(); bot.layoutVertically(); bot.url = `${SITE}/todo`;
    // An unused schedule row leaves room for one more to-do.
    buildTodoBlock(bot, model, 9 - Math.min(4, Math.max(1, model.remaining.length)));
    w.addSpacer();
    return w;
  }
  // iOS gives no widget width; 85% of the screen's short side is close to it on every iPhone.
  const screen = Device.screenSize();
  const colW = Math.min(160, Math.floor((Math.min(screen.width, screen.height) * 0.85 - 47) / 2));
  const row = w.addStack(); row.layoutHorizontally();
  const left = row.addStack(); left.layoutVertically(); left.size = new Size(colW, 0); left.url = `${SITE}/calendar`;
  buildScheduleBlock(left, model, 3, false);
  row.addSpacer(7);
  const divider = row.addStack(); divider.size = new Size(1, 120); divider.backgroundColor = dynColor(THEME.line);
  row.addSpacer(7);
  const right = row.addStack(); right.layoutVertically(); right.size = new Size(colW, 0); right.url = `${SITE}/todo`;
  buildTodoBlock(right, model, 4);
  return w;
}

const cachePath = () => { const fm = FileManager.local(); return fm.joinPath(fm.documentsDirectory(), CACHE_FILE); };
const readCache = () => { const fm = FileManager.local(); const p = cachePath(); if (!fm.fileExists(p)) return null; try { return JSON.parse(fm.readString(p)); } catch { return null; } };
const writeCache = (data) => FileManager.local().writeString(cachePath(), JSON.stringify(data));
const removeCache = () => { const fm = FileManager.local(); const p = cachePath(); if (fm.fileExists(p)) fm.remove(p); };

async function postJson(url, body, headers = {}) {
  const req = new Request(url);
  req.method = 'POST';
  req.headers = { 'Content-Type': 'application/json', ...headers };
  req.body = JSON.stringify(body);
  let text = '';
  try { text = await req.loadString(); } catch (error) { return { status: 0, json: null, error }; }
  const status = req.response ? req.response.statusCode : 0;
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status, json };
}

async function signInPrompt() {
  const alert = new Alert();
  alert.title = 'Sign in to reAFresh';
  alert.addTextField('Email');
  alert.addSecureTextField('Password');
  alert.addAction('Sign in');
  alert.addCancelAction('Cancel');
  if ((await alert.presentAlert()) === -1) return null;
  const res = await postJson(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`,
    { email: alert.textFieldValue(0).trim(), password: alert.textFieldValue(1), returnSecureToken: true },
  );
  if (res.status === 200 && res.json && res.json.refreshToken) {
    Keychain.set(TOKEN_KEY, res.json.refreshToken);
    return res.json.refreshToken;
  }
  const code = String((res.json && res.json.error && res.json.error.message) || '');
  const badCreds = ['INVALID_LOGIN_CREDENTIALS', 'EMAIL_NOT_FOUND', 'INVALID_PASSWORD'].some((c) => code.includes(c));
  const errAlert = new Alert();
  errAlert.message = badCreds
    ? 'That email and password do not match an account. If you sign in with Google, set a password first with Reset password on the reAFresh sign-in page.'
    : 'Sign-in failed. Try again.';
  errAlert.addAction('OK');
  await errAlert.presentAlert();
  return null;
}

async function runQuery(uid, idToken, collectionId, where) {
  const structuredQuery = { from: [{ collectionId }] };
  if (where) structuredQuery.where = where;
  const res = await postJson(
    `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/users/${uid}:runQuery`,
    { structuredQuery },
    { Authorization: `Bearer ${idToken}` },
  );
  if (res.status !== 200 || !Array.isArray(res.json)) throw new Error(`Query ${collectionId} failed (${res.status})`);
  return res.json.filter((item) => item && item.document).map((item) => item.document);
}

async function loadState(now) {
  if (!Keychain.contains(TOKEN_KEY)) return { status: 'signedOut' };
  const token = Keychain.get(TOKEN_KEY);
  const tokRes = await postJson(`https://securetoken.googleapis.com/v1/token?key=${API_KEY}`, { grant_type: 'refresh_token', refresh_token: token });
  if (tokRes.status === 400) {
    const msg = String((tokRes.json && tokRes.json.error && tokRes.json.error.message) || '');
    if (['TOKEN_EXPIRED', 'INVALID_REFRESH_TOKEN', 'USER_DISABLED', 'USER_NOT_FOUND'].some((c) => msg.includes(c))) {
      if (Keychain.contains(TOKEN_KEY)) Keychain.remove(TOKEN_KEY);
      removeCache();
      return { status: 'signedOut' };
    }
  }
  if (tokRes.status === 200 && tokRes.json && tokRes.json.id_token && tokRes.json.user_id) {
    const { id_token: idToken, refresh_token: nextToken, user_id: uid } = tokRes.json;
    if (nextToken && nextToken !== token) Keychain.set(TOKEN_KEY, nextToken);
    const todayStart = jakartaDayStartMs(now);
    const todayKey = jakartaDayKey(now);
    const tomorrowKey = jakartaDayKey(todayStart + DAY_MS);
    const rangeFilter = (fieldPath, fromMs, toMs) => ({
      compositeFilter: {
        op: 'AND',
        filters: [
          { fieldFilter: { field: { fieldPath }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: new Date(fromMs).toISOString() } } },
          { fieldFilter: { field: { fieldPath }, op: 'LESS_THAN', value: { timestampValue: new Date(toMs).toISOString() } } },
        ],
      },
    });
    try {
      const [eventDocs, sessionDocs, todoDocs, categoryDocs] = await Promise.all([
        runQuery(uid, idToken, 'calendarEvents', rangeFilter('start', todayStart - 31 * DAY_MS, todayStart + 2 * DAY_MS)),
        runQuery(uid, idToken, 'sessions', rangeFilter('dateTime', todayStart, todayStart + 2 * DAY_MS)),
        runQuery(uid, idToken, 'todoItems', {
          fieldFilter: { field: { fieldPath: 'day' }, op: 'IN', value: { arrayValue: { values: [{ stringValue: todayKey }, { stringValue: tomorrowKey }] } } },
        }),
        runQuery(uid, idToken, 'categories', null),
      ]);
      const payload = { savedAt: now, uid, entries: toEntries(eventDocs, sessionDocs, categoryDocs), todos: toTodos(todoDocs) };
      writeCache(payload);
      return { status: 'ok', model: buildModel({ ...payload, stale: false }, now) };
    } catch { /* fall through to cache */ }
  }
  const cached = readCache();
  return cached ? { status: 'ok', model: buildModel({ ...cached, stale: true }, now) } : { status: 'error' };
}

async function main() {
  const now = Date.now();
  if (!config.runsInWidget && !Keychain.contains(TOKEN_KEY)) {
    if (!(await signInPrompt())) { Script.complete(); return; }
  }
  const state = await loadState(now);
  if (config.runsInWidget) { Script.setWidget(buildWidget(state, config.widgetFamily)); Script.complete(); return; }
  if (state.status !== 'ok') { await buildWidget(state, 'medium').presentMedium(); Script.complete(); return; }
  const sheet = new Alert();
  sheet.title = 'reAFresh';
  sheet.addAction('Preview small');
  sheet.addAction('Preview medium');
  sheet.addAction('Preview large');
  sheet.addAction('Open reAFresh');
  sheet.addDestructiveAction('Sign out');
  sheet.addCancelAction('Cancel');
  const idx = await sheet.presentSheet();
  if (idx === 0) await buildWidget(state, 'small').presentSmall();
  else if (idx === 1) await buildWidget(state, 'medium').presentMedium();
  else if (idx === 2) await buildWidget(state, 'large').presentLarge();
  else if (idx === 3) Safari.open(SITE);
  else if (idx === 4) { if (Keychain.contains(TOKEN_KEY)) Keychain.remove(TOKEN_KEY); removeCache(); }
  Script.complete();
}

if (typeof AF_TEST === 'undefined') { await main(); } else { AF_TEST({ decodeDocument, toEntries, toTodos, buildModel, buildWidget }); }
