export const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
export const nonnegative = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
export const divide = (a, b) => a != null && b > 0 ? a / b : null;
export const strokeTempo = spm => {
  const rate = positive(spm);
  const tempo = rate == null ? null : 60 / rate;
  return positive(tempo);
};
export function metricRating(value, min, max, direction) {
  if (![value, min, max].every(Number.isFinite) || max <= min || !['higher', 'lower'].includes(direction)) return null;
  // Ignore floating-point noise in otherwise identical columns.
  if (max - min <= Number.EPSILON * Math.max(1, Math.abs(min), Math.abs(max)) * 8) return null;
  const position = (value - min) / (max - min);
  const score = direction === 'higher' ? position : 1 - position;
  return score >= 2 / 3 ? 'good' : score <= 1 / 3 ? 'poor' : 'medium';
}
export const localDate = value => new Date(typeof value === 'string' ? value.replace(' ', 'T') : NaN);
export const dateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export function deriveMetrics(activity) {
  const spm = divide(activity.strokes == null ? null : activity.strokes * 60, activity.movingTime);
  return {
    ...activity,
    pace: divide(activity.movingTime == null ? null : activity.movingTime * 100, activity.distance),
    movingRatio: divide(activity.movingTime, activity.elapsedTime),
    spm,
    tempo: strokeTempo(spm),
    spl: divide(activity.strokes, activity.lengths),
    dps: divide(activity.distance, activity.strokes),
    tpl: divide(activity.movingTime, activity.lengths),
    lpm: divide(activity.lengths == null ? null : activity.lengths * 60, activity.movingTime),
  };
}

const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  return n ? (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2 : null;
};

export function openWaterSplits(activity, records = []) {
  const runs = [];
  let run = [], previous = null, highWater = -Infinity, latestTime = -Infinity, movingTime = 0;
  const flush = () => { if (run.length) runs.push(run); run = []; movingTime = 0; };
  for (const record of records) {
    if (!Number.isFinite(record.timestamp) || nonnegative(record.distance) == null) {
      flush(); previous = null; continue;
    }
    if (record.timestamp <= latestTime) {
      flush(); previous = null; continue;
    }
    latestTime = record.timestamp;
    if (record.distance < highWater) {
      flush(); previous = null; continue;
    }
    highWater = record.distance;
    if (previous && record.distance > previous.distance) movingTime += record.timestamp - previous.timestamp;
    run.push({ distance: record.distance, timestamp: movingTime });
    previous = record;
  }
  flush();
  const byDistance = new Map();
  if (activity.type === 'open_water') for (const [runIndex, samples] of runs.entries()) {
    const boundaries = new Map();
    for (const sample of samples) {
      if (sample.distance % 250 === 0 && !boundaries.has(sample.distance)) boundaries.set(sample.distance, sample.timestamp);
    }
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1], b = samples[i];
      for (let distance = (Math.floor(a.distance / 250) + 1) * 250; distance <= b.distance; distance += 250) {
        if (!boundaries.has(distance)) boundaries.set(distance,
          a.timestamp + (b.timestamp - a.timestamp) * (distance - a.distance) / (b.distance - a.distance));
      }
    }
    for (const [distance, end] of boundaries) {
      const start = boundaries.get(distance - 250);
      if (distance <= 0 || start == null || end <= start ||
        (positive(activity.distance) != null && distance > activity.distance)) continue;
      if (!byDistance.has(distance)) byDistance.set(distance, { distance, duration: end - start, pace: (end - start) / 2.5, runIndex });
    }
  }
  const splits = [...byDistance.values()].sort((a, b) => a.distance - b.distance);
  const baseline = byDistance.has(250) && byDistance.has(500) && byDistance.get(250).runIndex === byDistance.get(500).runIndex
    ? (byDistance.get(250).duration + byDistance.get(500).duration) / 5 : null;
  for (const split of splits) split.degradation = baseline == null ? null : (split.pace / baseline - 1) * 100;
  const changes = splits.flatMap((split, i) => i && split.distance - splits[i - 1].distance === 250 &&
    split.runIndex === splits[i - 1].runIndex
    ? [{ distance: split.distance, delta: split.pace - splits[i - 1].pace }] : []);
  const meanPace = splits.length ? splits.reduce((sum, split) => sum + split.pace, 0) / splits.length : null;
  const variability = meanPace == null || splits.length < 2 ? null
    : Math.sqrt(splits.reduce((sum, split) => sum + (split.pace - meanPace) ** 2, 0) / splits.length) / meanPace * 100;
  const blocks = splits.flatMap(split => {
    if (split.distance % 500) return [];
    const first = byDistance.get(split.distance - 250);
    if (!first || first.runIndex !== split.runIndex) return [];
    const pace = (first.duration + split.duration) / 5;
    return [{ distance: split.distance, pace, degradation: baseline == null ? null : (pace / baseline - 1) * 100 }];
  });
  return { activity, splits, baseline, blocks, meanPace, variability,
    consistency: changes.length ? changes.reduce((sum, change) => sum + Math.abs(change.delta), 0) / changes.length : null,
    firstSlowdown: splits.find(split => split.distance > 500 && split.degradation > 0)?.distance ?? null,
    accelerations: changes.filter(change => change.delta < 0).map(change => change.distance),
    recoveries: changes.filter((change, i) => change.delta < 0 && i > 0 &&
      changes[i - 1].delta > 0 && change.distance - changes[i - 1].distance === 250).map(change => change.distance),
  };
}

function summarizeLengths(rows) {
  const count = rows.length;
  const total = (key, valid) => count && rows.every(row => valid(row[key]) != null)
    ? rows.reduce((sum, row) => sum + row[key], 0) : null;
  const distance = total('distance', positive);
  const duration = total('duration', positive);
  const strokes = total('strokes', nonnegative);
  const timerTime = total('timerTime', nonnegative);
  const hrSamples = rows.reduce((sum, row) => sum + (row.hrSamples ?? 0), 0);
  const dps = divide(distance, strokes);
  const spm = divide(strokes == null ? null : strokes * 60, duration);
  return { distance, duration, metrics: {
    strokes, timerTime, dps, spl: divide(strokes, count),
    spm, tempo: strokeTempo(spm),
    swolf: strokes == null || duration == null ? null : (duration + strokes) / count,
    tpl: divide(duration, count), lpm: divide(count * 60, duration),
    efficiency: dps == null || duration == null ? null : distance / duration * dps,
    heartRate: divide(rows.reduce((sum, row) => sum + (row.heartRate ?? 0) * (row.hrSamples ?? 0), 0), hrSamples),
    hrSamples,
  } };
}

export function activityAnalysis(activity, lengths = [], records = []) {
  const samples = records.filter(r => Number.isFinite(r.timestamp)).sort((a, b) => a.timestamp - b.timestamp);
  let activeIndex = 0;
  const rows = lengths.filter(l => l.activityId === activity.id).sort((a, b) => a.sequence - b.sequence).map(l => {
    const duration = positive(l.duration);
    const distance = l.active ? positive(l.distance) : null;
    const strokes = l.active ? nonnegative(l.strokes) : null;
    const spm = duration && strokes != null ? strokes * 60 / duration : null;
    const end = Number.isFinite(l.start) && duration ? l.start + duration : null;
    const hr = end == null ? [] : samples.filter(r => r.timestamp >= l.start && r.timestamp < end && positive(r.heartRate));
    return { ...l, index: l.active ? ++activeIndex : null, end,
      pace: duration && distance ? duration * 100 / distance : null,
      swolf: duration && strokes != null ? duration + strokes : null,
      dps: distance && strokes > 0 ? distance / strokes : null, spl: strokes,
      spm, tempo: strokeTempo(spm),
      lpm: duration && distance ? 60 / duration : null,
      heartRate: hr.length ? hr.reduce((sum, r) => sum + r.heartRate, 0) / hr.length : null, hrSamples: hr.length };
  });
  const active = rows.filter(r => r.active && r.pace != null);
  const blocks = [];
  let block = null;
  for (const row of rows) {
    if (!row.active) { block = null; continue; }
    if (!block) {
      block = { number: blocks.length + 1, stroke: row.stroke, mixed: false, rows: [], gaps: [] };
      blocks.push(block);
    }
    if (row.stroke !== block.stroke) block.mixed = true;
    block.rows.push(row);
  }
  for (const b of blocks) {
    Object.assign(b, summarizeLengths(b.rows));
    b.pace = divide(b.duration == null ? null : b.duration * 100, b.distance);
    b.start = b.rows[0].start;
    b.end = b.rows.at(-1).end;
    b.elapsed = Number.isFinite(b.start) && b.end != null && b.end >= b.start ? b.end - b.start : null;
  }
  const timed = rows.filter(r => Number.isFinite(r.start) && r.end != null);
  const starts = [...timed.map(r => r.start), ...samples.map(r => r.timestamp)];
  const origin = starts.length ? starts.reduce((min, value) => Math.min(min, value), Infinity) : null;
  const blockByFirst = new Map(blocks.map(b => [b.rows[0], b]));
  const blockByRow = new Map(blocks.flatMap(b => b.rows.map(row => [row, b])));
  const intervals = [];
  let latestEnd = null;
  for (const row of rows) {
    if (Number.isFinite(row.start) && latestEnd != null && row.start - latestEnd > 15) {
      const gap = { kind: 'gap', start: latestEnd, duration: row.start - latestEnd };
      const containingBlock = blockByRow.get(row);
      if (containingBlock && row !== containingBlock.rows[0]) containingBlock.gaps.push(gap);
      else intervals.push(gap);
    }
    if (blockByFirst.has(row)) intervals.push({ ...blockByFirst.get(row), kind: 'swim' });
    if (!row.active) intervals.push({ kind: 'rest', start: row.start, duration: positive(row.duration) });
    latestEnd = row.end != null ? Math.max(latestEnd ?? row.end, row.end) : null;
  }
  const heartRates = samples.map(r => positive(r.heartRate)).filter(v => v != null);
  const hrGaps = samples.slice(1).map((r, i) => r.timestamp - samples[i].timestamp).filter(v => v > 0);
  const warnings = [];
  const invalid = rows.filter(r => r.active && r.pace == null).length;
  if (invalid) warnings.push(`${invalid} active lengths have missing distance or duration and cannot enter pace analysis.`);
  if (timed.length !== rows.length && rows.length) warnings.push(`${rows.length - timed.length} lengths lack valid timing; they are omitted from the time ribbon and HR alignment.`);
  if (timed.some((r, i) => i && r.start < timed[i - 1].end - 0.5)) warnings.push('FIT length intervals overlap; check sensor recording. Sets remain grouped until a recorded rest.');
  if (activity.type === 'pool' && active.length && Math.abs(active.reduce((sum, r) => sum + r.distance, 0) - activity.distance) > Math.max(2, activity.distance * 0.02)) {
    warnings.push('Recorded length distance differs from the session summary; length charts use FIT lengths, not rescaled values.');
  }
  return { rows, active, blocks, intervals, timed, samples, origin, warnings,
    hr: { count: heartRates.length, min: heartRates.length ? heartRates.reduce((a, b) => Math.min(a, b)) : null,
      max: heartRates.length ? heartRates.reduce((a, b) => Math.max(a, b)) : null, median: median(heartRates),
      gapLimit: Math.max(15, (median(hrGaps) ?? 5) * 3) } };
}

export function lengthTrend(rows, metric) {
  const values = rows.filter(r => Number.isFinite(r[metric]));
  if (values.length < 8) return { n: values.length, first: null, last: null, change: null };
  const count = Math.floor(values.length / 4);
  const first = median(values.slice(0, count).map(r => r[metric]));
  const last = median(values.slice(-count).map(r => r[metric]));
  return { n: values.length, first, last, change: first !== 0 ? (last / first - 1) * 100 : null };
}

export function lengthCorrelation(rows, xKey, yKey) {
  const pairs = rows.filter(r => Number.isFinite(r[xKey]) && Number.isFinite(r[yKey]));
  if (pairs.length < 5) return { n: pairs.length, r: null, slope: null, intercept: null };
  const meanX = pairs.reduce((sum, p) => sum + p[xKey], 0) / pairs.length;
  const meanY = pairs.reduce((sum, p) => sum + p[yKey], 0) / pairs.length;
  let xx = 0, yy = 0, xy = 0;
  for (const p of pairs) {
    const dx = p[xKey] - meanX, dy = p[yKey] - meanY;
    xx += dx * dx; yy += dy * dy; xy += dx * dy;
  }
  return { n: pairs.length, r: xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : null,
    slope: xx > 0 && yy > 0 ? xy / xx : null, intercept: xx > 0 && yy > 0 ? meanY - xy / xx * meanX : null };
}

export function correlationMatrix(rows, metrics, minimumPairs = 5) {
  const matrix = metrics.map(metric => ({
    ...metric,
    correlations: new Map(),
  }));
  for (const [rowIndex, rowMetric] of matrix.entries()) {
    for (const [columnIndex, columnMetric] of matrix.entries()) {
      if (rowIndex > columnIndex) {
        rowMetric.correlations.set(columnMetric.key, matrix[columnIndex].correlations.get(rowMetric.key));
        continue;
      }
      const pairs = rows.filter(row => Number.isFinite(row[rowMetric.key]) && Number.isFinite(row[columnMetric.key]));
      const result = lengthCorrelation(pairs, rowMetric.key, columnMetric.key);
      rowMetric.correlations.set(columnMetric.key, rowIndex === columnIndex
        ? { n: pairs.length, r: pairs.length >= minimumPairs ? 1 : null } : result);
    }
  }
  return matrix;
}

export function annotateOutliers(activities) {
  const groups = new Map(['pool', 'open_water'].map(type => {
    const logs = activities.filter(a => a.type === type && a.pace > 0).map(a => Math.log(a.pace));
    const centre = median(logs);
    return [type, { n: logs.length, centre, mad: median(logs.map(v => Math.abs(v - centre))) }];
  }));
  return activities.map(a => {
    const reasons = [];
    if (!a.distance || !a.movingTime || !a.elapsedTime) reasons.push('Missing or non-positive distance / moving / elapsed time');
    if (Number.isNaN(localDate(a.date).getTime())) reasons.push('Invalid local start date');
    if (a.movingTime > a.elapsedTime + 2) reasons.push('Moving time exceeds elapsed time');
    if (a.distance > 100000) reasons.push('Distance exceeds 100 km');
    if (a.pace && (a.pace < 35 || a.pace > (a.type === 'pool' ? 600 : 1200))) reasons.push('Moving pace outside conservative plausibility limits');
    if (a.poolLength != null && (a.poolLength < 10 || a.poolLength > 100)) reasons.push('Pool length outside 10-100 m');
    if (a.type === 'pool' && a.lengths > 0 && a.poolLength > 0
      && Math.abs(a.lengths * a.poolLength - a.distance) > Math.max(2, a.distance * 0.02)) {
      reasons.push('Distance does not match active lengths x pool length');
    }
    const group = groups.get(a.type);
    if (group?.n >= 8 && a.pace > 0 && group.mad > 0.001) {
      const deviation = Math.abs(Math.log(a.pace) - group.centre);
      if (deviation / (1.4826 * group.mad) > 4.5 && deviation > Math.log(1.5)) {
        reasons.push('Unusual pace for this swim type (robust MAD > 4.5)');
      }
    }
    return { ...a, reasons, excluded: a.review === 'exclude' || (a.review !== 'include' && reasons.length > 0) };
  });
}

export function histogram(values, count = 8) {
  const numbers = values.filter(v => typeof v === 'number' && Number.isFinite(v));
  if (!numbers.length) return [];
  let min = Math.min(...numbers);
  let max = Math.max(...numbers);
  if (min === max) { min = Math.max(0, min - 1); max += 1; }
  const width = (max - min) / count;
  const bins = Array.from({ length: count }, (_, i) => ({ from: min + i * width, to: min + (i + 1) * width, count: 0 }));
  for (const value of numbers) bins[Math.min(count - 1, Math.floor((value - min) / width))].count++;
  return bins;
}

function monday(date) {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  result.setDate(result.getDate() - (result.getDay() + 6) % 7);
  return result;
}

export const weeklyMetrics = {
  distance: { label: 'Distance (km)', value: a => a.distance / 1000 },
  sessions: { label: 'Sessions', value: () => 1 },
  pace: { label: 'Pace (/100 m)', value: a => positive(a.pace) },
  heartRate: { label: 'Heart rate (bpm)', value: a => positive(a.heartRate) },
  dps: { label: 'DPS (m/stroke)', value: a => positive(a.dps) },
  spl: { label: 'SPL (strokes/length)', value: a => positive(a.spl) },
  swolf: { label: 'SWOLF', value: a => positive(a.swolf) },
  tpl: { label: 'TPL (s/length)', value: a => positive(a.tpl) },
  efficiency: { label: 'Efficiency (swim index)', value: a => positive(a.pace) && positive(a.dps) ? 100 / a.pace * a.dps : null },
  spm: { label: 'SPM (strokes/min)', value: a => positive(a.spm) },
  tempo: { label: 'Tempo (s/stroke)', value: a => positive(a.tempo) },
};

export function weeklyTrend(activities, now = new Date(), metric = 'distance', { splitByEnvironment = false } = {}) {
  const valid = activities.filter(a => !Number.isNaN(localDate(a.date).getTime())
    && (metric === 'sessions' || metric === 'heartRate' || a.distance > 0));
  if (!valid.length) return [];
  const isTotal = metric === 'distance' || metric === 'sessions';
  const definition = weeklyMetrics[metric];
  const totals = new Map();
  for (const a of valid) {
    if (!isTotal && metric !== 'pace' && metric !== 'tempo' && metric !== 'heartRate' && a.type !== 'pool') continue;
    const value = definition.value(a);
    if (value == null) continue;
    const key = dateKey(monday(localDate(a.date)));
    const bucket = totals.get(key) ?? { sum: 0, count: 0, pool: 0, open_water: 0, other: 0 };
    bucket.sum += value;
    bucket.count++;
    if (isTotal && splitByEnvironment) {
      const environment = a.type === 'pool' || a.type === 'open_water' ? a.type : 'other';
      bucket[environment] += value;
    }
    totals.set(key, bucket);
  }
  const first = monday(new Date(Math.min(...valid.map(a => localDate(a.date).getTime()))));
  const last = monday(new Date(Math.max(now.getTime(), ...valid.map(a => localDate(a.date).getTime()))));
  // A malformed historical date must not allocate an unbounded chart.
  if ((last - first) / 86400000 > 36525) throw new Error('Weekly history exceeds 100 years; review the source dates.');
  const weeks = [];
  for (const cursor = first; cursor <= last; cursor.setDate(cursor.getDate() + 7)) {
    const key = dateKey(cursor);
    const bucket = totals.get(key);
    const value = isTotal ? bucket?.sum ?? 0 : bucket ? bucket.sum / bucket.count : null;
    const segments = isTotal && splitByEnvironment
      ? { pool: bucket?.pool ?? 0, open_water: bucket?.open_water ?? 0, other: bucket?.other ?? 0 } : null;
    weeks.push({ date: key, value, rolling: null, partial: key === dateKey(monday(now)), ...(segments ? { segments } : {}) });
    if (weeks.length >= 4) {
      const recent = weeks.slice(-4).map(w => w.value).filter(v => v != null);
      weeks.at(-1).rolling = divide(recent.reduce((sum, v) => sum + v, 0), recent.length);
    }
  }
  return weeks;
}

export function trainingHeatmap(activities) {
  const cells = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const a of activities) {
    const date = localDate(a.date);
    if (!Number.isNaN(date.getTime())) cells[(date.getDay() + 6) % 7][date.getHours()]++;
  }
  return cells;
}

export function trainingPatterns(activities) {
  const weekdays = Array.from({ length: 7 }, (_, index) => ({
    label: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'][index],
    sessions: 0, distanceKm: 0, movingHours: 0,
  }));
  const hours = Array.from({ length: 24 }, (_, index) => ({
    label: String(index).padStart(2, '0'), sessions: 0, distanceKm: 0,
  }));
  const months = new Map();
  const environments = new Map([['Piscina', 0], ['Aguas abiertas', 0]]);
  const poolLengths = new Map();
  for (const activity of activities) {
    const date = localDate(activity.date);
    const distanceKm = positive(activity.distance) ? activity.distance / 1000 : 0;
    if (Number.isNaN(date.getTime())) continue;
    const weekday = weekdays[(date.getDay() + 6) % 7];
    weekday.sessions++;
    weekday.distanceKm += distanceKm;
    weekday.movingHours += positive(activity.movingTime) ? activity.movingTime / 3600 : 0;
    hours[date.getHours()].sessions++;
    hours[date.getHours()].distanceKm += distanceKm;
    const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    const month = months.get(monthKey) ?? { key: monthKey, label: date.toLocaleDateString('es-ES', {
      month: 'short', year: '2-digit',
    }), sessions: 0, distanceKm: 0, movingHours: 0 };
    month.sessions++;
    month.distanceKm += distanceKm;
    month.movingHours += positive(activity.movingTime) ? activity.movingTime / 3600 : 0;
    months.set(monthKey, month);
    const environment = activity.type === 'open_water' ? 'Aguas abiertas' : 'Piscina';
    environments.set(environment, (environments.get(environment) ?? 0) + distanceKm);
    if (activity.type === 'pool') {
      const label = positive(activity.poolLength) ? `${activity.poolLength} m` : 'Desconocida';
      poolLengths.set(label, (poolLengths.get(label) ?? 0) + distanceKm);
    }
  }
  return {
    weekdays, hours,
    months: [...months.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(-18),
    environments: [...environments].map(([label, distanceKm]) => ({ label, distanceKm })),
    poolLengths: [...poolLengths].sort(([a], [b]) => Number.parseFloat(a) - Number.parseFloat(b))
      .map(([label, distanceKm]) => ({ label, distanceKm })),
  };
}

export function strokeMix(activities, lengths) {
  const poolIds = new Set(activities.filter(a => a.type === 'pool').map(a => a.id));
  const totals = { freestyle: 0, breaststroke: 0, backstroke: 0, butterfly: 0, other: 0 };
  const covered = new Set();
  for (const length of lengths) {
    if (!poolIds.has(length.activityId) || !length.active || !positive(length.distance)) continue;
    const stroke = Object.hasOwn(totals, length.stroke) ? length.stroke : 'other';
    totals[stroke] += length.distance;
    covered.add(length.activityId);
  }
  const total = Object.values(totals).reduce((sum, value) => sum + value, 0);
  return {
    total, sessions: covered.size, poolSessions: poolIds.size,
    strokes: Object.entries(totals).map(([stroke, distance]) => ({
      stroke, distance, percentage: total ? distance / total * 100 : null,
    })),
  };
}

export function strokeSummary(activities, lengths) {
  const pools = new Map(activities.filter(activity => activity.type === 'pool')
    .map(activity => [activity.id, positive(activity.poolLength)]));
  const groups = new Map();
  for (const row of lengths) {
    if (!pools.has(row.activityId) || !row.active || !strokeOrder.includes(row.stroke)) continue;
    const poolLength = pools.get(row.activityId);
    if (!groups.has(poolLength)) groups.set(poolLength, []);
    groups.get(poolLength).push(row);
  }
  return [...groups].sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity)).map(([poolLength, rows]) => ({
    poolLength,
    strokes: ['freestyle', 'breaststroke', 'backstroke', 'butterfly'].map(stroke => {
      const recorded = rows.filter(row => row.stroke === stroke);
      const measured = recorded.filter(row => positive(row.distance) && positive(row.duration));
      const summary = summarizeLengths(measured);
      return { stroke, sessions: new Set(recorded.map(row => row.activityId)).size,
        lengths: recorded.length, measuredLengths: measured.length,
        countedLengths: measured.filter(row => nonnegative(row.strokes) != null).length,
        ...summary, pace: divide(summary.duration == null ? null : summary.duration * 100, summary.distance) };
    }),
  }));
}

export function sortSessions(activities, getValue, direction = 'ascending') {
  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  const missing = value => value == null || typeof value === 'number' && !Number.isFinite(value);
  return [...activities].sort((a, b) => {
    const left = getValue(a), right = getValue(b);
    if (missing(left) || missing(right)) return missing(left) === missing(right) ? 0 : missing(left) ? 1 : -1;
    const result = typeof left === 'number' && typeof right === 'number'
      ? left - right : collator.compare(String(left), String(right));
    return direction === 'ascending' ? result : -result;
  });
}

export function hideShortSessions(activities) {
  return activities.filter(a => a.distance == null || a.distance >= 500);
}

export function filterLogbook(activities, { minDistance = null, maxDistance = null, pool = 'all' }) {
  return activities.filter(a => {
    if ((minDistance != null || maxDistance != null) && !Number.isFinite(a.distance)) return false;
    if (minDistance != null && a.distance < minDistance) return false;
    if (maxDistance != null && a.distance > maxDistance) return false;
    if (pool === 'open_water') return a.type === 'open_water';
    if (pool === 'unknown') return a.type === 'pool' && !(a.poolLength > 0);
    if (pool !== 'all') return a.type === 'pool' && a.poolLength === Number(pool);
    return true;
  });
}

const strokeOrder = ['butterfly', 'backstroke', 'breaststroke', 'freestyle'];
export const recordDistanceGroups = [
  { title: 'Sprint', distances: [40, 50, 80, 100] },
  { title: 'Middle distance', distances: [200, 400, 500] },
  { title: 'Long distance', distances: [800, 1000, 1500, 2000] },
];
export const openWaterRecordDistances = [
  { distance: 750, label: '750 m' },
  { distance: 1000, label: '1000 m' },
  { distance: 1500, label: '1500 m' },
  { distance: 1852, label: 'Nautical mile (1852 m)' },
  { distance: 3000, label: '3000 m' },
  { distance: 5000, label: '5000 m' },
];
const openWaterKey = distance => `${distance}m open water`;
const categories = [
  ...[80, 100, 160, 200, 400].map(distance => ({ key: `${distance}m IM`, distance, medley: true })),
  ...['freestyle', 'breaststroke', 'backstroke', 'butterfly'].flatMap(stroke =>
    recordDistanceGroups.flatMap(group => group.distances.map(distance => ({ key: `${distance}m ${stroke}`, distance, stroke })))),
];

export const recordEffortKey = (category, id, startSequence = null, endSequence = null) =>
  JSON.stringify([category, String(id), startSequence, endSequence]);

export function personalBests(activities, lengths, limit = 3, excluded = new Set()) {
  const keys = [...categories.map(category => category.key), ...openWaterRecordDistances.map(({ distance }) => openWaterKey(distance))];
  const result = Object.fromEntries(keys.map(key => [key, []]));
  const attempts = Object.fromEntries(keys.map(key => [key, 0]));
  const byId = new Map();
  for (const length of lengths) {
    if (!byId.has(length.activityId)) byId.set(length.activityId, []);
    byId.get(length.activityId).push(length);
  }
  for (const activity of activities) {
    const entry = { id: activity.id, name: activity.name, date: activity.date, pace: activity.pace,
      sessionDistance: positive(activity.distance), duration: positive(activity.elapsedTime) };
    if (activity.type === 'open_water' && positive(activity.distance) && positive(activity.movingTime)) {
      for (const { distance } of openWaterRecordDistances) {
        if (activity.distance < distance * 0.93 || activity.distance > distance * 1.07) continue;
        const key = openWaterKey(distance);
        attempts[key]++;
        if (excluded.has(recordEffortKey(key, activity.id))) continue;
        const measured = deriveMetrics(activity);
        result[key].push({ ...entry, distance: activity.distance, value: activity.movingTime,
          duration: activity.movingTime, pace: activity.movingTime * 100 / activity.distance,
          metrics: { distance: activity.distance, activeTime: activity.movingTime,
            elapsedTime: positive(activity.elapsedTime), timerTime: nonnegative(activity.timerTime),
            movingRatio: measured.movingRatio, lengths: null, strokes: nonnegative(activity.strokes),
            spm: measured.spm, tempo: measured.tempo, dps: measured.dps,
            spl: null, tpl: null, lpm: null, swolf: null,
            activePace: measured.pace, efficiency: measured.dps == null ? null : activity.distance / activity.movingTime * measured.dps,
            heartRate: positive(activity.heartRate), temperature: activity.temperature },
        });
      }
    }
    if (activity.type !== 'pool') continue;
    const active = (byId.get(activity.id) ?? []).filter(l => l.active).sort((a, b) => a.sequence - b.sequence);
    for (const category of categories) {
      if (category.stroke && !active.some(l => l.stroke === category.stroke)) continue;
      const efforts = [];
      for (let start = 0; start < active.length; start++) {
        let distance = 0;
        let strokeDistance = 0;
        let previousEnd = null;
        for (let end = start; end < active.length; end++) {
          const length = active[end];
          const lengthPace = divide(length.duration * 100, length.distance);
          if (!Number.isFinite(length.start) || !length.distance || !length.duration
            || lengthPace < 30 || lengthPace > 900
            || (previousEnd != null && length.start < previousEnd - 1)) break;
          if (category.medley) {
            const quarter = category.distance / 4;
            const stage = Math.floor((distance + 0.001) / quarter);
            if (length.stroke !== strokeOrder[stage] || distance % quarter + length.distance > quarter + 0.01) break;
          }
          distance += length.distance;
          if (length.stroke === category.stroke) strokeDistance += length.distance;
          previousEnd = length.start + length.duration;
          if (distance > category.distance + 0.01) break;
          if (Math.abs(distance - category.distance) < 0.01) {
            const time = previousEnd - active[start].start;
            if (time > 0 && (!category.stroke || strokeDistance >= distance * 0.9)) efforts.push({ start, end, time });
            break;
          }
        }
      }
      let previousEnd = -1;
      for (const effort of efforts.sort((a, b) => a.end - b.end || a.start - b.start)) {
        if (effort.start <= previousEnd) continue;
        attempts[category.key]++;
        previousEnd = effort.end;
      }
      const best = efforts.filter(effort => !excluded.has(recordEffortKey(category.key, activity.id,
        active[effort.start].sequence, active[effort.end].sequence)))
        .reduce((minimum, effort) => minimum == null || effort.time < minimum.time ? effort : minimum, null);
      // One best effort per session avoids filling the podium with overlapping windows.
      if (best) {
        const rows = active.slice(best.start, best.end + 1);
        const summary = summarizeLengths(rows);
        result[category.key].push({ ...entry, value: best.time, duration: best.time,
          distance: summary.distance, pace: best.time * 100 / category.distance,
          metrics: { ...summary.metrics, distance: summary.distance, activeTime: summary.duration,
            elapsedTime: best.time, movingRatio: divide(summary.duration, best.time),
            activePace: divide(summary.duration == null ? null : summary.duration * 100, summary.distance),
            poolLength: positive(activity.poolLength), lengths: rows.length,
            firstLength: best.start + 1, lastLength: best.end + 1,
            startSequence: rows[0].sequence, endSequence: rows.at(-1).sequence },
        });
      }
    }
  }
  for (const [key, entries] of Object.entries(result)) {
    entries.sort((a, b) => a.value - b.value);
    result[key] = entries.slice(0, limit);
  }
  result.attempts = attempts;
  return result;
}

export function personalBestHistory(entries, period) {
  if (period !== 'week' && period !== 'month') throw new Error('Invalid personal best history period.');
  const periods = new Map();
  for (const entry of entries) {
    const date = localDate(entry.date);
    if (!Number.isFinite(date.getTime()) || !positive(entry.value)) continue;
    const start = period === 'week' ? monday(date) : new Date(date.getFullYear(), date.getMonth(), 1);
    const key = dateKey(start);
    const previous = periods.get(key);
    if (!previous || entry.value < previous.value) periods.set(key, entry);
  }
  let best = null;
  return [...periods].sort(([a], [b]) => a.localeCompare(b)).map(([date, entry]) => {
    if (!best || entry.value < best.value) best = entry;
    return { date, entry, best };
  });
}

export function swolfTrend(activities) {
  return activities.filter(a => a.swolf > 0 && !Number.isNaN(localDate(a.date).getTime()))
    .sort((a, b) => localDate(a.date) - localDate(b.date));
}

export function sessionRankings(activities, metric, limit = 5) {
  const candidates = activities.filter(a => metric === 'distance' ? a.distance > 0
    : metric === 'pace' ? a.distance >= 100 && a.pace > 0 : a.swolf > 0);
  const value = a => metric === 'distance' ? a.distance : metric === 'pace' ? a.pace : a.swolf;
  return candidates.sort((a, b) => metric === 'distance' ? value(b) - value(a) : value(a) - value(b))
    .slice(0, limit).map(a => ({ id: a.id, name: a.name, date: a.date, value: value(a), type: a.type, pace: a.pace,
      duration: positive(a.elapsedTime) }));
}

export function trainingSummary(activities) {
  const summarize = rows => {
    const paced = rows.filter(a => a.distance > 0 && a.movingTime > 0);
    const measuredDistance = rows.filter(a => a.distance > 0);
    const average = getValue => mean(rows.map(getValue).map(positive).filter(value => value != null));
    return {
      sessions: rows.length,
      distance: rows.reduce((sum, a) => sum + (a.distance > 0 ? a.distance : 0), 0),
      averageDistance: measuredDistance.length ? measuredDistance.reduce((sum, a) => sum + a.distance, 0) / measuredDistance.length : null,
      averagePace: divide(paced.reduce((sum, a) => sum + a.movingTime * 100, 0), paced.reduce((sum, a) => sum + a.distance, 0)),
      averageSwolf: average(a => a.swolf),
      averageMovingTime: average(a => a.movingTime),
      averageHeartRate: average(a => a.heartRate),
      averageSpm: average(a => a.spm),
      averageTempo: average(a => a.tempo),
      averageDps: average(a => a.dps),
      averageSpl: average(a => a.spl),
      averageTpl: average(a => a.tpl),
      averageLpm: average(a => a.lpm),
      averageEfficiency: average(a => weeklyMetrics.efficiency.value(a)),
    };
  };
  const pool = activities.filter(a => a.type === 'pool');
  const openWater = activities.filter(a => a.type === 'open_water');
  const poolLengths = new Map();
  for (const activity of pool) {
    const key = activity.poolLength > 0 ? activity.poolLength : null;
    if (!poolLengths.has(key)) poolLengths.set(key, []);
    poolLengths.get(key).push(activity);
  }
  return {
    totalSessions: activities.length,
    pool: summarize(pool),
    openWater: summarize(openWater),
    poolLengths: [...poolLengths.entries()].sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity))
      .map(([length, rows]) => ({ length, ...summarize(rows) })),
  };
}

export const oceanmanPlan = [
  ['2026-10-12', 6], ['2026-10-19', 7], ['2026-10-26', 8], ['2026-11-02', 9], ['2026-11-09', 10],
  ['2026-11-16', 11], ['2026-11-23', 12], ['2026-11-30', 9], ['2026-12-07', 13], ['2026-12-14', 14],
  ['2026-12-21', 15], ['2026-12-28', 11], ['2027-01-04', 16], ['2027-01-11', 17], ['2027-01-18', 18],
  ['2027-01-25', 13], ['2027-02-01', 19], ['2027-02-08', 20], ['2027-02-15', 21], ['2027-02-22', 15],
  ['2027-03-01', 22], ['2027-03-08', 23], ['2027-03-15', 24], ['2027-03-22', 16], ['2027-03-29', 25],
  ['2027-04-05', 26], ['2027-04-12', 27], ['2027-04-19', 28], ['2027-04-26', 18], ['2027-05-03', 26],
  ['2027-05-10', 24], ['2027-05-17', 20], ['2027-05-24', 15], ['2027-05-31', 10], ['2027-06-07', 3.5],
].map(([week, targetKm], index) => ({ number: index + 1, week, targetKm }));

export const oceanmanRace = {
  date: '2027-06-13',
  distanceKm: 14,
  cutoffSeconds: 6 * 60 * 60,
};

const swimming = activities => activities.filter(a => ['pool', 'open_water'].includes(a.type)
  && positive(a.distance) && !Number.isNaN(localDate(a.date).getTime()));

export function oceanmanPlanRows(activities, asOf = new Date()) {
  const rows = swimming(activities);
  const today = new Date(asOf);
  today.setHours(23, 59, 59, 999);
  const thisMonday = monday(today);
  return oceanmanPlan.map(week => {
    const start = localDate(`${week.week}T00:00:00`);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    const sessions = rows.filter(a => {
      const date = localDate(a.date);
      return date >= start && date < end && date <= today;
    });
    const dailyKm = Array(7).fill(0);
    for (const session of sessions) {
      const date = localDate(session.date);
      dailyKm[(date.getDay() + 6) % 7] += session.distance / 1000;
    }
    const distances = sessions.map(a => a.distance / 1000);
    const current = start <= thisMonday;
    return {
      ...week,
      actualKm: current ? dailyKm.reduce((sum, km) => sum + km, 0) : null,
      diffKm: current ? dailyKm.reduce((sum, km) => sum + km, 0) - week.targetKm : null,
      dailyKm: current ? dailyKm : null,
      swims: current ? sessions.length : null,
      minKm: current && distances.length ? Math.min(...distances) : null,
      averageKm: current && distances.length ? distances.reduce((sum, km) => sum + km, 0) / distances.length : null,
      maxKm: current && distances.length ? Math.max(...distances) : null,
      openWaterKm: current ? sessions.filter(a => a.type === 'open_water').reduce((sum, a) => sum + a.distance / 1000, 0) : null,
    };
  });
}

const rollingTargets = [
  { days: 14, targetKm: 35, label: 'Carga aguda activa (ATL)' },
  { days: 30, targetKm: 75, label: 'Carga mensual sostenida' },
  { days: 60, targetKm: 150, label: 'Mesociclo de carga' },
  { days: 90, targetKm: 200, label: 'Macrobase trimestral' },
];

export function oceanmanRollingVolumes(activities, asOf = new Date()) {
  const rows = swimming(activities);
  const end = localDate(`${dateKey(asOf)}T00:00:00`);
  end.setHours(23, 59, 59, 999);
  return rollingTargets.map(window => {
    const start = localDate(`${dateKey(asOf)}T00:00:00`);
    start.setDate(start.getDate() - window.days + 1);
    const actualKm = rows.filter(a => {
      const date = localDate(a.date);
      return date >= start && date <= end;
    }).reduce((sum, a) => sum + a.distance / 1000, 0);
    return { ...window, actualKm, progress: Math.min(100, actualKm / window.targetKm * 100) };
  });
}

const boundedPercent = value => Math.max(0, Math.min(100, value));

function freestyleQuarterMetrics(quarter) {
  const metres = quarter.reduce((sum, length) => sum + length.distance, 0);
  const seconds = quarter.reduce((sum, length) => sum + length.duration, 0);
  if (!quarter.length || !quarter.every(length => positive(length.strokes))) return null;
  const strokes = quarter.reduce((sum, length) => sum + length.strokes, 0);
  return { pace: seconds * 100 / metres, dps: metres / strokes,
    spl: strokes / quarter.length, lpm: quarter.length * 60 / seconds,
    swolf: (seconds + strokes) / quarter.length };
}

function validFreestyleLength(length, activity) {
  const pace = positive(length.duration) && positive(length.distance) ? length.duration * 100 / length.distance : null;
  return length.active && length.stroke === 'freestyle' && Number.isFinite(length.start)
    && Number.isInteger(length.sequence) && pace != null && pace >= 30 && pace <= 900
    && Math.abs(length.distance - activity.poolLength) <= 0.01;
}

function freestyleSessionTechnique(activities, lengths) {
  const byId = new Map();
  for (const length of lengths) {
    if (!byId.has(length.activityId)) byId.set(length.activityId, []);
    byId.get(length.activityId).push(length);
  }
  return activities.filter(a => a.type === 'pool' && positive(a.poolLength)).flatMap(activity => {
    const series = [];
    let current = [], previousEnd = null, previousSequence = null;
    const finish = () => {
      if (current.reduce((sum, length) => sum + length.distance, 0) >= 400 && current.length >= 4) {
        const quarterSize = Math.floor(current.length / 4);
        const first = freestyleQuarterMetrics(current.slice(0, quarterSize));
        const last = freestyleQuarterMetrics(current.slice(-quarterSize));
        series.push({ distance: current.reduce((sum, length) => sum + length.distance, 0),
          lengths: current.length, first, last,
          paceFade: (last.pace / first.pace - 1) * 100, dpsLoss: (1 - last.dps / first.dps) * 100 });
      }
      current = [];
      previousEnd = null;
      previousSequence = null;
    };
    for (const length of [...(byId.get(activity.id) ?? [])].sort((a, b) => a.sequence - b.sequence)) {
      if (!validFreestyleLength(length, activity) || !positive(length.strokes)) { finish(); continue; }
      if (previousSequence != null && (length.sequence !== previousSequence + 1
        || length.start < previousEnd - 0.5 || length.start - previousEnd > 15)) finish();
      current.push(length);
      previousSequence = length.sequence;
      previousEnd = length.start + length.duration;
    }
    finish();
    if (!series.length) return [];
    const metrics = side => Object.fromEntries(['pace', 'dps', 'spl', 'lpm', 'swolf']
      .map(metric => [metric, median(series.map(item => item[side][metric]))]));
    return [{ activityId: activity.id, poolLength: activity.poolLength, series,
      first: metrics('first'), last: metrics('last'),
      paceFade: median(series.map(item => item.paceFade)), dpsLoss: median(series.map(item => item.dpsLoss)) }];
  });
}

export function oceanmanReadiness(activities, asOf = new Date(), lengths = [], windowDays = 90) {
  windowDays = Math.max(28, Math.min(365, Number(windowDays) || 90));
  const minimumMovingRatio = 0.7;
  const meetsMovingMinimum = ratio => ratio >= minimumMovingRatio - 1e-9;
  const rows = swimming(activities).filter(a => localDate(a.date) <= asOf);
  const start = new Date(asOf);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (windowDays - 1));
  const recent = rows.filter(a => localDate(a.date) >= start);
  const validTiming = a => positive(a.movingTime) && positive(a.elapsedTime)
    && a.movingTime <= a.elapsedTime;
  const openWater = recent.filter(a => a.type === 'open_water' && a.distance >= 2000 && validTiming(a));
  const longSessions = recent.filter(a => a.distance >= 1500 && validTiming(a));
  const qualifiedLongSessions = longSessions.filter(a => meetsMovingMinimum(a.movingTime / a.elapsedTime));
  const calendarDay = date => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
  const ageDays = activity => calendarDay(asOf) - calendarDay(localDate(activity.date));
  const freshness = activity => Math.max(0, 1 - ageDays(activity) / windowDays);
  const longestSession = [...qualifiedLongSessions].sort((a, b) =>
    Math.min(1, b.distance / 5000) * freshness(b) - Math.min(1, a.distance / 5000) * freshness(a)
    || localDate(b.date) - localDate(a.date))[0];
  const maxSessionKm = longestSession ? longestSession.distance / 1000 : 0;
  const continuousOpenWater = openWater.filter(a => meetsMovingMinimum(a.movingTime / a.elapsedTime));
  const recentOpenWater = [...continuousOpenWater].sort((a, b) => localDate(b.date) - localDate(a.date)).slice(0, 3);

  const weekCount = Math.max(4, Math.floor(windowDays / 7));
  const recentWeeks = Array.from({ length: weekCount }, (_, index) => {
    const from = (weekCount - index - 1) * 7;
    return recent.filter(a => ageDays(a) >= from && ageDays(a) < from + 7);
  });
  const weeklyKm = recent.filter(a => ageDays(a) < 7).reduce((sum, a) => sum + a.distance / 1000, 0);
  const monthlyDays = Math.min(30, windowDays);
  const monthlyKm = recent.filter(a => ageDays(a) < monthlyDays).reduce((sum, a) => sum + a.distance / 1000, 0);
  const monthlyTarget = 75 * monthlyDays / 30;
  const eightWeekDistance = recent.reduce((sum, a) => sum + a.distance, 0);
  const eightWeekOpenWater = recent.filter(a => a.type === 'open_water')
    .reduce((sum, a) => sum + a.distance, 0);
  const openWaterShare = divide(eightWeekOpenWater * 100, eightWeekDistance);
  const consistentWeeks = recentWeeks.filter(week => week.length >= 3).length;
  const consistentTarget = Math.ceil(weekCount * 0.75);
  const continuityRatios = longSessions.map(a => a.movingTime / a.elapsedTime);
  const continuity = continuityRatios.length >= 3 ? median(continuityRatios) : null;
  const techniqueSessions = freestyleSessionTechnique(recent, lengths)
    .sort((a, b) => localDate(recent.find(row => row.id === b.activityId).date)
      - localDate(recent.find(row => row.id === a.activityId).date)).slice(0, 5);
  const paceFade = techniqueSessions.length >= 3 ? median(techniqueSessions.map(session => session.paceFade)) : null;
  const dpsLoss = techniqueSessions.length >= 3 ? median(techniqueSessions.map(session => session.dpsLoss)) : null;
  const techniqueAvailable = paceFade != null && dpsLoss != null;
  // Inclusive percentage thresholds allow numerical roundoff, not additional deterioration.
  const paceStable = techniqueAvailable && paceFade <= 5 + 1e-9;
  const dpsStable = techniqueAvailable && dpsLoss <= 5 + 1e-9;
  const meanOpenWaterKm = recentOpenWater.length
    ? recentOpenWater.reduce((sum, a) => sum + a.distance / 1000, 0) / recentOpenWater.length : 0;
  const hasHistory = recent.length > 0;
  const number = (value, digits = 1) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: digits }).format(value);
  const techniqueSummary = [...new Set(techniqueSessions.map(session => session.poolLength))].map(poolLength => {
    const samePool = techniqueSessions.filter(session => session.poolLength === poolLength);
    const metrics = ['dps', 'spl', 'lpm', 'swolf'].map(metric =>
      `${metric.toUpperCase()} ${number(median(samePool.map(session => session.first[metric])), 2)}→${number(median(samePool.map(session => session.last[metric])), 2)}`);
    return `${number(poolLength)} m (${samePool.length} sesiones): ${metrics.join('; ')}`;
  }).join(' · ');
  const techniqueProgress = !techniqueAvailable ? null
    : paceStable && dpsStable ? 100 : boundedPercent(100 - Math.max(0, paceFade - 5, dpsLoss - 5) * 10);
  const definitions = [
    {
      id: 'long-session', title: 'Tirada larga reciente', weight: 10,
      value: hasHistory ? maxSessionKm : null, display: hasHistory ? `${number(maxSessionKm, 2)} km` : '--',
      progress: longSessions.length ? boundedPercent(maxSessionKm / 5 * 100) * (longestSession ? freshness(longestSession) : 0) : null,
      complete: !!longestSession && maxSessionKm >= 5 && ageDays(longestSession) === 0, available: longSessions.length > 0,
      base: `${qualifiedLongSessions.length} de ${longSessions.length} sesiones ≥1,5 km con ≥70% en movimiento en los últimos ${windowDays} días. ${longestSession ? `Mejor puntuación: hace ${ageDays(longestSession)} días.` : 'Sin sesión válida.'} Piscina y OW; todos los estilos.`,
      description: 'Se selecciona la sesión con mayor puntuación: distancia comparada con 5 km y multiplicada por la vigencia, que baja linealmente desde 100% el día de la sesión hasta cero al terminar la ventana. Admite series y descansos; no prueba nado continuo.',
      milestones: [2, 3, 5].map(km => ({ label: `${km} km en una sesión con ≥70% en movimiento`, done: maxSessionKm >= km })),
    },
    {
      id: 'open-water', title: 'Resistencia reciente en aguas abiertas', weight: 12.5,
      value: recentOpenWater.length ? meanOpenWaterKm : null, display: recentOpenWater.length ? `${number(meanOpenWaterKm, 2)} km de media` : '--',
      progress: recentOpenWater.length ? boundedPercent(meanOpenWaterKm / 10 * 100) * freshness(recentOpenWater[0]) : null,
      complete: recentOpenWater.length > 0 && meanOpenWaterKm >= 10 && ageDays(recentOpenWater[0]) === 0,
      available: recentOpenWater.length > 0,
      base: recentOpenWater.length ? `${recentOpenWater.length} últimas sesiones válidas de ${continuousOpenWater.length}; última hace ${ageDays(recentOpenWater[0])} días (${number(recentOpenWater[0].distance / 1000, 2)} km). Vigencia ${number(freshness(recentOpenWater[0]) * 100)}%.`
        : `Sin sesiones OW ≥2 km y ≥70% en movimiento en ${windowDays} días; ${openWater.length} con tiempos válidos.`,
      description: 'Media de hasta las tres últimas sesiones OW válidas, comparada con 10 km y multiplicada por la vigencia de la última: 100% el mismo día y descenso lineal hasta cero al finalizar la ventana. El 70% mínimo permite descansos; no demuestra nado sin parar.',
      milestones: [5, 8, 10].map(km => ({ label: `Media de ${km} km`, done: meanOpenWaterKm >= km })),
    },
    {
      id: 'weekly-volume', title: 'Volumen semanal móvil', weight: 25,
      value: hasHistory ? weeklyKm : null, display: hasHistory ? `${number(weeklyKm)} km / 7 días` : '--',
      progress: hasHistory ? boundedPercent(weeklyKm / 20 * 100) : null,
      complete: weeklyKm >= 20, available: hasHistory,
      base: 'Distancia registrada en los últimos 7 días naturales, incluido hoy.',
      description: 'Objetivo de referencia: 20 km en 7 días. Un pico aislado no demuestra carga sostenida; evita aumentos bruscos.',
      milestones: [10, 15, 20].map(km => ({ label: `${km} km en 7 días`, done: weeklyKm >= km })),
    },
    {
      id: 'monthly-volume', title: 'Volumen mensual móvil', weight: 25,
      value: hasHistory ? monthlyKm : null, display: hasHistory ? `${number(monthlyKm)} km / ${monthlyDays} días` : '--',
      progress: hasHistory ? boundedPercent(monthlyKm / monthlyTarget * 100) : null,
      complete: monthlyKm >= monthlyTarget, available: hasHistory,
      base: `Distancia registrada en los últimos ${monthlyDays} días naturales, incluido hoy. Objetivo proporcional: ${number(monthlyTarget)} km.`,
      description: 'Referencia de 75 km en 30 días. Si la ventana seleccionada es menor, se usa esa ventana y se ajusta el objetivo proporcionalmente. No implica que debas aumentar la carga de golpe.',
      milestones: [0.5, 0.75, 1].map(fraction => ({ label: `${number(monthlyTarget * fraction)} km en ${monthlyDays} días`, done: monthlyKm >= monthlyTarget * fraction })),
    },
    {
      id: 'continuity', title: 'Continuidad de sesión', weight: 5,
      value: continuity, display: continuity == null ? '--' : `${number(continuity * 100)}%`,
      progress: continuity == null ? null : meetsMovingMinimum(continuity) ? 100
        : boundedPercent((continuity - 0.5) / (minimumMovingRatio - 0.5) * 100),
      complete: continuity != null && meetsMovingMinimum(continuity), available: continuity != null,
      base: `${continuityRatios.length} sesiones completas ≥1,5 km en ${windowDays} días, piscina y OW. Requiere ≥3 con tiempos válidos; mediana de movimiento/total.`,
      description: 'Continuidad de sesión, incluidos descansos entre series y todos los estilos. Objetivo ≥70% de mediana en movimiento/total; 50% o menos no suma puntos. No certifica nado continuo ni preparación clínica.',
      milestones: [{ label: '60% del tiempo nadando', done: continuity != null && continuity >= 0.6 - 1e-9 },
        { label: '70% del tiempo nadando', done: continuity != null && meetsMovingMinimum(continuity) }],
    },
    {
      id: 'consistency', title: 'Constancia', weight: 5,
      value: hasHistory ? consistentWeeks : null, display: hasHistory ? `${consistentWeeks} / ${weekCount} semanas` : '--',
      progress: hasHistory ? boundedPercent(consistentWeeks / consistentTarget * 100) : null,
      complete: consistentWeeks >= consistentTarget, available: hasHistory,
      base: `${consistentWeeks} de los ${weekCount} bloques móviles de 7 días con ≥3 sesiones registradas.`,
      description: `Objetivo: ${consistentTarget} de ${weekCount} bloques (75%) con tres o más sesiones. El bloque más reciente incluye hoy.`,
      milestones: [Math.ceil(weekCount / 2), consistentTarget].map(weeks => ({
        label: `${weeks} de ${weekCount} semanas`, done: consistentWeeks >= weeks,
      })),
    },
    {
      id: 'specificity', title: 'Especificidad en aguas abiertas', weight: 12.5,
      value: openWaterShare, display: openWaterShare == null ? '--' : `${number(openWaterShare)}%`,
      progress: openWaterShare == null ? null : boundedPercent(openWaterShare / 35 * 100),
      complete: openWaterShare != null && openWaterShare >= 35,
      available: openWaterShare != null,
      base: `${number(eightWeekOpenWater / 1000)} km OW de ${number(eightWeekDistance / 1000)} km totales en los últimos ${windowDays} días. La ausencia de OW puntúa 0% si hay volumen.`,
      description: `Mide qué parte del volumen de los últimos ${windowDays} días se realiza en el entorno de carrera. Objetivo ≥35% del volumen en aguas abiertas.`,
      milestones: [15, 25, 35].map(share => ({
        label: `${share}% del volumen reciente en OW`, done: openWaterShare != null && openWaterShare >= share,
      })),
    },
    {
      id: 'technique', title: 'Estabilidad del crol en sesión (FIT)', weight: 5,
      value: techniqueAvailable ? Math.max(paceFade, dpsLoss) : null,
      display: techniqueAvailable ? `Ritmo ${number(paceFade)}% · DPS ${number(-dpsLoss || 0)}%` : '--',
      progress: techniqueProgress, complete: paceStable && dpsStable,
      available: techniqueAvailable,
      base: techniqueAvailable ? `${techniqueSessions.length} sesiones y ${techniqueSessions.reduce((sum, session) => sum + session.series.length, 0)} series de crol ≥400 m: primer vs último cuarto de cada serie. Mediana por sesión y después entre sesiones. Evidencia por longitud de piscina: ${techniqueSummary}.` :
        `${techniqueSessions.length} sesiones elegibles en ${windowDays} días; requiere ≥3 sesiones con alguna serie continua de crol ≥400 m y largos FIT válidos con brazadas positivas.`,
      description: 'Últimas cinco sesiones elegibles. Cada descanso, cambio de estilo, largo inválido o hueco superior a 15 s separa series; compara primer y último cuarto dentro de cada serie de crol ≥400 m. Objetivo orientativo: ralentización ≤5% y pérdida de DPS ≤5%. Puntúa el peor deterioro (100% hasta 5%, 0% a 15%); SPL, LPM y SWOLF son apoyo. Intensidad y virajes influyen; no mide la técnica general ni predice la preparación para la carrera.',
      milestones: [{ label: 'Ralentización ≤5%', done: paceStable },
        { label: 'Pérdida de DPS ≤5%', done: dpsStable }],
    },
  ].map(check => ({
    ...check,
    status: !check.available ? 'pending' : check.complete ? 'completed'
      : check.progress > 0 ? 'progress' : 'pending',
  }));
  const evidenceWeight = definitions.filter(check => check.available).reduce((sum, check) => sum + check.weight, 0);
  const score = hasHistory ? definitions.reduce((sum, check) => sum + check.weight * (check.progress ?? 0) / 100, 0) : null;
  return {
    score, evidenceWeight, completed: definitions.filter(check => check.status === 'completed').length,
    checks: definitions, windowDays, weekCount,
    technique: { samples: techniqueSessions.length, paceFade, dpsLoss, sessions: techniqueSessions },
    specificity: { openWaterShare, openWaterKm: eightWeekOpenWater / 1000, totalKm: eightWeekDistance / 1000 },
    context: {
      lastLongAgeDays: longSessions.length ? Math.min(...longSessions.map(ageDays)) : null,
      lastOpenWaterAgeDays: eightWeekOpenWater > 0 ? Math.min(...recent.filter(a => a.type === 'open_water').map(ageDays)) : null,
      sessionsPerWeek: recent.filter(a => ageDays(a) < 28).length / 4,
      avgSessionKm: mean(recent.filter(a => ageDays(a) < 28).map(a => a.distance / 1000)),
      weeklyKm,
    },
  };
}

const adviceNumber = (value, digits = 1) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: digits }).format(value);

// Ranks the readiness checks by the index points still available and turns them into concrete actions.
export function oceanmanAdvice(readiness, limit = 3) {
  const checks = Object.fromEntries(readiness.checks.map(check => [check.id, check]));
  const lost = (...ids) => ids.reduce((sum, id) => sum + (checks[id]
    ? checks[id].weight * (100 - (checks[id].progress ?? 0)) / 100 : 0), 0);
  const { context, specificity, technique, windowDays } = readiness;
  const days = value => `${adviceNumber(value, 0)} ${value === 1 ? 'día' : 'días'}`;
  const candidates = [];

  const openWaterParts = [
    specificity.openWaterShare == null ? null : `${adviceNumber(specificity.openWaterShare, 0)}% de tu volumen es aguas abiertas (objetivo 35%)`,
    context.lastOpenWaterAgeDays == null ? `sin salidas en aguas abiertas en ${windowDays} días` : `última salida hace ${days(context.lastOpenWaterAgeDays)}`,
  ].filter(Boolean);
  candidates.push({ id: 'open-water', impact: lost('open-water', 'specificity'), title: 'Más aguas abiertas',
    detail: `${openWaterParts.join('; ')}. Sustituye una sesión de piscina por una salida de 3–5 km.` });

  const long = checks['long-session'];
  candidates.push({ id: 'long-session', impact: lost('long-session'), title: 'Otra tirada larga',
    detail: context.lastLongAgeDays == null
      ? `Ninguna sesión de 1,5 km o más en ${windowDays} días; apunta a 5 km.`
      : `La última tirada de 1,5 km o más fue hace ${days(context.lastLongAgeDays)}; tu mejor registro vigente es ${long.display} frente a 5 km.` });

  const weeklyTarget = 20;
  const sessionsPerWeek = context.sessionsPerWeek;
  const manySessions = sessionsPerWeek >= 3;
  candidates.push({ id: 'volume', impact: lost('weekly-volume', 'monthly-volume'),
    title: manySessions ? 'Más distancia por sesión, menos sesiones por semana' : 'Sube el volumen semanal',
    detail: manySessions
      ? `Haces ${adviceNumber(sessionsPerWeek)} sesiones por semana de ${adviceNumber(context.avgSessionKm ?? 0)} km de media; con ese ritmo, ${adviceNumber(weeklyTarget / sessionsPerWeek)} km por sesión te llevan a ${weeklyTarget} km semanales.`
      : `${adviceNumber(context.weeklyKm)} km en 7 días frente a ${weeklyTarget} km de referencia: añade una sesión o alarga las que ya haces.` });

  const dpsLoss = technique.dpsLoss;
  const paceFade = technique.paceFade;
  candidates.push({ id: 'technique', impact: lost('technique'),
    title: dpsLoss != null && dpsLoss > 5 ? 'Mejora el DPS' : paceFade != null && paceFade > 5 ? 'Mantén el ritmo en series largas' : 'Registra series de crol de 400 m o más',
    detail: dpsLoss != null && dpsLoss > 5
      ? `Pierdes un ${adviceNumber(dpsLoss)}% de DPS entre el inicio y el final de las series de crol (objetivo: 5% o menos).`
      : paceFade != null && paceFade > 5
        ? `Te ralentizas un ${adviceNumber(paceFade)}% dentro de las series de crol (objetivo: 5% o menos).`
        : 'Hacen falta al menos tres sesiones con series continuas de crol de 400 m o más y datos FIT completos.' });

  const consistency = checks.consistency;
  const continuity = checks.continuity;
  candidates.push({ id: 'consistency', impact: lost('consistency', 'continuity'),
    title: !consistency.complete ? 'Más constancia semanal' : 'Menos pausas en la sesión',
    detail: !consistency.complete
      ? `${consistency.display} con tres sesiones o más; cierra más semanas con ese mínimo.`
      : continuity.available
        ? `Solo ${continuity.display} del tiempo en movimiento; reduce descansos largos en sesiones de 1,5 km o más.`
        : 'Necesitas al menos tres sesiones de 1,5 km o más con tiempos válidos para medir la continuidad.' });

  return candidates.filter(item => item.impact > 0.5)
    .sort((a, b) => b.impact - a.impact)
    .slice(0, limit)
    .map(item => ({ ...item, gain: Math.round(item.impact),
      level: item.impact >= 10 ? 'urgent' : item.impact >= 4 ? 'important' : 'tip' }));
}

export function oceanmanReadinessHistory(activities, asOf = new Date(), lengths = [], windowDays = 90) {
  const rows = swimming(activities).filter(a => localDate(a.date) <= asOf);
  const dates = [...new Set(rows.map(a => dateKey(localDate(a.date))))].sort();
  if (!dates.length) return [];
  const latest = dateKey(asOf);
  if (dates.at(-1) !== latest) dates.push(latest);
  return dates.map(date => {
    const end = new Date(Math.min(localDate(`${date}T23:59:59.999`).getTime(), asOf.getTime()));
    const readiness = oceanmanReadiness(rows, end, lengths, windowDays);
    return { date, score: readiness.score, evidenceWeight: readiness.evidenceWeight,
      checks: readiness.checks.map(({ id, title, progress, weight, available }) =>
        ({ id, title, progress, weight, available })) };
  });
}

export function oceanmanDashboard(activities, asOf = new Date(), lengths = [], windowDays = 90) {
  const rows = swimming(activities).filter(a => localDate(a.date) <= asOf);
  const now = localDate(`${dateKey(asOf)}T23:59:59.999`);
  const since = days => {
    const date = new Date(now);
    date.setDate(date.getDate() - days + 1);
    date.setHours(0, 0, 0, 0);
    return rows.filter(a => localDate(a.date) >= date);
  };
  const distanceKm = list => list.reduce((sum, a) => sum + a.distance / 1000, 0);
  const last7 = since(7);
  const last28 = since(28);
  const previous7Start = new Date(now);
  previous7Start.setDate(previous7Start.getDate() - 13);
  previous7Start.setHours(0, 0, 0, 0);
  const previous7End = new Date(now);
  previous7End.setDate(previous7End.getDate() - 6);
  previous7End.setHours(23, 59, 59, 999);
  const previous7 = rows.filter(a => localDate(a.date) >= previous7Start && localDate(a.date) <= previous7End);
  const recent90Start = new Date(now);
  recent90Start.setDate(recent90Start.getDate() - 89);
  recent90Start.setHours(0, 0, 0, 0);
  const recentOpenWater = rows.filter(a => a.type === 'open_water' && a.distance >= 1000
    && positive(a.movingTime) && localDate(a.date) >= recent90Start);
  const openWaterDistance = recentOpenWater.reduce((sum, a) => sum + a.distance, 0);
  const openWaterPace = divide(recentOpenWater.reduce((sum, a) => sum + a.movingTime * 100, 0), openWaterDistance);
  const raceDate = localDate(`${oceanmanRace.date}T00:00:00`);
  const daysToRace = Math.max(0, Math.ceil((raceDate - now) / 86400000));
  const thisMonday = monday(now);
  const nextMonday = new Date(thisMonday);
  nextMonday.setDate(nextMonday.getDate() + 7);
  const currentWeek = rows.filter(a => {
    const date = localDate(a.date);
    return date >= thisMonday && date < nextMonday;
  });
  const plan = oceanmanPlanRows(rows, now);
  const currentPlan = plan.find(row => row.week === dateKey(thisMonday))
    ?? plan.find(row => localDate(`${row.week}T00:00:00`) > thisMonday)
    ?? null;
  const previousReadinessDate = new Date(now);
  previousReadinessDate.setDate(previousReadinessDate.getDate() - 28);
  const currentReadiness = oceanmanReadiness(rows, now, lengths, windowDays);
  const previousReadiness = oceanmanReadiness(rows, previousReadinessDate, lengths, windowDays);
  const last7Km = distanceKm(last7);
  const last28Km = distanceKm(last28);
  const previous7Km = distanceKm(previous7);
  const openWater28Km = distanceKm(last28.filter(a => a.type === 'open_water'));
  const cutoffPace = oceanmanRace.cutoffSeconds * 100 / (oceanmanRace.distanceKm * 1000);
  const planProgress = currentPlan?.targetKm > 0 ? boundedPercent(distanceKm(currentWeek) / currentPlan.targetKm * 100) : null;
  return {
    race: { ...oceanmanRace, daysToRace, cutoffPace },
    readiness: currentReadiness,
    readinessDelta: currentReadiness.score != null && previousReadiness.score != null
      ? currentReadiness.score - previousReadiness.score : null,
    currentPlan,
    week: { actualKm: distanceKm(currentWeek), targetKm: currentPlan?.targetKm ?? null,
      remainingKm: currentPlan ? Math.max(0, currentPlan.targetKm - distanceKm(currentWeek)) : null,
      progress: planProgress, sessions: currentWeek.length },
    load: {
      last7Km, previous7Km, last28Km, ratio: last28Km > 0 ? last7Km / (last28Km / 4) : null,
      sessions: last28.length, openWater28Km, openWaterShare: last28Km > 0 ? openWater28Km / last28Km * 100 : null,
      deltaPercent: previous7Km > 0 ? (last7Km / previous7Km - 1) * 100 : null,
    },
    openWater: {
      pace: openWaterPace, cutoffPace,
      paceMargin: openWaterPace == null ? null : cutoffPace - openWaterPace,
      sessions: recentOpenWater.length, distanceKm: openWaterDistance / 1000,
    },
    lastSession: rows.length ? [...rows].sort((a, b) => localDate(b.date) - localDate(a.date))[0] : null,
  };
}

function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}
