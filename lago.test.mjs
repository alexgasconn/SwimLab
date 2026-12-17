import test from 'node:test';
import assert from 'node:assert/strict';
import { racePlan, raceEvidence, hms, dayClock } from './lago.mjs';

const asOf = new Date('2026-12-17T12:00:00');
const swim = (id, date, type, distance, movingTime) => ({ id, date, type, distance, movingTime });

test('race plan projects 14 km from recent open-water sessions with stops and cutoff margin', () => {
  const activities = [
    swim('a', '2026-12-10T09:00:00', 'open_water', 4000, 4000 * 1.3),
    swim('b', '2026-11-20T09:00:00', 'open_water', 3000, 3000 * 1.3),
    swim('old', '2026-05-01T09:00:00', 'open_water', 9000, 9000 * 1.2),
  ];
  const plan = racePlan(activities, asOf, { wetsuit: false, conditions: 'calm', feedEveryMin: 60, feedSeconds: 60 });
  assert.equal(plan.available, true);
  assert.equal(plan.evidence.samples.length, 2);
  assert.equal(plan.evidence.confidence, 'low');
  const central = plan.scenarios.central;
  assert.ok(central.movingSeconds > 14000 * 1.3 && central.movingSeconds < 14000 * 1.6);
  assert.equal(central.stops, plan.feeds.length);
  assert.equal(central.totalSeconds, central.movingSeconds + central.stops * 60);
  assert.ok(plan.scenarios.optimistic.totalSeconds < central.totalSeconds && central.totalSeconds < plan.scenarios.cautious.totalSeconds);
  assert.equal(central.margin, 21600 - central.totalSeconds);
  const last = plan.splits.at(-1);
  assert.equal(plan.splits.length, 14);
  assert.ok(Math.abs(last.movingCumulative - central.movingSeconds) < 1e-6);
  assert.ok(Math.abs(last.elapsed - central.totalSeconds) < 1e-6);
  assert.ok(plan.feeds.every((feed, index) => index === 0 || feed.km > plan.feeds[index - 1].km));
  assert.equal(plan.timeline.at(-1).label, 'Meta');
});

test('race plan uses a manual pace, falls back to pool and stays unavailable without evidence', () => {
  assert.equal(racePlan([], asOf).available, false);
  const manual = racePlan([], asOf, { manualPace: 150, wetsuit: false, conditions: 'calm', feedEveryMin: 1000 });
  assert.equal(manual.scenarios.central.movingSeconds, 150 * 140);
  assert.equal(manual.scenarios.central.stops, 0);
  const pool = raceEvidence([swim('p', '2026-12-01T09:00:00', 'pool', 2000, 2400)], asOf);
  assert.equal(pool.source, 'pool');
  assert.equal(pool.samples[0].seconds, 2400 * 1.04);
});

test('training ladder compares the longest open-water swim and formats clocks', () => {
  const plan = racePlan([swim('long', '2026-12-01T09:00:00', 'open_water', 6200, 8000)], asOf);
  assert.deepEqual(plan.milestones.map(item => item.status), ['done', 'upcoming', 'upcoming', 'upcoming']);
  assert.equal(hms(5400), '1:30:00');
  assert.equal(dayClock(9 * 60 + 5), '09:05');
});
