import test from 'node:test';
import assert from 'node:assert/strict';
import { activityAnalysis, lengthTrend, lengthCorrelation, correlationMatrix, metricRating, strokeSummary, openWaterSplits } from './analytics.mjs';

test('open-water splits compare 250 m moving pace and degradation against the first 500 m', () => {
  const activity = { type: 'open_water', distance: 1100 };
  const records = [];
  let timestamp = 1000;
  records.push({ distance: 0, timestamp });
  for (const [index, pace] of [120, 120, 130, 125].entries()) {
    for (let part = 1; part <= 5; part++) {
      timestamp += pace / 2;
      records.push({ distance: index * 250 + part * 50, timestamp });
    }
  }
  records.push({ distance: 1100, timestamp: timestamp + 120 });
  const result = openWaterSplits(activity, records);
  assert.deepEqual(result.splits.map(split => [split.distance, split.pace]), [[250, 120], [500, 120], [750, 130], [1000, 125]]);
  assert.equal(result.baseline, 120);
  assert.ok(Math.abs(result.splits[2].degradation - 8.33333333333333) < 1e-10);
  assert.equal(result.blocks[1].pace, 127.5);
  assert.equal(result.blocks[1].degradation, 6.25);
  assert.equal(result.consistency, 5);
  assert.equal(result.firstSlowdown, 750);
  assert.deepEqual(result.accelerations, [1000]);
  assert.deepEqual(result.recoveries, [1000]);
});

test('open-water boundary interpolation stays inside recorded coverage and excludes stops', () => {
  const records = [
    { distance: 0, timestamp: 0 }, { distance: 100, timestamp: 100 },
    { distance: 200, timestamp: 200 }, { distance: 300, timestamp: 300 },
    { distance: 400, timestamp: 400 }, { distance: 400, timestamp: 460 },
    { distance: 500, timestamp: 560 }, { distance: 620, timestamp: 680 },
  ];
  const result = openWaterSplits({ type: 'open_water', distance: 620 }, records);
  assert.deepEqual(result.splits.map(split => split.duration), [250, 250]);
  assert.equal(result.baseline, 100);
  assert.equal(result.splits.at(-1).distance, 500);
  const partial = openWaterSplits({ type: 'open_water', distance: 620 }, records.slice(1));
  assert.deepEqual(partial.splits.map(split => split.distance), [500]);
  assert.equal(partial.baseline, null);
  assert.equal(partial.splits[0].degradation, null);
});

test('open-water split coverage rejects invalid samples without imposing arbitrary distance or time cutoffs', () => {
  const activity = { type: 'open_water', distance: 1000 };
  const valid = Array.from({ length: 21 }, (_, i) => ({ distance: i * 50, timestamp: i * 60 }));
  for (const bad of [
    { distance: null, timestamp: 180 }, { distance: 150, timestamp: null },
    { distance: 150, timestamp: 1000 }, { distance: 150, timestamp: 60 },
    { distance: 0, timestamp: 180 },
  ]) {
    const records = valid.map(record => ({ ...record })); records[3] = bad;
    const result = openWaterSplits(activity, records);
    assert.ok(!result.splits.some(split => split.distance === 250));
    assert.equal(result.baseline, null);
    if (bad.timestamp === 1000) assert.deepEqual(result.splits, []);
    else assert.ok(result.splits.some(split => split.distance === 1000));
  }
  assert.deepEqual(openWaterSplits(activity, [{ distance: 0, timestamp: 0 }, { distance: 500, timestamp: 600 }])
    .splits.map(split => [split.distance, split.pace]), [[250, 120], [500, 120]]);
  assert.deepEqual(openWaterSplits({ type: 'pool' }, valid).splits, []);
  const limited = openWaterSplits({ type: 'open_water', distance: 550 }, valid);
  assert.deepEqual(limited.splits.map(split => split.distance), [250, 500]);
});

test('adjacent splits in disconnected recordings do not create a baseline, block or consecutive change', () => {
  const records = [
    ...Array.from({ length: 6 }, (_, i) => ({ distance: i * 50, timestamp: i * 60 })),
    { distance: null, timestamp: 600 },
    ...Array.from({ length: 6 }, (_, i) => ({ distance: 250 + i * 50, timestamp: 900 + i * 60 })),
  ];
  const result = openWaterSplits({ type: 'open_water', distance: 500 }, records);
  assert.deepEqual(result.splits.map(split => split.distance), [250, 500]);
  assert.notEqual(result.splits[0].runIndex, result.splits[1].runIndex);
  assert.equal(result.baseline, null);
  assert.equal(result.consistency, null);
  assert.deepEqual(result.blocks, []);
  const reversed = Array.from({ length: 11 }, (_, i) => ({ distance: i * 50, timestamp: i * 60 }));
  reversed[5].timestamp = 239;
  assert.deepEqual(openWaterSplits({ type: 'open_water', distance: 500 }, reversed).splits, []);
});

test('long stationary intervals leave a complete continuous moving-time split series', () => {
  const result = openWaterSplits({ type: 'open_water', distance: 1100 }, [
    { distance: 0, timestamp: 0 }, { distance: 250, timestamp: 300 },
    { distance: 250, timestamp: 1500 }, { distance: 500, timestamp: 1800 },
    { distance: 1000, timestamp: 2400 }, { distance: 1100, timestamp: 2520 },
  ]);
  assert.deepEqual(result.splits.map(split => [split.distance, split.duration, split.pace]),
    [[250, 300, 120], [500, 300, 120], [750, 300, 120], [1000, 300, 120]]);
  assert.equal(result.baseline, 120);
  assert.equal(result.consistency, 0);
});

test('conditional metric ratings reverse direction and skip missing or constant values', () => {
  assert.deepEqual([0, 5, 10].map(value => metricRating(value, 0, 10, 'higher')), ['poor', 'medium', 'good']);
  assert.deepEqual([0, 5, 10].map(value => metricRating(value, 0, 10, 'lower')), ['good', 'medium', 'poor']);
  for (const value of [null, undefined, NaN, Infinity]) assert.equal(metricRating(value, 0, 10, 'higher'), null);
  assert.equal(metricRating(5, 5, 5, 'higher'), null);
  assert.equal(metricRating(0.82, 0.8199999999999998, 0.8200000000000001, 'higher'), null);
  assert.equal(metricRating(5, 0, 10, 'none'), null);
  assert.equal(metricRating(5, null, 10, 'higher'), null);
});

test('activity analysis groups active lengths by rests and reports internal gaps', () => {
  const activity = { id: 'a', type: 'pool', distance: 125, poolLength: 25 };
  const lengths = [
    { sequence: 0, start: 0, duration: 25, active: true, distance: 25, strokes: 10, stroke: 'freestyle' },
    { sequence: 1, start: 25, duration: 25, active: true, distance: 25, strokes: null, stroke: 'freestyle' },
    { sequence: 2, start: 50, duration: 20, active: false, distance: 0, stroke: 'unknown' },
    { sequence: 3, start: 70, duration: 30, active: true, distance: 25, strokes: 12, stroke: 'backstroke' },
    { sequence: 4, start: 120, duration: 30, active: true, distance: 25, strokes: 0, stroke: 'backstroke' },
    { sequence: 5, start: 150, duration: 25, active: true, distance: 25, strokes: 10, stroke: 'freestyle' },
  ].map(l => ({ ...l, activityId: 'a' }));
  const details = activityAnalysis(activity, [...lengths, { ...lengths[0], activityId: 'other' }],
    [{ timestamp: 0, heartRate: 120 }, { timestamp: 20, heartRate: 140 }, { timestamp: 25, heartRate: 160 }, { timestamp: 55, heartRate: 100 }]);
  assert.equal(details.origin, 0);
  assert.deepEqual(details.intervals.map(i => [i.kind, i.start, i.duration]), [
    ['swim', 0, 50], ['rest', 50, 20], ['swim', 70, 85],
  ]);
  assert.deepEqual(details.blocks.map(b => [b.stroke, b.mixed, b.distance]), [['freestyle', false, 50], ['backstroke', true, 75]]);
  assert.deepEqual(details.blocks[1].gaps, [{ kind: 'gap', start: 100, duration: 20 }]);
  assert.equal(details.active[0].pace, 100);
  assert.equal(details.active[0].swolf, 35);
  assert.equal(details.active[0].dps, 2.5);
  assert.equal(details.active[0].spm, 24);
  assert.equal(details.active[0].tempo, 2.5);
  assert.equal(details.active[0].lpm, 2.4);
  assert.equal(details.active[0].heartRate, 130);
  assert.equal(details.active[0].hrSamples, 2);
  assert.equal(details.active[1].heartRate, 160);
  assert.equal(details.active[1].swolf, null);
  assert.equal(details.active[1].tempo, null);
  assert.equal(details.active[1].dps, null);
  assert.equal(details.active[3].spl, 0);
  assert.equal(details.active[3].dps, null);
  assert.equal(details.active[3].tempo, null);
  assert.equal(details.active[3].swolf, 30);
  assert.equal(details.active[4].heartRate, null);
  assert.equal(details.rows[2].index, null);
  assert.equal(details.hr.max, 160);
  const [partial, complete] = details.blocks;
  assert.equal(partial.metrics.strokes, null);
  assert.equal(partial.metrics.tempo, null);
  assert.equal(partial.metrics.swolf, null);
  assert.equal(partial.metrics.timerTime, null);
  assert.equal(partial.metrics.tpl, 25);
  assert.equal(partial.metrics.hrSamples, 3);
  assert.equal(partial.metrics.heartRate, 140);
  assert.equal(complete.metrics.heartRate, null);
});

test('only recorded rests split sets despite stroke changes, overlap, gaps or missing length metrics', () => {
  const activity = { id: 'a', type: 'pool', distance: 125 };
  const lengths = [
    { sequence: 0, active: true, start: 0, duration: 25, distance: 25, strokes: 10, stroke: 'breaststroke' },
    { sequence: 1, active: true, start: 24, duration: 25, distance: 25, strokes: 10, stroke: 'freestyle' },
    { sequence: 3, active: true, start: 70, duration: null, distance: 25, strokes: 10, stroke: 'freestyle' },
    { sequence: 4, active: false, start: 100, duration: 10 },
    { sequence: 5, active: true, start: 110, duration: 25, distance: 25, strokes: 10, stroke: 'freestyle' },
  ].map(row => ({ ...row, activityId: 'a' }));
  const details = activityAnalysis(activity, lengths);
  assert.deepEqual(details.intervals.map(row => row.kind), ['swim', 'rest', 'swim']);
  const [first, second] = details.blocks;
  assert.equal(first.rows.length, 3);
  assert.equal(first.mixed, true);
  assert.equal(first.distance, 75);
  assert.equal(first.duration, null);
  assert.equal(first.pace, null);
  assert.equal(first.metrics.swolf, null);
  assert.equal(first.metrics.spm, null);
  assert.equal(first.metrics.tpl, null);
  assert.equal(first.metrics.lpm, null);
  assert.equal(first.gaps.length, 1);
  assert.equal(second.distance, 25);
  assert.ok(details.warnings.some(warning => warning.includes('overlap')));

  lengths[1].distance = null;
  const missingDistance = activityAnalysis(activity, lengths).blocks[0];
  assert.equal(missingDistance.distance, null);
  assert.equal(missingDistance.metrics.dps, null);
});

test('an uninterrupted 800m remains one set despite FIT timestamp rounding overlaps', () => {
  const activity = { id: 'a', type: 'pool', distance: 800 };
  const lengths = Array.from({ length: 40 }, (_, i) => ({
    activityId: 'a', sequence: i, active: true, distance: 20,
    start: Math.round(i * 21.75), duration: 21.75, stroke: 'freestyle', strokes: 10,
  }));
  const details = activityAnalysis(activity, lengths);
  assert.deepEqual(details.blocks.map(block => block.distance), [800]);
  assert.equal(details.blocks[0].rows.length, 40);
});

test('swim interval metrics use totals across recorded lengths, without rest', () => {
  const activity = { id: 'a', type: 'pool', distance: 50, poolLength: 25 };
  const lengths = [
    { sequence: 0, start: 0, duration: 20, timerTime: 19, distance: 25, strokes: 10 },
    { sequence: 1, start: 25, duration: 30, timerTime: 29, distance: 25, strokes: 15 },
  ].map(l => ({ ...l, activityId: 'a', active: true, stroke: 'freestyle' }));
  const [interval] = activityAnalysis(activity, lengths).intervals;
  assert.equal(interval.elapsed, 55);
  assert.deepEqual(interval.metrics, {
    strokes: 25, timerTime: 48, dps: 2, spl: 12.5, spm: 30, tempo: 2, swolf: 37.5,
    tpl: 25, lpm: 2.4, efficiency: 2, heartRate: null, hrSamples: 0,
  });
  lengths[1].strokes = 5;
  const varied = activityAnalysis(activity, lengths).blocks[0];
  assert.equal(varied.metrics.tempo, 50 / 15);
  assert.notEqual(varied.metrics.tempo, (varied.rows[0].tempo + varied.rows[1].tempo) / 2);
});

test('activity detail flags invalid timing and distance without synthesizing lengths or HR', () => {
  const activity = { id: 'a', type: 'pool', distance: 100, heartRate: 150 };
  const result = activityAnalysis(activity, [
    { activityId: 'a', sequence: 0, active: true, start: null, duration: 20, distance: 25, strokes: 10 },
    { activityId: 'a', sequence: 1, active: true, start: 40, duration: null, distance: 25 },
  ]);
  assert.equal(result.active.length, 1);
  assert.equal(result.timed.length, 0);
  assert.equal(result.origin, null);
  assert.equal(result.hr.count, 0);
  assert.equal(result.active[0].heartRate, null);
  assert.equal(result.warnings.length, 3);
  assert.equal(activityAnalysis({ id: 'ow', type: 'open_water' }).blocks.length, 0);
});

test('length trends require eight measured values and correlations require five varying paired observations', () => {
  const rows = Array.from({ length: 8 }, (_, i) => ({ pace: 100 + i * 10, dps: 2 + i * 0.2 }));
  const trend = lengthTrend(rows, 'pace');
  assert.equal(trend.first, 105);
  assert.equal(trend.last, 165);
  assert.ok(Math.abs(trend.change - (165 / 105 - 1) * 100) < 1e-9);
  assert.equal(lengthTrend(rows.slice(0, 7), 'pace').change, null);
  const correlation = lengthCorrelation([...rows, { pace: null, dps: 1 }], 'dps', 'pace');
  assert.equal(correlation.n, 8);
  assert.ok(Math.abs(correlation.r - 1) < 1e-9);
  assert.ok(Math.abs(correlation.slope - 50) < 1e-9);
  assert.equal(lengthCorrelation(rows.slice(0, 4), 'dps', 'pace').r, null);
  assert.equal(lengthCorrelation(rows.map(r => ({ ...r, dps: 2 })), 'dps', 'pace').r, null);
});

test('correlation matrices are symmetric and preserve missing sample coverage', () => {
  const rows = Array.from({ length: 6 }, (_, index) => ({
    pace: 120 + index, dps: 2 - index * 0.1, swolf: 40 + index * 2,
  }));
  const matrix = correlationMatrix([...rows, { pace: 100, dps: null, swolf: 35 }], [
    { key: 'pace', label: 'Ritmo' }, { key: 'dps', label: 'DPS' }, { key: 'swolf', label: 'SWOLF' },
  ]);
  assert.equal(matrix[0].correlations.get('dps').r, matrix[1].correlations.get('pace').r);
  assert.equal(matrix[0].correlations.get('dps').n, 6);
  assert.ok(matrix[0].correlations.get('dps').r < -0.99);
  assert.equal(matrix[2].correlations.get('pace').n, 7);
  assert.equal(matrix[2].correlations.get('swolf').r, 1);
});
import { deriveMetrics, localDate, annotateOutliers, histogram, weeklyTrend, trainingHeatmap, trainingPatterns, personalBests, personalBestHistory, recordEffortKey, sessionRankings, swolfTrend, trainingSummary, strokeMix, sortSessions, filterLogbook, oceanmanPlan, oceanmanPlanRows, oceanmanRollingVolumes, oceanmanReadiness, oceanmanReadinessHistory, oceanmanDashboard, oceanmanRace, oceanmanAdvice, dateKey } from './analytics.mjs';

test('record exclusions replace and restore individual pool efforts and open-water entries', () => {
  const pool = { id: 'pool', type: 'pool', date: '2026-01-01', distance: 100, poolLength: 25 };
  const lengths = [20, 20, 30, 30].map((duration, sequence) => ({
    activityId: pool.id, sequence, active: true, distance: 25, duration, start: sequence * 30, stroke: 'freestyle',
  }));
  const water = { id: 'water', type: 'open_water', date: '2026-01-02', distance: 1000, movingTime: 1000 };
  const categories = personalBests([pool, water], lengths, Infinity);
  assert.equal(categories['50m freestyle'][0].metrics.startSequence, 0);
  const excluded = new Set([recordEffortKey('50m freestyle', pool.id, 0, 1),
    recordEffortKey('1000m open water', water.id)]);
  const filtered = personalBests([pool, water], lengths, Infinity, excluded);
  assert.equal(filtered['50m freestyle'][0].metrics.startSequence, 1);
  assert.equal(filtered['100m freestyle'][0].id, pool.id);
  assert.equal(filtered['1000m open water'].length, 0);
  assert.equal(filtered.attempts['50m freestyle'], categories.attempts['50m freestyle']);
  excluded.delete(recordEffortKey('50m freestyle', pool.id, 0, 1));
  excluded.delete(recordEffortKey('1000m open water', water.id));
  assert.deepEqual(personalBests([pool, water], lengths, Infinity, excluded), categories);
});

const activity = overrides => deriveMetrics({
  id: '1', name: 'Swim', date: '2026-10-12T08:30:00', type: 'pool', distance: 1000,
  movingTime: 1200, elapsedTime: 1500, poolLength: 25, lengths: 40, strokes: 400, ...overrides,
});

test('excludes suspicious measurements reversibly without removing legitimate long swims', () => {
  const normal = Array.from({ length: 12 }, (_, i) => activity({ id: String(i), movingTime: 1150 + i * 10 }));
  const rows = annotateOutliers([...normal,
    activity({ id: 'fast', movingTime: 100 }),
    activity({ id: 'slow', movingTime: 4000, elapsedTime: 4500 }),
    activity({ id: 'long', distance: 8000, lengths: 320, movingTime: 9600, elapsedTime: 11000 }),
    activity({ id: 'override', movingTime: 100, review: 'include' }),
    activity({ id: 'manual', review: 'exclude' }),
    activity({ id: 'impossible', movingTime: 1800, elapsedTime: 1500 }),
  ]);
  assert.equal(rows.find(a => a.id === 'fast').excluded, true);
  assert.match(rows.find(a => a.id === 'slow').reasons.join(), /MAD/);
  assert.equal(rows.find(a => a.id === 'long').excluded, false);
  assert.equal(rows.find(a => a.id === 'override').excluded, false);
  assert.equal(rows.find(a => a.id === 'override').reasons.length > 0, true);
  assert.equal(rows.find(a => a.id === 'manual').excluded, true);
  assert.match(rows.find(a => a.id === 'impossible').reasons.join(), /exceeds elapsed/);
  assert.equal(rows.length, 18);
});

test('histograms include maxima, ignore nulls, and handle identical values', () => {
  assert.equal(histogram([null, NaN, 100, 100, 100]).reduce((s, b) => s + b.count, 0), 3);
  const bins = histogram([0, 10, 20, 30, 40], 4);
  assert.equal(bins.at(-1).count, 2);
  assert.deepEqual(histogram([]), []);
});

test('weekly mean includes zero weeks and heatmap uses local weekday and hour', () => {
  const rows = [activity({ distance: 2000 }), activity({ date: '2026-11-02T18:00:00', distance: 6000 })];
  const trend = weeklyTrend(rows, new Date('2026-11-08T12:00:00'));
  assert.deepEqual(trend.map(w => w.value), [2, 0, 0, 6]);
  assert.equal(trend[0].rolling, null);
  assert.equal(trend[3].rolling, 2);
  const cells = trainingHeatmap(rows);
  assert.equal(cells[0][8], 1);
  assert.equal(cells[0][18], 1);
  assert.equal(cells.flat().reduce((s, count) => s + count, 0), 2);
});

test('weekly sessions count zero weeks and heart rate averages only measured sessions', () => {
  const rows = [
    activity({ date: '2026-10-12T08:00:00', heartRate: 120 }),
    activity({ date: '2026-10-13T08:00:00', distance: null, heartRate: null }),
    activity({ date: '2026-10-26T08:00:00', type: 'open_water', heartRate: 150 }),
  ];
  const now = new Date('2026-11-01T12:00:00');
  assert.deepEqual(weeklyTrend(rows, now, 'sessions').map(row => row.value), [2, 0, 1]);
  assert.deepEqual(weeklyTrend(rows, now, 'heartRate').map(row => row.value), [120, null, 150]);
});

test('weekly stacked totals retain both environments, unknown types and zero weeks', () => {
  const rows = [
    activity({ date: '2026-10-12T08:00:00', type: 'pool', distance: 2000 }),
    activity({ date: '2026-10-13T08:00:00', type: 'open_water', distance: 3000 }),
    activity({ date: '2026-10-26T08:00:00', type: 'pool', distance: null }),
    activity({ date: '2026-11-02T08:00:00', type: 'other', distance: 1000 }),
  ];
  const now = new Date('2026-11-08T12:00:00');
  const distance = weeklyTrend(rows, now, 'distance', { splitByEnvironment: true });
  assert.deepEqual(distance.map(row => row.value), [5, 0, 0, 1]);
  assert.deepEqual(distance.map(row => row.segments), [
    { pool: 2, open_water: 3, other: 0 }, { pool: 0, open_water: 0, other: 0 },
    { pool: 0, open_water: 0, other: 0 }, { pool: 0, open_water: 0, other: 1 },
  ]);
  assert.equal(distance[3].rolling, 1.5);
  assert.equal(distance[3].partial, true);
  const sessions = weeklyTrend(rows, now, 'sessions', { splitByEnvironment: true });
  assert.deepEqual(sessions.map(row => row.value), [2, 0, 1, 1]);
  assert.deepEqual(sessions[2].segments, { pool: 1, open_water: 0, other: 0 });
});

test('training patterns aggregate local weekdays, hours, months, environments and pool lengths', () => {
  const patterns = trainingPatterns([
    activity({ id: 'mon', date: '2026-11-02T07:15:00', distance: 2000, movingTime: 3600,
      type: 'pool', poolLength: 25 }),
    activity({ id: 'sun', date: '2026-11-01T18:00:00', distance: 3000, movingTime: 7200,
      type: 'open_water', poolLength: null }),
  ]);
  assert.deepEqual(patterns.weekdays.map(row => row.sessions), [1, 0, 0, 0, 0, 0, 1]);
  assert.equal(patterns.hours[7].sessions, 1);
  assert.equal(patterns.hours[18].distanceKm, 3);
  assert.equal(patterns.months[0].distanceKm, 5);
  assert.deepEqual(patterns.environments.map(row => row.distanceKm), [2, 3]);
  assert.equal(patterns.poolLengths[0].label, '25 m');
  assert.equal(patterns.poolLengths[0].distanceKm, 2);
});

test('weekly technique ignores missing measurements and open water; swim index uses speed times DPS', () => {
  const rows = [
    activity({ date: '2026-10-12', distance: 1000, movingTime: 1000, strokes: 500, swolf: 40 }),
    activity({ date: '2026-10-13', distance: 1000, movingTime: 2000, strokes: 500, swolf: null }),
    activity({ date: '2026-10-19', type: 'open_water', distance: 1000, movingTime: 1000, strokes: 100, swolf: 80 }),
    activity({ date: '2026-11-02', distance: 1000, movingTime: 1000, strokes: 250, swolf: 44 }),
  ];
  const now = new Date('2026-11-08T12:00:00');
  const index = weeklyTrend(rows, now, 'efficiency');
  assert.deepEqual(index.map(w => w.value), [1.5, null, null, 4]);
  assert.equal(index[3].rolling, 2.75);
  assert.equal(index[3].partial, true);
  assert.deepEqual(weeklyTrend(rows, now, 'swolf').map(w => w.value), [40, null, null, 44]);
  assert.deepEqual(weeklyTrend(rows, now, 'pace').map(w => w.value), [150, 100, null, 100]);
  assert.deepEqual(weeklyTrend(rows, now, 'tempo').map(w => w.value), [3, 10, null, 4]);
});

test('tempo uses positive calculated stroke frequency and averages session tempos', () => {
  const first = activity({ strokes: 46, movingTime: 60, reportedSpm: 90 });
  const second = activity({ strokes: 30, movingTime: 60 });
  assert.ok(Math.abs(first.tempo - 60 / 46) < 1e-12);
  assert.equal(second.tempo, 2);
  assert.equal(activity({ strokes: 0 }).tempo, null);
  assert.equal(activity({ strokes: null, reportedSpm: 46 }).tempo, null);
  assert.equal(activity({ strokes: 46, movingTime: 0 }).tempo, null);
  assert.equal(activity({ strokes: -1 }).tempo, null);
  assert.equal(trainingSummary([first, second]).pool.averageTempo, (60 / 46 + 2) / 2);
  assert.equal(trainingSummary([activity({ strokes: null })]).pool.averageTempo, null);
});

test('stroke metrics use matching FIT lengths and separate styles, pools and missing measurements', () => {
  const activities = [activity({ id: 'a', heartRate: 150 }), activity({ id: 'b', poolLength: 50 }),
    activity({ id: 'ow', type: 'open_water' })];
  const lengths = [
    { activityId: 'a', stroke: 'freestyle', distance: 25, duration: 20, strokes: 10, start: 0 },
    { activityId: 'a', stroke: 'freestyle', distance: 25, duration: 30, strokes: 5, start: 1000 },
    { activityId: 'a', stroke: 'breaststroke', distance: 25, duration: 40, strokes: 20 },
    { activityId: 'a', stroke: 'backstroke', distance: 25, duration: 20, strokes: 0 },
    { activityId: 'a', stroke: 'butterfly', distance: 25, duration: null, strokes: 9 },
    { activityId: 'a', stroke: 'unknown', distance: 25, duration: 10, strokes: 10 },
    { activityId: 'b', stroke: 'freestyle', distance: 50, duration: 40, strokes: 20 },
    { activityId: 'ow', stroke: 'freestyle', distance: 100, duration: 40, strokes: 20 },
    { activityId: 'filtered-out', stroke: 'freestyle', distance: 25, duration: 40, strokes: 20 },
  ].map(row => ({ ...row, active: true }));
  const groups = strokeSummary(activities, [...lengths,
    { activityId: 'a', active: false, stroke: 'freestyle', distance: 25, duration: 500, strokes: 0 }]);
  assert.deepEqual(groups.map(group => group.poolLength), [25, 50]);
  const [free, breast, back, fly] = groups[0].strokes;
  assert.equal(free.sessions, 1);
  assert.equal(free.lengths, 2);
  assert.equal(free.measuredLengths, 2);
  assert.equal(free.countedLengths, 2);
  assert.equal(free.distance, 50);
  assert.equal(free.duration, 50);
  assert.equal(free.pace, 100);
  assert.equal(free.metrics.tempo, 50 / 15);
  assert.equal(free.metrics.dps, 50 / 15);
  assert.equal(free.metrics.spl, 7.5);
  assert.equal(free.metrics.swolf, 32.5);
  assert.equal(free.metrics.heartRate, null);
  assert.equal(breast.metrics.tempo, 2);
  assert.equal(back.metrics.strokes, 0);
  assert.equal(back.metrics.tempo, null);
  assert.equal(fly.lengths, 1);
  assert.equal(fly.measuredLengths, 0);
  assert.equal(fly.metrics.tempo, null);
  assert.equal(groups[1].strokes[0].metrics.tempo, 2);
  lengths[1].strokes = null;
  const partial = strokeSummary(activities, lengths)[0].strokes[0];
  assert.equal(partial.countedLengths, 1);
  assert.equal(partial.metrics.tempo, null);
  assert.equal(partial.metrics.dps, null);
  assert.equal(partial.metrics.tpl, 25);
  assert.equal(partial.pace, 100);
  assert.deepEqual(strokeSummary([], lengths), []);
});

test('advanced record metrics belong to the fastest exact effort, not the whole session', () => {
  const swim = activity({ heartRate: 160, temperature: 22 });
  const lengths = Array.from({ length: 8 }, (_, index) => ({
    activityId: swim.id, sequence: index, active: true, distance: 25, stroke: 'freestyle',
    start: index < 4 ? index * 45 : 200 + (index - 4) * 25,
    duration: index < 4 ? 40 : 20, timerTime: index < 4 ? 39 : 19, strokes: index < 4 ? 20 : 10,
  }));
  const record = personalBests([swim], lengths)['100m freestyle'][0];
  assert.equal(record.value, 95);
  assert.equal(record.distance, 100);
  assert.equal(record.metrics.firstLength, 5);
  assert.equal(record.metrics.lastLength, 8);
  assert.equal(record.metrics.activeTime, 80);
  assert.equal(record.metrics.elapsedTime, 95);
  assert.equal(record.metrics.timerTime, 76);
  assert.equal(record.metrics.strokes, 40);
  assert.equal(record.metrics.tempo, 2);
  assert.equal(record.metrics.spm, 30);
  assert.equal(record.metrics.swolf, 30);
  assert.equal(record.metrics.dps, 2.5);
  assert.equal(record.metrics.movingRatio, 80 / 95);
  assert.equal(record.metrics.activePace, 80);
  assert.equal(record.metrics.heartRate, null);
  assert.equal(record.metrics.temperature, undefined);
  lengths[7].strokes = null;
  const incomplete = personalBests([swim], lengths)['100m freestyle'][0];
  assert.equal(incomplete.value, 95);
  assert.equal(incomplete.metrics.tempo, null);
  assert.equal(incomplete.metrics.strokes, null);
});

test('records require exact FIT windows, include rests, and do not estimate from session averages', () => {
  const a = activity();
  const lengths = Array.from({ length: 8 }, (_, i) => ({
    activityId: '1', sequence: i, active: true, distance: 25, start: i * 35, duration: 30, stroke: 'freestyle',
  }));
  const result = personalBests([a], lengths);
  assert.equal(result['100m freestyle'][0].value, 135);
  assert.equal(result['200m freestyle'][0].duration, 275);
  assert.equal(result['200m freestyle'][0].value, 275);
  assert.equal(result['200m freestyle'][0].pace, 137.5);
  assert.equal(result['50m freestyle'][0].pace, 130);
  assert.equal(result.attempts['100m freestyle'], 2);
  assert.equal(result.attempts['200m freestyle'], 1);
  assert.equal(result.attempts['50m freestyle'], 4);
  assert.equal(result['100m freestyle'].length, 1);
  assert.equal(result['1000m freestyle'].length, 0);
  assert.equal(personalBests([a], [])['100m freestyle'].length, 0);
  lengths[1].stroke = 'drill';
  lengths[5].stroke = 'drill';
  assert.equal(personalBests([a], lengths)['100m freestyle'].length, 0);
});

test('a 400m effort with one misclassified first length qualifies for its dominant stroke', () => {
  const swim = activity({ date: '2026-11-24', poolLength: 25 });
  const lengths = Array.from({ length: 16 }, (_, i) => ({
    activityId: swim.id, sequence: i, active: true, distance: 25,
    start: i * 30, duration: 30, stroke: i === 0 ? 'breaststroke' : 'freestyle',
  }));
  const records = personalBests([swim], lengths);
  assert.equal(records['400m freestyle'][0].value, 480);
  assert.equal(records['400m freestyle'][0].metrics.firstLength, 1);
  assert.equal(records.attempts['400m freestyle'], 1);
  assert.equal(records['400m breaststroke'].length, 0);
});

test('stroke record threshold is inclusive and weighted by effort distance for every stroke', () => {
  for (const stroke of ['freestyle', 'breaststroke', 'backstroke', 'butterfly']) {
    const swim = activity({ id: stroke });
    const lengths = Array.from({ length: 10 }, (_, i) => ({
      activityId: swim.id, sequence: i, active: true, distance: 20,
      start: i * 30, duration: 30, stroke: i === 0 ? 'unknown' : stroke,
    }));
    assert.equal(personalBests([swim], lengths)['200m ' + stroke][0].value, 300);
    lengths[1].stroke = 'drill';
    assert.equal(personalBests([swim], lengths)['200m ' + stroke].length, 0);

    lengths[0].distance = 10;
    lengths[1].distance = 20;
    lengths[2].distance = 30;
    lengths[1].stroke = stroke;
    assert.equal(personalBests([swim], lengths)['200m ' + stroke][0].value, 300);
    lengths[0].distance = 30;
    lengths[2].distance = 10;
    assert.equal(personalBests([swim], lengths)['200m ' + stroke].length, 0);
  }
});

test('IM records enforce ordered equal legs; bad times and wrong strokes never qualify', () => {
  const a = activity();
  const lengths = ['butterfly', 'backstroke', 'breaststroke', 'freestyle'].map((stroke, i) => ({
    activityId: '1', sequence: i, active: true, distance: 25, start: i * 30, duration: 30, stroke,
  }));
  assert.equal(personalBests([a], lengths)['100m IM'][0].value, 120);
  lengths[1].stroke = 'freestyle';
  assert.equal(personalBests([a], lengths)['100m IM'].length, 0);
  lengths[0].duration = 1;
  assert.equal(personalBests([a], lengths)['100m IM'].length, 0);
  lengths[0].duration = 30;
  lengths[1].start = 0;
  assert.equal(personalBests([a], lengths)['100m IM'].length, 0);
});

test('80m IM requires four ordered 20m legs', () => {
  const swim = activity({ poolLength: 20 });
  const lengths = ['butterfly', 'backstroke', 'breaststroke', 'freestyle'].map((stroke, i) => ({
    activityId: swim.id, sequence: i, active: true, distance: 20, start: i * 30, duration: 30, stroke,
  }));
  const records = personalBests([swim], lengths);
  assert.equal(records['80m IM'][0].value, 120);
  assert.equal(records.attempts['80m IM'], 1);
  lengths[1].stroke = 'freestyle';
  assert.equal(personalBests([swim], lengths)['80m IM'].length, 0);
});

test('160m IM requires two ordered 20m lengths per stroke', () => {
  const swim = activity({ poolLength: 20 });
  const lengths = ['butterfly', 'backstroke', 'breaststroke', 'freestyle']
    .flatMap(stroke => [stroke, stroke])
    .map((stroke, i) => ({
      activityId: swim.id, sequence: i, active: true, distance: 20, start: i * 25, duration: 25, stroke,
    }));
  const records = personalBests([swim], lengths);
  assert.equal(records['160m IM'][0].value, 200);
  assert.equal(records.attempts['160m IM'], 1);
  lengths[0].stroke = 'breaststroke';
  assert.equal(personalBests([swim], lengths)['160m IM'].length, 0);
});

test('500m and 1000m records use exact lengths in a 20m pool', () => {
  const longSwim = activity({ id: 'long', poolLength: 20 });
  const lengths = Array.from({ length: 50 }, (_, i) => ({
    activityId: 'long', sequence: i, active: true, distance: 20, start: i * 30, duration: 25, stroke: 'freestyle',
  }));
  const records = personalBests([longSwim], lengths);
  assert.equal(records['500m freestyle'][0].value, 745);
  assert.equal(records['1000m freestyle'][0].value, 1495);
});

test('every stroke has all requested distances and IM has only the requested distances', () => {
  const strokes = ['freestyle', 'breaststroke', 'backstroke', 'butterfly'];
  const distances = [40, 50, 80, 100, 200, 400, 500, 800, 1000, 1500, 2000];
  const activities = strokes.map((_, i) => activity({ id: `stroke-${i}`, poolLength: 25 }));
  const lengths = strokes.flatMap((stroke, strokeIndex) =>
    Array.from({ length: 80 }, (_, i) => ({
      activityId: `stroke-${strokeIndex}`, sequence: i, active: true, distance: 25,
      start: i * 31, duration: 30, stroke,
    })));
  const records = personalBests(activities, lengths, 1);
  for (const stroke of strokes) {
    for (const distance of distances.filter(distance => distance % 25 === 0)) {
      assert.equal(records[`${distance}m ${stroke}`].length, 1);
    }
  }

  const shortPoolActivities = strokes.map((_, i) => activity({ id: `short-${i}`, poolLength: 20 }));
  const shortPoolLengths = strokes.flatMap((stroke, strokeIndex) =>
    Array.from({ length: 8 }, (_, i) => ({
      activityId: `short-${strokeIndex}`, sequence: i, active: true, distance: 20,
      start: i * 30, duration: 25, stroke,
    })));
  const shortPoolRecords = personalBests(shortPoolActivities, shortPoolLengths, 1);
  for (const stroke of strokes) {
    assert.equal(shortPoolRecords.attempts[`40m ${stroke}`], 4);
    assert.equal(shortPoolRecords[`80m ${stroke}`].length, 1);
    assert.equal(shortPoolRecords[`40m ${stroke}`].length, 1);
  }

  const imStrokes = ['butterfly', 'backstroke', 'breaststroke', 'freestyle'];
  const imActivities = [100, 200, 400].map(distance => activity({ id: `im${distance}`, poolLength: 25 }));
  const imLengths = [100, 200, 400].flatMap(distance =>
    imStrokes.flatMap(stroke => Array.from({ length: distance / 100 }, () => stroke))
      .map((stroke, i) => ({
        activityId: `im${distance}`, sequence: i, active: true, distance: 25, start: i * 31, duration: 30, stroke,
      })));
  const imRecords = personalBests(imActivities, imLengths);
  for (const distance of [100, 200, 400]) assert.equal(imRecords[`${distance}m IM`][0].id, `im${distance}`);
  assert.deepEqual(Object.keys(records).filter(key => key !== 'attempts').sort(), [
    ...strokes.flatMap(stroke => distances.map(distance => `${distance}m ${stroke}`)),
    '80m IM', '100m IM', '160m IM', '200m IM', '400m IM',
    ...[750, 1000, 1500, 1852, 3000, 5000].map(distance => `${distance}m open water`),
  ].sort());
});

test('open-water records rank whole activities by moving time within inclusive 7% distance bands', () => {
  const rows = [
    activity({ id: 'lower', type: 'open_water', distance: 930, movingTime: 800, elapsedTime: 1200 }),
    activity({ id: 'upper', type: 'open_water', distance: 1070, movingTime: 900, elapsedTime: 901 }),
    activity({ id: 'below', type: 'open_water', distance: 929.99, movingTime: 300 }),
    activity({ id: 'above', type: 'open_water', distance: 1070.01, movingTime: 300 }),
    activity({ id: 'pool', type: 'pool', distance: 1000, movingTime: 300 }),
    activity({ id: 'missing', type: 'open_water', distance: 1000, movingTime: null }),
    activity({ id: 'mile', type: 'open_water', distance: 1852, movingTime: 1900 }),
    activity({ id: 'three', type: 'open_water', distance: 3000, movingTime: 3500 }),
    activity({ id: 'five', type: 'open_water', distance: 5000, movingTime: 6000 }),
  ];
  const records = personalBests(rows, [], 1);
  assert.equal(records.attempts['1000m open water'], 2);
  assert.deepEqual(records['1000m open water'].map(row => [row.id, row.duration, row.distance]), [['lower', 800, 930]]);
  assert.equal(records['1000m open water'][0].pace, 800 * 100 / 930);
  assert.equal(records['1000m open water'][0].metrics.tempo, 2);
  assert.equal(records['1000m open water'][0].metrics.lengths, null);
  assert.equal(records['1000m open water'][0].metrics.swolf, null);
  assert.equal(records['1852m open water'][0].id, 'mile');
  assert.equal(records['3000m open water'][0].id, 'three');
  assert.equal(records['5000m open water'][0].id, 'five');
  assert.deepEqual(personalBests(rows, [], 3)['1000m open water'].map(row => row.id), ['lower', 'upper']);
});

test('personal best history uses every qualifying session, period minima and cumulative time', () => {
  const rows = [
    activity({ id: 'later', date: '2026-03-08T10:00:00', type: 'open_water', distance: 1000, movingTime: 90 }),
    activity({ id: 'slower', date: '2026-01-05T10:00:00', type: 'open_water', distance: 1000, movingTime: 120 }),
    activity({ id: 'first', date: '2026-01-01T10:00:00', type: 'open_water', distance: 1000, movingTime: 100 }),
    activity({ id: 'mid', date: '2026-02-01T10:00:00', type: 'open_water', distance: 1000, movingTime: 110 }),
  ];
  const entries = personalBests(rows, [], Infinity)['1000m open water'];
  assert.deepEqual(personalBestHistory(entries, 'month').map(row => [row.date, row.entry.id, row.best.id]), [
    ['2026-01-01', 'first', 'first'], ['2026-02-01', 'mid', 'first'], ['2026-03-01', 'later', 'later'],
  ]);
  assert.deepEqual(personalBestHistory(entries, 'week').map(row => [row.date, row.entry.id, row.best.id]), [
    ['2025-12-29', 'first', 'first'], ['2026-01-05', 'slower', 'first'],
    ['2026-01-26', 'mid', 'first'], ['2026-03-02', 'later', 'later'],
  ]);
  assert.deepEqual(personalBestHistory([{ date: 'invalid', value: 10 }], 'month'), []);
  assert.throws(() => personalBestHistory(entries, 'year'), /Invalid personal best history period/);
});

test('stroke-specific bests use exact windows and rankings respect selected metric and limit', () => {
  const rows = [activity({ id: '1', date: '2026-10-12T08:30:00', swolf: 40 }),
    activity({ id: '2', date: '2026-10-13T08:30:00', distance: 1500, movingTime: 1650, swolf: 35 }),
    activity({ id: '3', date: '2026-10-14T08:30:00', distance: 2000, movingTime: 2500, swolf: 45 })];
  const lengths = Array.from({ length: 8 }, (_, i) => ({
    activityId: '1', sequence: i, active: true, distance: 25, start: i * 31, duration: 30,
    stroke: i < 4 ? 'backstroke' : 'freestyle',
  }));
  const records = personalBests(rows, lengths, 5);
  assert.equal(records['100m backstroke'][0].value, 123);
  assert.equal(records['100m freestyle'].length, 1);
  assert.equal(records['100m breaststroke'].length, 0);
  assert.deepEqual(sessionRankings(rows, 'distance', 2).map(row => row.id), ['3', '2']);
  assert.equal(sessionRankings(rows, 'distance', 1)[0].pace, 125);
  assert.equal(sessionRankings([activity({ movingTime: null })], 'distance')[0].pace, null);
  assert.deepEqual(sessionRankings(rows, 'pace', 1).map(row => row.id), ['2']);
  assert.deepEqual(sessionRankings(rows, 'swolf', 2).map(row => row.id), ['2', '1']);
  assert.deepEqual(swolfTrend(rows).map(row => row.id), ['1', '2', '3']);
});

test('environment summaries include session shares and per-pool-length averages', () => {
  const rows = [activity({ id: 'pool25', poolLength: 25 }), activity({ id: 'pool50', poolLength: 50, type: 'pool' }),
    activity({ id: 'open', type: 'open_water', poolLength: null, swolf: null, distance: 2000 })];
  const summary = trainingSummary(rows);
  assert.equal(summary.totalSessions, 3);
  assert.equal(summary.pool.sessions, 2);
  assert.equal(summary.openWater.sessions, 1);
  assert.deepEqual(summary.poolLengths.map(row => row.length), [25, 50]);
  assert.equal(summary.poolLengths[0].averageDistance, 1000);
});

test('environment metrics include open water and average only available measurements', () => {
  const rows = [
    activity({ id: 'open1', type: 'open_water', distance: 1000, movingTime: 1200, heartRate: 140, strokes: 600, lengths: null }),
    activity({ id: 'open2', type: 'open_water', distance: 2000, movingTime: 1800, heartRate: null, strokes: null, lengths: null }),
    activity({ id: 'pool', type: 'pool', swolf: 40 }),
  ];
  const summary = trainingSummary(rows);
  assert.equal(summary.openWater.sessions, 2);
  assert.equal(summary.openWater.averageDistance, 1500);
  assert.equal(summary.openWater.averagePace, 100);
  assert.equal(summary.openWater.averageMovingTime, 1500);
  assert.equal(summary.openWater.averageHeartRate, 140);
  assert.equal(summary.openWater.averageSpm, 30);
  assert.equal(summary.openWater.averageSpl, null);
  assert.equal(summary.pool.averageSwolf, 40);
  const openLengths = Array.from({ length: 4 }, (_, i) => ({
    activityId: 'open1', sequence: i, active: true, distance: 25, start: i * 30, duration: 30, stroke: 'freestyle',
  }));
  assert.equal(personalBests(rows, openLengths)['100m freestyle'].length, 0);
});

test('stroke totals use recorded pool length distances and preserve unknown strokes', () => {
  const rows = [activity({ id: '1' }), activity({ id: '2' }), activity({ id: '3', type: 'open_water' })];
  const lengths = [
    { activityId: '1', active: true, distance: 25, stroke: 'freestyle' },
    { activityId: '1', active: true, distance: 25, stroke: 'drill' },
    { activityId: '2', active: true, distance: 50, stroke: 'backstroke' },
    { activityId: '2', active: false, distance: 25, stroke: 'freestyle' },
    { activityId: '3', active: true, distance: 100, stroke: 'freestyle' },
    { activityId: 'missing', active: true, distance: 100, stroke: 'freestyle' },
  ];
  const result = strokeMix(rows, lengths);
  assert.equal(result.total, 100);
  assert.equal(result.sessions, 2);
  assert.equal(result.strokes.find(item => item.stroke === 'freestyle').percentage, 25);
  assert.equal(result.strokes.find(item => item.stroke === 'backstroke').percentage, 50);
  assert.equal(result.strokes.find(item => item.stroke === 'other').percentage, 25);
  assert.equal(strokeMix(rows, []).strokes[0].percentage, null);
});

test('session sorting uses raw numbers and keeps missing values last in both directions', () => {
  const rows = [activity({ id: 'a', distance: 10000 }), activity({ id: 'b', distance: null }),
    activity({ id: 'c', distance: 900 }), activity({ id: 'd', distance: 1000 })];
  assert.deepEqual(sortSessions(rows, a => a.distance).map(a => a.id), ['c', 'd', 'a', 'b']);
  assert.deepEqual(sortSessions(rows, a => a.distance, 'descending').map(a => a.id), ['a', 'd', 'c', 'b']);
  assert.deepEqual(rows.map(a => a.id), ['a', 'b', 'c', 'd']);
});

test('dashboard hides swims below 500m, preserving the boundary and unknown distances', async () => {
  const { hideShortSessions } = await import('./analytics.mjs');
  const rows = [
    activity({ id: 'short', distance: 499.99 }),
    activity({ id: 'boundary', distance: 500 }),
    activity({ id: 'open', type: 'open_water', distance: 400 }),
    activity({ id: 'unknown', distance: null }),
  ];
  assert.deepEqual(hideShortSessions(rows).map(a => a.id), ['boundary', 'unknown']);
  assert.equal(rows.length, 4);
});

test('logbook filters combine inclusive distance bounds with exact pool length or environment', () => {
  const rows = [
    activity({ id: 'a', distance: 1000, poolLength: 25 }),
    activity({ id: 'b', distance: 2000, poolLength: 50 }),
    activity({ id: 'c', distance: 1500, poolLength: null }),
    activity({ id: 'd', distance: 1500, type: 'open_water', poolLength: null }),
    activity({ id: 'e', distance: null, poolLength: 25 }),
  ];
  assert.deepEqual(filterLogbook(rows, { minDistance: 1000, maxDistance: 1500 }).map(a => a.id), ['a', 'c', 'd']);
  assert.deepEqual(filterLogbook(rows, { minDistance: 1000, pool: '25' }).map(a => a.id), ['a']);
  assert.deepEqual(filterLogbook(rows, { pool: 'unknown' }).map(a => a.id), ['c']);
  assert.deepEqual(filterLogbook(rows, { pool: 'open_water' }).map(a => a.id), ['d']);
  assert.equal(filterLogbook(rows, {}).length, 5);
});

test('Oceanman plan has all 35 targets and aggregates sessions by local plan week and weekday', () => {
  const rows = [
    activity({ id: 'monday', date: '2026-10-12T08:00:00', distance: 3000 }),
    activity({ id: 'friday', date: '2026-10-16T08:00:00', distance: 2000, type: 'open_water', poolLength: null }),
    activity({ id: 'future', date: '2026-11-14T08:00:00', distance: 5000 }),
  ];
  const plan = oceanmanPlanRows(rows, new Date('2026-11-13T23:59:59'));
  assert.equal(oceanmanPlan.length, 35);
  assert.deepEqual([oceanmanPlan[0].targetKm, oceanmanPlan.at(-1).targetKm], [6, 3.5]);
  assert.equal(plan[0].actualKm, 5);
  assert.equal(plan[0].diffKm, -1);
  assert.equal(plan[0].dailyKm[0], 3);
  assert.equal(plan[0].dailyKm[4], 2);
  assert.equal(plan[0].openWaterKm, 2);
  assert.equal(plan[0].swims, 2);
  assert.equal(plan[5].actualKm, null);
});

test('rolling Oceanman volumes use inclusive local calendar days and declared targets', () => {
  const rows = [
    activity({ id: 'inside', date: '2026-10-31T12:00:00', distance: 2000 }),
    activity({ id: 'edge', date: '2026-10-15T12:00:00', distance: 3000 }),
    activity({ id: 'outside', date: '2026-10-14T23:59:59', distance: 4000 }),
  ];
  const windows = oceanmanRollingVolumes(rows, new Date('2026-11-13T12:00:00'));
  assert.deepEqual(windows.map(window => window.days), [14, 30, 60, 90]);
  assert.deepEqual(windows.map(window => window.targetKm), [35, 75, 150, 200]);
  assert.equal(windows[0].actualKm, 2);
  assert.equal(windows[1].actualKm, 5);
});

const oceanmanDate = new Date('2026-11-13T23:59:59');
test('Oceanman dashboard summarizes week plan, training load and race pace margin', () => {
  const rows = [
    activity({ id: 'week-1', date: '2026-11-13T08:00:00', distance: 4000 }),
    activity({ id: 'week-2', date: '2026-11-11T08:00:00', distance: 3000 }),
    activity({ id: 'prior-week', date: '2026-11-06T08:00:00', distance: 2000 }),
    activity({ id: 'ow', date: '2026-11-01T08:00:00', type: 'open_water',
      distance: 5000, movingTime: 7000, elapsedTime: 7500 }),
  ];
  const dashboard = oceanmanDashboard(rows, oceanmanDate);
  assert.equal(dashboard.week.actualKm, 7);
  assert.equal(dashboard.week.targetKm, 10);
  assert.equal(dashboard.load.last7Km, 7);
  assert.equal(dashboard.load.previous7Km, 7);
  assert.equal(dashboard.race.cutoffPace, oceanmanRace.cutoffSeconds * 100 / 14000);
  assert.equal(dashboard.openWater.sessions, 1);
  assert.ok(dashboard.openWater.paceMargin > 0);
  assert.equal(dashboard.lastSession.id, 'week-1');
});

function freestyleEvidence(id, { date = '2026-11-01T08:00:00', distance = 2000, pace = 120,
  endPace = pace, endStrokes = 12, poolLength = 25 } = {}) {
  const count = distance / poolLength;
  let start = localDate(date).getTime() / 1000;
  const lengths = Array.from({ length: count }, (_, sequence) => {
    const lastQuarter = sequence >= count * 3 / 4;
    const duration = (lastQuarter ? endPace : pace) * poolLength / 100;
    const length = { activityId: id, sequence, active: true, distance: poolLength, start,
      duration, strokes: lastQuarter ? endStrokes : 12, stroke: 'freestyle' };
    start += duration;
    return length;
  });
  const movingTime = lengths.reduce((sum, length) => sum + length.duration, 0);
  return { activity: activity({ id, date, distance, movingTime, elapsedTime: movingTime,
    poolLength, lengths: count }), lengths };
}

test('long-session check measures recent recorded distance without requiring FIT or projecting race time', () => {
  const rows = [
    activity({ id: 'old', date: '2026-06-01T08:00:00', distance: 10000, movingTime: 10000, elapsedTime: 12000 }),
    activity({ id: 'rested', date: '2026-11-01T08:00:00', distance: 6000, movingTime: 6000, elapsedTime: 10000 }),
    activity({ id: 'pool', date: '2026-11-02T08:00:00', distance: 3000, movingTime: 3000, elapsedTime: 4000 }),
  ];
  const result = oceanmanReadiness(rows, oceanmanDate);
  const check = result.checks.find(c => c.id === 'long-session');
  assert.equal(check.value, 3);
  assert.ok(Math.abs(check.progress - 60 * (1 - 11 / 90)) < 1e-8);
  assert.equal(check.available, true);
  assert.equal(check.complete, false);
  assert.equal(result.checks.find(c => c.id === 'open-water').available, false);
  rows.push(activity({ id: 'ow', date: '2026-11-03T08:00:00', type: 'open_water',
    distance: 5000, movingTime: 7000, elapsedTime: 10000 }));
  const qualified = oceanmanReadiness(rows, oceanmanDate);
  assert.equal(qualified.checks.find(c => c.id === 'long-session').complete, false);
  assert.equal(qualified.checks.find(c => c.id === 'open-water').complete, false);
});

test('Garmin readiness keeps missing FIT evidence pending without redistributing its weight', () => {
  const empty = oceanmanReadiness([], oceanmanDate);
  assert.equal(empty.score, null);
  assert.ok(empty.checks.every(check => check.status === 'pending'));
  const evidence = [0, 1, 2].map(index => freestyleEvidence(`same-${index}`));
  const readiness = oceanmanReadiness(evidence.map(e => e.activity), oceanmanDate, evidence.flatMap(e => e.lengths));
  assert.ok(Math.abs(readiness.checks.find(check => check.id === 'long-session').progress - 40 * (1 - 12 / 90)) < 1e-8);
  assert.equal(readiness.evidenceWeight, 87.5);
  assert.ok(readiness.score <= readiness.evidenceWeight);
});

test('Oceanman advice ranks the largest index gaps and uses recent training context', () => {
  const pool = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(day => activity({
    id: `pool-${day}`, date: dateKey(new Date(2026, 10, 13 - day)) + 'T08:00:00', distance: 1800, type: 'pool',
    movingTime: 2400, elapsedTime: 2700 }));
  const readiness = oceanmanReadiness(pool, oceanmanDate);
  const advice = oceanmanAdvice(readiness);
  assert.equal(advice.length, 3);
  assert.ok(advice.every((item, index) => index === 0 || advice[index - 1].gain >= item.gain));
  assert.ok(advice.some(item => item.id === 'open-water' && /sin salidas en aguas abiertas/.test(item.detail)));
  assert.ok(advice.some(item => item.id === 'volume' && /menos sesiones/.test(item.title)));
  assert.equal(readiness.context.lastLongAgeDays, 0);
  assert.equal(readiness.context.lastOpenWaterAgeDays, null);
  assert.deepEqual(oceanmanAdvice(oceanmanReadiness([], oceanmanDate)).map(item => item.level).includes('urgent'), true);
});

test('Oceanman readiness gives weekly and monthly volume half the total weight', () => {
  const readiness = oceanmanReadiness([
    activity({ date: '2026-11-13T08:00:00', distance: 1000 }),
  ], oceanmanDate, [], 56);
  const weights = Object.fromEntries(readiness.checks.map(check => [check.id, check.weight]));
  assert.equal(weights['weekly-volume'], 25);
  assert.equal(weights['monthly-volume'], 25);
  assert.equal(weights['open-water'], 12.5);
  assert.equal(weights.specificity, 12.5);
  assert.equal(readiness.checks.reduce((sum, check) => sum + check.weight, 0), 100);
  assert.ok(Math.abs(readiness.score - (25 * 1 / 20 + 25 * 1 / 75)) < 1e-8);
});

test('Oceanman specificity rewards open-water share independently from endurance and total volume', () => {
  const baseDate = '2026-10-26T08:00:00';
  const poolOnly = [
    activity({ id: 'pool', date: baseDate, distance: 10000, type: 'pool',
      movingTime: 12000, elapsedTime: 13000 }),
  ];
  const poolResult = oceanmanReadiness(poolOnly, oceanmanDate);
  const poolCheck = poolResult.checks.find(check => check.id === 'specificity');
  assert.equal(poolCheck.available, true);
  assert.equal(poolCheck.progress, 0);
  assert.equal(poolCheck.value, 0);

  const mixed = [
    ...poolOnly,
    activity({ id: 'ow', date: '2026-10-27T08:00:00', distance: 3500, type: 'open_water',
      movingTime: 5000, elapsedTime: 5500 }),
  ];
  const mixedResult = oceanmanReadiness(mixed, oceanmanDate);
  const check = mixedResult.checks.find(item => item.id === 'specificity');
  assert.ok(Math.abs(check.value - 25.9259) < 0.001);
  assert.equal(check.complete, false);
  assert.ok(check.progress > 70);
  assert.equal(mixedResult.specificity.openWaterKm, 3.5);
  assert.equal(mixedResult.checks.reduce((sum, item) => sum + item.weight, 0), 100);
});

test('Oceanman checks expire evidence outside the selected time window', () => {
  const rows = [
    activity({ id: 'old-ow', date: '2026-04-01T08:00:00', distance: 10000, type: 'open_water',
      movingTime: 12000, elapsedTime: 13000 }),
    activity({ id: 'recent-pool', date: '2026-11-01T08:00:00', distance: 2000, type: 'pool',
      movingTime: 2400, elapsedTime: 2600 }),
  ];
  const strict = oceanmanReadiness(rows, oceanmanDate, [], 56);
  const broad = oceanmanReadiness(rows, oceanmanDate, [], 365);
  assert.equal(strict.checks.find(check => check.id === 'open-water').available, false);
  assert.equal(strict.checks.find(check => check.id === 'open-water').value, null);
  assert.equal(broad.checks.find(check => check.id === 'open-water').available, true);
  assert.equal(strict.windowDays, 56);
  assert.equal(strict.weekCount, 8);
});

test('Oceanman accepts 70% moving time inclusively and scales continuity from 50% to 70%', () => {
  for (const [ratio, progress, qualifies] of [[0.5, 0, false], [0.6, 50, false], [0.699, 99.5, false], [0.7, 100, true], [0.76, 100, true]]) {
    const rows = [0, 1, 2].map(index => activity({ id: `ow-${index}`, date: '2026-11-01T08:00:00',
      type: 'open_water', distance: 10000, movingTime: 12000, elapsedTime: 12000 / ratio }));
    const result = oceanmanReadiness(rows, oceanmanDate);
    const continuity = result.checks.find(check => check.id === 'continuity');
    assert.ok(Math.abs(continuity.progress - progress) < 1e-8, `ratio=${ratio}`);
    assert.equal(continuity.complete, qualifies, `ratio=${ratio}`);
    assert.equal(result.checks.find(check => check.id === 'open-water').value, qualifies ? 10 : null);
    assert.equal(result.checks.find(check => check.id === 'long-session').value, qualifies ? 10 : 0);
  }
});

test('session continuity evaluates mixed-style pool summaries including all planned rests', () => {
  const evidence = [0, 1, 2].map(index => freestyleEvidence(`continuity-${index}`, { distance: 1500 }));
  for (const e of evidence) {
    e.activity.elapsedTime = e.activity.movingTime / 0.6;
    for (const l of e.lengths) l.stroke = 'breaststroke';
  }
  const result = oceanmanReadiness(evidence.map(e => e.activity), oceanmanDate, evidence.flatMap(e => e.lengths));
  const check = result.checks.find(c => c.id === 'continuity');
  assert.equal(check.available, true);
  assert.ok(Math.abs(check.progress - 50) < 1e-8);
  assert.equal(check.complete, false);
  assert.equal(oceanmanReadiness(evidence.slice(0, 2).map(e => e.activity), oceanmanDate).checks.find(c => c.id === 'continuity').available, false);
});

test('FIT session technique scores the worse of pace fade and DPS loss and compares within each pool', () => {
  const evidence = [0, 1, 2].map(index => freestyleEvidence(String(index), {
    poolLength: index === 0 ? 50 : 25, endPace: 132, endStrokes: 12,
  }));
  const evaluate = () => oceanmanReadiness(evidence.map(e => e.activity), oceanmanDate, evidence.flatMap(e => e.lengths));
  const readiness = evaluate();
  assert.ok(Math.abs(readiness.technique.paceFade - 10) < 0.00001);
  assert.equal(readiness.technique.dpsLoss, 0);
  const check = readiness.checks.find(c => c.id === 'technique');
  assert.ok(Math.abs(check.progress - 50) < 0.00001);
  assert.equal(check.complete, false);
  assert.equal(readiness.technique.sessions[0].first.spl, 12);
  for (const e of evidence) {
    for (const length of e.lengths) length.strokes = null;
  }
  assert.equal(evaluate().checks.find(c => c.id === 'technique').available, false);
  const stable = [0, 1, 2].map(index => freestyleEvidence(`stable-${index}`));
  const stableCheck = oceanmanReadiness(stable.map(e => e.activity), oceanmanDate, stable.flatMap(e => e.lengths)).checks.find(c => c.id === 'technique');
  assert.equal(stableCheck.progress, 100);
  assert.equal(stableCheck.complete, true);
  const boundary = [0, 1, 2].map(index => freestyleEvidence(`boundary-${index}`, { endPace: 126 }));
  assert.equal(oceanmanReadiness(boundary.map(e => e.activity), oceanmanDate, boundary.flatMap(e => e.lengths)).checks.find(c => c.id === 'technique').complete, true);
  const dpsFade = [0, 1, 2].map(index => freestyleEvidence(`dps-${index}`, { endStrokes: 15 }));
  const dpsCheck = oceanmanReadiness(dpsFade.map(e => e.activity), oceanmanDate, dpsFade.flatMap(e => e.lengths)).checks.find(c => c.id === 'technique');
  assert.equal(dpsCheck.progress, 0);
  assert.equal(dpsCheck.complete, false);
});

test('session technique splits intervals and intervening styles and rejects invalid length data', () => {
  for (const invalid of ['rest', 'stroke', 'pool-length', 'duration', 'overlap']) {
    const evidence = [0, 1, 2].map(index => freestyleEvidence(`${invalid}-${index}`, { distance: 1000 }));
    for (const e of evidence) {
      const middle = e.lengths.length / 2;
      if (invalid === 'rest') for (const length of e.lengths.slice(middle)) length.start += 200;
      if (invalid === 'stroke') e.lengths[middle].stroke = 'breaststroke';
      if (invalid === 'pool-length') for (const length of e.lengths) length.distance = 50;
      if (invalid === 'duration') for (const length of e.lengths) length.duration = null;
      if (invalid === 'overlap') for (const length of e.lengths) length.start = e.lengths[0].start;
    }
    const result = oceanmanReadiness(evidence.map(e => e.activity), oceanmanDate, evidence.flatMap(e => e.lengths));
    assert.equal(result.checks.find(c => c.id === 'technique').available, ['rest', 'stroke'].includes(invalid), invalid);
  }
  const rows = [
    activity({ id: 'old', date: '2026-06-01T08:00:00', type: 'open_water', distance: 10000, movingTime: 12000, elapsedTime: 12500 }),
    activity({ id: 'rests', date: '2026-11-01T08:00:00', type: 'open_water', distance: 10000, movingTime: 12000, elapsedTime: 18000 }),
    activity({ id: 'recent', date: '2026-11-02T08:00:00', type: 'open_water', distance: 5000, movingTime: 6000, elapsedTime: 6500 }),
  ];
  assert.equal(oceanmanReadiness(rows, oceanmanDate).checks.find(c => c.id === 'open-water').value, 5);
});

test('session technique requires three sessions with continuous 400 metre freestyle series', () => {
  for (const [distance, poolLength, eligible] of [[375, 25, false], [400, 25, true], [400, 50, true], [800, 50, true]]) {
    const evidence = [0, 1, 2].map(index => freestyleEvidence(`short-${index}`, { distance, poolLength }));
    const result = oceanmanReadiness(evidence.map(e => e.activity), oceanmanDate, evidence.flatMap(e => e.lengths));
    assert.equal(result.checks.find(c => c.id === 'technique').available, eligible, `${distance} m / ${poolLength} m pool`);
    if (eligible) {
      assert.equal(result.technique.samples, 3);
      assert.equal(result.checks.find(c => c.id === 'technique').progress, 100);
      const fewer = oceanmanReadiness(evidence.slice(0, 2).map(e => e.activity), oceanmanDate, evidence.flatMap(e => e.lengths));
      assert.equal(fewer.checks.find(c => c.id === 'technique').available, false);
    }
  }
  const evidence = Array.from({ length: 6 }, (_, index) => freestyleEvidence(`latest-${index}`,
    { date: `2026-11-0${index + 1}T08:00:00`, distance: 400 }));
  const result = oceanmanReadiness(evidence.map(e => e.activity), oceanmanDate, evidence.flatMap(e => e.lengths));
  assert.deepEqual(result.technique.sessions.map(s => s.activityId), ['latest-5', 'latest-4', 'latest-3', 'latest-2', 'latest-1']);
});

test('Oceanman open-water score uses the latest three eligible sessions and decays daily', () => {
  const rows = [
    activity({ id: 'outside', date: '2026-09-01T08:00:00', type: 'open_water', distance: 14000, movingTime: 14000, elapsedTime: 14000 }),
    ...[4, 6, 8, 10].map((km, index) => activity({ id: String(index),
      date: `2026-11-${String(10 + index).padStart(2, '0')}T08:00:00`,
      type: 'open_water', distance: km * 1000, movingTime: km * 1000, elapsedTime: km * 1000 })),
  ];
  const check = (day, input = rows) => oceanmanReadiness(input, new Date(`2026-11-${day}T23:59:59`), [], 56)
    .checks.find(item => item.id === 'open-water');
  assert.equal(check('13').value, 8);
  assert.equal(check('13').progress, 80);
  assert.ok(Math.abs(check('14').progress - 80 * 55 / 56) < 1e-8);
  assert.match(check('13').base, /10 km/);
  assert.equal(check('13', rows.slice(0, 1)).available, false);
});

test('Oceanman rolling volume respects the selected horizon and ignores old and future data', () => {
  const rows = [
    activity({ id: 'today', date: '2026-11-13T08:00:00', distance: 5000 }),
    activity({ id: 'week-edge', date: '2026-11-07T08:00:00', distance: 3000 }),
    activity({ id: 'past-week', date: '2026-11-06T08:00:00', distance: 2000 }),
    activity({ id: 'month-edge', date: '2026-10-17T08:00:00', distance: 1000 }),
    activity({ id: 'outside', date: '2026-10-16T08:00:00', distance: 100000 }),
    activity({ id: 'future', date: '2026-11-14T08:00:00', distance: 100000 }),
  ];
  const result = oceanmanReadiness(rows, oceanmanDate, [], 28);
  assert.equal(result.checks.find(c => c.id === 'weekly-volume').value, 8);
  const month = result.checks.find(c => c.id === 'monthly-volume');
  assert.equal(month.value, 11);
  assert.ok(Math.abs(month.progress - 11 / 70 * 100) < 1e-8);
  assert.equal(oceanmanReadiness([rows[4]], oceanmanDate, [], 28).score, null);
});

test('freestyle technique never combines short or invalid series into a qualifying 400 m set', () => {
  const evidence = [0, 1, 2].map(index => freestyleEvidence(`split-${index}`, { distance: 400 }));
  for (const entry of evidence) {
    const rest = { activityId: entry.activity.id, sequence: 8, active: false, start: entry.lengths[8].start, duration: 30 };
    for (const length of entry.lengths.slice(8)) { length.sequence++; length.start += 30; }
    entry.lengths.splice(8, 0, rest);
  }
  const result = oceanmanReadiness(evidence.map(e => e.activity), oceanmanDate, evidence.flatMap(e => e.lengths));
  assert.equal(result.technique.samples, 0);
  assert.equal(result.checks.find(c => c.id === 'technique').available, false);
  const valid = [0, 1, 2].map(index => freestyleEvidence(`set-${index}`, { distance: 800 }));
  for (const entry of valid) {
    entry.lengths[16].stroke = 'breaststroke';
  }
  const split = oceanmanReadiness(valid.map(e => e.activity), oceanmanDate, valid.flatMap(e => e.lengths));
  assert.equal(split.technique.samples, 3);
  assert.equal(split.technique.sessions[0].series.length, 1);
  assert.equal(split.technique.sessions[0].series[0].distance, 400);
});

test('Garmin readiness history recalculates past FIT evidence without using later swims', () => {
  const evidence = [0, 1, 2].map(index => freestyleEvidence(`history-${index}`, { date: `2026-11-0${index + 1}T08:00:00` }));
  const rows = evidence.map(e => e.activity);
  const lengths = evidence.flatMap(e => e.lengths);
  const history = oceanmanReadinessHistory(rows, oceanmanDate, lengths);
  assert.equal(history.at(-1).date, '2026-11-13');
  assert.ok(history.every((point, index) => !index || history[index - 1].date < point.date));
  assert.equal(history[0].evidenceWeight, 77.5);
  assert.equal(history[2].evidenceWeight, 87.5);
  for (const point of history) {
    const asOf = new Date(`${point.date}T23:59:59`);
    const direct = oceanmanReadiness(rows.filter(a => localDate(a.date) <= asOf), asOf, lengths);
    assert.equal(point.score, direct.score);
    assert.equal(point.evidenceWeight, direct.evidenceWeight);
    assert.deepEqual(point.checks, direct.checks.map(({ id, title, progress, weight, available }) =>
      ({ id, title, progress, weight, available })));
  }
  const morning = new Date('2026-11-03T07:00:00');
  assert.equal(oceanmanReadiness(rows, morning, lengths).technique.samples, 2);
  assert.equal(oceanmanReadinessHistory(rows, morning, lengths).at(-1).evidenceWeight, 77.5);
});
