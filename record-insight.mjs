import { localDate, strokeTempo } from './analytics.mjs';

const finite = value => Number.isFinite(value) ? value : null;
const es = (value, digits = 1) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: digits }).format(value);
const signed = (value, digits = 1) => `${Math.abs(value) < 0.5 * 10 ** -digits ? '' : value > 0 ? '+' : '−'}${es(Math.abs(value), digits)}`;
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
    dps: finite(m.dps), spm: finite(m.spm), tempo: finite(m.tempo), spl: finite(m.spl), swolf: finite(m.swolf),
    activePace: finite(m.activePace), movingRatio: finite(m.movingRatio),
    heartRate: finite(m.heartRate), distance: finite(m.distance),
    active: finite(m.activeTime),
    rest: !openWater && finite(m.elapsedTime) != null && finite(m.activeTime) != null
      ? Math.max(0, m.elapsedTime - m.activeTime) : null,
  };
}

// direction: 1 = higher is better, -1 = lower is better, 0 = informative only.
const poolSpecs = [
  ['dps', 'Distancia por brazada (DPS)', 'm/brazada', 2, 1], ['spm', 'Cadencia (SPM)', 'brazadas/min', 1, 0],
  ['tempo', 'Tempo', 's/brazada', 2, 0],
  ['spl', 'Brazadas por largo', '', 1, -1], ['activePace', 'Ritmo en movimiento', 's/100 m', 1, -1],
  ['rest', 'Descanso dentro del esfuerzo', 's', 0, -1], ['swolf', 'SWOLF', '', 0, -1],
];
const openWaterSpecs = [
  ['activePace', 'Ritmo en movimiento', 's/100 m', 1, -1], ['dps', 'Distancia por brazada (DPS)', 'm/brazada', 2, 1],
  ['spm', 'Cadencia (SPM)', 'brazadas/min', 1, 0], ['tempo', 'Tempo', 's/brazada', 2, 0],
  ['movingRatio', 'Proporción en movimiento', '%', 0, 1],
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
  const distance = rows.reduce((sum, row) => sum + row.distance, 0);
  if (rows.length < 4 || (entry.metrics?.lengths != null && rows.length !== entry.metrics.lengths)
    || (entry.metrics?.distance != null && Math.abs(distance - entry.metrics.distance) > 0.01)) return null;
  const halves = [{ distance: 0, duration: 0, strokes: 0 }, { distance: 0, duration: 0, strokes: 0 }];
  const hasStrokes = rows.every(row => Number.isFinite(row.strokes) && row.strokes >= 0);
  let covered = 0, interpolated = false;
  for (const row of rows) {
    const firstDistance = Math.max(0, Math.min(row.distance, distance / 2 - covered));
    if (firstDistance > 0 && firstDistance < row.distance) interpolated = true;
    for (const [index, portion] of [firstDistance, row.distance - firstDistance].entries()) {
      const fraction = portion / row.distance;
      halves[index].distance += portion;
      halves[index].duration += row.duration * fraction;
      if (hasStrokes) halves[index].strokes += row.strokes * fraction;
    }
    covered += row.distance;
  }
  const halfStats = half => {
    const spm = hasStrokes && half.strokes > 0 ? half.strokes * 60 / half.duration : null;
    return { pace: half.duration * 100 / half.distance, spm, tempo: strokeTempo(spm),
      dps: hasStrokes && half.strokes > 0 ? half.distance / half.strokes : null };
  };
  const firstStats = halfStats(halves[0]), secondStats = halfStats(halves[1]);
  const first = firstStats.pace, second = secondStats.pace;
  const paces = rows.map(row => row.duration * 100 / row.distance);
  const mean = paces.reduce((sum, value) => sum + value, 0) / paces.length;
  const deviation = Math.sqrt(paces.reduce((sum, value) => sum + (value - mean) ** 2, 0) / paces.length);
  const difference = (second / first - 1) * 100;
  return {
    first, second, firstStats, secondStats, interpolated, difference, variation: deviation / mean * 100,
    fastest: Math.min(...paces), slowest: Math.max(...paces),
    shape: difference <= -1.5 ? 'negative' : difference >= 1.5 ? 'positive' : 'even',
    text: difference <= -1.5 ? `Segunda mitad ${es(Math.abs(difference))}% más rápida: reparto negativo, de menos a más.`
      : difference >= 1.5 ? `Segunda mitad ${es(difference)}% más lenta.`
        : 'Ritmos similares entre ambas mitades (diferencia inferior al 1,5%).',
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
  const before = previous ? measures(previous, openWater) : null;
  const samePool = !openWater && entry.metrics?.poolLength > 0 && entry.metrics.poolLength === previous?.metrics?.poolLength;
  const comparableSpecs = specs.filter(([key]) => !['spl', 'swolf'].includes(key) || samePool);
  const drivers = previous ? compare(now, before, comparableSpecs, previous.value) : [];
  const others = entries.filter(other => other !== entry);
  const typicalMeasures = Object.fromEntries(Object.keys(now).map(key => [key, median(others
    .filter(other => !['spl', 'swolf'].includes(key) || (entry.metrics?.poolLength > 0 && entry.metrics.poolLength === other.metrics?.poolLength))
    .map(other => measures(other, openWater)[key]))]));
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
      const paceChange = paceGain > 0 ? `bajó ${es(paceGain)} s/100 m` : paceGain < 0
        ? `subió ${es(-paceGain)} s/100 m` : 'se mantuvo';
      headline = `Récord por tiempo en movimiento. El ritmo ${paceChange} respecto al récord del ${dayLabel(previous.date)} (${clock(previous.pace)} → ${clock(entry.pace)} /100 m); las distancias pueden diferir.`;
      const lead = drivers.find(driver => driver.key !== 'activePace' && driver.key !== 'distance');
      if (lead) headline += ` Lo más distinto: ${lead.text.toLowerCase()}.`;
    } else {
      headline = `Rebajó ${span(gain)} (${es(gain / previous.value * 100)}%) el récord del ${dayLabel(previous.date)}.`;
      const activeGain = before.active != null && now.active != null ? before.active - now.active : null;
      const restGain = before.rest != null && now.rest != null ? before.rest - now.rest : null;
      if (activeGain != null && activeGain >= 1) {
        parts.push(`nadó ${es(activeGain, 0)} s más rápido en movimiento`);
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
    drivers, typical, pacing: split, headline, context: context.filter(Boolean),
    comparison: previous ? { now, before, samePool } : null,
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
  const lines = [];
  for (const [key, label, unit, digits] of [
    ['dps', 'DPS', 'm/brazada', 2], ['spm', 'Frecuencia de brazada (SPM)', 'brazadas/min', 1],
    ['tempo', 'Tempo', 's/brazada', 2], ['spl', 'SPL', 'brazadas/largo', 1],
  ]) {
    const pairs = comparable.filter(item => item.comparison && (key !== 'spl' || item.comparison.samePool)
      && item.comparison.before[key] > 0 && item.comparison.now[key] > 0);
    if (!pairs.length) continue;
    const changes = pairs.map(({ comparison }) => comparison.now[key] - comparison.before[key]);
    const up = pairs.filter(({ comparison }) => comparison.now[key] / comparison.before[key] >= 1.01).length;
    const down = pairs.filter(({ comparison }) => comparison.now[key] / comparison.before[key] <= 0.99).length;
    const stable = pairs.length - up - down;
    const example = pairs.filter(item => item.distanceLabel).sort((a, b) =>
      Math.abs(b.comparison.now[key] / b.comparison.before[key] - 1) - Math.abs(a.comparison.now[key] / a.comparison.before[key] - 1))[0];
    const exampleText = example && Math.abs(example.comparison.now[key] / example.comparison.before[key] - 1) >= 0.01
      ? ` Mayor cambio: ${example.distanceLabel}, ${es(example.comparison.before[key], digits)} → ${es(example.comparison.now[key], digits)}.` : '';
    lines.push({ key, total: pairs.length,
      text: `${label}: mediana ${signed(median(changes), digits)} ${unit}; sube en ${up}, baja en ${down} y apenas cambia en ${stable} de ${pairs.length} ${pairs.length === 1 ? 'comparación' : 'comparaciones'}${key === 'spl' ? ' en piscinas de igual longitud' : ''}.${exampleText}` });
  }
  const splits = insights.filter(item => item?.pacing).map(item => item.pacing);
  if (splits.length) {
    const faster = splits.filter(split => split.shape === 'negative').length;
    const slower = splits.filter(split => split.shape === 'positive').length;
    const even = splits.length - faster - slower;
    lines.push({ key: 'pacing', total: splits.length,
      text: `Reparto: la segunda mitad fue más rápida en ${faster}, más lenta en ${slower} y similar en ${even} de ${splits.length} marcas; diferencia mediana ${signed(median(splits.map(split => split.difference)))}% de ritmo (2.ª frente a 1.ª, sin descansos).` });
  }
  return lines;
}

export function assessRecord(entry, category, records) {
  const match = /^(\d+)m (.+)$/.exec(category);
  if (!match || !(entry.pace > 0) || !(entry.value > 0)) return null;
  const peers = (records[category] ?? []).filter(other => String(other.id) !== String(entry.id)
    && other.value > 0 && other.pace > 0);
  const typical = median(peers.map(other => other.pace));
  if (peers.length >= 2 && entry.pace * 100 <= typical * 75) {
    return { kind: 'doubtful', reason: `Ritmo al menos un 25% más rápido que la mediana de ${peers.length} sesiones de esta distancia.` };
  }
  const distance = Number(match[1]);
  const longer = Object.entries(records).flatMap(([key, entries]) => {
    const other = /^(\d+)m (.+)$/.exec(key);
    if (!other || other[2] !== match[2] || Number(other[1]) < distance * 1.25
      || Number(other[1]) > distance * 4 || !Array.isArray(entries)) return [];
    return entries.filter(item => String(item.id) !== String(entry.id) && item.pace > 0)
      .map(item => ({ distance: Number(other[1]), pace: item.pace }));
  }).sort((a, b) => a.pace - b.pace);
  const reference = longer[0];
  if (!reference) return null;
  if (entry.pace * 100 < reference.pace * 65) {
    return { kind: 'doubtful', reason: `Ritmo más de un 35% más rápido que tu mejor referencia independiente de ${reference.distance} m.` };
  }
  if (records[category]?.[0] === entry && entry.pace * 100 > reference.pace * 115) {
    return { kind: 'improvable', reason: `Ritmo más de un 15% más lento que tu mejor referencia independiente de ${reference.distance} m.` };
  }
  return null;
}
