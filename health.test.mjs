import test from 'node:test';
import assert from 'node:assert/strict';
import { healthRequest, HealthInputError } from './health-api.mjs';
import { normalizeHealth, compare, formScore, aggregate, dayOffset, trend } from './health-analytics.mjs';
import { cloudHandler } from './cloud-api.mjs';
import { GarminError } from './garmin.mjs';

test('health normalizes documented schemas, applies fallback and preserves missing values', () => {
  const date = '2026-01-02';
  const result = normalizeHealth([{ to: date, results: {
    sleep: { data: [{ calendarDate: date, sleepTimeSeconds: 28800, sleepScores: { overall: { value: 80 } } }] },
    hrv: { data: { hrvSummaries: [{ calendarDate: date, lastNightAvg: 50 }] } },
    daily: { data: { data: [{ calendarDate: date, heartRate: { restingValue: 55 },
      stress: { avgLevel: 20 }, bodyBattery: { maxValue: 80 }, movement: { steps: { value: 9000 } } }] } },
    bodyBattery: { data: [{ date, bodyBatteryValueDescriptorDTOList: [{ bodyBatteryValueDescriptorIndex: 1, bodyBatteryValueDescriptorKey: 'bodyBatteryLevel' }], bodyBatteryValuesArray: [[1, 50], [2, 95]] }] },
    stress: { data: [{ calendarDate: date, values: { overallStressLevel: 25 } }] },
    weight: { data: { dailyWeightSummaries: [{ summaryDate: date, latestWeight: { weight: 70 } }] } },
  } }]);
  const get = key => result.series[key][0]?.value;
  assert.equal(get('sleep'), 8);
  assert.equal(get('sleepScore'), 80);
  assert.equal(get('hrv'), 50);
  assert.equal(get('restingHr'), 55);
  assert.equal(get('battery'), 95);
  assert.equal(get('stress'), 25);
  assert.equal(get('steps'), 9000);
  assert.equal(get('weight'), 70);
  assert.deepEqual(result.series.hydration, []);
});

test('comparison uses non-overlapping 7 and 28 day windows and score requires coverage', () => {
  const today = '2026-05-01';
  const rows = Array.from({ length: 35 }, (_, i) => ({ date: dayOffset(today, -i), value: i < 7 ? 110 : 100 }));
  rows.push({ date: dayOffset(today, -35), value: 9999 }, { date: dayOffset(today, 1), value: 9999 });
  const c = compare(rows, today);
  assert.ok(Math.abs(c.change - 10) < 1e-10);
  assert.deepEqual(c.band, [100, 100]);
  const series = { hrv: rows, sleep: rows, restingHr: rows, stress: [] };
  const score = formScore(series, today);
  assert.equal(score.coverage, 3);
  assert.ok(Math.abs(score.score - 175 / 3) < 1e-10);
  assert.deepEqual(formScore({ ...series, sleep: [] }, today), { score: null, coverage: 2 });
  assert.equal(compare(rows.slice(0, 7), today).band, null);
});

test('aggregation uses calendar weeks and trend uses elapsed days', () => {
  const rows = [{ date: '2026-01-04', value: 7 }, { date: '2026-01-05', value: 14 }, { date: '2026-01-06', value: 21 }];
  assert.deepEqual(aggregate(rows, 'week'), [{ date: '2025-12-29', value: 7, count: 1 }, { date: '2026-01-05', value: 17.5, count: 2 }]);
  assert.equal(trend(rows).weekly, 49);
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
  assert.equal(urls.length, 11);
  let calls = 0;
  await assert.rejects(healthRequest({ action: 'night', to: '2026-01-01' }, 'key', async (_url, options) => {
    calls++;
    return options.method === 'POST' ? new Response('token', { headers: { 'content-type': 'text/plain' } })
      : new Response('', { status: 429, headers: { 'retry-after': '60' } });
  }), error => error instanceof GarminError && error.status === 429 && /60 seconds/.test(error.message));
  assert.equal(calls, 2);
});

test('cloud health uses configured key and enforces same-origin writes', async () => {
  let credentials;
  const handler = cloudHandler('health', { apiKey: 'server-key', fetcher: async (_url, options) => {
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
});
