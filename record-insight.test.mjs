import test from 'node:test';
import assert from 'node:assert/strict';
import { assessRecord, explainRecord, recordProgression, recordPatterns, pacing, clock } from './record-insight.mjs';

const effort = (id, date, value, active, { dps, spm, spl = 20, poolLength = 25, start = 1, end = 4 } = {}) => ({
  id, name: `Sesión ${id}`, date, value, duration: value, pace: value, sessionDistance: 2000,
  metrics: { distance: 100, activeTime: active, elapsedTime: value, dps, spm, tempo: spm ? 60 / spm : null,
    spl, poolLength, startSequence: start, endSequence: end, firstLength: start },
});
const lengths = id => [20, 22, 24, 26].map((duration, index) => ({
  activityId: id, sequence: index + 1, active: true, distance: 25, duration, strokes: 10 + index,
}));

test('record insight explains a new record against the one it beat', () => {
  const entries = [
    effort('a', '2026-09-01T08:00:00', 110, 100, { dps: 1, spm: 60 }),
    effort('b', '2026-10-01T08:00:00', 104, 98, { dps: 1.2, spm: 51 }),
    effort('c', '2026-11-01T08:00:00', 108, 100, { dps: 1.1, spm: 55 }),
  ];
  const insight = explainRecord(entries[1], entries, { lengths: lengths('b') });
  assert.equal(insight.wasRecord, true);
  assert.equal(insight.previous.id, 'a');
  assert.match(insight.headline, /Rebajó 6 s/);
  assert.match(insight.headline, /más rápido en movimiento/);
  assert.match(insight.headline, /4 s menos dentro del esfuerzo/);
  assert.equal(insight.pacing.shape, 'positive');
  const late = explainRecord(entries[2], entries, { lengths: [] });
  assert.equal(late.wasRecord, false);
  assert.match(late.headline, /Quedó a 4 s del récord de entonces/);
  assert.match(late.context.join(' '), /A 4 s del mejor registro actual/);
});

test('record progression lists only strict improvements and patterns count shared drivers', () => {
  const entries = [
    effort('a', '2026-09-01T08:00:00', 110, 100, { dps: 1, spm: 60 }),
    effort('b', '2026-10-01T08:00:00', 104, 98, { dps: 1.2, spm: 51 }),
    effort('c', '2026-11-01T08:00:00', 104, 98, { dps: 1.2, spm: 51 }),
  ];
  const steps = recordProgression(entries);
  assert.deepEqual(steps.map(step => step.entry.id), ['a', 'b']);
  assert.equal(steps[0].insight, null);
  assert.equal(steps[1].gain, 6);
  const patterns = recordPatterns([steps[1].insight, explainRecord(entries[0], entries)]);
  assert.match(patterns.find(item => item.key === 'dps').text, /sube en 1, baja en 0 y apenas cambia en 0 de 1 comparación/);
  assert.equal(clock(3725), '1:02:05');
});

test('technical patterns use all measured pairs, metric-specific coverage and comparable pools', () => {
  const first = [
    effort('a', '2026-01-01', 110, 100, { dps: 1, spm: 40, spl: 20 }),
    effort('b', '2026-02-01', 100, 95, { dps: 1.2, spm: 44, spl: 18 }),
  ];
  const second = [
    effort('c', '2026-01-01', 210, 200, { dps: 1, spm: 40, spl: 20, poolLength: 50 }),
    effort('d', '2026-02-01', 200, 190, { dps: 0.9, spm: 36, spl: 10, poolLength: 25 }),
  ];
  const missing = [
    effort('e', '2026-01-01', 310, 300),
    effort('f', '2026-02-01', 300, 290),
  ];
  const insights = [first, second, missing].map((entries, i) => ({
    ...explainRecord(entries[1], entries), distanceLabel: `${(i + 1) * 100} m`,
  }));
  const patterns = recordPatterns(insights);
  assert.match(patterns.find(item => item.key === 'dps').text, /sube en 1, baja en 1 y apenas cambia en 0 de 2 comparaciones/);
  assert.match(patterns.find(item => item.key === 'dps').text, /Mayor cambio: 100 m/);
  assert.match(patterns.find(item => item.key === 'spm').text, /de 2 comparaciones/);
  assert.match(patterns.find(item => item.key === 'tempo').text, /sube en 1, baja en 1/);
  assert.match(patterns.find(item => item.key === 'spl').text, /de 2 comparaciones en piscinas de igual longitud/);
  assert.ok(!insights[1].drivers.some(driver => driver.key === 'spl'));
  assert.ok(!patterns.some(item => /ritmo en movimiento/.test(item.text)));
});

test('pacing uses equal distances, including an interpolated middle length and stroke metrics', () => {
  const rows = [20, 20, 20, 30, 30].map((duration, index) => ({
    activityId: 'odd', sequence: index + 1, active: true, distance: 20, duration, strokes: 10 + index * 2,
  }));
  const entry = effort('odd', '2026-01-01', 120, 120, { end: 5 });
  entry.metrics.lengths = 5;
  const result = pacing(entry, rows);
  assert.equal(result.interpolated, true);
  assert.equal(result.first, 100);
  assert.equal(result.second, 140);
  assert.equal(result.firstStats.dps, 50 / 29);
  assert.equal(result.secondStats.dps, 50 / 41);
  assert.equal(result.firstStats.tempo, 60 / result.firstStats.spm);
  assert.equal(pacing(entry, rows.slice(0, 4)), null);
  const withoutStrokes = rows.map(row => ({ ...row, strokes: null }));
  assert.equal(pacing(entry, withoutStrokes).firstStats.dps, null);
  const patterns = recordPatterns([{ pacing: result, wasRecord: true }]);
  assert.match(patterns[0].text, /más lenta en 1/);
});

test('open-water record compares pace rather than total time', () => {
  const water = (id, date, pace, dps) => ({ id, date, name: id, value: pace * 30, pace, sessionDistance: 3000,
    metrics: { distance: 3000, activeTime: pace * 30, elapsedTime: pace * 31, dps, spm: 28, activePace: pace, heartRate: 140 } });
  const entries = [water('x', '2026-08-01T08:00:00', 140, 1.1), water('y', '2026-09-01T08:00:00', 132, 1.2)];
  const insight = explainRecord(entries[1], entries, { openWater: true });
  assert.match(insight.headline, /El ritmo bajó 8 s\/100 m/);
  assert.ok(insight.drivers.some(driver => driver.key === 'dps' && driver.better));
  const shorter = { ...water('z', '2026-10-01T08:00:00', 136, 1.2), value: entries[1].value - 1 };
  assert.match(explainRecord(shorter, [...entries, shorter], { openWater: true }).headline, /El ritmo subió 4 s\/100 m/);
});

test('record quality uses independent sessions and conservative pace comparisons', () => {
  const entry = (id, pace) => ({ id, value: pace, pace });
  const fast = entry('fast', 70), normal = entry('normal', 100), peer = entry('peer', 110);
  const records = { '100m freestyle': [fast, normal, peer] };
  assert.equal(assessRecord(fast, '100m freestyle', records).kind, 'doubtful');
  assert.equal(assessRecord(normal, '100m freestyle', records), null);
  assert.equal(assessRecord(fast, '100m freestyle', { '100m freestyle': [fast, normal] }), null);
  const slow = entry('slow', 125), longer = entry('long', 100);
  const distances = { '100m freestyle': [slow], '200m freestyle': [longer] };
  assert.equal(assessRecord(slow, '100m freestyle', distances).kind, 'improvable');
  assert.match(assessRecord(slow, '100m freestyle', distances).reason, /200 m/);
  assert.equal(assessRecord(slow, '100m freestyle', { '100m freestyle': [slow],
    '200m freestyle': [entry('slow', 90)] }), null);
  assert.equal(assessRecord(slow, '100m freestyle', { '100m freestyle': [slow],
    '200m backstroke': [longer] }), null);
  const veryFast = entry('fast', 60);
  assert.equal(assessRecord(veryFast, '100m freestyle',
    { '100m freestyle': [veryFast], '200m freestyle': [longer] }).kind, 'doubtful');
  const water = entry('water', 130);
  assert.equal(assessRecord(water, '750m open water',
    { '750m open water': [water], '1000m open water': [longer] }).kind, 'improvable');
});

test('record quality respects the stated comparison thresholds', () => {
  const entry = (id, pace) => ({ id, value: pace, pace });
  const peers = [entry('a', 100), entry('b', 100)];
  const sameDistance = pace => {
    const item = entry('candidate', pace);
    return assessRecord(item, '100m freestyle', { '100m freestyle': [item, ...peers] });
  };
  assert.equal(sameDistance(75).kind, 'doubtful');
  assert.equal(sameDistance(75.01), null);
  const crossDistance = pace => {
    const item = entry('candidate', pace);
    return assessRecord(item, '100m freestyle', { '100m freestyle': [item], '200m freestyle': peers });
  };
  assert.equal(crossDistance(65), null);
  assert.equal(crossDistance(64.9).kind, 'doubtful');
  assert.equal(crossDistance(115), null);
  assert.equal(crossDistance(115.1).kind, 'improvable');
});
