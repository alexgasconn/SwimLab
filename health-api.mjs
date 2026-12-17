import { connectGarmin, connectGarminCached, invalidateGarminToken, GarminError } from './garmin.mjs';
import { dayOffset } from './health-analytics.mjs';

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
export class HealthInputError extends Error {}
function validDate(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function healthRequest(body, key, fetcher = fetch, forceFreshToken = false) {
  const deadline = Date.now() + 80000;
  const { action, from, to } = body ?? {};
  if (!validDate(to) || (action === 'block' && (!validDate(from) ||
      Date.parse(to) < Date.parse(from) || Date.parse(to) - Date.parse(from) > 27 * 86400000)) ||
      !['block', 'night'].includes(action)) {
    throw new HealthInputError('Invalid health request dates or action.');
  }
  const client = forceFreshToken ? await connectGarmin(key, fetcher) : await connectGarminCached(key, fetcher);
  const endpoints = action === 'night' ? {
    sleep: `/sleep-service/sleep/dailySleep?date=${to}`,
    hrv: `/hrv-service/hrv/${to}`,
    heartRate: `/wellness-service/wellness/dailyHeartRate?date=${to}`,
    heartRatePrevious: `/wellness-service/wellness/dailyHeartRate?date=${dayOffset(to, -1)}`,
  } : {
    sleep: `/sleep-service/sleep/dailySleepSummariesByDate?startDate=${from}&endDate=${to}`,
    hrv: `/hrv-service/hrv/daily/${from}/${to}`,
    daily: `/usersummary-service/v2/dailysummaries?startDate=${from}&endDate=${to}`,
    bodyBattery: `/wellness-service/wellness/bodyBattery/reports/daily?startDate=${from}&endDate=${to}`,
    stress: `/usersummary-service/stats/stress/daily/${from}/${to}`,
    steps: `/usersummary-service/stats/steps/daily/${from}/${to}`,
    hydration: `/usersummary-service/stats/hydration/daily/${from}/${to}`,
    vo2: `/metrics-service/metrics/maxmet/daily/${from}/${to}`,
    fitnessAge: `/fitnessage-service/fitnessage/v2/${to}`,
  };
  const results = {};
  for (const [name, path] of Object.entries(endpoints)) {
    if (Date.now() >= deadline) {
      results[name] = { data: null, error: 'No consultado: tiempo máximo de la solicitud agotado.' };
      continue;
    }
    try {
      results[name] = { data: await client.health(path), error: null };
    } catch (error) {
      // A cached token can go stale earlier than our local TTL assumes (Garmin does not
      // document its real lifetime). Re-authenticate once and retry this request fresh
      // instead of failing the whole sync on a now-invalid cached token.
      if (error instanceof GarminError && [401, 403].includes(error.status) && !forceFreshToken) {
        invalidateGarminToken(key);
        return healthRequest(body, key, fetcher, true);
      }
      if (error instanceof GarminError && [401, 403, 429].includes(error.status)) throw error;
      results[name] = { data: null, error: error instanceof GarminError
        ? error.status === 204 ? 'Sin datos (HTTP 204).' : `Garmin HTTP ${error.status}.`
        : 'Error de red o respuesta inválida.' };
    }
  }
  const result = { from: action === 'block' ? from : to, to, owner: healthOwner(results), results };
  if (action === 'night') result.nightlyMinHr = nightlyMinimumHr(result);
  return result;
}

function healthOwner(results) {
  const owners = new Set();
  const visit = value => {
    if (!value || typeof value !== 'object') return;
    if (!Array.isArray(value)) {
      for (const key of ['userProfilePK', 'userProfilePk', 'userProfileId']) {
        if (value[key] != null) owners.add(String(value[key]));
      }
    }
    for (const nested of Object.values(value)) visit(nested);
  };
  visit(results);
  if (owners.size > 1) throw new Error('Garmin health data contains multiple accounts; sync cancelled.');
  return [...owners][0] ?? null;
}

export function nightlyMinimumHr(night) {
  const sleep = night?.results?.sleep?.data;
  const timestamp = value => typeof value === 'number' ? value : Date.parse(value);
  const start = timestamp(sleep?.sleepStartTimestampGMT);
  const end = timestamp(sleep?.sleepEndTimestampGMT);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const readings = ['heartRate', 'heartRatePrevious'].flatMap(name => {
    const data = night?.results?.[name]?.data;
    const values = Array.isArray(data?.heartRateValues) ? data.heartRateValues : [];
    const descriptor = Array.isArray(data?.heartRateValueDescriptors)
      ? data.heartRateValueDescriptors.find(item => item.key?.toLowerCase() === 'heartrate') : null;
    const timestamp = data?.heartRateValueDescriptors?.find(item => item.key?.toLowerCase() === 'timestamp');
    if (!descriptor || !timestamp) return [];
    return values.map(row => ({ time: Number(row[timestamp.index]), value: Number(row[descriptor.index]) }));
  }).filter(row => Number.isFinite(row.time) && Number.isFinite(row.value)
    && row.time >= start && row.time <= end && row.value > 0);
  return readings.length ? Math.min(...readings.map(row => row.value)) : null;
}
