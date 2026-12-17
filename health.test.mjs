import test from 'node:test';
import assert from 'node:assert/strict';
import { healthRequest, HealthInputError, nightlyMinimumHr } from './health-api.mjs';
import {
  normalizeHealth, compare, formScore, aggregate, dayOffset, trend, personalRange, rollingMean,
  comparisons, sleepQuality, vo2Zones, withHrvFallback,
} from './health-analytics.mjs';
import { cloudHandler } from './cloud-api.mjs';
import { GarminError } from './garmin.mjs';
import { parseWeightSheet } from './health-import.mjs';

test('health normalizes documented schemas, applies fallback and preserves missing values', () => {
  const date = '2026-01-02';
  const result = normalizeHealth([{ to: date, results: {
    sleep: { data: [{ calendarDate: date, sleepTimeSeconds: 28800, sleepScores: { overall: { value: 80 } } }] },
    hrv: { data: { hrvSummaries: [{ calendarDate: date, lastNightAvg: 50, status: 'BALANCED', weeklyAvg: 48,
      baseline: { balancedLow: 44, balancedUpper: 58, lowUpper: 40 } }] } },
    daily: { data: { data: [{ calendarDate: date, heartRate: { restingValue: 55 },
      stress: { avgLevel: 20 }, bodyBattery: { maxValue: 80 }, movement: { steps: { value: 9000 } } }] } },
    bodyBattery: { data: [{ date, bodyBatteryValueDescriptorDTOList: [{ bodyBatteryValueDescriptorIndex: 1, bodyBatteryValueDescriptorKey: 'bodyBatteryLevel' }], bodyBatteryValuesArray: [[1, 50], [2, 95]] }] },
    stress: { data: [{ calendarDate: date, values: { overallStressLevel: 25 } }] },
    weight: { data: { dailyWeightSummaries: [{ summaryDate: date, latestWeight: { weight: 70 } }] } },
  } }], { nights: [{ to: date, nightlyMinHr: 48 }], weights: [{ date, value: 74.8, source: 'google-sheets' }] });
  const get = key => result.series[key][0]?.value;
  assert.equal(get('sleep'), 8);
  assert.equal(get('sleepScore'), 80);
  assert.equal(get('hrv'), 50);
  assert.equal(result.series.hrv[0].baselineLow, 44);
  assert.equal(result.series.hrv[0].baselineHigh, 58);
  assert.equal(result.series.hrv[0].baselineSource, 'garmin');
  assert.equal(get('restingHr'), 55);
  assert.equal(get('battery'), 95);
  assert.equal(get('stress'), 25);
  assert.equal(get('steps'), 9000);
  assert.equal(get('nightlyMinHr'), 48);
  assert.equal(get('weight'), 74.8);
  assert.equal(result.hrvStatus.status, 'BALANCED');
  assert.equal(result.fitnessAge, null);
});

test('HRV baseline falls back to a 28-day proxy only when Garmin provides no baseline and 14+ prior readings exist', () => {
  const today = '2026-03-01';
  const withoutBaseline = Array.from({ length: 20 }, (_, i) => ({ date: dayOffset(today, -i), value: 50 + (i % 3) }));
  const result = withHrvFallback(withoutBaseline.slice().reverse());
  // First 13 readings (oldest) have fewer than 14 priors, so no proxy baseline yet.
  assert.equal(result[0].baselineSource, undefined);
  assert.equal(result[13].baselineSource, undefined);
  assert.equal(result[14].baselineSource, 'proxy');
  assert.ok(Number.isFinite(result[14].baselineLow) && Number.isFinite(result[14].baselineHigh));
  const withGarmin = [{ date: today, value: 50, baselineLow: 40, baselineHigh: 60 }];
  assert.deepEqual(withHrvFallback(withGarmin), withGarmin);
});

test('vo2Zones classifies against published Garmin male/female decade tables', () => {
  assert.equal(vo2Zones(56, 25, 'male').label, 'Superior');
  assert.equal(vo2Zones(46, 25, 'male').label, 'Buena');
  assert.equal(vo2Zones(30, 25, 'male').label, 'Baja');
  assert.equal(vo2Zones(50, 25, 'female').label, 'Superior');
  assert.equal(vo2Zones(50, 15, 'male'), null);
  assert.equal(vo2Zones(50, 25, 'unknown'), null);
});

test('sleepQuality rates by score when available and falls back to duration', () => {
  assert.equal(sleepQuality({ score: 90, value: 5 }), 'excellent');
  assert.equal(sleepQuality({ score: 60, value: 9 }), 'fair');
  assert.equal(sleepQuality({ score: null, value: 8 }), 'excellent');
  assert.equal(sleepQuality({ score: null, value: 5 }), 'poor');
});

test('comparisons report latest value against each configured trailing window with sample counts', () => {
  const today = '2026-04-10';
  const rows = [
    { date: dayOffset(today, -40), value: 50 }, { date: dayOffset(today, -20), value: 60 },
    { date: dayOffset(today, -3), value: 70 }, { date: today, value: 80 },
  ];
  const result = comparisons(rows, today, [7, 28]);
  assert.equal(result.latest.value, 80);
  assert.equal(result.windows[0].days, 7);
  assert.equal(result.windows[0].count, 2);
  assert.ok(Math.abs(result.windows[0].average - 75) < 1e-9);
  assert.ok(Math.abs(result.windows[0].change - (80 / 75 - 1) * 100) < 1e-9);
  assert.equal(result.windows[1].count, 3);
  assert.equal(comparisons([], today).latest, null);
});

test('comparison uses non-overlapping 7 and 28 day windows and score requires coverage', () => {
  const today = '2026-05-01';
  const rows = Array.from({ length: 35 }, (_, i) => ({ date: dayOffset(today, -i), value: i < 7 ? 110 : 100 }));
  rows.push({ date: dayOffset(today, -35), value: 9999 }, { date: dayOffset(today, 1), value: 9999 });
  const c = compare(rows, today);
  assert.ok(Math.abs(c.change - 10) < 1e-10);
  assert.deepEqual(c.band, [100, 100]);
  const series = { hrv: rows, sleepScore: rows, restingHr: rows, stress: rows, battery: [] };
  const score = formScore(series, today);
  assert.equal(score.coverage, 4);
  assert.ok(Math.abs(score.score - 50) < 1e-10);
  assert.equal(formScore({ ...series, sleepScore: [], restingHr: [] }, today).score, null);
  assert.equal(compare(rows.slice(0, 7), today).band, null);
  const personal = personalRange(rows, today);
  assert.ok(personal.count >= 14);
  assert.ok(personal.low <= personal.average && personal.average <= personal.high);
});

test('aggregation fills gaps across the full range for day/week/month and trend uses elapsed days', () => {
  const rows = [{ date: '2026-01-04', value: 7 }, { date: '2026-01-05', value: 14 }, { date: '2026-01-06', value: 21 }];
  const weekly = aggregate(rows, 'week', rows[0].date, rows.at(-1).date);
  assert.deepEqual(weekly.map(b => ({ date: b.date, value: b.value, count: b.count })), [
    { date: '2025-12-29', value: 7, count: 1 },
    { date: '2026-01-05', value: 17.5, count: 2 },
  ]);
  assert.equal(trend(rows).weekly, 49);
  assert.deepEqual(rollingMean(rows, 2), [
    { date: '2026-01-04', value: 7, count: 1 },
    { date: '2026-01-05', value: 10.5, count: 2 },
    { date: '2026-01-06', value: 17.5, count: 2 },
  ]);
  // Day grouping now gap-fills missing calendar days (null) so index-spaced charts
  // never compress real time gaps, fixing distorted day/week/month spacing.
  const sparse = [{ date: '2026-02-01', value: 10 }, { date: '2026-02-05', value: 20 }];
  const daily = aggregate(sparse, 'day', '2026-02-01', '2026-02-05');
  assert.equal(daily.length, 5);
  assert.deepEqual(daily.map(b => b.value), [10, null, null, null, 20]);
  assert.equal(trend(daily).weekly, trend(sparse).weekly);
});

test('published weight sheets use Dia/Pes columns and decimal comma', () => {
  const rows = parseWeightSheet('ID,Dia,Pes,Tendency\r\n1,3/7/2025,"76,75",\r\n2,4/7/2025,"76.8",\r\n3,no,peor');
  assert.deepEqual(rows, [
    { date: '2025-07-03', value: 76.75, source: 'google-sheets' },
    { date: '2025-07-04', value: 76.8, source: 'google-sheets' },
  ]);
  assert.throws(() => parseWeightSheet('A,B\n1,2'), /Dia.*Pes/);
});

test('night heart rate is the minimum inside the Garmin sleep window only', () => {
  const start = Date.parse('2026-01-02T00:00:00.000Z');
  const end = Date.parse('2026-01-02T06:00:00.000Z');
  const night = {
    results: {
      sleep: { data: { sleepStartTimestampGMT: start, sleepEndTimestampGMT: end } },
      heartRatePrevious: { data: { heartRateValueDescriptors: [{ index: 0, key: 'timestamp' }, { index: 1, key: 'heartrate' }],
        heartRateValues: [[Date.parse('2026-01-01T23:00:00Z'), 80], [Date.parse('2026-01-02T01:00:00Z'), 49]] } },
      heartRate: { data: { heartRateValueDescriptors: [{ index: 0, key: 'timestamp' }, { index: 1, key: 'heartrate' }],
        heartRateValues: [[Date.parse('2026-01-02T04:00:00Z'), 47], [Date.parse('2026-01-02T07:00:00Z'), 45]] } },
    },
  };
  assert.equal(nightlyMinimumHr(night), 47);
  assert.equal(nightlyMinimumHr({ results: {} }), null);
});

test('health requests validate ranges, retain endpoint errors and stop on rate limit', async () => {
  const urls = [];
  const fetcher = async (url, options) => {
    urls.push(url);
    if (options.method === 'POST') return new Response('fake-token', { headers: { 'content-type': 'text/plain' } });
    if (url.includes('/hrv-service/')) return new Response('', { status: 500 });
    return Response.json([]);
  };
  await assert.rejects(healthRequest({ action: 'block', from: '2026-01-01', to: '2026-01-29' }, 'key', fetcher), HealthInputError);
  assert.equal(urls.length, 0);
  const result = await healthRequest({ action: 'block', from: '2026-01-01', to: '2026-01-28' }, 'key', fetcher);
  assert.equal(result.results.hrv.error, 'Garmin HTTP 500.');
  assert.equal(result.results.sleep.error, null);
  assert.equal(urls.length, 10);
  let calls = 0;
  await assert.rejects(healthRequest({ action: 'night', to: '2026-01-01' }, 'night-key', async (_url, options) => {
    calls++;
    return options.method === 'POST' ? new Response('token', { headers: { 'content-type': 'text/plain' } })
      : new Response('', { status: 429, headers: { 'retry-after': '60' } });
  }), error => error instanceof GarminError && error.status === 429 && /60 seconds/.test(error.message));
  assert.equal(calls, 2);
});

test('cloud health uses configured key, persists and enforces same-origin writes', async () => {
  let credentials;
  const saved = [];
  const store = { saveHealthNight: async night => saved.push(night), saveHealthBlock: async block => saved.push(block) };
  const handler = cloudHandler('health', { apiKey: 'server-key', store, fetcher: async (_url, options) => {
    if (options.method === 'POST') { credentials = options.headers.Authorization; return new Response('token', { headers: { 'content-type': 'text/plain' } }); }
    return Response.json([]);
  } });
  async function invoke(origin) {
    let result;
    const res = { setHeader() {}, status(status) { result = { status }; return this; }, json(data) { result.data = data; return result; } };
    return handler({ method: 'POST', headers: { origin, host: 'example.com', 'content-type': 'application/json' },
      body: { action: 'night', to: '2026-01-01', apiKey: 'client-key' } }, res);
  }
  assert.equal((await invoke('https://other.example')).status, 403);
  assert.equal((await invoke('https://example.com')).status, 200);
  assert.equal(credentials, 'ApiKey server-key');
  assert.equal(saved.length, 1);
});

test('cloud health loads saved data and imports weight without Garmin authentication', async () => {
  const saved = { blocks: [{ from: '2026-01-01' }], nights: [], weights: [] };
  const store = {
    healthData: async () => saved,
    saveHealthWeights: async rows => { saved.weights = rows; },
  };
  const handler = cloudHandler('health', {
    store,
    weightFetcher: async () => new Response('ID,Dia,Pes\r\n1,3/7/2025,"76,75"\r\n'),
  });
  const invoke = async req => {
    let result;
    const res = { setHeader() {}, status(status) { result = { status }; return this; }, json(data) { result.data = data; return result; } };
    await handler(req, res);
    return result;
  };
  assert.deepEqual(await invoke({ method: 'GET', headers: {}, query: {} }), { status: 200, data: saved });
  const imported = await invoke({ method: 'POST', headers: { origin: 'https://example.com', host: 'example.com', 'content-type': 'application/json' },
    body: { action: 'weights' } });
  assert.equal(imported.status, 200);
  assert.equal(imported.data.saved, 1);
  assert.equal(saved.weights[0].value, 76.75);
});
