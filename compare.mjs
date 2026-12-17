import { pacing } from './record-insight.mjs';

const finite = value => Number.isFinite(value) ? value : null;
const es = (value, digits = 1) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: digits }).format(value);

// kind: 'rate' metrics compare across distances; 'absolute' ones only when both efforts cover the same distance.
// direction: 1 = higher wins, -1 = lower wins, 0 = informative only. pool: depends on the pool length.
export const compareMetrics = [
  ['Resultado', 'distance', 'Distancia', 'm', 0, 0, 'absolute'],
  ['Resultado', 'time', 'Tiempo del esfuerzo', 's', 0, -1, 'absolute'],
  ['Resultado', 'pace', 'Ritmo del récord', '/100 m', 1, -1, 'rate'],
  ['Ritmo', 'activePace', 'Ritmo en movimiento', '/100 m', 1, -1, 'rate'],
  ['Ritmo', 'fastest', 'Largo más rápido', '/100 m', 1, -1, 'rate'],
  ['Ritmo', 'slowest', 'Largo más lento', '/100 m', 1, -1, 'rate'],
  ['Ritmo', 'firstHalf', 'Ritmo 1.ª mitad', '/100 m', 1, -1, 'rate'],
  ['Ritmo', 'secondHalf', 'Ritmo 2.ª mitad', '/100 m', 1, -1, 'rate'],
  ['Ritmo', 'fade', 'Pérdida de ritmo (2.ª vs 1.ª)', '%', 1, -1, 'rate', 0.5],
  ['Técnica', 'dps', 'Distancia por brazada (DPS)', 'm', 2, 1, 'rate'],
  ['Técnica', 'strokesPer100', 'Brazadas por 100 m', '', 1, -1, 'rate'],
  ['Técnica', 'efficiency', 'Swim index', '', 2, 1, 'rate'],
  ['Técnica', 'spm', 'Cadencia (SPM)', 'brazadas/min', 1, 0, 'rate'],
  ['Técnica', 'tempo', 'Tempo', 's/brazada', 2, 0, 'rate'],
  ['Técnica', 'spl', 'Brazadas por largo', '', 1, -1, 'rate', 0, true],
  ['Técnica', 'swolf', 'SWOLF', '', 0, -1, 'rate', 0, true],
  ['Técnica', 'tpl', 'Tiempo por largo', 's', 1, -1, 'rate', 0, true],
  ['Continuidad', 'movingRatio', 'Activo / esfuerzo', '%', 0, 1, 'rate', 0.5],
  ['Continuidad', 'restPct', 'Descanso dentro del esfuerzo', '%', 1, -1, 'rate', 0.5],
  ['Continuidad', 'variation', 'Variación entre largos', '%', 1, -1, 'rate', 0.5],
  ['Continuidad', 'activeTime', 'Tiempo activo', 's', 0, 0, 'absolute'],
  ['Totales', 'strokes', 'Brazadas totales', '', 0, 0, 'absolute'],
  ['Totales', 'lengths', 'Largos', '', 0, 0, 'absolute'],
  ['Fisiología', 'heartRate', 'FC media', 'bpm', 0, 0, 'rate'],
  ['Fisiología', 'temperature', 'Temperatura media', '°C', 1, 0, 'rate'],
];

export function effortSeries(entry, lengths) {
  const { startSequence, endSequence } = entry.metrics ?? {};
  if (startSequence == null || endSequence == null) return [];
  let distance = 0;
  return lengths.filter(length => length.activityId === entry.id && length.active && length.sequence >= startSequence
    && length.sequence <= endSequence && length.distance > 0 && length.duration > 0)
    .sort((a, b) => a.sequence - b.sequence).map(length => {
      distance += length.distance;
      return { x: distance, pace: length.duration * 100 / length.distance, spl: length.strokes > 0 ? length.strokes : null,
        dps: length.strokes > 0 ? length.distance / length.strokes : null };
    });
}

export function effortTimeline(entry, lengths) {
  const m = entry.metrics ?? {};
  if (m.startSequence == null || m.endSequence == null) return [];
  const rows = lengths.filter(length => length.activityId === entry.id && length.active
    && length.sequence >= m.startSequence && length.sequence <= m.endSequence)
    .sort((a, b) => a.sequence - b.sequence);
  if (!rows.length || rows[0].sequence !== m.startSequence || rows.at(-1).sequence !== m.endSequence
    || (m.lengths != null && rows.length !== m.lengths)
    || rows.some(row => !Number.isFinite(row.start) || !Number.isFinite(row.distance) || !(row.distance > 0)
      || !Number.isFinite(row.duration) || !(row.duration > 0))) return [];
  const totalDistance = rows.reduce((sum, row) => sum + row.distance, 0);
  if (m.distance != null && (!Number.isFinite(m.distance) || Math.abs(totalDistance - m.distance) > 0.01)) return [];
  const origin = rows[0].start;
  let distance = 0, previousEnd = origin;
  const points = [];
  for (const row of rows) {
    const end = row.start + row.duration;
    if (row.start < previousEnd - 1 || end < previousEnd) return [];
    points.push({ from: distance, to: distance + row.distance, duration: row.duration,
      pace: row.duration * 100 / row.distance, start: row.start - origin, end: end - origin,
      gap: row.start - previousEnd });
    distance += row.distance;
    previousEnd = end;
  }
  return points;
}

function profile(entry, lengths) {
  const m = entry.metrics ?? {};
  const split = pacing(entry, lengths);
  const distance = finite(m.distance) ?? finite(entry.distance);
  const strokes = finite(m.strokes);
  return {
    distance, time: finite(entry.value), pace: finite(entry.pace), activePace: finite(m.activePace),
    fastest: split?.fastest ?? null, slowest: split?.slowest ?? null, firstHalf: split?.first ?? null,
    secondHalf: split?.second ?? null, fade: split?.difference ?? null, variation: split?.variation ?? null,
    dps: finite(m.dps), strokesPer100: strokes != null && distance ? strokes * 100 / distance : null,
    efficiency: finite(m.efficiency), spm: finite(m.spm), tempo: finite(m.tempo), spl: finite(m.spl),
    swolf: finite(m.swolf), tpl: finite(m.tpl),
    movingRatio: finite(m.movingRatio) == null ? null : m.movingRatio * 100,
    restPct: finite(m.elapsedTime) && finite(m.activeTime) != null ? Math.max(0, (m.elapsedTime - m.activeTime) / m.elapsedTime * 100) : null,
    activeTime: finite(m.activeTime), strokes, lengths: finite(m.lengths),
    heartRate: finite(m.heartRate), temperature: finite(m.temperature), poolLength: finite(m.poolLength),
  };
}

function judge(a, b, direction, tolerance) {
  if (direction === 0 || a == null || b == null) return { winner: null, share: null, points: false, diff: null };
  const difference = Math.abs(a - b);
  const reference = Math.max(Math.abs(a), Math.abs(b));
  const tie = tolerance ? difference < tolerance : reference === 0 || difference / reference < 0.01;
  const winner = tie ? 'tie' : (a - b) * direction > 0 ? 'a' : 'b';
  // Percentage-type metrics are compared in points, not as a ratio of two small percentages.
  return tolerance ? { winner, share: difference / 100, points: true, diff: difference }
    : { winner, share: reference ? difference / reference : 0, points: false, diff: difference };
}

const radarAxes = [
  ['Velocidad', 'pace', -1], ['DPS', 'dps', 1], ['Eficiencia', 'efficiency', 1],
  ['Continuidad', 'movingRatio', 1], ['Regularidad', 'variation', -1], ['Resistencia', 'fadeScore', -1],
];

export function compareEfforts(left, right, lengths = []) {
  const a = profile(left.entry, lengths), b = profile(right.entry, lengths);
  const sameDistance = a.distance != null && b.distance != null && Math.abs(a.distance - b.distance) / Math.max(a.distance, b.distance) < 0.02;
  const samePool = a.poolLength != null && a.poolLength === b.poolLength;
  const rows = compareMetrics.map(([group, key, label, unit, digits, direction, kind, tolerance, poolBound]) => {
    const comparable = (kind === 'rate' || sameDistance) && (!poolBound || samePool);
    const { winner, share, points, diff } = comparable ? judge(a[key], b[key], direction, tolerance) : { winner: null, share: null, points: false, diff: null };
    const top = Math.max(Math.abs(a[key] ?? 0), Math.abs(b[key] ?? 0));
    return { group, key, label, unit, digits, direction, a: a[key], b: b[key], winner, share, points, diff, comparable,
      barA: top && a[key] != null ? Math.abs(a[key]) / top : 0, barB: top && b[key] != null ? Math.abs(b[key]) / top : 0,
      note: kind === 'absolute' && !sameDistance ? 'Distancias distintas' : poolBound && !samePool ? 'Piscinas distintas' : null };
  }).filter(row => row.a != null || row.b != null);
  const wins = { a: 0, b: 0, tie: 0 };
  for (const row of rows) if (row.winner) wins[row.winner]++;

  const scored = { a: { ...a, fadeScore: a.fade == null ? null : 1 + Math.max(0, a.fade) }, b: { ...b, fadeScore: b.fade == null ? null : 1 + Math.max(0, b.fade) } };
  const radar = radarAxes.map(([label, key, direction]) => {
    const x = scored.a[key], y = scored.b[key];
    if (x == null || y == null || x <= 0 || y <= 0) return null;
    const best = direction === 1 ? Math.max(x, y) : Math.min(x, y);
    const score = value => Math.round((direction === 1 ? value / best : best / value) * 100);
    return { label, a: score(x), b: score(y), rawA: x, rawB: y };
  }).filter(Boolean);

  const lead = side => rows.filter(row => row.winner === side && row.share > 0.02 && !['distance', 'time'].includes(row.key))
    .sort((p, q) => q.share - p.share).slice(0, 3).map(row => `${row.label.toLowerCase()} (${row.points ? `${es(row.diff, 1)} pp` : `${es(row.share * 100, 0)} %`})`);
  const parts = [];
  for (const [side, name] of [['a', left.label], ['b', right.label]]) {
    if (wins[side]) parts.push(`${name} gana en ${wins[side]} métricas${lead(side).length ? `, sobre todo en ${lead(side).join(', ')}` : ''}`);
  }
  const verdict = wins.a + wins.b === 0 ? 'No hay métricas comparables con ganador claro entre estos dos esfuerzos.'
    : `${parts.join('. ')}${wins.tie ? `. ${wins.tie} empatan` : ''}.`;
  return {
    a, b, rows, wins, radar, verdict, sameDistance, samePool,
    series: { a: effortSeries(left.entry, lengths), b: effortSeries(right.entry, lengths) },
    timelines: { a: effortTimeline(left.entry, lengths), b: effortTimeline(right.entry, lengths) },
  };
}
