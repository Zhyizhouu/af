import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./reAFresh.js', import.meta.url), 'utf8');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

let api;
await new AsyncFunction('AF_TEST', source)((exports) => {
  api = exports;
});

const { decodeDocument, toEntries, toTodos, buildModel, buildWidget } = api;

const tsDoc = (col, id, fields) => ({
  name: `projects/af-main/databases/(default)/documents/users/u1/${col}/${id}`,
  fields,
});

test('decodeDocument decodes all Firestore REST value types', () => {
  const decoded = decodeDocument(tsDoc('calendarEvents', 'ev1', {
    str: { stringValue: 'hello' },
    flag: { booleanValue: true },
    count: { integerValue: '42' },
    ratio: { doubleValue: 3.5 },
    at: { timestampValue: '2026-12-24T02:30:00.000Z' },
    empty: { nullValue: null },
  }));
  assert.equal(decoded.id, 'ev1');
  assert.equal(decoded.str, 'hello');
  assert.equal(decoded.flag, true);
  assert.equal(decoded.count, 42);
  assert.equal(decoded.ratio, 3.5);
  assert.equal(decoded.at, Date.parse('2026-12-24T02:30:00.000Z'));
  assert.equal(decoded.empty, null);
});

test('deleted rows are skipped across events, sessions, categories, and todos', () => {
  const catDocs = [
    tsDoc('categories', 'custom', { label: { stringValue: 'Custom' }, toneIndex: { integerValue: '8' }, deleted: { booleanValue: true } }),
    tsDoc('categories', 'live', { label: { stringValue: 'Live' }, toneIndex: { integerValue: '99' }, deleted: { booleanValue: false } }),
  ];
  const eventDocs = [
    tsDoc('calendarEvents', 'e1', {
      title: { stringValue: 'Deleted' },
      start: { timestampValue: '2026-12-24T01:00:00Z' },
      end: { timestampValue: '2026-12-24T02:00:00Z' },
      deleted: { booleanValue: true },
    }),
    tsDoc('calendarEvents', 'e2', {
      title: { stringValue: 'Kept' },
      notes: { stringValue: '\n  First line  \nSecond line' },
      start: { timestampValue: '2026-12-24T01:00:00Z' },
      end: { timestampValue: '2026-12-24T02:00:00Z' },
      category: { stringValue: 'live' },
      deleted: { booleanValue: false },
    }),
    tsDoc('calendarEvents', 'e3', {
      title: { stringValue: 'Fallback' },
      start: { timestampValue: '2026-12-24T03:00:00Z' },
      end: { timestampValue: '2026-12-24T04:00:00Z' },
      category: { stringValue: 'custom' },
    }),
  ];
  const sessionDocs = [
    tsDoc('sessions', 's1', {
      type: { stringValue: 'UAP' },
      room: { stringValue: '701' },
      dateTime: { timestampValue: '2026-12-24T02:00:00Z' },
      deleted: { booleanValue: true },
    }),
    tsDoc('sessions', 's2', {
      type: { stringValue: 'UAS' },
      room: { stringValue: '601' },
      courseCode: { stringValue: 'COMP6047' },
      courseName: { stringValue: 'Algo' },
      courseClass: { stringValue: '' },
      dateTime: { timestampValue: '2026-12-24T02:00:00Z' },
    }),
  ];
  const todoDocs = [
    tsDoc('todoItems', 't1', { text: { stringValue: 'Gone' }, day: { stringValue: '2026-12-24' }, deleted: { booleanValue: true } }),
    tsDoc('todoItems', 't2', { text: { stringValue: 'Here' }, day: { stringValue: '2026-12-24' }, deleted: { booleanValue: false } }),
  ];

  const entries = toEntries(eventDocs, sessionDocs, catDocs);
  assert.equal(entries.length, 3);
  assert.equal(entries[0].id, 'e2');
  assert.equal(entries[0].subtitle, 'First line');
  assert.deepEqual(entries[0].color, ['#7c4a21', '#c08552']); // clamped to 9
  assert.equal(entries[1].id, 'e3');
  assert.deepEqual(entries[1].color, ['#3b49ff', '#5d69ff']); // deleted custom falls back to 0
  assert.equal(entries[2].title, 'UAS · Room 601');
  assert.equal(entries[2].subtitle, 'COMP6047 · Algo');
  assert.deepEqual(entries[2].color, ['#fb923c', '#fb923c']);

  const todos = toTodos(todoDocs);
  assert.equal(todos.length, 1);
  assert.equal(todos[0].id, 't2');
});

test('to-do order places timed first by time then createdAt, then untimed by sortOrder then createdAt', () => {
  const now = Date.parse('2026-12-24T03:00:00Z'); // 10:00 Jakarta
  const todos = [
    { id: 'u2', text: 'Untimed B', day: '2026-12-24', checked: false, sortOrder: 2, time: null, createdAt: 10 },
    { id: 'u1b', text: 'Untimed A2', day: '2026-12-24', checked: false, sortOrder: 1, time: null, createdAt: 20 },
    { id: 'u1a', text: 'Untimed A1', day: '2026-12-24', checked: false, sortOrder: 1, time: null, createdAt: 10 },
    { id: 't2', text: 'Timed 14:00', day: '2026-12-24', checked: false, sortOrder: 0, time: '14:00', createdAt: 5 },
    { id: 't1b', text: 'Timed 09:00 B', day: '2026-12-24', checked: false, sortOrder: 9, time: '09:00', createdAt: 30 },
    { id: 't1a', text: 'Timed 09:00 A', day: '2026-12-24', checked: false, sortOrder: 9, time: '09:00', createdAt: 15 },
    { id: 'done', text: 'Checked', day: '2026-12-24', checked: true, sortOrder: 0, time: '08:00', createdAt: 1 },
    { id: 'tmw', text: 'Tomorrow', day: '2026-12-25', checked: false, sortOrder: 0, time: '08:00', createdAt: 1 },
  ];

  const model = buildModel({ entries: [], todos, savedAt: now, stale: false }, now);
  assert.deepEqual(model.todosOpen.map((t) => t.id), ['t1a', 't1b', 't2', 'u1a', 'u1b', 'u2']);
  assert.equal(model.todosTotal, 7);
  assert.equal(model.todosDone, 1);
});

test('session counts as current for 30 minutes and not at minute 30', () => {
  const start = Date.parse('2026-12-24T02:00:00Z'); // 09:00 Jakarta
  const entries = [{
    kind: 'session',
    id: 's1',
    title: 'UAP · Room 601',
    subtitle: 'COMP6047',
    start,
    end: start,
    allDay: false,
    color: ['#fb923c', '#fb923c'],
  }];

  const atMin29 = buildModel({ entries, todos: [] }, start + 29 * 60 * 1000);
  assert.equal(atMin29.current.length, 1);
  assert.equal(atMin29.hero.id, 's1');

  const atMin30 = buildModel({ entries, todos: [] }, start + 30 * 60 * 1000);
  assert.equal(atMin30.current.length, 0);
  assert.equal(atMin30.hero, null);
  assert.equal(atMin30.hadToday, true);
});

test('Jakarta day edge at 23:59 and 00:00 (16:59Z and 17:00Z)', () => {
  const beforeMidnight = Date.parse('2026-12-24T16:59:00Z'); // 23:59 Jakarta Thu 24 Dec
  const atMidnight = Date.parse('2026-12-24T17:00:00Z'); // 00:00 Jakarta Fri 25 Dec

  const m1 = buildModel({ entries: [], todos: [] }, beforeMidnight);
  assert.equal(m1.dayKey, '2026-12-24');
  assert.equal(m1.dateLabel, 'Thu 24 Dec');

  const m2 = buildModel({ entries: [], todos: [] }, atMidnight);
  assert.equal(m2.dayKey, '2026-12-25');
  assert.equal(m2.dateLabel, 'Fri 25 Dec');
});

test('event that began yesterday and runs into today is current', () => {
  const entries = [{
    kind: 'event',
    id: 'overnight',
    title: 'Night shift',
    subtitle: '',
    start: Date.parse('2026-12-23T15:00:00Z'), // 22:00 Jakarta Dec 23
    end: Date.parse('2026-12-24T01:00:00Z'), // 08:00 Jakarta Dec 24
    allDay: false,
    color: ['#3b49ff', '#5d69ff'],
  }];
  const now = Date.parse('2026-12-23T20:00:00Z'); // 03:00 Jakarta Dec 24
  const model = buildModel({ entries, todos: [] }, now);
  assert.equal(model.current.length, 1);
  assert.equal(model.current[0].id, 'overnight');
  assert.equal(model.hero.id, 'overnight');
});

test('nothing-left with tomorrowFirst and all-day entry is never the hero', () => {
  const allDayDoc = tsDoc('calendarEvents', 'ad1', {
    title: { stringValue: 'Holiday' },
    start: { timestampValue: '2026-12-23T17:00:00Z' }, // 00:00 Jakarta Dec 24
    end: { timestampValue: '2026-12-23T17:00:00Z' },
    allDay: { booleanValue: true },
  });
  const tmwDoc = tsDoc('calendarEvents', 'tmw1', {
    title: { stringValue: 'Morning Lecture' },
    start: { timestampValue: '2026-12-25T01:00:00Z' }, // 08:00 Jakarta Dec 25
    end: { timestampValue: '2026-12-25T03:00:00Z' },
    allDay: { booleanValue: false },
  });
  const entries = toEntries([allDayDoc, tmwDoc], [], []);
  const now = Date.parse('2026-12-24T05:00:00Z'); // 12:00 Jakarta Dec 24
  const model = buildModel({ entries, todos: [] }, now);

  assert.equal(model.allDay.length, 1);
  assert.equal(model.hero, null);
  assert.equal(model.remaining.length, 1);
  assert.equal(model.tomorrowFirst.id, 'tmw1');

  const noAllDay = buildModel({ entries: entries.filter((e) => !e.allDay), todos: [] }, now);
  assert.equal(noAllDay.remaining.length, 0);
  assert.equal(noAllDay.hadToday, false);
  assert.equal(noAllDay.tomorrowFirst.id, 'tmw1');
});

test('refreshAt picks a start 5 minutes away and clamps at 1 minute minimum', () => {
  const now = Date.parse('2026-12-24T02:00:00Z'); // 09:00 Jakarta
  const fiveMin = now + 5 * 60 * 1000;
  const entries = [{
    kind: 'event',
    id: 'soon',
    title: 'Standup',
    subtitle: '',
    start: fiveMin,
    end: fiveMin + 30 * 60 * 1000,
    allDay: false,
    color: ['#3b49ff', '#5d69ff'],
  }];
  const m5 = buildModel({ entries, todos: [] }, now);
  assert.equal(m5.refreshAt, fiveMin);

  const thirtySec = now + 30 * 1000;
  const entries2 = [{ ...entries[0], start: thirtySec, end: thirtySec + 30 * 60 * 1000 }];
  const m1 = buildModel({ entries: entries2, todos: [] }, now);
  assert.equal(m1.refreshAt, now + 60 * 1000);
});

test('staleLabel formats Jakarta clock for same day and date for another day', () => {
  const now = Date.parse('2026-12-24T08:00:00Z'); // 15:00 Jakarta Dec 24
  const sameDay = Date.parse('2026-12-24T07:05:00Z'); // 14:05 Jakarta Dec 24
  const prevDay = Date.parse('2026-12-23T16:50:00Z'); // 23:50 Jakarta Dec 23

  assert.equal(buildModel({ entries: [], todos: [], savedAt: sameDay, stale: false }, now).staleLabel, null);
  assert.equal(buildModel({ entries: [], todos: [], savedAt: sameDay, stale: true }, now).staleLabel, 'Saved 14:05');
  assert.equal(buildModel({ entries: [], todos: [], savedAt: prevDay, stale: true }, now).staleLabel, 'Saved 23 Dec');
});

test('buildWidget renders signedOut, error, and ok states without Scriptable runtime', () => {
  const texts = [];
  function makeContainer() {
    return {
      addStack: () => makeContainer(),
      addSpacer: () => {},
      addText: (s) => {
        texts.push(s);
        return {};
      },
      layoutHorizontally: () => {},
      layoutVertically: () => {},
      centerAlignContent: () => {},
      setPadding: () => {},
    };
  }
  globalThis.Color = class Color {
    constructor(hex) { this.hex = hex; }
    static dynamic(l, d) { return { l, d }; }
  };
  globalThis.Size = class Size { constructor(w, h) { this.w = w; this.h = h; } };
  globalThis.Font = {
    systemFont: (s) => s,
    semiboldSystemFont: (s) => s,
    boldSystemFont: (s) => s,
    regularMonospacedSystemFont: (s) => s,
    mediumMonospacedSystemFont: (s) => s,
  };
  globalThis.ListWidget = class ListWidget {
    constructor() { Object.assign(this, makeContainer()); }
  };

  buildWidget({ status: 'signedOut' }, 'medium');
  assert.ok(texts.includes('Open Scriptable and run reAFresh to sign in.'));

  texts.length = 0;
  buildWidget({ status: 'error' }, 'medium');
  assert.ok(texts.includes('Could not load. Trying again soon.'));

  texts.length = 0;
  const now = Date.parse('2026-12-24T02:00:00Z');
  const model = buildModel({ entries: [], todos: [], savedAt: now, stale: false }, now);
  const w = buildWidget({ status: 'ok', model }, 'extraLarge');
  assert.equal(w.url, 'https://af-dashboard-iota.vercel.app/calendar');
  assert.equal(w.refreshAfterDate.getTime(), model.refreshAt);
  assert.ok(texts.includes('Today'));
  assert.ok(texts.includes('To-do'));
  assert.ok(texts.includes('Nothing scheduled today'));
  assert.ok(texts.includes('Nothing on the list'));
});
