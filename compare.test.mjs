import test from 'node:test';
import assert from 'node:assert/strict';
import { compareEfforts, effortSeries, effortTimeline } from './compare.mjs';

const lengthsFor = (id, count, paceOf) => Array.from({ length: count }, (_, index) => ({
  activityId: id, sequence: index + 1, active: true, distance: 25, duration: paceOf(index) * 0.25, strokes: 20,
}));
const effort = (id, distance, value, extra = {}) => ({
  id, date: '2026-11-01T08:00:00', value, pace: value * 100 / distance, distance,
  metrics: { distance, activeTime: value - 10, elapsedTime: value, movingRatio: (value - 10) / value, activePace: (value - 10) * 100 / distance,
    poolLength: 25, strokes: distance / 1.2, dps: 1.2, spm: 32, tempo: 1.9, spl: 20, swolf: 50, tpl: 21, efficiency: 1.1,
    startSequence: 1, endSequence: distance / 25, ...extra },
});

test('comparison colours winners by direction and flags absolute metrics across distances', () => {
  const a = { entry: effort('a', 500, 400, { dps: 1.1 }), label: 'A 500 m' };
  const b = { entry: effort('b', 500, 430, { dps: 1.3 }), label: 'B 500 m' };
  const lengths = [...lengthsFor('a', 20, index => 80 + index * 0.1), ...lengthsFor('b', 20, index => 86 - index * 0.2)];
  const result = compareEfforts(a, b, lengths);
  const row = key => result.rows.find(item => item.key === key);
  assert.equal(result.sameDistance, true);
  assert.equal(row('time').winner, 'a');
  assert.equal(row('pace').winner, 'a');
  assert.equal(row('dps').winner, 'b');
  assert.equal(row('spm').winner, null);
  assert.equal(row('fade').winner, 'b');
  assert.ok(result.wins.a > 0 && result.wins.b > 0);
  assert.ok(result.radar.length >= 4);
  assert.ok(result.radar.every(axis => Math.max(axis.a, axis.b) === 100));
  assert.match(result.verdict, /A 500 m gana en \d+ métricas/);
  assert.equal(result.series.a.length, 20);
  assert.equal(result.series.a.at(-1).x, 500);

  const longer = compareEfforts(a, { entry: effort('c', 800, 700), label: 'C 800 m' }, lengths);
  assert.equal(longer.rows.find(item => item.key === 'time').winner, null);
  assert.equal(longer.rows.find(item => item.key === 'time').note, 'Distancias distintas');
  assert.ok(longer.rows.find(item => item.key === 'pace').winner);
});

test('pool-bound metrics are not ranked between different pool lengths', () => {
  const a = { entry: effort('a', 500, 400), label: 'A' };
  const b = { entry: effort('b', 500, 400, { poolLength: 50 }), label: 'B' };
  const result = compareEfforts(a, b, []);
  assert.equal(result.rows.find(item => item.key === 'swolf').winner, null);
  assert.equal(result.rows.find(item => item.key === 'swolf').note, 'Piscinas distintas');
  assert.deepEqual(effortSeries({ id: 'x', metrics: {} }, []), []);
});

test('timeline uses recorded length ends, includes gaps and preserves small FIT overlaps', () => {
  const entry = effort('a', 75, 95, { lengths: 3, endSequence: 4 });
  const lengths = [
    { activityId: 'a', sequence: 1, active: true, distance: 25, duration: 25, start: 100 },
    { activityId: 'a', sequence: 2, active: false, duration: 5, start: 125 },
    { activityId: 'a', sequence: 3, active: true, distance: 25, duration: 30, start: 130 },
    { activityId: 'a', sequence: 4, active: true, distance: 25, duration: 35.5, start: 159.5 },
  ];
  const timeline = effortTimeline(entry, lengths);
  assert.deepEqual(timeline.map(row => [row.from, row.to, row.start, row.end, row.gap]), [
    [0, 25, 0, 25, 0], [25, 50, 30, 60, 5], [50, 75, 59.5, 95, -0.5],
  ]);
  assert.deepEqual(timeline.map(row => row.pace), [100, 120, 142]);
  assert.equal(timeline.at(-1).end, entry.value);
  assert.equal(effortTimeline(entry, lengths.filter(row => row.sequence !== 3)).length, 0);
  assert.equal(effortTimeline(entry, lengths.map(row => row.sequence === 3 ? { ...row, start: null } : row)).length, 0);
  assert.equal(effortTimeline(entry, lengths.map(row => row.sequence === 4 ? { ...row, start: 158 } : row)).length, 0);
  assert.deepEqual(effortTimeline({ id: 'open', metrics: {} }, lengths), []);
});
