export const metrics = {
  sleep: { label: 'Sueño', unit: 'h', direction: 1 },
  sleepScore: { label: 'Puntuación de sueño', unit: '', direction: 1 },
  hrv: { label: 'HRV nocturna', unit: 'ms', direction: 1 },
  restingHr: { label: 'FC en reposo', unit: 'lpm', direction: -1 },
  battery: { label: 'Body Battery máxima', unit: '', direction: 1 },
  stress: { label: 'Estrés medio', unit: '', direction: -1 },
  steps: { label: 'Pasos', unit: '', direction: 1 },
  vo2: { label: 'VO₂ máx', unit: '', direction: 1 },
  weight: { label: 'Peso', unit: 'kg', direction: 0 },
  hydration: { label: 'Hidratación', unit: 'ml', direction: 1 },
};

const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const list = value => Array.isArray(value) ? value : [];
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const dateRE = /^\d{4}-\d{2}-\d{2}$/;
export const dayOffset = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

export function normalizeHealth(blocks) {
  const series = Object.fromEntries(Object.keys(metrics).map(key => [key, new Map()]));
  const hrvStatus = [];
  const fitnessAge = [];
  function put(key, date, value, fallback = false) {
    value = number(value);
    if (dateRE.test(date ?? '') && value !== null && (!fallback || !series[key].has(date))) series[key].set(date, value);
  }
  for (const block of blocks) {
    const r = block.results;
    for (const x of list(r.sleep?.data)) {
      put('sleep', x.calendarDate, number(x.sleepTimeSeconds) === null ? null : x.sleepTimeSeconds / 3600);
      put('sleepScore', x.calendarDate, x.sleepScores?.overall?.value);
    }
    for (const x of list(r.hrv?.data?.hrvSummaries)) {
      put('hrv', x.calendarDate, x.lastNightAvg);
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
    for (const x of list(r.hydration?.data)) put('hydration', x.calendarDate, x.valueInML);
    for (const x of list(r.vo2?.data)) put('vo2', x.generic?.calendarDate, x.generic?.vo2MaxPreciseValue ?? x.generic?.vo2MaxValue);
    for (const x of list(r.weight?.data?.dailyWeightSummaries)) put('weight', x.summaryDate, x.latestWeight?.weight);
    for (const x of list(r.fitnessAge?.data)) if (number(x.fitnessAge) !== null) fitnessAge.push({ date: x.lastUpdated?.slice(0, 10) ?? block.to, value: x.fitnessAge });
  }
  return {
    series: Object.fromEntries(Object.entries(series).map(([key, values]) => [key, [...values].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value }))])),
    hrvStatus: hrvStatus.filter(x => dateRE.test(x.date ?? '')).sort((a, b) => b.date.localeCompare(a.date))[0] ?? null,
    fitnessAge: fitnessAge.sort((a, b) => b.date.localeCompare(a.date))[0] ?? null,
  };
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
  const parts = ['hrv', 'sleep', 'restingHr', 'stress'].map(key => {
    const c = compare(series[key], today);
    return c.recentCount >= 3 && c.baseCount >= 14 && c.change !== null
      ? Math.max(0, Math.min(100, 50 + c.change * metrics[key].direction * 2.5)) : null;
  }).filter(x => x !== null);
  return { score: parts.length >= 3 ? mean(parts) : null, coverage: parts.length };
}

export function aggregate(rows, group) {
  if (group === 'day') return rows;
  const groups = new Map();
  for (const row of rows) {
    const d = new Date(`${row.date}T00:00:00Z`);
    const key = group === 'month' ? `${row.date.slice(0, 7)}-01` : dayOffset(row.date, -((d.getUTCDay() + 6) % 7));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row.value);
  }
  return [...groups].map(([date, values]) => ({ date, value: mean(values), count: values.length }));
}

export function trend(rows) {
  if (rows.length < 2) return null;
  const x = rows.map(r => Date.parse(`${r.date}T00:00:00Z`) / 86400000);
  const mx = mean(x), my = mean(rows.map(r => r.value));
  const denominator = x.reduce((sum, v) => sum + (v - mx) ** 2, 0);
  if (!denominator) return null;
  const slope = rows.reduce((sum, r, i) => sum + (x[i] - mx) * (r.value - my), 0) / denominator;
  return { weekly: slope * 7, first: my + slope * (x[0] - mx), last: my + slope * (x.at(-1) - mx) };
}
