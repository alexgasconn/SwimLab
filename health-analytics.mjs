export const metrics = {
  sleep: { label: 'Sueño', unit: 'h', direction: 1 },
  sleepScore: { label: 'Puntuación de sueño', unit: '', direction: 1 },
  hrv: { label: 'HRV nocturna', unit: 'ms', direction: 1 },
  restingHr: { label: 'FC en reposo', unit: 'lpm', direction: -1 },
  nightlyMinHr: { label: 'FC mínima al dormir', unit: 'lpm', direction: -1 },
  battery: { label: 'Body Battery máxima', unit: '', direction: 1 },
  stress: { label: 'Estrés medio', unit: '', direction: -1 },
  steps: { label: 'Pasos', unit: '', direction: 1 },
  vo2: { label: 'VO₂ máx', unit: '', direction: 1 },
  weight: { label: 'Peso', unit: 'kg', direction: 0 },
};
export const primaryCharts = ['weight', 'hrv', 'sleep', 'vo2'];

const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const list = value => Array.isArray(value) ? value : [];
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const dateRE = /^\d{4}-\d{2}-\d{2}$/;
export const dayOffset = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

export function normalizeHealth(blocks, options = {}) {
  const series = Object.fromEntries(Object.keys(metrics).map(key => [key, new Map()]));
  const hrvStatus = [];
  const fitnessAge = [];
  function put(key, date, value, fallback = false, details = {}) {
    value = number(value);
    if (dateRE.test(date ?? '') && value !== null && (!fallback || !series[key].has(date)))
      series[key].set(date, { date, value, ...details });
  }
  for (const block of blocks) {
    const r = block.results;
    for (const x of list(r.sleep?.data)) {
      put('sleep', x.calendarDate, number(x.sleepTimeSeconds) === null ? null : x.sleepTimeSeconds / 3600,
        false, { score: x.sleepScores?.overall?.value ?? null });
      put('sleepScore', x.calendarDate, x.sleepScores?.overall?.value);
    }
    for (const x of list(r.hrv?.data?.hrvSummaries)) {
      put('hrv', x.calendarDate, x.lastNightAvg, false, {
        weeklyAvg: x.weeklyAvg ?? null,
        status: x.status ?? null,
        baselineLow: x.baseline?.balancedLow ?? null,
        baselineHigh: x.baseline?.balancedUpper ?? null,
        lowUpper: x.baseline?.lowUpper ?? null,
        baselineSource: x.baseline?.balancedLow != null && x.baseline?.balancedUpper != null ? 'garmin' : null,
      });
      hrvStatus.push({ date: x.calendarDate, status: x.status, weeklyAvg: x.weeklyAvg });
    }
    for (const x of list(r.daily?.data?.data)) {
      put('restingHr', x.calendarDate, x.heartRate?.restingValue);
      put('stress', x.calendarDate, x.stress?.avgLevel, true);
      put('battery', x.calendarDate, x.bodyBattery?.maxValue, true);
      put('steps', x.calendarDate, x.movement?.steps?.value, true);
    }
    for (const x of list(r.bodyBattery?.data)) {
      const descriptor = list(x.bodyBatteryValueDescriptorDTOList).find(d => /body.?battery/i.test(d.bodyBatteryValueDescriptorKey ?? ''));
      const values = list(x.bodyBatteryValuesArray).map(row => number(row?.[descriptor?.bodyBatteryValueDescriptorIndex])).filter(v => v !== null && v <= 100);
      if (values.length) put('battery', x.date, Math.max(...values));
    }
    for (const x of list(r.stress?.data)) put('stress', x.calendarDate, x.values?.overallStressLevel);
    for (const x of list(r.steps?.data)) put('steps', x.calendarDate, x.totalSteps);
    for (const x of list(r.vo2?.data)) put('vo2', x.generic?.calendarDate, x.generic?.vo2MaxPreciseValue ?? x.generic?.vo2MaxValue);
    const ageRows = r.fitnessAge?.data ? (Array.isArray(r.fitnessAge.data) ? r.fitnessAge.data : [r.fitnessAge.data]) : [];
    for (const x of ageRows) if (number(x.fitnessAge) !== null) fitnessAge.push({
      date: x.lastUpdated?.slice(0, 10) ?? block.to,
      value: x.fitnessAge,
      chronologicalAge: number(x.chronologicalAge),
    });
  }
  for (const night of options.nights ?? []) put('nightlyMinHr', night.to, night.nightlyMinHr);
  for (const weight of options.weights ?? []) put('weight', weight.date, weight.value, false, { source: weight.source ?? 'google-sheets' });
  const normalized = Object.fromEntries(Object.entries(series).map(([key, values]) => [key,
    [...values.values()].sort((a, b) => a.date.localeCompare(b.date))]));
  normalized.hrv = withHrvFallback(normalized.hrv);
  return {
    series: normalized,
    hrvStatus: hrvStatus.filter(x => dateRE.test(x.date ?? '')).sort((a, b) => b.date.localeCompare(a.date))[0] ?? null,
    fitnessAge: fitnessAge.sort((a, b) => b.date.localeCompare(a.date))[0] ?? null,
  };
}

export function withHrvFallback(rows, window = 28, minimum = 14) {
  return rows.map((row, index) => {
    if (row.baselineLow != null && row.baselineHigh != null) return row;
    const prior = rows.slice(Math.max(0, index - window), index).filter(item => item.date < row.date);
    if (prior.length < minimum) return row;
    const average = mean(prior.map(item => item.value));
    const deviation = Math.sqrt(mean(prior.map(item => (item.value - average) ** 2)));
    return { ...row, baselineLow: average - deviation, baselineHigh: average + deviation, baselineSource: 'proxy' };
  });
}

export function compare(rows, today) {
  const recent = rows.filter(x => x.date >= dayOffset(today, -6) && x.date <= today).map(x => x.value);
  const baseline = rows.filter(x => x.date >= dayOffset(today, -34) && x.date < dayOffset(today, -6)).map(x => x.value);
  const recentMean = recent.length ? mean(recent) : null;
  const baseMean = baseline.length ? mean(baseline) : null;
  const deviation = baseline.length ? Math.sqrt(mean(baseline.map(v => (v - baseMean) ** 2))) : null;
  return { recentMean, baseMean, recentCount: recent.length, baseCount: baseline.length,
    change: recentMean !== null && baseMean > 0 ? (recentMean / baseMean - 1) * 100 : null,
    band: baseline.length >= 14 ? [baseMean - deviation, baseMean + deviation] : null };
}

export function formScore(series, today) {
  const parts = ['hrv', 'sleepScore', 'restingHr', 'stress', 'battery'].map(key => {
    const c = compare(series[key] ?? [], today);
    return c.recentCount >= 3 && c.baseCount >= 14 && c.change !== null
      ? { key, score: Math.max(0, Math.min(100, 50 + c.change * metrics[key].direction * 2.5)) } : null;
  }).filter(x => x !== null);
  return { score: parts.length >= 3 ? mean(parts.map(part => part.score)) : null,
    coverage: parts.length, components: parts };
}

export function personalRange(rows, today, days = 28, minimum = 14) {
  const values = rows.filter(row => row.date >= dayOffset(today, 1 - days) && row.date <= today).map(row => row.value);
  if (values.length < minimum) return null;
  const average = mean(values);
  const deviation = Math.sqrt(mean(values.map(value => (value - average) ** 2)));
  return { average, deviation, low: average - deviation, high: average + deviation, count: values.length };
}

function weekStart(date) {
  const d = new Date(`${date}T00:00:00Z`);
  return dayOffset(date, -((d.getUTCDay() + 6) % 7));
}
const monthStart = date => `${date.slice(0, 7)}-01`;
function nextMonthStart(key) {
  const [year, month] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}
function buildBucket(date, samples) {
  if (!samples.length) return { date, value: null, count: 0, samples: [] };
  const averageField = field => {
    const values = samples.map(sample => sample[field]).filter(Number.isFinite);
    return values.length ? mean(values) : null;
  };
  return {
    date, value: mean(samples.map(sample => sample.value)), count: samples.length,
    from: samples[0].date, to: samples.at(-1).date, samples,
    score: averageField('score'),
    weeklyAvg: averageField('weeklyAvg'),
    baselineLow: averageField('baselineLow'),
    baselineHigh: averageField('baselineHigh'),
    lowUpper: averageField('lowUpper'),
    baselineSource: samples.every(sample => sample.baselineSource === 'garmin') ? 'garmin'
      : samples.some(sample => sample.baselineSource === 'proxy') ? 'proxy' : null,
  };
}

// Buckets span the full chronological range (not only dates with data), so day/week/month
// points stay evenly spaced on an index axis and gaps are visible instead of distorting spacing.
export function aggregate(rows, group, rangeFrom, rangeTo) {
  const bucketOf = group === 'month' ? monthStart : group === 'week' ? weekStart : date => date;
  const step = group === 'month' ? nextMonthStart : group === 'week' ? key => dayOffset(key, 7) : key => dayOffset(key, 1);
  const byKey = new Map();
  for (const row of rows) {
    const key = bucketOf(row.date);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(row);
  }
  const from = rangeFrom ?? rows[0]?.date;
  const to = rangeTo ?? rows.at(-1)?.date;
  if (!from || !to) return [];
  const buckets = [];
  for (let key = bucketOf(from); key <= bucketOf(to); key = step(key)) {
    buckets.push(buildBucket(key, byKey.get(key) ?? []));
  }
  return buckets;
}

export function trend(rows) {
  const known = rows.filter(row => Number.isFinite(row.value));
  if (known.length < 2) return null;
  const x = known.map(r => Date.parse(`${r.date}T00:00:00Z`) / 86400000);
  const mx = mean(x), my = mean(known.map(r => r.value));
  const denominator = x.reduce((sum, v) => sum + (v - mx) ** 2, 0);
  if (!denominator) return null;
  const slope = known.reduce((sum, r, i) => sum + (x[i] - mx) * (r.value - my), 0) / denominator;
  return { weekly: slope * 7, first: my + slope * (x[0] - mx), last: my + slope * (x.at(-1) - mx),
    firstDate: known[0].date, lastDate: known.at(-1).date };
}

export function rollingMean(rows, days = 7) {
  const known = rows.filter(row => Number.isFinite(row.value));
  const result = [];
  for (let index = 0; index < known.length; index++) {
    const from = dayOffset(known[index].date, 1 - days);
    const window = known.slice(0, index + 1).filter(row => row.date >= from);
    if (window.length) result.push({ date: known[index].date, value: mean(window.map(row => row.value)), count: window.length });
  }
  return result;
}

export function comparisons(rows, today, windows = [7, 28, 90]) {
  const sorted = rows.filter(row => row.date <= today).slice().sort((a, b) => a.date.localeCompare(b.date));
  const latest = sorted.at(-1) ?? null;
  if (!latest) return { latest: null, windows: [] };
  return {
    latest,
    windows: windows.map(days => {
      const from = dayOffset(today, 1 - days);
      const values = sorted.filter(row => row.date >= from && row.date <= today).map(row => row.value);
      const average = values.length ? mean(values) : null;
      return {
        days, average, count: values.length,
        change: average > 0 ? (latest.value / average - 1) * 100 : null,
      };
    }),
  };
}

export function sleepQuality(row) {
  const score = row.score;
  if (Number.isFinite(score)) {
    if (score >= 85) return 'excellent';
    if (score >= 70) return 'good';
    if (score >= 55) return 'fair';
    return 'poor';
  }
  if (row.value >= 7.5) return 'excellent';
  if (row.value >= 6.5) return 'good';
  if (row.value >= 5.5) return 'fair';
  return 'poor';
}

const vo2Tables = {
  male: {
    superior: [55.4, 54, 52.5, 48.9, 45.7, 42.1],
    excellent: [51.1, 48.3, 46.4, 43.4, 39.5, 36.7],
    good: [45.4, 44, 42.4, 39.2, 35.5, 32.3],
    fair: [41.7, 40.5, 38.5, 35.6, 32.3, 29.4],
  },
  female: {
    superior: [49.6, 47.4, 45.3, 41.1, 37.8, 36.7],
    excellent: [43.9, 42.4, 39.7, 36.7, 33, 30.9],
    good: [39.5, 37.8, 36.3, 33, 30, 28.1],
    fair: [36.1, 34.4, 33, 30.1, 27.5, 25.9],
  },
};
export function vo2Zones(value, age, sex) {
  const index = Math.floor(age / 10) - 2;
  const table = vo2Tables[sex];
  if (!Number.isInteger(age) || age < 20 || age > 79 || !table) return null;
  const thresholds = Object.fromEntries(Object.entries(table).map(([key, values]) => [key, values[index]]));
  const label = value >= thresholds.superior ? 'Superior'
    : value >= thresholds.excellent ? 'Excelente'
      : value >= thresholds.good ? 'Buena'
        : value >= thresholds.fair ? 'Aceptable' : 'Baja';
  return { ...thresholds, label, ageBand: `${index * 10 + 20}–${index * 10 + 29}`, sex };
}
