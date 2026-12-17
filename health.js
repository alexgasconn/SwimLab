import {
  metrics, primaryCharts, dayOffset, normalizeHealth, formScore, aggregate,
  rollingMean, comparisons, sleepQuality, vo2Zones, trend,
} from './health-analytics.mjs';
import { sharedGarminKey } from './garmin-auth.mjs';

const $ = id => document.getElementById(id);
const cloud = document.documentElement.dataset.storage === 'cloud';
const today = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();
const formatter = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
const fmt = value => value == null || !Number.isFinite(value) ? '—' : formatter.format(value);
let blocks = [], nights = [], weights = [], model = null, secret = '';

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
}
function status(message, error = false) {
  $('health-status').textContent = message;
  $('health-status').className = error ? 'error' : '';
}
async function request(body) {
  const response = await fetch('/api/health', {
    method: body ? 'POST' : 'GET',
    ...(body ? { headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, ...(cloud ? {} : { apiKey: secret }) }) } : {}),
    signal: AbortSignal.timeout(115000),
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error ?? `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return data;
}
function saveKey() {
  if (cloud) return;
  secret = sharedGarminKey();
}
if (!cloud) {
  secret = sharedGarminKey();
}
$('vo2-sex').value = localStorage.getItem('garmin-lab-vo2-sex') ?? 'male';
$('vo2-sex').addEventListener('change', () => {
  localStorage.setItem('garmin-lab-vo2-sex', $('vo2-sex').value);
  renderCharts();
});
$('kpi-window-a').value = localStorage.getItem('garmin-lab-kpi-window-a') ?? '7';
$('kpi-window-b').value = localStorage.getItem('garmin-lab-kpi-window-b') ?? '28';
for (const id of ['kpi-window-a', 'kpi-window-b']) {
  $(id).addEventListener('change', () => {
    localStorage.setItem(`garmin-lab-${id}`, $(id).value);
    renderKpis();
  });
}
$('night-date').value = today;
$('night-date').max = today;

async function loadSaved() {
  try {
    const saved = await request();
    blocks = saved.blocks ?? [];
    nights = saved.nights ?? [];
    weights = saved.weights ?? [];
    $('health-source').textContent = blocks.length ? `${cloud ? 'CLOUD POSTGRES' : 'LOCAL SQLITE'} · GUARDADO` : 'SIN DATOS';
    render();
    const latestNight = nights.find(night => night.to === today);
    if (latestNight) renderNight(latestNight);
    status(blocks.length ? 'Datos guardados cargados sin consultar Garmin.' : 'No hay histórico guardado. Sincroniza desde Swim.');
  } catch (error) {
    status(`No se pudieron cargar los datos guardados: ${error.message}`, true);
  }
}

$('health-period').addEventListener('change', () => { render(); });
$('health-group').addEventListener('change', render);

function render() {
  model = normalizeHealth(blocks, { nights, weights });
  renderScore();
  renderKpis();
  renderCharts();
  renderDiagnostics();
  $('health-source').textContent = blocks.length ? `${cloud ? 'CLOUD POSTGRES' : 'LOCAL SQLITE'} · ${blocks.length} BLOQUES` : 'SIN DATOS';
}

function toneForChange(change, direction) {
  if (change == null || change === 0 || direction === 0) return 'neutral';
  return change * direction > 0 ? 'positive' : 'negative';
}
function renderScore() {
  const result = formScore(model.series, today);
  const score = result.score == null ? null : Math.round(result.score);
  $('health-score').textContent = score ?? '—';
  $('health-score-coverage').textContent = `${result.coverage}/5 señales`;
  $('health-score-title').textContent = score == null ? 'Aún sin base suficiente'
    : score >= 75 ? 'Buena recuperación relativa' : score >= 60 ? 'Forma estable'
      : score >= 45 ? 'Señales mixtas' : 'Recuperación por debajo de tu base';
  $('health-score-explanation').textContent = score == null
    ? 'Se necesitan al menos 3 lecturas recientes y 14 de base en tres señales.'
    : 'Índice orientativo frente a tu propia base de 28 días. Puntos altos no son un diagnóstico ni sustituyen síntomas clínicos.';
  document.querySelector('.health-score-ring')?.style.setProperty('--score', score ?? 0);
  const components = $('health-score-components');
  components.replaceChildren(...result.components.map(component => {
    const chip = node('span', `${metrics[component.key].label} ${Math.round(component.score)}`, 'score-component');
    chip.dataset.tone = component.score >= 60 ? 'positive' : component.score >= 45 ? 'neutral' : 'negative';
    return chip;
  }));
}

// KPI cards compare today's latest reading against the mean of two configurable
// trailing windows (short/long), each showing its own % change and sample count.
function renderKpis() {
  const kpis = $('health-kpis');
  kpis.replaceChildren();
  const windowA = Number($('kpi-window-a').value);
  const windowB = Number($('kpi-window-b').value);
  for (const key of primaryCharts) {
    const config = metrics[key];
    const result = comparisons(model.series[key], today, [windowA, windowB]);
    const kpi = node('article', null, 'health-kpi');
    const primaryChange = result.windows[0]?.change ?? null;
    kpi.dataset.tone = toneForChange(primaryChange, config.direction);
    kpi.append(node('span', config.label));
    kpi.append(node('strong', result.latest ? `${fmt(result.latest.value)} ${config.unit}`.trim() : '—'));
    kpi.append(node('small', result.latest ? result.latest.date : 'Sin datos'));
    for (const w of result.windows) {
      const text = w.average == null ? `vs ${w.days} d: sin datos`
        : `vs ${w.days} d (media ${fmt(w.average)}${config.unit ? ` ${config.unit}` : ''}, n=${w.count}): ${w.change >= 0 ? '+' : ''}${fmt(w.change)} %`;
      kpi.append(node('small', text, w.change != null ? (w.change * config.direction >= 0 ? 'health-good' : 'health-bad') : ''));
    }
    kpis.append(kpi);
  }
}

function metricCard(label, value, note) {
  const card = node('article', null, 'health-metric-card');
  card.append(node('header', label), node('strong', value), node('p', note));
  return card;
}

const hrvLabels = { BALANCED: 'Equilibrada', UNBALANCED: 'Desequilibrada', LOW: 'Baja', POOR: 'Baja', NONE: 'Sin estado' };

function renderCharts() {
  const graphs = $('health-charts');
  graphs.replaceChildren();
  const group = $('health-group').value;
  const first = dayOffset(today, 1 - Number($('health-period').value));
  for (const key of primaryCharts) {
    const config = metrics[key];
    const raw = model.series[key].filter(row => row.date >= first && row.date <= today);
    const buckets = aggregate(raw, group, first, today);
    const chart = node('article', null, `panel health-chart-card chart-${key}`);
    const heading = node('div', null, 'health-chart-heading');
    heading.append(node('h3', `${config.label} ${config.unit ? `(${config.unit})` : ''}`));
    if (key === 'weight') heading.append(node('span', 'GOOGLE SHEETS', 'metric-tag'));
    if (key === 'hrv' && model.hrvStatus) heading.append(node('span', `ESTADO GARMIN: ${hrvLabels[model.hrvStatus.status] ?? model.hrvStatus.status ?? '—'}`, 'metric-tag'));
    chart.append(heading);
    const known = buckets.filter(row => Number.isFinite(row.value));
    if (!known.length) {
      chart.append(node('p', 'Sin datos guardados para este periodo.', 'hint'));
      graphs.append(chart);
      continue;
    }
    const linear = trend(buckets);
    chart.append(node('p', linear
      ? `Tendencia: ${linear.weekly >= 0 ? '▲' : '▼'} ${fmt(Math.abs(linear.weekly))} ${config.unit}/semana`
      : 'Sin datos suficientes para estimar tendencia.', 'hint'));
    if (key === 'sleep') renderSleepChart(chart, buckets);
    else if (key === 'hrv') renderHrvChart(chart, buckets);
    else if (key === 'vo2') renderScatterRollingChart(chart, buckets, { key, shortDays: 30, longDays: 90, zoneSex: $('vo2-sex').value });
    else if (key === 'weight') renderScatterRollingChart(chart, buckets, { key, shortDays: 7, longDays: 30 });
    graphs.append(chart);
  }
}

// Shared plotting primitive: maps buckets onto an evenly spaced index axis (not raw
// calendar spacing), so day/week/month groupings always render with consistent,
// non-distorted spacing regardless of gaps or sampling frequency.
function createPlot(buckets, extraValues = []) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 680 260');
  svg.setAttribute('role', 'img');
  svg.classList.add('health-chart');
  const plot = { left: 52, right: 660, top: 16, bottom: 214 };
  const known = buckets.filter(row => Number.isFinite(row.value)).map(row => row.value);
  const values = known.concat(extraValues.filter(Number.isFinite));
  let min = values.length ? Math.min(...values) : 0;
  let max = values.length ? Math.max(...values) : 1;
  if (min === max) { min -= Math.max(1, Math.abs(min) * .05); max += Math.max(1, Math.abs(max) * .05); }
  else { const pad = (max - min) * .1; min -= pad; max += pad; }
  const n = buckets.length;
  const x = index => n <= 1 ? (plot.left + plot.right) / 2 : plot.left + index / (n - 1) * (plot.right - plot.left);
  const y = value => plot.bottom - (value - min) / (max - min) * (plot.bottom - plot.top);
  const add = (tag, attrs, text) => {
    const element = document.createElementNS(ns, tag);
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
    if (text != null) element.textContent = text;
    svg.append(element);
    return element;
  };
  const indexByDate = new Map(buckets.map((row, index) => [row.date, index]));
  return { svg, plot, x, y, add, min, max, n, indexByDate };
}
function drawAxes(chart, buckets) {
  for (const value of [chart.min, (chart.min + chart.max) / 2, chart.max]) {
    chart.add('line', { x1: chart.plot.left, y1: chart.y(value), x2: chart.plot.right, y2: chart.y(value), class: 'health-grid-line' });
    chart.add('text', { x: 2, y: chart.y(value) + 4, class: 'health-axis' }, fmt(value));
  }
  if (buckets.length) {
    chart.add('text', { x: chart.plot.left, y: 234, class: 'health-axis' }, buckets[0].date);
    chart.add('text', { x: chart.plot.right, y: 234, 'text-anchor': 'end', class: 'health-axis' }, buckets.at(-1).date);
  }
}
function addTitle(ns, element, text) {
  const title = document.createElementNS(ns, 'title');
  title.textContent = text;
  element.append(title);
}

// Sueño: barras de 4 colores (mala/aceptable/buena/excelente, por puntuación o duración)
// con una media móvil de 7 días superpuesta.
function renderSleepChart(container, buckets) {
  const ns = 'http://www.w3.org/2000/svg';
  const rolling = rollingMean(buckets, 7);
  const chart = createPlot(buckets, rolling.map(row => row.value));
  const barWidth = Math.max(3, Math.min(16, (chart.plot.right - chart.plot.left) / Math.max(1, buckets.length) * .62));
  buckets.forEach((row, index) => {
    if (!Number.isFinite(row.value)) return;
    const quality = sleepQuality(row);
    const bar = chart.add('rect', {
      x: chart.x(index) - barWidth / 2, y: chart.y(row.value), width: barWidth,
      height: Math.max(1, chart.plot.bottom - chart.y(row.value)), class: `health-bar sleep-${quality}`, tabindex: 0,
    });
    addTitle(ns, bar, `${row.date}: ${fmt(row.value)} h${Number.isFinite(row.score) ? ` · puntuación ${fmt(row.score)}` : ''} · ${quality}`);
  });
  if (rolling.length > 1) chart.add('polyline', {
    points: rolling.map(row => `${chart.x(chart.indexByDate.get(row.date))},${chart.y(row.value)}`).join(' '),
    class: 'health-rolling-line',
  });
  drawAxes(chart, buckets);
  container.append(chart.svg);
  const legend = node('div', null, 'chart-legend');
  for (const [key, label] of [['poor', 'Mala'], ['fair', 'Aceptable'], ['good', 'Buena'], ['excellent', 'Excelente']]) {
    legend.append(node('span', label, `sleep-${key}`));
  }
  legend.append(node('span', 'Media móvil 7 días', 'legend-line'));
  container.append(legend);
}

// HRV: banda de referencia por día (baseline oficial de Garmin si está disponible,
// o media ± 1 desviación de los 28 días previos como aproximación declarada).
// Puntos por debajo de la banda en rojo, por encima en ámbar, dentro en verde/teal.
function renderHrvChart(container, buckets) {
  const ns = 'http://www.w3.org/2000/svg';
  const bandValues = buckets.flatMap(row => [row.baselineLow, row.baselineHigh]).filter(Number.isFinite);
  const chart = createPlot(buckets, bandValues);
  const withBand = buckets.map((row, index) => ({ ...row, index })).filter(row => Number.isFinite(row.baselineLow) && Number.isFinite(row.baselineHigh));
  if (withBand.length > 1) {
    const top = withBand.map(row => `${chart.x(row.index)},${chart.y(row.baselineHigh)}`);
    const bottom = withBand.slice().reverse().map(row => `${chart.x(row.index)},${chart.y(row.baselineLow)}`);
    chart.add('polygon', { points: [...top, ...bottom].join(' '), class: 'health-band' });
  }
  const known = buckets.filter(row => Number.isFinite(row.value));
  if (known.length > 1) chart.add('polyline', {
    points: known.map(row => `${chart.x(chart.indexByDate.get(row.date))},${chart.y(row.value)}`).join(' '), class: 'health-line',
  });
  buckets.forEach((row, index) => {
    if (!Number.isFinite(row.value)) return;
    const tone = row.baselineLow != null && row.value < row.baselineLow ? 'low'
      : row.baselineHigh != null && row.value > row.baselineHigh ? 'high' : 'normal';
    const point = chart.add('circle', { cx: chart.x(index), cy: chart.y(row.value), r: 4, class: `health-point hrv-${tone}`, tabindex: 0 });
    const source = row.baselineSource === 'garmin' ? 'baseline Garmin' : row.baselineSource === 'proxy' ? 'aprox. 28 días' : 'sin baseline';
    addTitle(ns, point, `${row.date}: ${fmt(row.value)} ms${row.baselineLow != null ? ` · rango esperado ${fmt(row.baselineLow)}–${fmt(row.baselineHigh)} ms (${source})` : ''}`);
  });
  drawAxes(chart, buckets);
  container.append(chart.svg);
  const legend = node('div', null, 'chart-legend');
  legend.append(node('span', 'Por debajo de tu rango', 'hrv-low'));
  legend.append(node('span', 'Dentro de tu rango', 'hrv-normal'));
  legend.append(node('span', 'Por encima de tu rango', 'hrv-high'));
  legend.append(node('span', 'Banda = baseline por día', 'legend-band'));
  container.append(legend);
}

// VO2 máx y peso: nube de valores individuales/semanales de fondo + varias medias
// móviles (corta y larga). VO2 añade bandas de color con las clasificaciones oficiales
// de Garmin por edad y sexo, cuando se conoce la edad cronológica (Fitness Age).
function renderScatterRollingChart(container, buckets, options) {
  const ns = 'http://www.w3.org/2000/svg';
  const short = rollingMean(buckets, options.shortDays);
  const long = rollingMean(buckets, options.longDays);
  const chart = createPlot(buckets, [...short.map(row => row.value), ...long.map(row => row.value)]);
  let zones = null;
  if (options.key === 'vo2') {
    const age = model.fitnessAge?.chronologicalAge;
    if (Number.isInteger(age)) {
      const thresholds = vo2Zones(0, age, options.zoneSex);
      if (thresholds) {
        zones = [
          { key: 'poor', low: chart.min, high: thresholds.fair, label: 'Baja' },
          { key: 'fair', low: thresholds.fair, high: thresholds.good, label: 'Aceptable' },
          { key: 'good', low: thresholds.good, high: thresholds.excellent, label: 'Buena' },
          { key: 'excellent', low: thresholds.excellent, high: thresholds.superior, label: 'Excelente' },
          { key: 'superior', low: thresholds.superior, high: chart.max, label: 'Superior' },
        ];
        container.append(node('p', `Referencia Garmin: ${options.zoneSex === 'male' ? 'hombre' : 'mujer'}, ${thresholds.ageBand} años (edad cronológica ${age}).`, 'hint'));
      } else {
        container.append(node('p', 'Sin referencia de edad/sexo de Garmin disponible: se muestra solo la evolución, sin bandas de color.', 'hint'));
      }
    } else {
      container.append(node('p', 'Sin edad cronológica de Garmin (Fitness Age) disponible: se muestra solo la evolución, sin bandas de color.', 'hint'));
    }
  }
  if (zones) for (const zone of zones) {
    const top = Math.min(chart.max, zone.high), bottom = Math.max(chart.min, zone.low);
    if (top <= bottom) continue;
    chart.add('rect', {
      x: chart.plot.left, y: chart.y(top), width: chart.plot.right - chart.plot.left,
      height: Math.max(0, chart.y(bottom) - chart.y(top)), class: `vo2-zone vo2-zone-${zone.key}`,
    });
  }
  buckets.forEach((row, index) => {
    if (!Number.isFinite(row.value)) return;
    const point = chart.add('circle', { cx: chart.x(index), cy: chart.y(row.value), r: 2.6, class: 'health-scatter-point', tabindex: 0 });
    addTitle(ns, point, `${row.date}: ${fmt(row.value)} ${metrics[options.key].unit}${row.count > 1 ? ` (media de ${row.count})` : ''}`);
  });
  if (short.length > 1) chart.add('polyline', {
    points: short.map(row => `${chart.x(chart.indexByDate.get(row.date))},${chart.y(row.value)}`).join(' '), class: 'health-rolling-line short',
  });
  if (long.length > 1) chart.add('polyline', {
    points: long.map(row => `${chart.x(chart.indexByDate.get(row.date))},${chart.y(row.value)}`).join(' '), class: 'health-rolling-line long',
  });
  drawAxes(chart, buckets);
  container.append(chart.svg);
  const legend = node('div', null, 'chart-legend');
  legend.append(node('span', `Media móvil ${options.shortDays} días`, 'legend-line short'));
  legend.append(node('span', `Media móvil ${options.longDays} días`, 'legend-line long'));
  legend.append(node('span', 'Valores individuales/agregados', 'legend-scatter'));
  container.append(legend);
}

function renderDiagnostics() {
  const diagnostics = $('health-diagnostics');
  diagnostics.replaceChildren();
  for (const block of blocks.slice().sort((a, b) => a.from.localeCompare(b.from))) {
    const container = node('details');
    container.append(node('summary', `${block.from} – ${block.to}${block.savedAt ? ` · ${block.savedAt.slice(0, 10)}` : ''}`));
    for (const [name, result] of Object.entries(block.results ?? {})) {
      const detail = node('details');
      detail.append(node('summary', `${name}: ${result.error ?? 'respondió'}`));
      detail.addEventListener('toggle', () => {
        if (detail.open && detail.childElementCount === 1) detail.append(node('pre', JSON.stringify(result.data, null, 2)));
      });
      container.append(detail);
    }
    diagnostics.append(container);
  }
  const weightDetail = node('details');
  weightDetail.append(node('summary', `Google Sheets · ${weights.length} pesos`),
    node('pre', JSON.stringify(weights, null, 2)));
  diagnostics.append(weightDetail);
}

function renderNight(night) {
  const detail = $('night-detail');
  detail.replaceChildren();
  const sleep = night?.results?.sleep?.data;
  if (!sleep) {
    detail.append(node('p', night?.results?.sleep?.error ?? 'No hay datos de sueño para esta fecha.', 'warning'));
  } else {
    const stages = [
      ['Profundo', 'deepSleepSeconds', 'deep'], ['Ligero', 'lightSleepSeconds', 'light'],
      ['REM', 'remSleepSeconds', 'rem'], ['Despierto', 'awakeSleepSeconds', 'awake'],
    ];
    const summary = node('div', null, 'night-summary');
    summary.append(metricCard('Duración', `${fmt((sleep.sleepTimeSeconds ?? 0) / 3600)} h`, 'Excluye siestas'),
      metricCard('Puntuación', fmt(sleep.sleepScores?.overall?.value), sleep.sleepScores?.overall?.qualifierKey ?? 'Sin cualificador'),
      metricCard('FC mínima al dormir', night.nightlyMinHr == null ? '—' : `${fmt(night.nightlyMinHr)} lpm`, 'Solo dentro de la ventana de sueño'),
      metricCard('SpO₂', sleep.averageSpO2Value == null ? '—' : `${fmt(sleep.averageSpO2Value)} %`, `mín. ${fmt(sleep.lowestSpO2Value)} %`));
    detail.append(summary);
    const total = stages.reduce((sum, [, field]) => sum + (sleep[field] ?? 0), 0);
    const stageBar = node('div', null, 'sleep-stages');
    stageBar.setAttribute('aria-label', 'Distribución de fases de sueño');
    for (const [label, field, className] of stages) {
      const seconds = sleep[field] ?? 0;
      const item = node('span', '', `sleep-stage ${className}`);
      item.style.width = `${total ? seconds / total * 100 : 0}%`;
      item.title = `${label}: ${fmt(seconds / 60)} min`;
      stageBar.append(item);
    }
    detail.append(stageBar);
    const legend = node('div', null, 'sleep-stage-legend');
    for (const [label, field, className] of stages) {
      legend.append(node('span', `${label} ${fmt((sleep[field] ?? 0) / 60)} min`, className));
    }
    detail.append(legend);
  }
  const hrvReadings = night?.results?.hrv?.data?.hrvReadings ?? [];
  detail.append(node('p', `HRV intranoche: ${hrvReadings.length} lecturas${night?.results?.hrv?.error ? ` · ${night.results.hrv.error}` : ''}`, 'hint'));
  const raw = node('details');
  raw.append(node('summary', 'JSON y lecturas de esta noche'));
  raw.addEventListener('toggle', () => {
    if (raw.open && raw.childElementCount === 1) raw.append(node('pre', JSON.stringify(night, null, 2)));
  });
  detail.append(raw);
}
$('night-date').addEventListener('change', () => {
  const cached = nights.find(night => night.to === $('night-date').value);
  if (cached) renderNight(cached);
});
$('night-form').addEventListener('submit', async event => {
  event.preventDefault();
  $('night-detail').textContent = 'Consultando Garmin…';
  try {
    saveKey();
    const response = await request({ action: 'night', to: $('night-date').value });
    nights = nights.filter(night => night.to !== response.to);
    nights.push(response);
    renderNight(response);
    render();
  } catch (error) {
    $('night-detail').textContent = `No se pudo consultar la noche: ${error.message}`;
  }
});

void loadSaved();
