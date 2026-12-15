import { connectGarmin, GarminError } from './garmin.mjs';

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
export class HealthInputError extends Error {}
function validDate(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function healthRequest(body, key, fetcher = fetch) {
  const deadline = Date.now() + 80000;
  const { action, from, to } = body ?? {};
  if (!validDate(to) || (action === 'block' && (!validDate(from) ||
      Date.parse(to) < Date.parse(from) || Date.parse(to) - Date.parse(from) > 27 * 86400000)) ||
      !['block', 'night'].includes(action)) {
    throw new HealthInputError('Invalid health request dates or action.');
  }
  const client = await connectGarmin(key, fetcher);
  const endpoints = action === 'night' ? {
    sleep: `/sleep-service/sleep/dailySleep?date=${to}`,
    hrv: `/hrv-service/hrv/${to}`,
  } : {
    sleep: `/sleep-service/sleep/dailySleepSummariesByDate?startDate=${from}&endDate=${to}`,
    hrv: `/hrv-service/hrv/daily/${from}/${to}`,
    daily: `/usersummary-service/v2/dailysummaries?startDate=${from}&endDate=${to}`,
    bodyBattery: `/wellness-service/wellness/bodyBattery/reports/daily?startDate=${from}&endDate=${to}`,
    stress: `/usersummary-service/stats/stress/daily/${from}/${to}`,
    steps: `/usersummary-service/stats/steps/daily/${from}/${to}`,
    hydration: `/usersummary-service/stats/hydration/daily/${from}/${to}`,
    vo2: `/metrics-service/metrics/maxmet/daily/${from}/${to}`,
    weight: `/weight-service/weight/range/${from}/${to}`,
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
      if (error instanceof GarminError && [401, 403, 429].includes(error.status)) throw error;
      results[name] = { data: null, error: error instanceof GarminError
        ? error.status === 204 ? 'Sin datos (HTTP 204).' : `Garmin HTTP ${error.status}.`
        : 'Error de red o respuesta inválida.' };
    }
  }
  return { from: action === 'block' ? from : to, to, results };
}
