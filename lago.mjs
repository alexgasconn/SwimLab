import { localDate, oceanmanRace } from './analytics.mjs';

export const lagoDefaults = {
  conditions: 'normal', wetsuit: true, startTime: '09:30', strategy: 'controlled',
  feedEveryMin: 45, feedSeconds: 30, carbsPerHour: 60, fluidMlPerHour: 400, manualPace: null,
};

const dayMs = 86400000;
const conditionPenalty = { calm: 0, normal: 0.02, rough: 0.05 };
const wetsuitGain = 0.03;
const poolToOpenWater = 1.04;
const exponents = { optimistic: 1.03, central: 1.06, cautious: 1.1 };
const manualFactor = { optimistic: 0.97, central: 1, cautious: 1.07 };
const scenarioLabels = { optimistic: 'Optimista', central: 'Central', cautious: 'Prudente' };
const scenarioConditions = { optimistic: 'calm', cautious: 'rough' };

const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

export function hms(seconds) {
  if (!Number.isFinite(seconds)) return '--';
  const total = Math.round(Math.abs(seconds));
  const hours = Math.floor(total / 3600), minutes = Math.floor(total % 3600 / 60), rest = total % 60;
  return `${seconds < 0 ? '−' : ''}${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}
export const paceText = seconds => {
  if (!Number.isFinite(seconds)) return '--';
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

const toMinutes = text => {
  const [hours, minutes] = String(text).split(':').map(Number);
  return Number.isFinite(hours) && Number.isFinite(minutes) ? hours * 60 + minutes : 570;
};
export const dayClock = minutes => {
  const total = Math.round(((minutes % 1440) + 1440) % 1440);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

export function raceEvidence(activities, asOf = new Date()) {
  const valid = activities.filter(activity => activity.distance > 0 && activity.movingTime > 0
    && !Number.isNaN(localDate(activity.date).getTime()) && localDate(activity.date) <= asOf);
  const age = activity => (asOf - localDate(activity.date)) / dayMs;
  const newest = (a, b) => localDate(b.date) - localDate(a.date);
  const openWater = valid.filter(activity => activity.type === 'open_water');
  const longestOpenWaterKm = Math.max(0, ...openWater.filter(activity => age(activity) <= 365).map(activity => activity.distance / 1000));
  let source = 'open_water';
  let rows = openWater.filter(activity => activity.distance >= 2000 && age(activity) <= 120).sort(newest);
  if (!rows.length) {
    source = 'pool';
    rows = valid.filter(activity => activity.type === 'pool' && activity.distance >= 1500 && age(activity) <= 60).sort(newest);
  }
  const samples = rows.slice(0, 5).map(activity => ({
    id: activity.id, date: activity.date, name: activity.name, km: activity.distance / 1000,
    seconds: activity.movingTime * (source === 'pool' ? poolToOpenWater : 1),
  }));
  const longest = samples.length ? Math.max(...samples.map(sample => sample.km)) : 0;
  return {
    source, samples, longestOpenWaterKm, longestSampleKm: longest,
    extrapolation: longest ? oceanmanRace.distanceKm / longest : null,
    confidence: !longest ? 'none' : source === 'pool' || longest < 5 ? 'low' : longest < 8 ? 'medium' : 'high',
  };
}

function feedMarks(movingSeconds, options) {
  const interval = Math.max(10, options.feedEveryMin) * 60;
  const marks = [];
  for (let mark = interval; mark <= movingSeconds - 300; mark += interval) marks.push(mark);
  return marks;
}

function scenario(id, baseSeconds, options) {
  const condition = scenarioConditions[id] ?? options.conditions;
  const moving = baseSeconds * (1 + conditionPenalty[condition]) * (options.wetsuit ? 1 - wetsuitGain : 1);
  const stops = feedMarks(moving, options).length;
  const stopSeconds = stops * options.feedSeconds;
  const total = moving + stopSeconds;
  const margin = oceanmanRace.cutoffSeconds - total;
  const km = oceanmanRace.distanceKm;
  return {
    id, label: scenarioLabels[id], condition, movingSeconds: moving, stops, stopSeconds, totalSeconds: total,
    pace: moving / (km * 10), overallPace: total / (km * 10), margin, marginPct: margin / oceanmanRace.cutoffSeconds * 100,
    status: margin < 0 ? 'danger' : margin < 1800 ? 'tight' : margin < 3600 ? 'good' : 'comfortable',
  };
}

function strategyWeight(strategy, fraction, last) {
  if (strategy === 'even') return 1;
  if (strategy === 'negative') return 1.02 - 0.04 * fraction;
  return (fraction < 0.15 ? 1.025 : fraction < 0.8 ? 1 : 1.01) * (last ? 0.985 : 1);
}

function buildSplits(central, marks, options) {
  const km = oceanmanRace.distanceKm;
  const count = Math.ceil(km);
  const lengths = Array.from({ length: count }, (_, index) => Math.min(1, km - index));
  const weights = lengths.map((length, index) => strategyWeight(options.strategy, (index + 0.5) / count, index === count - 1));
  const normal = km / lengths.reduce((sum, length, index) => sum + length * weights[index], 0);
  const start = toMinutes(options.startTime);
  let moving = 0;
  return lengths.map((length, index) => {
    const pace = central.pace * weights[index] * normal;
    const seconds = pace * length * 10;
    moving += seconds;
    const stops = marks.filter(mark => mark <= moving).length;
    const elapsed = moving + stops * options.feedSeconds;
    const cumulativeKm = lengths.slice(0, index + 1).reduce((sum, value) => sum + value, 0);
    const cutoffLine = oceanmanRace.cutoffSeconds * cumulativeKm / km;
    return { km: cumulativeKm, length, pace, seconds, movingCumulative: moving, elapsed,
      clock: dayClock(start + elapsed / 60), cutoffLine, buffer: cutoffLine - elapsed,
      feeds: marks.filter(mark => mark <= moving && mark > moving - seconds).length };
  });
}

export function racePlan(activities, asOf = new Date(), overrides = {}) {
  const options = { ...lagoDefaults, ...overrides };
  const evidence = raceEvidence(activities, asOf);
  const km = oceanmanRace.distanceKm;
  const manual = Number.isFinite(options.manualPace) && options.manualPace > 0 ? options.manualPace : null;
  const base = {};
  for (const [id, exponent] of Object.entries(exponents)) {
    base[id] = manual ? manual * km * 10 * manualFactor[id]
      : evidence.samples.length ? median(evidence.samples.map(sample => sample.seconds * (km / sample.km) ** exponent)) : null;
  }
  const race = { ...oceanmanRace };
  const raceDay = localDate(`${oceanmanRace.date}T00:00:00`);
  const daysLeft = Math.max(0, Math.ceil((raceDay - asOf) / dayMs));
  const milestones = [[16, 5], [12, 7], [8, 10], [4, 12]].map(([weeks, target]) => {
    const date = new Date(raceDay);
    date.setDate(date.getDate() - weeks * 7);
    const done = evidence.longestOpenWaterKm >= target;
    return { weeks, km: target, date, done, status: done ? 'done' : date < asOf ? 'overdue' : 'upcoming' };
  });
  if (base.central == null) return { available: false, options, evidence, race, daysLeft, milestones };

  const scenarios = Object.fromEntries(Object.keys(exponents).map(id => [id, scenario(id, base[id], options)]));
  const central = scenarios.central;
  const marks = feedMarks(central.movingSeconds, options);
  const splits = buildSplits(central, marks, options);
  const kmAtMoving = seconds => {
    let previousSeconds = 0, previousKm = 0;
    for (const split of splits) {
      if (seconds <= split.movingCumulative) return previousKm + (seconds - previousSeconds) / split.seconds * split.length;
      previousSeconds = split.movingCumulative;
      previousKm = split.km;
    }
    return km;
  };
  const start = toMinutes(options.startTime);
  const feeds = marks.map((mark, index) => ({ number: index + 1, movingSeconds: mark, km: kmAtMoving(mark),
    clock: dayClock(start + (mark + index * options.feedSeconds) / 60) }));
  const hours = central.totalSeconds / 3600;
  const carbsPerFeed = options.carbsPerHour * options.feedEveryMin / 60;
  const nutrition = {
    carbsTotal: Math.round(options.carbsPerHour * hours), fluidTotal: options.fluidMlPerHour * hours / 1000,
    carbsPerFeed, fluidPerFeed: Math.round(options.fluidMlPerHour * options.feedEveryMin / 60 / 10) * 10,
    gelsPerFeed: Math.round(carbsPerFeed / 25 * 2) / 2,
  };
  const requiredPace = (oceanmanRace.cutoffSeconds - central.stopSeconds) / (km * 10);
  const contingency = {
    margin: central.margin, pauses: Math.max(0, Math.floor(central.margin / 30)),
    requiredPace, paceBuffer: requiredPace - central.pace,
    worstMargin: scenarios.cautious.margin,
  };
  const breezeMinutes = toMinutes('11:30');
  const breezeKm = breezeMinutes <= start ? 0 : (() => {
    const elapsed = (breezeMinutes - start) * 60;
    const row = splits.find(split => split.elapsed >= elapsed);
    if (!row) return km;
    const before = splits[splits.indexOf(row) - 1];
    const from = before?.elapsed ?? 0, fromKm = before?.km ?? 0;
    return fromKm + (elapsed - from) / (row.elapsed - from) * row.length;
  })();
  const timeline = [
    [-180, 'Desayuno: carbohidratos conocidos y poca fibra'], [-90, 'Llegada, recogida del dorsal y revisión del material'],
    [-45, 'Neopreno, vaselina y protección solar'], [-15, 'Calentamiento en el agua de 5 a 10 minutos'],
    [0, 'Salida: primeros 2 km controlados'],
    ...feeds.map(feed => [(feed.movingSeconds + (feed.number - 1) * options.feedSeconds) / 60, `Avituallamiento ${feed.number} · km ${feed.km.toFixed(1).replace('.', ',')}`]),
    [central.totalSeconds / 60, 'Meta'],
  ].map(([offset, label]) => ({ offset, label, clock: dayClock(start + offset) }));
  return { available: true, options, evidence, race, daysLeft, scenarios, splits, feeds, nutrition, contingency,
    milestones, timeline, breeze: { clock: '11:30', km: breezeKm } };
}
