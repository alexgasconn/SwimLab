import test from 'node:test';
import assert from 'node:assert/strict';
import { dateKey } from './analytics.mjs';
import { calendarPeriod, calendarStats, createActivityCalendar } from './calendar.js';

class Element {
  constructor(name) { this.name = name; this.children = []; this.attributes = {}; this.events = {}; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, callback) { this.events[name] = callback; }
  showModal() { this.open = true; }
  close() { this.open = false; }
}
const descendants = element => [element, ...(element.children ?? []).flatMap(descendants)];

test('calendar periods use local Mondays and correct month and year boundaries', () => {
  const date = new Date(2027, 0, 1, 12);
  const week = calendarPeriod(date, 'week');
  assert.equal(dateKey(week.start), '2026-12-28');
  assert.equal(dateKey(week.end), '2027-01-03');
  const february = calendarPeriod(new Date(2024, 1, 29, 12), 'month');
  assert.equal(dateKey(february.start), '2024-02-01');
  assert.equal(dateKey(february.end), '2024-02-29');
  assert.equal(dateKey(calendarPeriod(date, 'year').end), '2027-12-31');
  assert.throws(() => calendarPeriod(date, 'invalid'), /no válida/);
});

test('calendar totals and averages use only available distance and time without inventing pace', () => {
  const stats = calendarStats([
    { distance: 1000, movingTime: 1200 },
    { distance: 2000, movingTime: 3000 },
    { distance: 500, movingTime: null },
    { distance: null, movingTime: 600 },
  ]);
  assert.deepEqual(stats, { sessions: 4, measured: 3, timed: 2, durationCount: 3,
    distance: 3500, averageDistance: 3500 / 3, duration: 4800, averageDuration: 1600, pace: 140 });
  assert.equal(calendarStats([{ distance: null, movingTime: 200 }]).pace, null);
  assert.equal(calendarStats([]).distance, null);
});

test('calendar opens all sessions on a day and navigates its views independently of table pagination', () => {
  const previous = globalThis.document;
  globalThis.document = { createElement: name => new Element(name) };
  try {
    const root = new Element('section');
    const calendar = createActivityCalendar(root);
    const key = dateKey(new Date());
    calendar.setActivities([
      { id: 'one', name: 'Primera', date: `${key}T08:00:00`, type: 'pool', distance: 1000, movingTime: 1200, pace: 120 },
      { id: 'two', name: 'Segunda', date: `${key}T18:00:00`, type: 'open_water', distance: 2000, movingTime: 3000, pace: 150 },
    ]);
    const day = descendants(root).find(item => item.name === 'button' && item.className === 'calendar-day has-activity');
    assert.ok(day.attributes['aria-label'].includes(`2 sesiones, ${new Intl.NumberFormat('es-ES').format(3000)} metros`));
    day.events.click();
    const dialog = descendants(root).find(item => item.name === 'dialog');
    assert.equal(dialog.open, true);
    assert.deepEqual(descendants(dialog).filter(item => item.name === 'a').map(item => item.href), ['#activity=one', '#activity=two']);
    descendants(dialog).find(item => item.name === 'a').events.click();
    assert.equal(dialog.open, false);
    const select = descendants(root).find(item => item.name === 'select');
    select.value = 'year';
    select.events.change();
    assert.equal(descendants(root).filter(item => item.className === 'calendar-month').length, 12);
    const heading = descendants(root).find(item => item.className === 'calendar-period');
    assert.equal(heading.textContent, String(new Date().getFullYear()));
    descendants(root).find(item => item.textContent === '← Anterior').events.click();
    assert.equal(heading.textContent, String(new Date().getFullYear() - 1));
    select.value = 'week';
    select.events.change();
    assert.equal(descendants(root).filter(item => item.name === 'button' && item.className?.startsWith('calendar-day')).length, 7);
    descendants(root).find(item => item.textContent === 'Hoy').events.click();
    calendar.setActivities([
      { id: 'one', date: `${key}T08:00:00`, distance: 1000, movingTime: 1200, pace: 120 },
      { id: 'two', date: `${key}T18:00:00`, distance: null, movingTime: null },
    ]);
    const partial = descendants(root).find(item => item.className === 'calendar-day has-activity');
    assert.ok(descendants(partial).some(item => item.textContent === '1/2 con distancia'));
    assert.ok(descendants(partial).some(item => item.textContent === '1/2 con ritmo'));
  } finally { globalThis.document = previous; }
});
