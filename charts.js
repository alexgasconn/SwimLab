import { dateKey, histogram, localDate, swolfTrend } from './analytics.mjs';
import { clock } from './record-insight.mjs';

const ns = 'http://www.w3.org/2000/svg';
const colors = { pool: '#54dbcb', open_water: '#9eafff', weekly: '#327e91', rolling: '#f5bc72' };
const W = 640, H = 260;
let landPromise;
const margin = { left: 55, right: 18, top: 20, bottom: 45 };
const plotW = W - margin.left - margin.right, plotH = H - margin.top - margin.bottom;
export const paceLabel = value => {
  if (!Number.isFinite(value)) return '--';
  const seconds = Math.round(value);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};
export const voyageColor = index => `hsl(${(index * 137.508 + 165) % 360}, 65%, 55%)`;

export function openWaterPaceChart(container, voyages, degradation = false) {
  const valid = voyages.flatMap(voyage => voyage.splits.filter(split =>
    Number.isFinite(degradation ? split.degradation : split.pace)));
  const label = degradation ? 'Degradation (%) vs first 500 m' : 'Moving pace (min/100 m)';
  const svg = chart(container, `${label} every 250 m. Lower is faster.`, !valid.length);
  if (!svg) return;
  const maxDistance = valid.reduce((max, split) => Math.max(max, split.distance), 0);
  const width = Math.max(W, 90 + maxDistance / 250 * 52);
  svg.setAttribute('viewBox', `0 0 ${width} ${H}`);
  svg.style.minWidth = `${width}px`;
  const min = valid.reduce((min, split) => Math.min(min, degradation ? split.degradation : split.pace), degradation ? 0 : Infinity);
  const max = valid.reduce((max, split) => Math.max(max, degradation ? split.degradation : split.pace), degradation ? 0 : -Infinity);
  const padding = (max - min) * 0.12 || (degradation ? 1 : 5);
  const yMin = degradation ? min - padding : Math.max(0, min - padding), yMax = max + padding;
  const x = distance => margin.left + distance / maxDistance * (width - margin.left - margin.right);
  const y = value => H - margin.bottom - (value - yMin) / (yMax - yMin) * plotH;
  for (let i = 0; i <= 4; i++) {
    const value = yMin + (yMax - yMin) * i / 4;
    svg.append(element('line', { x1: margin.left, x2: width - margin.right, y1: y(value), y2: y(value), class: 'grid-line' }));
    svg.append(element('text', { x: margin.left - 10, y: y(value) + 4, 'text-anchor': 'end', class: 'axis-text' },
      degradation ? `${number(value)}%` : paceLabel(value)));
  }
  for (let distance = 250; distance <= maxDistance; distance += 250) {
    svg.append(element('line', { x1: x(distance), x2: x(distance), y1: margin.top, y2: H - margin.bottom, class: 'grid-line' }));
    svg.append(element('text', { x: x(distance), y: H - margin.bottom + 22, 'text-anchor': 'middle', class: 'axis-text' }, String(distance)));
  }
  svg.append(element('text', { x: width / 2, y: H - 3, 'text-anchor': 'middle', class: 'axis-label' }, 'Accumulated distance (m)'));
  svg.append(element('text', { x: margin.left, y: 12, class: 'axis-label' }, label));
  const legend = document.createElement('div');
  legend.className = 'voyage-legend';
  voyages.forEach((voyage, index) => {
    const color = voyage.color ?? voyageColor(index), points = [];
    const flush = () => {
      if (points.length > 1) {
        let d = `M${points[0].x},${points[0].y}`;
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1], b = points[i], middle = (a.x + b.x) / 2;
          d += ` C${middle},${a.y} ${middle},${b.y} ${b.x},${b.y}`;
        }
        svg.append(element('path', { d, fill: 'none', stroke: color, 'stroke-width': 2.5 }));
      }
      points.length = 0;
    };
    for (const split of voyage.splits) {
      const value = degradation ? split.degradation : split.pace;
      if (!Number.isFinite(value)) continue;
      points.push({ x: x(split.distance), y: y(value) });
    }
    flush();
    const name = `${voyage.activity.date?.slice(0, 10) ?? ''} / ${voyage.activity.name}`;
    for (const split of voyage.splits) {
      const value = degradation ? split.degradation : split.pace;
      if (!Number.isFinite(value)) continue;
      const dot = element('circle', { cx: x(split.distance), cy: y(value), r: 4, fill: color, class: 'data-point' });
      tooltip(dot, `${name} · ${split.distance - 250}–${split.distance} m · ${paceLabel(split.pace)}/100 m${split.degradation == null ? '' : ` · ${number(split.degradation)}% vs baseline`}`);
      svg.append(dot);
    }
    const item = document.createElement('span');
    item.style.color = color;
    item.title = name;
    item.textContent = `${voyage.activity.date?.slice(0, 10) ?? ''} · ${number(voyage.activity.distance / 1000)} km${voyage.splits.length ? '' : ' (sin tramos)'}${degradation && voyage.baseline == null ? ' (sin base)' : ''}`;
    legend.append(item);
  });
  container.append(legend);
}
const element = (name, attributes = {}, text) => {
  const result = document.createElementNS(ns, name);
  for (const [key, value] of Object.entries(attributes)) result.setAttribute(key, value);
  if (text != null) result.textContent = text;
  return result;
};
const number = value => new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(value);
function chart(container, label, empty) {
  container.replaceChildren();
  if (empty) {
    const message = document.createElement('p');
    message.className = 'empty';
    message.textContent = 'No eligible data in this view.';
    container.append(message);
    return null;
  }
  const svg = element('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label });
  svg.append(element('title', {}, label));
  container.append(svg);
  return svg;
}
function axes(svg, xMin, xMax, yMax, xLabel, yLabel, xFormat = number, yFormat = number, yMin = 0) {
  const x = value => margin.left + (value - xMin) / (xMax - xMin) * plotW;
  const y = value => H - margin.bottom - (value - yMin) / (yMax - yMin) * plotH;
  for (let i = 0; i <= 4; i++) {
    const value = yMin + (yMax - yMin) * i / 4;
    svg.append(element('line', { x1: margin.left, x2: W - margin.right, y1: y(value), y2: y(value), class: 'grid-line' }));
    svg.append(element('text', { x: margin.left - 10, y: y(value) + 4, 'text-anchor': 'end', class: 'axis-text' }, yFormat(value)));
    const xv = xMin + (xMax - xMin) * i / 4;
    svg.append(element('text', { x: x(xv), y: H - margin.bottom + 22, 'text-anchor': 'middle', class: 'axis-text' }, xFormat(xv)));
  }
  svg.append(element('text', { x: W / 2, y: H - 3, 'text-anchor': 'middle', class: 'axis-label' }, xLabel));
  svg.append(element('text', { x: margin.left, y: 12, class: 'axis-label' }, yLabel));
  return { x, y };
}
function tooltip(node, text) {
  node.setAttribute('tabindex', '0');
  node.setAttribute('aria-label', text);
  node.append(element('title', {}, text));
}

export const strokeColors = { freestyle: '#54dbcb', backstroke: '#74c8ee', breaststroke: '#9eafff', butterfly: '#f5bc72' };
export const strokeNames = { freestyle: 'Freestyle', backstroke: 'Backstroke', breaststroke: 'Breaststroke', butterfly: 'Butterfly' };

export function metricChart(container, rows, options) {
  const { xKey = 'index', yKey, xLabel = 'Active length', yLabel, format = number, xFormat = number,
    scatter = false, maxGap = Infinity, regression = null, color = colors.pool, rollingWindow = 0 } = options;
  const valid = rows.filter(r => Number.isFinite(r[xKey]) && Number.isFinite(r[yKey]));
  const svg = chart(container, `${yLabel} versus ${xLabel}. ${valid.length} recorded values.`, !valid.length);
  if (!svg) return;
  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  for (const r of valid) {
    xMin = Math.min(xMin, r[xKey]); xMax = Math.max(xMax, r[xKey]);
    yMin = Math.min(yMin, r[yKey]); yMax = Math.max(yMax, r[yKey]);
  }
  const xp = (xMax - xMin) * 0.04 || 0.5, yp = (yMax - yMin) * 0.12 || Math.max(1, Math.abs(yMin) * 0.05);
  const { x, y } = axes(svg, Math.max(0, xMin - xp), xMax + xp, yMax + yp, xLabel, yLabel, xFormat, format, yMin - yp);
  if (!scatter) {
    let points = [], previousX = null;
    const flush = () => {
      if (points.length > 1) svg.append(element('polyline', { points: points.join(' '), fill: 'none', stroke: color, 'stroke-width': 2 }));
      points = [];
    };
    for (const r of rows) {
      if (!Number.isFinite(r[xKey]) || !Number.isFinite(r[yKey])) { flush(); previousX = null; continue; }
      if (previousX != null && r[xKey] - previousX > maxGap) flush();
      points.push(`${x(r[xKey])},${y(r[yKey])}`);
      previousX = r[xKey];
    }
    flush();
  }
  if (regression?.slope != null) {
    const points = [xMin, xMax].map(v => `${x(v)},${y(regression.slope * v + regression.intercept)}`).join(' ');
    svg.append(element('polyline', { points, fill: 'none', stroke: colors.rolling, 'stroke-width': 2, 'stroke-dasharray': '6 5' }));
  }
  if (rollingWindow >= 2 && valid.length >= rollingWindow) {
    const moving = valid.map((row, index) => {
      const sample = valid.slice(Math.max(0, index - rollingWindow + 1), index + 1);
      return sample.reduce((sum, item) => sum + item[yKey], 0) / sample.length;
    });
    const meanPoints = moving.map((value, index) => `${x(valid[index][xKey])},${y(value)}`);
    svg.append(element('polyline', { points: meanPoints.join(' '), fill: 'none', stroke: colors.rolling,
      'stroke-width': 2.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  }
  const stride = scatter ? 1 : Math.max(1, Math.ceil(valid.length / 250));
  for (let i = 0; i < valid.length; i += stride) {
    const r = valid[i];
    const dot = element('circle', { cx: x(r[xKey]), cy: y(r[yKey]), r: scatter ? 4 : 3,
      fill: strokeColors[r.stroke] ?? color, class: 'data-point' });
    tooltip(dot, `${xLabel}: ${xFormat(r[xKey])} · ${yLabel}: ${format(r[yKey])}${r.index ? ` · length ${r.index}` : ''}`);
    svg.append(dot);
  }
}

export function recordPaceChart(container, rows) {
  const valid = rows.map((row, index) => ({ ...row, index })).filter(row => Number.isFinite(row.entry?.pace));
  const svg = chart(container, 'Pace of the fastest-time personal best at each target distance. Distances are equally spaced. Lower is faster.', !valid.length);
  if (!svg) {
    const distances = document.createElement('p');
    distances.className = 'hint';
    distances.textContent = `Target distances (m): ${rows.map(row => row.distance).join(', ')}`;
    container.append(distances);
    return;
  }
  const values = valid.map(row => row.entry.pace);
  const min = Math.min(...values), max = Math.max(...values);
  const yPadding = (max - min) * 0.12 || Math.max(1, min * 0.05);
  const { x, y } = axes(svg, -0.5, Math.max(0.5, rows.length - 0.5), max + yPadding,
    'Target distance (m)', 'Pace /100 m', () => '', paceLabel, Math.max(0, min - yPadding));
  for (const [index, row] of rows.entries()) {
    svg.append(element('text', { x: x(index), y: H - margin.bottom + 22, 'text-anchor': 'middle', class: 'axis-text' }, String(row.distance)));
  }
  if (valid.length > 1) svg.append(element('polyline', {
    points: valid.map(row => `${x(row.index)},${y(row.entry.pace)}`).join(' '),
    fill: 'none', stroke: colors.pool, 'stroke-width': 2,
  }));
  for (const { distance, entry, index } of valid) {
    const dot = element('circle', { cx: x(index), cy: y(entry.pace), r: 5, fill: colors.pool, class: 'data-point' });
    tooltip(dot, `${distance} m · ${paceLabel(entry.pace)}/100 m · ${entry.date?.slice(0, 10)}${entry.distance ? ` · actual ${number(entry.distance)} m` : ''}`);
    const link = element('a', { href: `#activity=${encodeURIComponent(entry.id)}`, 'aria-label': `Analyze ${entry.name}` });
    link.append(dot);
    svg.append(link);
  }
}

export function recordHistoryChart(container, rows, label, period) {
  const svg = chart(container, `${label}: best time per period, cumulative personal best and a smoothed trend within the current filters.`, !rows.length);
  if (!svg) return;
  const dates = rows.map(row => localDate(`${row.date}T00:00:00`).getTime());
  const values = rows.flatMap(row => [row.entry.value, row.best.value]);
  const min = Math.min(...values), max = Math.max(...values);
  const padding = (max - min) * 0.12 || Math.max(1, min * 0.05);
  const xPadding = dates.length === 1 ? 86400000 * 7 : 0;
  const durationLabel = value => {
    const seconds = Math.round(value);
    return seconds >= 3600
      ? `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds % 3600 / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
      : paceLabel(seconds);
  };
  const { x, y } = axes(svg, dates[0] - xPadding, dates.at(-1) + xPadding, max + padding,
    'Period start', 'Time', value => new Date(value).toLocaleDateString('en',
      period === 'week' ? { day: 'numeric', month: 'short', year: '2-digit' } : { month: 'short', year: '2-digit' }),
    durationLabel, Math.max(0, min - padding));
  let step = '';
  for (const [index, row] of rows.entries()) {
    const px = x(dates[index]), py = y(row.best.value);
    step += index ? `H${px} V${py} ` : `M${px},${py} `;
  }
  svg.append(element('path', { d: step, fill: 'none', stroke: colors.rolling, 'stroke-width': 2.5 }));
  if (rows.length >= 2) {
    const points = rows.map((row, index) => {
      const recent = rows.slice(Math.max(0, index - 2), index + 1);
      return { x: x(dates[index]), y: y(recent.reduce((sum, item) => sum + item.entry.value, 0) / recent.length) };
    });
    let path = `M${points[0].x},${points[0].y} `;
    for (let i = 1; i < points.length - 1; i++) {
      const current = points[i], next = points[i + 1];
      path += `Q${current.x},${current.y} ${(current.x + next.x) / 2},${(current.y + next.y) / 2} `;
    }
    const last = points.at(-1);
    path += `Q${last.x},${last.y} ${last.x},${last.y}`;
    const trend = element('path', { d: path, fill: 'none', class: 'record-history-trend',
      'stroke-width': 2, 'stroke-dasharray': '6 5' });
    trend.append(element('title', {}, 'Trend: mean of up to the last three periods with an effort'));
    svg.append(trend);
  }
  for (const [index, row] of rows.entries()) {
    for (const [entry, color, kind, radius] of [
      [row.best, colors.rolling, 'Best so far', 6],
      [row.entry, colors.pool, 'Period best', 4],
    ]) {
      const dot = element('circle', { cx: x(dates[index]), cy: y(entry.value), r: radius, fill: color, class: 'data-point' });
      tooltip(dot, `${row.date} · ${kind}: ${durationLabel(entry.value)} · ${entry.date?.slice(0, 10)}${entry.distance ? ` · actual ${number(entry.distance)} m` : ''}`);
      const link = element('a', { href: `#activity=${encodeURIComponent(entry.id)}`, 'aria-label': `Analyze ${entry.name}: ${kind}` });
      link.append(dot);
      svg.append(link);
    }
  }
}

export function lengthRibbon(container, rows, origin) {
  const timed = rows.filter(r => Number.isFinite(r.start) && r.end != null);
  const svg = chart(container, 'Recorded length timeline: active lengths by stroke above, recorded rest below. Blank intervals have no length record.', !timed.length);
  if (!svg) return;
  const end = timed.reduce((max, r) => Math.max(max, r.end), origin + 1);
  const { x } = axes(svg, 0, (end - origin) / 60, 1, 'Minutes since first FIT timestamp', '', number, () => '');
  svg.append(element('text', { x: margin.left, y: 40, class: 'axis-label' }, 'SWIM'));
  svg.append(element('text', { x: margin.left, y: 140, class: 'axis-label' }, 'RECORDED REST'));
  for (const row of timed) {
    const rect = element('rect', { x: x((row.start - origin) / 60), y: row.active ? 52 : 152,
      width: Math.max(0.5, x((row.end - origin) / 60) - x((row.start - origin) / 60)), height: row.active ? 65 : 25,
      fill: row.active ? strokeColors[row.stroke] ?? '#78879a' : '#516072', rx: 2, class: 'length-segment' });
    tooltip(rect, `${row.active ? `Length ${row.index} · ${strokeNames[row.stroke] ?? 'Unclassified'}` : 'Recorded rest'} · ${number(row.duration)} s${row.pace ? ` · ${paceLabel(row.pace)}/100 m · ${number(row.distance)} m` : ''}`);
    svg.append(rect);
  }
}

export function scatterplot(container, activities) {
  const rows = activities.filter(a => a.distance > 0 && a.pace > 0);
  const svg = chart(container, 'Moving pace versus session distance. Teal: pool. Violet: open water. Lower pace is faster.', !rows.length);
  if (!svg) return;
  const min = Math.max(0, Math.min(...rows.map(a => a.pace)) * 0.85);
  const max = Math.max(...rows.map(a => a.pace)) * 1.1;
  const { x, y } = axes(svg, 0, Math.max(...rows.map(a => a.distance / 1000)) * 1.1, max,
    'Distance (km)', 'Moving pace /100 m', number, paceLabel, min);
  for (const a of rows) {
    const dot = element('circle', { cx: x(a.distance / 1000), cy: y(a.pace), r: 5, fill: colors[a.type], opacity: 0.8, class: 'data-point' });
    tooltip(dot, `${a.date?.slice(0, 10)} / ${a.name}: ${number(a.distance)} m, ${paceLabel(a.pace)}/100 m`);
    const link = element('a', { href: `#activity=${encodeURIComponent(a.id)}`, 'aria-label': `Analyze ${a.name}` });
    link.append(dot);
    svg.append(link);
  }
}

export function distribution(container, values, isPace, options = {}) {
  const bins = histogram(values);
  const label = options.label ?? (isPace ? 'Distribution of session moving pace' : 'Distribution of session distance');
  const svg = chart(container, label, !bins.length);
  if (!svg) return;
  const format = options.format ?? (isPace ? paceLabel : number);
  const ymax = Math.max(4, Math.ceil(Math.max(...bins.map(b => b.count)) / 4) * 4);
  const { x, y } = axes(svg, bins[0].from, bins.at(-1).to, ymax,
    options.xLabel ?? (isPace ? 'Moving pace (min:sec /100 m)' : 'Distance (km)'), 'Sessions', format);
  for (const bin of bins) {
    const bar = element('rect', {
      x: x(bin.from) + 2, y: y(bin.count), width: Math.max(1, x(bin.to) - x(bin.from) - 4),
      height: y(0) - y(bin.count), rx: 4, fill: options.color ?? (isPace ? colors.open_water : colors.pool),
    });
    tooltip(bar, `${format(bin.from)} - ${format(bin.to)}: ${bin.count} sessions`);
    svg.append(bar);
  }
}

export function compareTimelineChart(container, timelines, labels) {
  const sides = ['a', 'b'].filter(side => timelines[side].length);
  const rows = sides.flatMap(side => timelines[side]);
  const svg = chart(container, 'Tiempo acumulado frente a distancia y ritmo activo de cada largo. Escala izquierda: tiempo; derecha: ritmo.', !rows.length);
  if (!svg) return;
  const width = Math.max(780, Math.max(...sides.map(side => timelines[side].length)) * 14 + 130);
  const height = 320, left = 64, right = 68, top = 36, bottom = 54;
  const plotWidth = width - left - right, plotHeight = height - top - bottom;
  const distanceMax = Math.max(...rows.map(row => row.to));
  const timeMax = Math.max(...rows.map(row => row.end)) * 1.05;
  const paceMax = Math.max(...rows.map(row => row.pace)) * 1.1;
  const x = value => left + value / distanceMax * plotWidth;
  const yTime = value => top + plotHeight * (1 - value / timeMax);
  const yPace = value => top + plotHeight * (1 - value / paceMax);
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.style.minWidth = `${width}px`;
  for (let i = 0; i <= 4; i++) {
    const fraction = i / 4, y = top + plotHeight * (1 - fraction);
    svg.append(element('line', { x1: left, x2: width - right, y1: y, y2: y, class: 'grid-line' }));
    svg.append(element('text', { x: left - 8, y: y + 4, 'text-anchor': 'end', class: 'axis-text' }, clock(timeMax * fraction)));
    svg.append(element('text', { x: width - right + 8, y: y + 4, 'text-anchor': 'start', class: 'axis-text' }, paceLabel(paceMax * fraction)));
    svg.append(element('text', { x: x(distanceMax * fraction), y: height - bottom + 22, 'text-anchor': 'middle', class: 'axis-text' }, number(distanceMax * fraction)));
  }
  svg.append(element('text', { x: left, y: 17, class: 'axis-label' }, 'Tiempo acumulado'));
  svg.append(element('text', { x: width - right, y: 17, 'text-anchor': 'end', class: 'axis-label' }, 'Ritmo /100 m'));
  svg.append(element('text', { x: width / 2, y: height - 8, 'text-anchor': 'middle', class: 'axis-label' }, 'Distancia (m)'));
  for (const side of sides) {
    for (const [index, row] of timelines[side].entries()) {
      const start = x(row.from), end = x(row.to), width = (end - start) / (sides.length === 2 ? 2 : 1);
      const bar = element('rect', { x: start + (sides.length === 2 && side === 'b' ? width : 0), y: yPace(row.pace),
        width: Math.max(0, width - 0.5), height: yPace(0) - yPace(row.pace), class: `effort-timeline-bar side-${side}` });
      tooltip(bar, `${labels[side]} · largo ${index + 1} · ${number(row.from)}–${number(row.to)} m · ${number(row.duration)} s · ${paceLabel(row.pace)} /100 m · acumulado ${clock(row.end)}${row.gap > 0 ? ` · pausa o hueco previo ${number(row.gap)} s` : row.gap < 0 ? ` · solape FIT ${number(-row.gap)} s` : ''}`);
      svg.append(bar);
    }
  }
  for (const side of sides) {
    let path = `M${x(0)},${yTime(0)}`, previousEnd = 0;
    for (const row of timelines[side]) {
      path += ` L${x(row.from)},${yTime(Math.max(previousEnd, row.start))} L${x(row.to)},${yTime(row.end)}`;
      previousEnd = row.end;
    }
    svg.append(element('path', { d: path, fill: 'none', class: `effort-timeline-line side-${side}` }));
  }
}

export function compareLineChart(container, series, { key, label, yLabel, format = number, lowerBetter = false }) {
  const rows = ['a', 'b'].flatMap(side => series[side].filter(point => Number.isFinite(point[key])).map(point => ({ ...point, side })));
  const svg = chart(container, `${label}: comparación largo a largo de los dos esfuerzos.`, rows.length < 2);
  if (!svg) return;
  const xMax = Math.max(...rows.map(row => row.x));
  const yValues = rows.map(row => row[key]);
  const yMin = Math.min(...yValues), yMax = Math.max(...yValues);
  const padding = (yMax - yMin) * 0.15 || Math.max(1, yMax * 0.05);
  const { x, y } = axes(svg, 0, xMax, yMax + padding, 'Distancia recorrida en el esfuerzo (m)', yLabel,
    value => String(Math.round(value)), format, Math.max(0, yMin - padding));
  for (const [side, color] of [['a', '#2dd4bf'], ['b', '#8b9cff']]) {
    const points = rows.filter(row => row.side === side);
    if (!points.length) continue;
    svg.append(element('polyline', { points: points.map(point => `${x(point.x)},${y(point[key])}`).join(' '), fill: 'none',
      stroke: color, 'stroke-width': 2.5, class: `compare-line compare-${side}` }));
    for (const point of points) {
      const dot = element('circle', { cx: x(point.x), cy: y(point[key]), r: 3, fill: color, class: 'data-point' });
      tooltip(dot, `${side === 'a' ? 'A' : 'B'} · ${Math.round(point.x)} m · ${label} ${format(point[key])}${lowerBetter ? ' (menor es mejor)' : ''}`);
      svg.append(dot);
    }
  }
}

export function radarChart(container, axesData, labelA, labelB) {
  const svg = chart(container, `Perfil comparado de ${labelA} y ${labelB}. 100 es el mejor de los dos en cada eje.`, axesData.length < 3);
  if (!svg) return;
  const size = 480, height = 340, cx = size / 2, cy = height / 2 + 6, radius = 118;
  svg.setAttribute('viewBox', `0 0 ${size} ${height}`);
  const angle = index => -Math.PI / 2 + index * 2 * Math.PI / axesData.length;
  const point = (index, value) => [cx + Math.cos(angle(index)) * radius * value / 100, cy + Math.sin(angle(index)) * radius * value / 100];
  for (const ring of [25, 50, 75, 100]) {
    svg.append(element('polygon', { points: axesData.map((_, index) => point(index, ring).join(',')).join(' '), class: 'radar-ring' }));
  }
  axesData.forEach((axis, index) => {
    const [ex, ey] = point(index, 100);
    svg.append(element('line', { x1: cx, y1: cy, x2: ex, y2: ey, class: 'radar-axis' }));
    const [lx, ly] = point(index, 118);
    svg.append(element('text', { x: lx, y: ly + 4, 'text-anchor': Math.abs(lx - cx) < 8 ? 'middle' : lx > cx ? 'start' : 'end', class: 'axis-text' }, axis.label));
  });
  for (const [side, color] of [['a', '#2dd4bf'], ['b', '#8b9cff']]) {
    svg.append(element('polygon', { points: axesData.map((axis, index) => point(index, axis[side]).join(',')).join(' '),
      fill: color, 'fill-opacity': 0.2, stroke: color, 'stroke-width': 2.5, class: `radar-shape radar-${side}` }));
    axesData.forEach((axis, index) => {
      const [px, py] = point(index, axis[side]);
      const dot = element('circle', { cx: px, cy: py, r: 3.5, fill: color, class: 'data-point' });
      tooltip(dot, `${side === 'a' ? labelA : labelB} · ${axis.label}: ${axis[side]}/100`);
      svg.append(dot);
    });
  }
}

export function racePlanChart(container, plan) {
  const svg = chart(container, 'Tiempo acumulado previsto frente a la línea de corte en el Lago d\'Orta', !plan?.available);
  if (!svg) return;
  const km = plan.race.distanceKm, cutoff = plan.race.cutoffSeconds / 3600;
  const central = plan.scenarios.central, optimistic = plan.scenarios.optimistic, cautious = plan.scenarios.cautious;
  const yMax = Math.max(cutoff, cautious.totalSeconds / 3600) * 1.06;
  const { x, y } = axes(svg, 0, km, yMax, 'Distancia (km)', 'Tiempo desde la salida (h)',
    value => String(Math.round(value)), value => number(value), 0);
  const line = (rows, scale = 1) => rows.map(row => `${x(row.km)},${y(row.elapsed * scale / 3600)}`).join(' ');
  const rows = [{ km: 0, elapsed: 0 }, ...plan.splits];
  const upper = line(rows, cautious.totalSeconds / central.totalSeconds);
  const lower = line([...rows].reverse(), optimistic.totalSeconds / central.totalSeconds);
  svg.append(element('polygon', { points: `${upper} ${lower}`, fill: '#9eafff', 'fill-opacity': 0.16, class: 'race-band' }));
  svg.append(element('line', { x1: x(0), y1: y(0), x2: x(km), y2: y(cutoff), class: 'race-cutoff' }));
  svg.append(element('text', { x: x(km) - 6, y: y(cutoff) - 8, 'text-anchor': 'end', class: 'race-cutoff-label' }, `Corte ${number(cutoff)} h`));
  svg.append(element('polyline', { points: line(rows), fill: 'none', stroke: '#2dd4bf', 'stroke-width': 3, class: 'race-line' }));
  for (const split of plan.splits) {
    const dot = element('circle', { cx: x(split.km), cy: y(split.elapsed / 3600), r: 3.5, fill: split.buffer < 0 ? '#ff8f80' : '#2dd4bf', class: 'data-point' });
    tooltip(dot, `Km ${number(split.km)} · ${split.clock} · colchón ${Math.round(split.buffer / 60)} min sobre la línea de corte`);
    svg.append(dot);
  }
  for (const feed of plan.feeds) {
    const mark = element('circle', { cx: x(feed.km), cy: y((feed.movingSeconds + (feed.number - 1) * plan.options.feedSeconds) / 3600), r: 6,
      fill: '#f5b971', stroke: '#fff', 'stroke-width': 1.5, class: 'race-feed' });
    tooltip(mark, `Avituallamiento ${feed.number} · km ${number(feed.km)} · ${feed.clock}`);
    svg.append(mark);
  }
}

export function weeklyChart(container, weeks, label, { distance = false, format = number, stacked = false } = {}) {
  const values = weeks.flatMap(w => [w.value, w.rolling]).filter(v => v != null);
  const svg = chart(container, stacked
    ? `${label} semanal: piscina y aguas abiertas apiladas, con media de cuatro semanas.`
    : `${label} semanal con media móvil de cuatro semanas`, !values.length);
  if (!svg) return;
  const max = Math.max(...values);
  const min = distance ? 0 : Math.min(...values);
  const padding = (max - min || max || 1) * 0.15;
  const { x, y } = axes(svg, -0.5, Math.max(0.5, weeks.length - 0.5), max + padding, 'Semana (desde el lunes)', label,
    value => weeks[Math.max(0, Math.min(weeks.length - 1, Math.round(value)))]?.date.slice(5) ?? '',
    format, distance ? 0 : Math.max(0, min - padding));
  const barWidth = Math.max(1, plotW / weeks.length * 0.7);
  for (const [key, color] of [['value', colors.weekly], ['rolling', colors.rolling]]) {
    let path = '', connected = false;
    for (const [index, week] of weeks.entries()) {
      const value = week[key];
      if (value == null) { connected = false; continue; }
      path += `${connected ? 'L' : 'M'}${x(index)},${y(value)} `;
      connected = true;
    }
    if (path && !(key === 'value' && distance)) {
      svg.append(element('path', { d: path, fill: 'none', stroke: color, 'stroke-width': 2.5 }));
    }
    for (const [index, week] of weeks.entries()) {
      const value = week[key];
      if (value == null) continue;
      if (key === 'value' && distance && stacked) {
        let cumulative = 0;
        const segments = [['pool', 'Piscina', colors.pool], ['open_water', 'Aguas abiertas', colors.open_water], ['other', 'Sin clasificar', '#78879a']];
        const description = segments.filter(([name]) => name !== 'other' || week.segments.other > 0)
          .map(([name, text]) => `${text}: ${format(week.segments[name])}`).join(' · ');
        for (const [name, text, fill] of segments) {
          const amount = week.segments[name];
          if (amount <= 0) continue;
          const mark = element('rect', { x: x(index) - barWidth / 2, y: y(cumulative + amount),
            width: barWidth, height: y(cumulative) - y(cumulative + amount), fill, class: `weekly-segment weekly-${name}` });
          tooltip(mark, `${week.date}${week.partial ? ' (semana actual incompleta)' : ''} · Segmento: ${text} · ${description} · Total: ${format(value)} — ${label}`);
          svg.append(mark);
          cumulative += amount;
        }
        if (value === 0) {
          const mark = element('rect', { x: x(index) - barWidth / 2, y: y(0) - 1, width: barWidth, height: 1, fill: colors.weekly, class: 'weekly-zero' });
          tooltip(mark, `${week.date}${week.partial ? ' (semana actual incompleta)' : ''} · ${description} · Total: ${format(value)} — ${label}`);
          svg.append(mark);
        }
        continue;
      }
      const mark = key === 'value' && distance
        ? element('rect', { x: x(index) - barWidth / 2, y: Math.min(y(value), y(0) - 1),
          width: barWidth, height: Math.max(1, y(0) - y(value)), fill: color, rx: 2 })
        : element('circle', { cx: x(index), cy: y(value), r: key === 'value' ? 4 : 3, fill: color });
      tooltip(mark, `${week.date}${week.partial ? ' (semana actual incompleta)' : ''}: ${key === 'value' ? 'semanal' : 'media de 4 semanas'} ${format(value)} — ${label}`);
      svg.append(mark);
    }
  }
}

export function swolfChart(container, activities) {
  const rows = swolfTrend(activities);
  const svg = chart(container, 'Average SWOLF by swim session over time', !rows.length);
  if (!svg) return;
  const dates = rows.map(a => localDate(a.date).getTime());
  const values = rows.map(a => a.swolf);
  const xMin = Math.min(...dates), xMax = Math.max(...dates);
  const yMin = Math.max(0, Math.min(...values) - 5), yMax = Math.max(...values) + 5;
  const { x, y } = axes(svg, xMin - (xMax === xMin ? 86400000 : 0), xMax + (xMax === xMin ? 86400000 : 0),
    yMax, 'Session date', 'Average SWOLF', value => new Date(value).toLocaleDateString('en', { month: 'short', year: '2-digit' }), number, yMin);
  const points = rows.map((a, index) => `${x(dates[index])},${y(a.swolf)}`);
  if (points.length > 1) svg.append(element('polyline', { points: points.join(' '), fill: 'none', stroke: colors.open_water, 'stroke-width': 2, opacity: 0.8 }));
  for (const [index, a] of rows.entries()) {
    const dot = element('circle', { cx: x(dates[index]), cy: y(a.swolf), r: 4, fill: colors.open_water });
    tooltip(dot, `${a.date?.slice(0, 10)} / ${a.name}: SWOLF ${number(a.swolf)}`);
    const link = element('a', { href: `#activity=${encodeURIComponent(a.id)}`, 'aria-label': `Analyze ${a.name}` });
    link.append(dot);
    svg.append(link);
  }
}

export function sessionMetricChart(container, rows, { label, yLabel = label, format = number, color = colors.pool,
  lowerIsBetter = false, rollingWindow = 5, area = false } = {}) {
  const valid = rows.filter(row => Number.isFinite(row.value) && !Number.isNaN(localDate(row.date).getTime()))
    .sort((a, b) => localDate(a.date) - localDate(b.date));
  const svg = chart(container, `${label} por sesión a lo largo del tiempo.`, !valid.length);
  if (!svg) return;
  const dates = valid.map(row => localDate(row.date).getTime());
  const values = valid.map(row => row.value);
  let min = Math.min(...values), max = Math.max(...values);
  const padding = (max - min || Math.abs(max) || 1) * 0.12;
  min = Math.max(0, min - padding); max += padding;
  const datePadding = dates[0] === dates.at(-1) ? 86400000 : 0;
  const { x, y } = axes(svg, dates[0] - datePadding, dates.at(-1) + datePadding, max, 'Fecha de sesión', yLabel,
    value => new Date(value).toLocaleDateString('es-ES', { month: 'short', year: '2-digit' }), format, min);
  const points = valid.map((row, index) => `${x(dates[index])},${y(row.value)}`);
  if (area && points.length > 1) svg.append(element('polygon', {
    points: `${points.join(' ')} ${x(dates.at(-1))},${y(min)} ${x(dates[0])},${y(min)}`,
    fill: color, 'fill-opacity': .1,
  }));
  if (points.length > 1) svg.append(element('polyline', {
    points: points.join(' '), fill: 'none', stroke: color, 'stroke-width': 1.8, opacity: .72,
  }));
  const moving = valid.map((row, index) => {
    const sample = valid.slice(Math.max(0, index - rollingWindow + 1), index + 1);
    return sample.reduce((sum, item) => sum + item.value, 0) / sample.length;
  });
  if (valid.length >= 2) svg.append(element('polyline', {
    points: moving.map((value, index) => `${x(dates[index])},${y(value)}`).join(' '),
    fill: 'none', stroke: colors.rolling, 'stroke-width': 2.5,
  }));
  for (const [index, row] of valid.entries()) {
    const dot = element('circle', { cx: x(dates[index]), cy: y(row.value), r: 3.5,
      fill: row.environment === 'open_water' ? colors.open_water : color, class: 'data-point' });
    const detail = `${row.date?.slice(0, 10)} · ${row.name ?? 'Sesión'}: ${format(row.value)}${lowerIsBetter ? ' · menor es mejor' : ''}`;
    tooltip(dot, detail);
    if (row.id) {
      const link = element('a', { href: `#activity=${encodeURIComponent(row.id)}`, 'aria-label': detail });
      link.append(dot);
      svg.append(link);
    } else svg.append(dot);
  }
}

export function categoryBarChart(container, rows, { label, yLabel = label, format = number,
  color = colors.pool, maxBars = 24, horizontal = false } = {}) {
  const valid = rows.filter(row => row.label != null && Number.isFinite(row.value)).slice(-maxBars);
  const svg = chart(container, `${label} agrupado por categoría.`, !valid.length);
  if (!svg) return;
  if (horizontal) {
    svg.setAttribute('viewBox', '0 0 640 300');
    const left = 105, right = 18, top = 15, bottom = 20;
    const max = Math.max(...valid.map(row => row.value), 1);
    const rowHeight = (300 - top - bottom) / valid.length;
    for (const [index, row] of valid.entries()) {
      const y = top + index * rowHeight + rowHeight / 2;
      const width = (640 - left - right) * row.value / max;
      svg.append(element('text', { x: left - 10, y: y + 4, 'text-anchor': 'end', class: 'axis-text' }, row.label));
      const bar = element('rect', { x: left, y: y - rowHeight * .32, width, height: rowHeight * .64, rx: 4,
        fill: row.color ?? color });
      tooltip(bar, `${row.label}: ${format(row.value)} ${yLabel}`);
      svg.append(bar);
    }
    return;
  }
  const max = Math.max(...valid.map(row => row.value), 1);
  const { x, y } = axes(svg, -0.5, valid.length - 0.5, max * 1.12, '', yLabel, () => '', format);
  const width = plotW / Math.max(1, valid.length) * .68;
  for (const [index, row] of valid.entries()) {
    const bar = element('rect', { x: x(index) - width / 2, y: y(row.value), width,
      height: Math.max(0, y(0) - y(row.value)), rx: 3, fill: row.color ?? color, opacity: .9 });
    tooltip(bar, `${row.label}: ${format(row.value)} ${yLabel}`);
    svg.append(bar);
    svg.append(element('text', { x: x(index), y: H - margin.bottom + 18, 'text-anchor': 'middle',
      class: 'axis-text', transform: valid.length > 12 ? `rotate(-40 ${x(index)} ${H - margin.bottom + 18})` : '' }, row.label));
  }
}

export function correlationMatrixChart(container, matrix, label = 'Matriz de correlaciones', { upperTriangle = false } = {}) {
  container.replaceChildren();
  if (!matrix.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = 'No hay métricas suficientes para calcular correlaciones.';
    container.append(empty);
    return;
  }
  const wrap = document.createElement('div');
  wrap.className = 'correlation-table-wrap';
  wrap.tabIndex = 0;
  wrap.setAttribute('aria-label', `${label}. Desplázate horizontal y verticalmente para ver todas las métricas.`);
  const table = document.createElement('table');
  table.className = 'correlation-table';
  const head = document.createElement('thead'), header = document.createElement('tr');
  const corner = document.createElement('th');
  corner.scope = 'col'; corner.textContent = 'Métrica';
  header.append(corner);
  for (const metric of matrix) {
    const th = document.createElement('th');
    th.scope = 'col'; th.textContent = metric.shortLabel ?? metric.label;
    th.title = metric.label; header.append(th);
  }
  head.append(header);
  const body = document.createElement('tbody');
  for (const [rowIndex, rowMetric] of matrix.entries()) {
    const row = document.createElement('tr');
    const rowHeader = document.createElement('th');
    rowHeader.scope = 'row'; rowHeader.textContent = rowMetric.shortLabel ?? rowMetric.label;
    rowHeader.title = rowMetric.label; row.append(rowHeader);
    for (const [columnIndex, columnMetric] of matrix.entries()) {
      const result = rowMetric.correlations.get(columnMetric.key);
      const cell = document.createElement('td');
      if (upperTriangle && columnIndex <= rowIndex) {
        cell.className = 'correlation-redundant';
        cell.setAttribute('aria-label', columnIndex === rowIndex ? 'Misma métrica' : 'Relación mostrada arriba');
        row.append(cell);
        continue;
      }
      const value = result?.r;
      cell.textContent = value == null ? '—' : value.toFixed(2);
      if (value != null && rowMetric.key !== columnMetric.key) {
        const strength = Math.abs(value);
        cell.className = value > 0 ? 'correlation-positive' : 'correlation-negative';
        cell.style.setProperty('--correlation-strength', String(Math.min(1, strength)));
        cell.dataset.strength = strength >= .7 ? 'strong' : strength >= .4 ? 'medium' : 'weak';
        cell.title = `${rowMetric.label} ↔ ${columnMetric.label}: r=${value.toFixed(3)}, n=${result.n}. Descriptivo, no causal.`;
        cell.setAttribute('aria-label', cell.title);
      } else if (rowMetric.key === columnMetric.key) {
        cell.className = 'correlation-diagonal';
        cell.title = `${rowMetric.label}: diagonal, n=${result?.n ?? 0}`;
      } else {
        cell.title = `${rowMetric.label} ↔ ${columnMetric.label}: no evaluable (menos de 5 pares o sin variación)`;
      }
      row.append(cell);
    }
    body.append(row);
  }
  table.append(head, body);
  wrap.append(table);
  const insights = [];
  for (let row = 0; row < matrix.length; row++) {
    for (let column = row + 1; column < matrix.length; column++) {
      const result = matrix[row].correlations.get(matrix[column].key);
      if (result?.r != null) insights.push({ result, a: matrix[row], b: matrix[column] });
    }
  }
  insights.sort((a, b) => Math.abs(b.result.r) - Math.abs(a.result.r));
  const insightPanel = document.createElement('div');
  insightPanel.className = 'correlation-insights';
  const heading = document.createElement('h4');
  heading.textContent = 'Relaciones más fuertes';
  const list = document.createElement('ol');
  for (const { result, a, b } of insights.slice(0, 5)) {
    const item = document.createElement('li');
    item.append(document.createTextNode(`${a.shortLabel ?? a.label} ↔ ${b.shortLabel ?? b.label}`));
    const value = document.createElement('strong');
    value.textContent = `r ${result.r.toFixed(2)} · n ${result.n}`;
    item.append(value);
    list.append(item);
  }
  if (!list.childElementCount) {
    const item = document.createElement('li');
    item.textContent = 'Todavía no hay suficientes pares medidos y variados.';
    list.append(item);
  }
  insightPanel.append(heading, list);
  container.append(insightPanel, wrap);
}

export function readinessTrendChart(container, history, period = 'day', selected = 'overall') {
  container.replaceChildren();
  const grouped = new Map();
  for (const point of history) {
    const date = localDate(`${point.date}T12:00:00`);
    const monday = new Date(date);
    monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
    const key = period === 'week' ? dateKey(monday) : period === 'month' ? point.date.slice(0, 7) : point.date;
    grouped.set(key, point);
  }
  const points = [...grouped.values()];
  if (!points.length) {
    const empty = document.createElement('p');
    empty.className = 'trend-empty';
    empty.textContent = 'Importa tus actividades para empezar a ver la evolución de tu preparación.';
    container.append(empty);
    return;
  }
  const percent = value => Number.isFinite(value)
    ? `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(value)}%` : '--';
  const pointsLabel = value => Number.isFinite(value)
    ? new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(value) : '--';
  const valueFor = point => {
    if (selected === 'overall') return point.score;
    const check = point.checks.find(item => item.id === selected);
    return check?.available ? check.progress : null;
  };
  const selectedTitle = selected === 'overall' ? 'Índice general'
    : points.at(-1).checks.find(check => check.id === selected)?.title ?? 'Check';
  const width = 900, height = 300, left = 54, right = 22, top = 24, bottom = 42;
  const times = points.map(point => localDate(`${point.date}T12:00:00`).getTime());
  const span = times.at(-1) - times[0];
  const x = index => left + (span ? (times[index] - times[0]) / span * (width - left - right) : (width - left - right) / 2);
  const y = value => top + (100 - value) / 100 * (height - top - bottom);
  const svg = element('svg', { viewBox: `0 0 ${width} ${height}`, role: 'group',
    'aria-label': `Evolución de ${selectedTitle}. Selecciona un punto para ver el detalle.` });
  svg.append(element('title', {}, `Evolución de ${selectedTitle}`));
  const tone = value => value >= 85 ? '#34d399' : value >= 70 ? '#2dd4bf' : value >= 45 ? '#f5b971' : '#ff8f80';
  const gradient = element('linearGradient', { id: 'readiness-gradient', gradientUnits: 'userSpaceOnUse',
    x1: 0, x2: 0, y1: y(100), y2: y(0) });
  for (const [offset, color] of [[0, '#34d399'], [0.15, '#34d399'], [0.3, '#2dd4bf'], [0.5, '#f5b971'], [0.75, '#ff8f80'], [1, '#ff6b6b']]) {
    gradient.append(element('stop', { offset, 'stop-color': color }));
  }
  const defs = element('defs');
  defs.append(gradient);
  svg.append(defs);
  for (const [from, to, color, label] of [[85, 100, '#34d399', 'Sólida'], [70, 85, '#2dd4bf', 'Buen camino'],
    [45, 70, '#f5b971', 'En construcción'], [0, 45, '#ff8f80', 'Base baja']]) {
    svg.append(element('rect', { x: left, y: y(to), width: width - left - right, height: y(from) - y(to),
      fill: color, 'fill-opacity': 0.07, class: 'readiness-zone' }));
    svg.append(element('text', { x: left + 8, y: y(to) + 13, 'text-anchor': 'start', class: 'zone-label',
      fill: color }, label));
  }
  for (const guide of [45, 70, 85]) {
    svg.append(element('line', { x1: left, x2: width - right, y1: y(guide), y2: y(guide), class: 'guide' }));
    svg.append(element('text', { x: left - 8, y: y(guide) + 4, 'text-anchor': 'end', class: 'guide-label' }, `${guide}%`));
  }
  let linePath = '', previous = false, areaPath = '', areaStart = null, areaLast = null;
  const closeArea = () => {
    if (areaStart != null) areaPath += ` L${areaLast},${y(0).toFixed(1)} L${areaStart},${y(0).toFixed(1)} Z`;
    areaStart = null;
  };
  for (const [index, point] of points.entries()) {
    const value = valueFor(point);
    if (!Number.isFinite(value)) { previous = false; closeArea(); continue; }
    linePath += `${previous ? ' L' : ' M'}${x(index).toFixed(1)},${y(value).toFixed(1)}`;
    areaPath += `${previous ? ' L' : ' M'}${x(index).toFixed(1)},${y(value).toFixed(1)}`;
    if (!previous) areaStart = x(index).toFixed(1);
    areaLast = x(index).toFixed(1);
    previous = true;
  }
  closeArea();
  if (linePath) {
    const line = element('path', { class: 'readiness-line', d: linePath.trim() });
    line.style.stroke = 'url(#readiness-gradient)';
    svg.append(element('path', { class: 'readiness-area', d: areaPath.trim(), fill: 'url(#readiness-gradient)', 'fill-opacity': 0.14, stroke: 'none' }), line);
  }
  const popup = document.createElement('dialog');
  popup.className = 'readiness-popup';
  popup.setAttribute('aria-labelledby', 'readiness-popup-title');
  const popupHeader = document.createElement('div');
  popupHeader.className = 'readiness-popup-header';
  const heading = document.createElement('h3');
  heading.id = 'readiness-popup-title';
  heading.textContent = 'Desglose de preparación';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'readiness-popup-close';
  close.setAttribute('aria-label', 'Cerrar detalle');
  close.textContent = '×';
  close.addEventListener('click', () => popup.close());
  popup.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); popup.close(); }
  });
  popupHeader.append(heading, close);
  const navigation = document.createElement('div');
  navigation.className = 'readiness-popup-navigation';
  const previousDate = document.createElement('button'), nextDate = document.createElement('button');
  previousDate.type = nextDate.type = 'button';
  previousDate.className = nextDate.className = 'secondary readiness-date-button';
  previousDate.textContent = '←';
  nextDate.textContent = '→';
  previousDate.setAttribute('aria-label', 'Fecha anterior');
  nextDate.setAttribute('aria-label', 'Fecha siguiente');
  const currentDate = document.createElement('strong');
  navigation.append(previousDate, currentDate, nextDate);
  const detail = document.createElement('div');
  detail.className = 'readiness-point-detail';
  popup.append(popupHeader, navigation, detail);
  const dateLabel = document.createElement('label');
  dateLabel.className = 'readiness-detail-date';
  dateLabel.textContent = 'Abrir detalle por fecha ';
  const dateSelector = document.createElement('select');
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Seleccionar fecha';
  dateSelector.append(placeholder);
  for (const point of points) {
    const option = document.createElement('option');
    option.value = point.date;
    option.textContent = localDate(`${point.date}T12:00:00`).toLocaleDateString('es-ES');
    dateSelector.append(option);
  }
  dateLabel.append(dateSelector);
  const showDetail = point => {
    const index = points.indexOf(point);
    currentDate.textContent = localDate(`${point.date}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
    dateSelector.value = point.date;
    previousDate.disabled = index === 0;
    nextDate.disabled = index === points.length - 1;
    const summary = document.createElement('div');
    summary.className = 'readiness-popup-summary';
    for (const [label, value, note] of [
      ['Índice', percent(point.score), 'sobre 100 puntos'],
      ['Cobertura', percent(point.evidenceWeight), 'del índice con datos'],
    ]) {
      const metric = document.createElement('div');
      const caption = document.createElement('span'), number = document.createElement('strong'), description = document.createElement('small');
      caption.textContent = label;
      number.textContent = value;
      description.textContent = note;
      metric.append(caption, number, description);
      summary.append(metric);
    }
    const explanation = document.createElement('p');
    explanation.className = 'readiness-popup-explanation';
    explanation.textContent = 'El progreso determina los puntos aportados. Sin datos no suma; las cifras están redondeadas.';
    const list = document.createElement('ul');
    list.className = 'readiness-breakdown';
    for (const check of point.checks) {
      const item = document.createElement('li');
      item.className = 'readiness-breakdown-item';
      if (check.id === selected) item.className += ' is-selected';
      const progress = check.available ? check.progress : null;
      const contribution = Number.isFinite(progress) ? progress * check.weight / 100 : null;
      const top = document.createElement('div');
      top.className = 'readiness-breakdown-heading';
      const title = document.createElement('strong'), value = document.createElement('span');
      title.textContent = check.title;
      value.textContent = Number.isFinite(progress) ? percent(progress) : 'Sin datos';
      top.append(title, value);
      const track = document.createElement('div');
      track.className = 'readiness-breakdown-track';
      track.setAttribute('role', 'progressbar');
      track.setAttribute('aria-label', `Progreso de ${check.title}`);
      track.setAttribute('aria-valuemin', '0');
      track.setAttribute('aria-valuemax', '100');
      if (Number.isFinite(progress)) track.setAttribute('aria-valuenow', String(progress));
      else track.setAttribute('aria-valuetext', 'Sin datos');
      const fill = document.createElement('span');
      fill.style.width = `${Number.isFinite(progress) ? Math.max(0, Math.min(100, progress)) : 0}%`;
      track.append(fill);
      const contributionLabel = document.createElement('small');
      contributionLabel.textContent = Number.isFinite(contribution)
        ? `Aporta ${pointsLabel(contribution)} de ${pointsLabel(check.weight)} puntos`
        : `Sin datos · hasta ${pointsLabel(check.weight)} puntos`;
      item.append(top, track, contributionLabel);
      list.append(item);
    }
    detail.replaceChildren(summary, explanation, list);
    if (!popup.open) popup.showModal();
  };
  previousDate.addEventListener('click', () => {
    const index = points.findIndex(point => point.date === dateSelector.value);
    if (index > 0) showDetail(points[index - 1]);
  });
  nextDate.addEventListener('click', () => {
    const index = points.findIndex(point => point.date === dateSelector.value);
    if (index >= 0 && index < points.length - 1) showDetail(points[index + 1]);
  });
  dateSelector.addEventListener('change', () => {
    const point = points.find(item => item.date === dateSelector.value);
    if (point) showDetail(point);
  });
  popup.addEventListener('close', () => { dateSelector.value = ''; });
  for (const [index, point] of points.entries()) {
    const value = valueFor(point);
    if (!Number.isFinite(value)) continue;
    const target = element('g', { class: 'readiness-point', tabindex: 0,
      role: 'button', 'aria-label': `${point.date}: ${selectedTitle} ${percent(value)}. Ver detalle de los checks.` });
    target.style.setProperty('--tone', tone(value));
    target.append(element('circle', { cx: x(index), cy: y(value), r: 10, class: 'readiness-point-hit' }),
      element('circle', { cx: x(index), cy: y(value), r: 3, class: 'readiness-point-marker' }));
    target.addEventListener('click', () => showDetail(point));
    target.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); showDetail(point); }
    });
    svg.append(target);
  }
  for (const index of [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])]) {
    svg.append(element('text', { x: x(index), y: height - 12,
      'text-anchor': index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle',
      class: 'date-label' }, localDate(`${points[index].date}T12:00:00`).toLocaleDateString('es-ES')));
  }
  if (!linePath) {
    const empty = document.createElement('p');
    empty.className = 'trend-empty';
    empty.textContent = 'No hay datos evaluables para este check en las fechas mostradas.';
    container.append(empty);
  }
  container.append(svg, dateLabel, popup);
}

function loadLand() {
  if (!landPromise) {
    landPromise = fetch('/land-10m.json').then(response => {
      if (!response.ok) throw new Error(`Offline map HTTP ${response.status}`);
      return response.json();
    }).then(topology => {
      if (!globalThis.topojson) throw new Error('Offline map decoder is unavailable.');
      return globalThis.topojson.feature(topology, topology.objects.land).features[0].geometry.coordinates;
    }).catch(error => {
      landPromise = null;
      throw error;
    });
  }
  return landPromise;
}

function clipRing(points, width, height) {
  let result = points;
  for (const [axis, limit, keepAbove] of [[0, 0, true], [0, width, false], [1, 0, true], [1, height, false]]) {
    if (!result.length) break;
    const clipped = [];
    let previous = result.at(-1);
    let previousInside = keepAbove ? previous[axis] >= limit : previous[axis] <= limit;
    for (const current of result) {
      const currentInside = keepAbove ? current[axis] >= limit : current[axis] <= limit;
      if (currentInside !== previousInside) {
        const ratio = (limit - previous[axis]) / (current[axis] - previous[axis]);
        clipped.push([previous[0] + ratio * (current[0] - previous[0]), previous[1] + ratio * (current[1] - previous[1])]);
      }
      if (currentInside) clipped.push(current);
      previous = current;
      previousInside = currentInside;
    }
    result = clipped;
  }
  return result;
}

const routeCleanup = new WeakMap();
export function routeMap(container, activities, routePoints) {
  routeCleanup.get(container)?.();
  container.replaceChildren();
  const eligible = activities.filter(activity => activity.type === 'open_water' &&
    routePoints.filter(point => point.activityId === activity.id && Number.isFinite(point.lat) &&
      Number.isFinite(point.lon) && Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180).length >= 2);
  if (!eligible.length) { chart(container, 'Open-water GPS routes', true); return; }
  const notice = document.createElement('p');
  notice.className = 'hint';
  notice.textContent = 'Todas las rutas GPS. OpenStreetMap recibe la zona visible, tu IP y el origen de esta aplicación, no la ruta GPS ni tus métricas.';
  const host = document.createElement('div');
  host.className = 'online-route-map';
  const warning = document.createElement('p');
  warning.className = 'warning';
  warning.setAttribute('role', 'alert');
  container.append(notice, host, warning);
  let map = null, resize = null, observer = null;
  const cleanup = () => {
    resize?.disconnect(); observer?.disconnect();
    map?.remove(); map = null;
  };
  routeCleanup.set(container, cleanup);
  const render = () => {
    cleanup(); warning.textContent = ''; host.replaceChildren();
    const selected = eligible;
    if (!globalThis.L) {
      warning.textContent = 'No se ha cargado OpenStreetMap. Recarga la página para volver a intentarlo.';
      return;
    }
    map = globalThis.L.map(host, { scrollWheelZoom: false });
    globalThis.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      referrerPolicy: 'origin',
    }).on('tileerror', () => {
      warning.textContent = 'No se han podido cargar algunas teselas. Comprueba tu conexión; las rutas GPS siguen visibles.';
    }).addTo(map);
    const bounds = [];
    const origin = routePoints.find(point => point.activityId === selected[0].id && Number.isFinite(point.lon)).lon;
    for (const activity of selected) {
      const points = routePoints.filter(point => point.activityId === activity.id && Number.isFinite(point.lat) &&
        Number.isFinite(point.lon) && Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180)
        .sort((a, b) => a.sequence - b.sequence)
        .map(point => [point.lat, origin + ((point.lon - origin + 540) % 360 - 180)]);
      bounds.push(...points);
      const popup = document.createElement('a');
      popup.href = `#activity=${encodeURIComponent(activity.id)}`;
      popup.textContent = `${activity.date?.slice(0, 10)} / ${activity.name} — Analyze`;
      globalThis.L.polyline(points, { color: voyageColor(eligible.indexOf(activity)), weight: 4 }).bindPopup(popup).addTo(map);
      for (const [position, text, color] of [[points[0], 'Start', '#168b76'], [points.at(-1), 'Finish', '#be6715']]) {
        globalThis.L.circleMarker(position, { radius: 6, color, fillOpacity: 1 }).bindTooltip(text).addTo(map);
      }
    }
    map.fitBounds(bounds, { padding: [30, 30], maxZoom: 16 });
    resize = new ResizeObserver(() => map?.invalidateSize());
    resize.observe(host);
    observer = new MutationObserver(() => { if (!host.isConnected) cleanup(); });
    observer.observe(document.body, { childList: true, subtree: true });
  };
  render();
}

function offlineRouteMap(container, activities, routePoints) {
  const activityById = new Map(activities.filter(a => a.type === 'open_water').map(a => [a.id, a]));
  const byId = new Map();
  for (const point of routePoints) {
    if (!activityById.has(point.activityId) || !Number.isFinite(point.lat) || !Number.isFinite(point.lon) ||
      Math.abs(point.lat) > 90 || Math.abs(point.lon) > 180) continue;
    if (!byId.has(point.activityId)) byId.set(point.activityId, []);
    byId.get(point.activityId).push(point);
  }
  const routes = [...byId.entries()].map(([id, points]) => ({
    activity: activityById.get(id), points: points.sort((a, b) => a.sequence - b.sequence),
  })).filter(route => route.points.length > 1);
  const svg = chart(container, 'Open-water GPS routes on an approximate offline Natural Earth map.', !routes.length);
  if (!svg) return;
  const W = 800, H = 420, pad = 32;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const all = routes.flatMap(route => route.points);
  const latitude = all.reduce((sum, point) => sum + point.lat, 0) / all.length;
  const origin = all[0].lon;
  const longitude = lon => ((lon - origin + 540) % 360 - 180) * Math.max(0.001, Math.cos(latitude * Math.PI / 180));
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const point of all) {
    const px = longitude(point.lon);
    minX = Math.min(minX, px); maxX = Math.max(maxX, px);
    minY = Math.min(minY, point.lat); maxY = Math.max(maxY, point.lat);
  }
  if (maxX === minX) { minX -= 0.0001; maxX += 0.0001; }
  if (maxY === minY) { minY -= 0.0001; maxY += 0.0001; }
  const scale = Math.min((W - pad * 2) / (maxX - minX), (H - pad * 2) / (maxY - minY));
  const xOffset = (W - (maxX - minX) * scale) / 2;
  const yOffset = (H - (maxY - minY) * scale) / 2;
  svg.append(element('rect', { x: 1, y: 1, width: W - 2, height: H - 2, rx: 8, fill: '#0c1923', stroke: '#253641' }));
  const landLayer = element('g', { fill: '#294c4d', stroke: '#548277', 'stroke-width': 1, 'fill-rule': 'evenodd' });
  svg.append(landLayer);
  loadLand().then(polygons => {
    if (!svg.isConnected) return;
    for (const polygon of polygons) {
      const paths = [];
      for (const ring of polygon) {
        let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
        const points = ring.map(([lon, lat]) => {
          const x = xOffset + (longitude(lon) - minX) * scale;
          const y = H - yOffset - (lat - minY) * scale;
          west = Math.min(west, x); east = Math.max(east, x);
          south = Math.min(south, y); north = Math.max(north, y);
          return [x, y];
        });
        if (east < 0 || west > W || north < 0 || south > H) continue;
        const clipped = clipRing(points, W, H);
        if (clipped.length >= 3) paths.push(`M${clipped.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}Z`);
      }
      if (paths.length) landLayer.append(element('path', { d: paths.join('') }));
    }
  }).catch(() => {
    if (!svg.isConnected) return;
    const warning = document.createElement('p');
    warning.className = 'warning';
    warning.textContent = 'Could not load the offline basemap. The GPS route is shown without geographic context; check that map assets are installed and restart the server.';
    container.append(warning);
  });
  for (let index = 1; index < 4; index++) {
    svg.append(element('line', { x1: pad + index * (W - pad * 2) / 4, x2: pad + index * (W - pad * 2) / 4, y1: pad, y2: H - pad, class: 'grid-line' }));
    svg.append(element('line', { x1: pad, x2: W - pad, y1: pad + index * (H - pad * 2) / 4, y2: pad + index * (H - pad * 2) / 4, class: 'grid-line' }));
  }
  const palette = ['#54dbcb', '#9eafff', '#f5bc72', '#ff8b88', '#8ad3ff', '#d2a4ff'];
  for (const [index, route] of routes.entries()) {
    const position = point => [xOffset + (longitude(point.lon) - minX) * scale, H - yOffset - (point.lat - minY) * scale];
    const points = route.points.map(point => position(point).join(','));
    const line = element('polyline', { points: points.join(' '), fill: 'none', stroke: palette[index % palette.length],
      'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: 0.9 });
    tooltip(line, `${route.activity.date?.slice(0, 10)} / ${route.activity.name}: ${route.activity.distance > 0 ? number(route.activity.distance / 1000) + ' km' : 'distance unavailable'}`);
    const link = element('a', { href: `#activity=${encodeURIComponent(route.activity.id)}`, 'aria-label': `Analyze ${route.activity.name}` });
    link.append(line);
    svg.append(link);
    for (const [point, label, fill] of [[route.points[0], 'Start', '#54dbcb'], [route.points.at(-1), 'Finish', '#f5bc72']]) {
      const [cx, cy] = position(point);
      const marker = element('circle', { cx, cy, r: 6, fill, stroke: '#0c1923', 'stroke-width': 2 });
      tooltip(marker, `${label} / ${route.activity.name}`);
      link.append(marker);
    }
  }
  svg.append(element('text', { x: 24, y: 25, class: 'axis-text' }, 'N'));
  svg.append(element('text', { x: W - 24, y: H - 15, 'text-anchor': 'end', class: 'axis-text' }, 'START / FINISH'));
}

export function heatmap(container, cells) {
  container.replaceChildren();
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const max = Math.max(1, ...cells.flat());
  const svg = element('svg', { viewBox: '0 0 780 250', role: 'img', 'aria-label': 'Session starts by local weekday and hour; brighter cells mean more sessions.' });
  svg.append(element('title', {}, 'Session starts by local weekday and hour'));
  days.forEach((day, row) => {
    svg.append(element('text', { x: 38, y: 40 + row * 28, 'text-anchor': 'end', class: 'axis-text' }, day));
    cells[row].forEach((count, hour) => {
      const cell = element('rect', { x: 50 + hour * 30, y: 24 + row * 28, width: 25, height: 22, rx: 4,
        fill: count ? '#54dbcb' : '#1c303e', 'fill-opacity': count ? 0.2 + 0.8 * count / max : 1 });
      tooltip(cell, `${day} ${String(hour).padStart(2, '0')}:00 - ${hour + 1}:00: ${count} session starts`);
      svg.append(cell);
    });
  });
  for (let hour = 0; hour < 24; hour++) svg.append(element('text', { x: 62 + hour * 30, y: 238, 'text-anchor': 'middle', class: 'axis-text' }, String(hour).padStart(2, '0')));
  container.append(svg);
}
