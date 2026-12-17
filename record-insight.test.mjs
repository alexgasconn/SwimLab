import test from 'node:test';
import assert from 'node:assert/strict';
import { explainRecord, recordProgression, recordPatterns, clock } from './record-insight.mjs';

const effort = (id, date, value, active, { dps, spm, start = 1, end = 4 } = {}) => ({
  id, name: `Sesión ${id}`, date, value, duration: value, pace: value, sessionDistance: 2000,
  metrics: { distance: 100, activeTime: active, elapsedTime: value, dps, spm, startSequence: start, endSequence: end, firstLength: start },
});
const lengths = id => [20, 22, 24, 26].map((duration, index) => ({
  activityId: id, sequence: index + 1, active: true, distance: 25, duration,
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
  assert.match(insight.headline, /más rápido en movimiento, sobre todo con más recorrido por brazada/);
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
  assert.equal(patterns[0].hits, 1);
  assert.match(patterns[0].text, /1 de 1 récords actuales/);
  assert.equal(clock(3725), '1:02:05');
});

test('open-water record compares pace rather than total time', () => {
  const water = (id, date, pace, dps) => ({ id, date, name: id, value: pace * 30, pace, sessionDistance: 3000,
    metrics: { distance: 3000, activeTime: pace * 30, elapsedTime: pace * 31, dps, spm: 28, activePace: pace, heartRate: 140 } });
  const entries = [water('x', '2026-08-01T08:00:00', 140, 1.1), water('y', '2026-09-01T08:00:00', 132, 1.2)];
  const insight = explainRecord(entries[1], entries, { openWater: true });
  assert.match(insight.headline, /Mejoró el ritmo 8 s\/100 m/);
  assert.ok(insight.drivers.some(driver => driver.key === 'dps' && driver.better));
});
