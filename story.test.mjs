import test from 'node:test';
import assert from 'node:assert/strict';
import { periodComparison, monthlyLongest, chapterHeadlines } from './story.mjs';

const swim = (date, distance, movingTime, extra = {}) => ({ date, type: 'pool', distance, movingTime, dps: 1, swolf: 40, ...extra });

test('period comparison contrasts the last window with the one before it', () => {
  const asOf = new Date('2026-12-17T12:00:00');
  const rows = [
    swim('2026-10-25T08:00:00', 2000, 2400), swim('2026-11-02T08:00:00', 2000, 2400),
    swim('2026-11-20T08:00:00', 2000, 2200, { dps: 1.1, swolf: 38 }), swim('2026-12-10T08:00:00', 3000, 3300, { dps: 1.1, swolf: 38 }),
    { date: '2026-12-12T08:00:00', type: 'open_water', distance: 1000, movingTime: 1500 },
    swim('2026-12-18T08:00:00', 5000, 5000),
  ];
  const comparison = periodComparison(rows, asOf, 28);
  assert.equal(comparison.current.sessions, 3);
  assert.equal(comparison.previous.sessions, 2);
  const row = key => comparison.rows.find(item => item.key === key);
  assert.equal(row('kmWeek').current, 6 / 4);
  assert.equal(row('poolPace').better, true);
  assert.equal(row('dps').better, true);
  assert.equal(row('swolf').better, true);
  assert.equal(row('heartRate'), undefined);
  assert.match(chapterHeadlines(comparison).pace, /más rápido/);
});

test('monthly longest keeps the maximum distance per month and ignores missing distances', () => {
  const rows = [swim('2026-11-02T08:00:00', 2000, 1), swim('2026-11-20T08:00:00', 3500, 1), swim('2026-12-01T08:00:00', 1500, 1), swim('2026-12-02T08:00:00', null, 1)];
  assert.deepEqual(monthlyLongest(rows).map(item => [item.key, item.value]), [['2026-11', 3.5], ['2026-12', 1.5]]);
});
