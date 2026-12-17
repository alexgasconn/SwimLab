import { localDate } from './analytics.mjs';

const finite = value => Number.isFinite(value) ? value : null;
const es = (value, digits = 1) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: digits }).format(value);
const signed = (value, digits = 1) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${es(Math.abs(value), digits)}`;
const dayLabel = date => localDate(date).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const dayCount = (from, to) => Math.round((localDate(to) - localDate(from)) / 86400000);
const median = values => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

export function span(seconds) {
  return seconds < 60 ? `${es(seconds, 1)} s` : clock(seconds);
}

export function clock(seconds) {
  if (!Number.isFinite(seconds)) return '--';
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600), minutes = Math.floor(total % 3600 / 60), rest = total % 60;
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
    : `${minutes}:${String(rest).padStart(2, '0')}`;
}

function measures(entry, openWater) {
  const m = entry.metrics ?? {};
  return {
    dps: finite(m.dps), spm: finite(m.spm), spl: finite(m.spl), swolf: finite(m.swolf),
    activePace: finite(m.activePace), movingRatio: finite(m.movingRatio),
    heartRate: finite(m.heartRate), distance: finite(m.distance),
    active: finite(m.activeTime),
    rest: !openWater && finite(m.elapsedTime) != null && finite(m.activeTime) != null
      ? Math.max(0, m.elapsedTime - m.activeTime) : null,
  };
}

// direction: 1 = higher is better, -1 = lower is better, 0 = informative only.
const poolSpecs = [
  ['dps', 'Distancia por brazada', 'm', 2, 1], ['spm', 'Cadencia', 'brazadas/min', 1, 0],
  ['spl', 'Brazadas por largo', '', 1, -1], ['activePace', 'Ritmo en movimiento', 's/100 m', 1, -1],
  ['rest', 'Descanso dentro del esfuerzo', 's', 0, -1], ['swolf', 'SWOLF', '', 0, -1],
];
const openWaterSpecs = [
  ['activePace', 'Ritmo en movimiento', 's/100 m', 1, -1], ['dps', 'Distancia por brazada', 'm', 2, 1],
  ['spm', 'Cadencia', 'brazadas/min', 1, 0], ['movingRatio', 'Proporción en movimiento', '%', 0, 1],
  ['heartRate', 'Frecuencia cardiaca', 'bpm', 0, 0], ['distance', 'Distancia real', 'm', 0, 0],
];

function compare(current, reference, specs, referenceTime) {
  const drivers = [];
  for (const [key, label, unit, digits, direction] of specs) {
    const now = current[key], before = reference[key];
    if (now == null || before == null) continue;
    const scale = key === 'movingRatio' ? 100 : 1;
    const change = now - before;
    const salience = key === 'rest' ? (referenceTime ? Math.abs(change) / referenceTime * 100 : 0)
      : before ? Math.abs(change / before) * 100 : 0;
    const threshold = key === 'rest' ? 0.5 : 1;
    if (salience < threshold) continue;
    const relative = key === 'rest' ? null : change / Math.abs(before) * 100;
    drivers.push({
      key, label, unit, now: now * scale, before: before * scale, change: change * scale, relative, salience, digits,
      better: direction === 0 ? null : change * direction > 0,
      text: `${label}: ${es(before * scale, digits)} → ${es(now * scale, digits)}${unit ? ` ${unit}` : ''}`
        + `${relative == null ? ` (${signed(change, 0)} s)` : ` (${signed(relative)}%)`}`,
    });
  }
  return drivers.sort((a, b) => b.salience - a.salience);
}

export function pacing(entry, lengths) {
  const { startSequence, endSequence } = entry.metrics ?? {};
  if (startSequence == null || endSequence == null) return null;
  const rows = lengths.filter(length => length.activityId === entry.id && length.active
    && length.sequence >= startSequence && length.sequence <= endSequence
    && length.distance > 0 && length.duration > 0)
    .sort((a, b) => a.sequence - b.sequence);
  if (rows.length < 4) return null;
  const half = Math.floor(rows.length / 2);
  const paceOf = list => list.reduce((sum, row) => sum + row.duration, 0) * 100 / list.reduce((sum, row) => sum + row.distance, 0);
  const first = paceOf(rows.slice(0, half)), second = paceOf(rows.slice(rows.length - half));
  const paces = rows.map(row => row.duration * 100 / row.distance);
  const mean = paces.reduce((sum, value) => sum + value, 0) / paces.length;
  const deviation = Math.sqrt(paces.reduce((sum, value) => sum + (value - mean) ** 2, 0) / paces.length);
  const difference = (second / first - 1) * 100;
  return {
    first, second, difference, variation: deviation / mean * 100,
    fastest: Math.min(...paces), slowest: Math.max(...paces),
    shape: difference <= -1.5 ? 'negative' : difference >= 1.5 ? 'positive' : 'even',
    text: difference <= -1.5 ? `Segunda mitad ${es(Math.abs(difference))}% más rápida: reparto negativo, de menos a más.`
      : difference >= 1.5 ? `Segunda mitad ${es(difference)}% más lenta: salida fuerte y desgaste final.`
        : 'Reparto uniforme: ambas mitades al mismo ritmo.',
  };
}

function volumeBefore(activities, date, days = 28) {
  const end = localDate(date), start = new Date(end);
  start.setDate(start.getDate() - days);
  const rows = activities.filter(activity => {
    const when = localDate(activity.date);
    return when >= start && when < end && activity.distance > 0;
  });
  return { km: rows.reduce((sum, activity) => sum + activity.distance / 1000, 0), sessions: rows.length };
}

function recordAt(entries, entry) {
  const when = localDate(entry.date).getTime();
  return entries.filter(other => other !== entry && localDate(other.date).getTime() < when)
    .reduce((best, other) => !best || other.value < best.value ? other : best, null);
}

export function explainRecord(entry, entries, { lengths = [], activities = [], openWater = false } = {}) {
  const best = entries.reduce((minimum, item) => !minimum || item.value < minimum.value ? item : minimum, null);
  const previous = recordAt(entries, entry);
  const specs = openWater ? openWaterSpecs : poolSpecs;
  const now = measures(entry, openWater);
  const wasRecord = !previous || entry.value < previous.value;
  const drivers = previous ? compare(now, measures(previous, openWater), specs, previous.value) : [];
  const others = entries.filter(other => other !== entry);
  const typicalMeasures = Object.fromEntries(Object.keys(now).map(key => [key, median(others.map(other => measures(other, openWater)[key]))]));
  const typical = others.length >= 2 ? compare(now, typicalMeasures, specs, median(others.map(other => other.value))).slice(0, 3) : [];
  const split = openWater ? null : pacing(entry, lengths);

  const parts = [];
  let headline;
  if (!previous) {
    headline = 'Primera marca registrada en esta distancia: queda como referencia para medir mejoras.';
  } else if (wasRecord) {
    const gain = previous.value - entry.value;
    if (openWater) {
      const paceGain = previous.pace - entry.pace;
      headline = `Mejoró el ritmo ${es(paceGain)} s/100 m respecto al récord del ${dayLabel(previous.date)} (${clock(previous.pace)} → ${clock(entry.pace)} /100 m).`;
      const lead = drivers.find(driver => driver.key !== 'activePace' && driver.key !== 'distance');
      if (lead) headline += ` Lo más distinto: ${lead.text.toLowerCase()}.`;
    } else {
      headline = `Rebajó ${span(gain)} (${es(gain / previous.value * 100)}%) el récord del ${dayLabel(previous.date)}.`;
      const before = measures(previous, false);
      const activeGain = before.active != null && now.active != null ? before.active - now.active : null;
      const restGain = before.rest != null && now.rest != null ? before.rest - now.rest : null;
      const logSpeed = before.dps && now.dps && before.spm && now.spm
        ? Math.log(now.dps / before.dps) + Math.log(now.spm / before.spm) : null;
      const dpsShare = logSpeed && Math.abs(logSpeed) > 1e-4 ? Math.log(now.dps / before.dps) / logSpeed : null;
      if (activeGain != null && activeGain >= 1) {
        const why = dpsShare == null ? '' : dpsShare >= 0.65 ? `, sobre todo con más recorrido por brazada (DPS ${signed((now.dps / before.dps - 1) * 100)}%)`
          : dpsShare <= 0.35 ? `, sobre todo con más cadencia (${signed(now.spm - before.spm)} brazadas/min)`
            : ', combinando más DPS y más cadencia';
        parts.push(`nadó ${es(activeGain, 0)} s más rápido en movimiento${why}`);
      } else if (activeGain != null && activeGain <= -1) {
        parts.push(`nadó ${es(-activeGain, 0)} s más lento en movimiento`);
      }
      if (restGain != null && Math.abs(restGain) >= 1) {
        parts.push(restGain > 0 ? `descansó ${es(restGain, 0)} s menos dentro del esfuerzo` : `descansó ${es(-restGain, 0)} s más`);
      }
      if (parts.length) headline += ` ${parts.join(' y ').replace(/^./, letter => letter.toUpperCase())}.`;
    }
  } else {
    headline = `Quedó a ${openWater ? `${es(entry.pace - previous.pace)} s/100 m` : span(entry.value - previous.value)} del récord de entonces (${dayLabel(previous.date)}).`;
  }

  const context = [];
  if (!openWater && entry.metrics?.startSequence != null) {
    const prior = lengths.filter(length => length.activityId === entry.id && length.active
      && length.sequence < entry.metrics.startSequence && length.distance > 0).reduce((sum, length) => sum + length.distance, 0);
    context.push(prior > 0 ? `Llegó tras ${es(prior, 0)} m previos en la sesión.` : 'Hecho en fresco, desde el primer largo.');
  }
  if (entry.sessionDistance) context.push(`Sesión de ${es(entry.sessionDistance / 1000, 2)} km${entry.name ? ` · ${entry.name}` : ''}.`);
  if (previous && wasRecord) {
    const between = entries.filter(other => other !== entry && localDate(other.date) > localDate(previous.date)
      && localDate(other.date) < localDate(entry.date)).length;
    context.push(`${between ? `${between} intentos` : 'Primer intento'} en los ${es(dayCount(previous.date, entry.date), 0)} días desde el récord anterior.`);
    if (activities.length) {
      const now28 = volumeBefore(activities, entry.date), before28 = volumeBefore(activities, previous.date);
      if (now28.sessions && before28.sessions) {
        context.push(`Venía de ${es(now28.km)} km en 28 días (${es(now28.sessions, 0)} sesiones), frente a ${es(before28.km)} km antes del récord anterior.`);
      }
    }
  }
  if (openWater && now.heartRate) context.push(`FC media de ${es(now.heartRate, 0)} bpm.`);
  if (!wasRecord || entry !== best) {
    context.push(entry === best ? '' : `A ${span(entry.value - best.value)} del mejor registro actual.`);
  }

  return {
    id: entry.id, date: entry.date, value: entry.value, pace: entry.pace, wasRecord, isBest: entry === best,
    previous: previous ? { id: previous.id, date: previous.date, value: previous.value, pace: previous.pace } : null,
    drivers: drivers.slice(0, 4), typical, pacing: split, headline, context: context.filter(Boolean),
  };
}

export function recordProgression(entries, options = {}) {
  const ordered = [...entries].sort((a, b) => localDate(a.date) - localDate(b.date) || a.value - b.value);
  const steps = [];
  let best = null;
  for (const entry of ordered) {
    if (best && entry.value >= best.value) continue;
    steps.push({ entry, previous: best, gain: best ? best.value - entry.value : null,
      insight: best ? explainRecord(entry, entries, options) : null });
    best = entry;
  }
  return steps;
}

export function recordPatterns(insights) {
  const comparable = insights.filter(item => item?.previous && item.wasRecord);
  if (!comparable.length) return [];
  const count = (key, better) => comparable.filter(item => item.drivers.some(driver => driver.key === key && driver.better === better)).length;
  const cadence = key => comparable.filter(item => item.drivers.some(driver => driver.key === key && driver.change > 0)).length;
  const total = comparable.length;
  const lines = [
    [count('dps', true), `más recorrido por brazada (DPS)`],
    [cadence('spm'), 'más cadencia'],
    [count('rest', true), 'menos descanso dentro del esfuerzo'],
    [count('activePace', true), 'mejor ritmo en movimiento'],
  ].filter(([hits]) => hits > 0).sort((a, b) => b[0] - a[0]);
  return lines.slice(0, 3).map(([hits, text]) => ({ hits, total, text: `${hits} de ${total} récords actuales llegaron con ${text} respecto al anterior.` }));
}
