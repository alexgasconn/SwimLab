import { localDate } from './analytics.mjs';

const positive = value => Number.isFinite(value) && value > 0 ? value : null;
const startOfDay = date => { const result = new Date(date); result.setHours(0, 0, 0, 0); return result; };
const mean = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

function inWindow(activities, from, to) {
  return activities.filter(activity => {
    const date = localDate(activity.date);
    return date >= from && date < to;
  });
}

function weightedPace(rows) {
  const timed = rows.filter(row => positive(row.distance) && positive(row.movingTime));
  const distance = timed.reduce((sum, row) => sum + row.distance, 0);
  return distance ? timed.reduce((sum, row) => sum + row.movingTime * 100, 0) / distance : null;
}

function summarize(rows, days) {
  const pool = rows.filter(row => row.type === 'pool' && row.distance >= 500);
  const openWater = rows.filter(row => row.type === 'open_water' && row.distance >= 500);
  const totalKm = rows.reduce((sum, row) => sum + (positive(row.distance) ?? 0) / 1000, 0);
  const openWaterKm = openWater.reduce((sum, row) => sum + row.distance / 1000, 0);
  const weeks = days / 7;
  return {
    kmWeek: rows.length ? totalKm / weeks : null,
    sessionsWeek: rows.length ? rows.length / weeks : null,
    kmSession: rows.length ? totalKm / rows.length : null,
    longest: rows.length ? Math.max(...rows.map(row => (positive(row.distance) ?? 0) / 1000)) : null,
    openWaterShare: totalKm ? openWaterKm / totalKm * 100 : null,
    poolPace: weightedPace(pool),
    openWaterPace: weightedPace(openWater),
    dps: mean(pool.map(row => positive(row.dps)).filter(Number.isFinite)),
    swolf: mean(pool.map(row => positive(row.swolf)).filter(Number.isFinite)),
    heartRate: mean(rows.map(row => positive(row.heartRate)).filter(Number.isFinite)),
    sessions: rows.length,
  };
}

// direction: 1 = higher is better, -1 = lower is better, 0 = informative only.
const rowSpecs = [
  ['kmWeek', 'Distancia semanal', 'km', 1, 1], ['sessionsWeek', 'Sesiones por semana', '', 1, 1],
  ['kmSession', 'Distancia por sesión', 'km', 1, 1], ['longest', 'Sesión más larga', 'km', 1, 1],
  ['openWaterShare', 'Volumen en aguas abiertas', '%', 0, 1],
  ['poolPace', 'Ritmo en piscina', '/100 m', 0, -1], ['openWaterPace', 'Ritmo en aguas abiertas', '/100 m', 0, -1],
  ['dps', 'Distancia por brazada', 'm', 2, 1], ['swolf', 'SWOLF', '', 0, -1], ['heartRate', 'FC media', 'bpm', 0, 0],
];

export function periodComparison(activities, asOf = new Date(), days = 56) {
  const end = startOfDay(asOf);
  end.setDate(end.getDate() + 1);
  const middle = new Date(end), start = new Date(end);
  middle.setDate(middle.getDate() - days);
  start.setDate(start.getDate() - days * 2);
  const done = activities.filter(activity => localDate(activity.date) < end);
  const current = summarize(inWindow(done, middle, end), days);
  const previous = summarize(inWindow(done, start, middle), days);
  const rows = rowSpecs.map(([key, label, unit, digits, direction]) => {
    const now = current[key], before = previous[key];
    const delta = now != null && before != null ? now - before : null;
    const percent = delta != null && before ? delta / before * 100 : null;
    return { key, label, unit, digits, direction, current: now, previous: before, delta, percent,
      better: delta == null || direction === 0 || Math.abs(percent ?? delta) < 1 ? null : delta * direction > 0 };
  }).filter(row => row.current != null || row.previous != null);
  return { days, current, previous, rows };
}

export function monthlyLongest(activities, months = 12) {
  const byMonth = new Map();
  for (const activity of activities) {
    const date = localDate(activity.date);
    const distance = positive(activity.distance);
    if (Number.isNaN(date.getTime()) || !distance) continue;
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    const entry = byMonth.get(key) ?? { key, date, value: 0 };
    entry.value = Math.max(entry.value, distance / 1000);
    byMonth.set(key, entry);
  }
  return [...byMonth.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(-months)
    .map(({ key, date, value }) => ({ key, value, label: date.toLocaleDateString('es-ES', { month: 'short', year: '2-digit' }) }));
}

const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;
const es = (value, digits = 1) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: digits }).format(value);

// One sentence per chapter that states what changed and whether it is good news.
export function chapterHeadlines(comparison) {
  const row = key => comparison.rows.find(item => item.key === key);
  const weeks = comparison.days / 7;
  const lines = {};
  const pace = row('poolPace');
  lines.pace = pace?.delta == null ? 'Aún no hay suficientes sesiones de piscina en ambos periodos para comparar el ritmo.'
    : Math.abs(pace.delta) < 1 ? `Tu ritmo en piscina se mantiene estable en ${clock(pace.current)} /100 m.`
      : `Tu ritmo en piscina es ${es(Math.abs(pace.delta), 0)} s/100 m más ${pace.delta < 0 ? 'rápido' : 'lento'} que en las ${weeks} semanas anteriores (${clock(pace.previous)} → ${clock(pace.current)}).`;
  const dps = row('dps'), swolf = row('swolf');
  lines.technique = dps?.delta == null && swolf?.delta == null ? 'Faltan datos de brazadas para comparar la técnica entre periodos.'
    : [dps?.delta != null ? `DPS ${es(dps.current, 2)} m (${dps.percent >= 0 ? '+' : '−'}${es(Math.abs(dps.percent))}%)` : null,
      swolf?.delta != null ? `SWOLF ${es(swolf.current, 0)} (${swolf.delta <= 0 ? '' : '+'}${es(swolf.delta, 0)})` : null].filter(Boolean).join(' · ')
      + (dps?.better === true || swolf?.better === true ? ': nadas más eficiente.' : dps?.better === false || swolf?.better === false ? ': ojo, la eficiencia ha bajado.' : ': sin cambios claros.');
  const km = row('kmWeek'), session = row('kmSession');
  lines.volume = km?.current == null ? 'No hay sesiones recientes para valorar el volumen.'
    : `Nadas ${es(km.current)} km por semana${km.percent != null ? ` (${km.percent >= 0 ? '+' : '−'}${es(Math.abs(km.percent), 0)}% vs. periodo anterior)` : ''}, con ${es(session?.current ?? 0)} km de media por sesión.`;
  lines.relations = 'Cada punto es una sesión: busca qué métricas se mueven juntas antes de cambiar tu entrenamiento.';
  return lines;
}
