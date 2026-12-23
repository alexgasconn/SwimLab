import { annotateOutliers, deriveMetrics, divide, localDate, dateKey, weeklyTrend, weeklyMetrics, trainingHeatmap, trainingPatterns, personalBests, personalBestHistory, recordEffortKey, recordDistanceGroups, openWaterRecordDistances, trainingSummary, strokeMix, strokeSummary, sortSessions, filterLogbook, hideShortSessions, metricRating, oceanmanPlanRows, oceanmanRollingVolumes, oceanmanReadiness, oceanmanReadinessHistory, oceanmanDashboard, oceanmanAdvice, correlationMatrix } from './analytics.mjs';
import { scatterplot, distribution, weeklyChart, heatmap, paceLabel, swolfChart, routeMap, recordPaceChart, recordHistoryChart, sessionMetricChart, categoryBarChart, correlationMatrixChart, readinessTrendChart, racePlanChart, compareLineChart, compareTimelineChart, radarChart } from './charts.js';
import { renderActivity } from './activity.js';
import { swimmerContext } from './ai-export.mjs';
import { openWaterSplits } from './analytics.mjs';
import { assessRecord, explainRecord, recordProgression, recordPatterns } from './record-insight.mjs';
import { periodComparison, monthlyLongest, chapterHeadlines } from './story.mjs';
import { racePlan, lagoDefaults, hms, paceText } from './lago.mjs';
import { compareEfforts } from './compare.mjs';
import { trainingDiagnosis } from './diagnosis.mjs';
import { openWaterPaceChart, voyageColor } from './charts.js';
import { sharedGarminKey } from './garmin-auth.mjs';
import { syncHealth } from './health-sync.mjs';
import { createActivityCalendar } from './calendar.js';

const $ = id => document.getElementById(id);
const cloud = document.documentElement.dataset.storage === 'cloud';
let dataset = { activities: [], lengths: [], routePoints: [], history: null };
let demo = false;
let running = false;
let visible = [];
let logbookRows = [];
let logbookPage = 1;
let currentPoll = null;
let syncHealthAfterSwim = false;
let tableSort = null;
let recordGroup = 'freestyle';
let recordResults = null;
const recordExclusionStorageKey = 'swimlab-record-exclusions-v1';
let recordExclusions = null, recordExclusionError = '';
let demoRecordExclusions = [];
let checkFilter = 'all';
let trendPeriod = 'day';
let readinessChecks = [];
let readinessHistory = [];
let activityRequest = 0;
let activityOpenedFromDashboard = false;
let activityReturnFocus = null;
let routeComparisonRequest = 0;
const routeRecordCaches = new WeakMap();
let routeSource = null, routeIncludeExcluded = null;
let routeSwims = [], routeVoyages = [], routeLoadSummary = '';
const hiddenRouteIds = new Set();
const format = (value, digits = 1) => value == null || !Number.isFinite(value) ? '--' : new Intl.NumberFormat('es-ES', { maximumFractionDigits: digits }).format(value);
const oceanmanFormat = (value, digits = 1) => value == null || !Number.isFinite(value) ? '--' : new Intl.NumberFormat('es-ES', { maximumFractionDigits: digits }).format(value);
const percent = value => value == null ? '--' : `${format(value, 1)}%`;
const time = value => {
  if (value == null) return '--';
  const total = Math.round(value);
  return `${Math.floor(total / 3600)}:${String(Math.floor(total % 3600 / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};
const columns = [
  ['ID', a => a.id], ['Local date', a => a.date?.replace('T', ' ') ?? '--'],
  ['Activity', a => a.name], ['Weekday', a => localDate(a.date).toLocaleDateString('en', { weekday: 'short' })],
  ['Environment', a => a.type === 'pool' ? 'Pool' : 'Open water'], ['Pool (m)', a => format(a.poolLength, 2)],
  ['Distance (m)', a => format(a.distance, 2)], ['Moving', a => time(a.movingTime)],
  ['Elapsed', a => time(a.elapsedTime)], ['Timer', a => time(a.timerTime)],
  ['Moving %', a => percent(a.movingRatio == null ? null : a.movingRatio * 100)],
  ['Pace /100 m', a => paceLabel(a.pace)], ['HR avg', a => format(a.heartRate, 0)],
  ['Lengths', a => format(a.lengths, 0)], ['Strokes', a => format(a.strokes, 0)],
  ['SPM', a => format(a.spm)], ['Tempo (s/stroke)', a => format(a.tempo, 2)], ['SPL', a => format(a.spl)],
  ['DPS (m)', a => format(a.dps, 3)], ['TPL (s)', a => format(a.tpl, 2)],
  ['LPM', a => format(a.lpm, 2)], ['SWOLF', a => format(a.swolf)],
  ['Avg temp (C)', a => format(a.temperature)], ['Min temp (C)', a => format(a.minTemperature)],
  ['Max temp (C)', a => format(a.maxTemperature)],
  ['Free %', a => percent(a.freestylePct)], ['Breast %', a => percent(a.breaststrokePct)],
  ['Back %', a => percent(a.backstrokePct)], ['Fly %', a => percent(a.butterflyPct)],
];
const sortFields = [
  a => a.id, a => localDate(a.date).getTime(), a => a.name, a => (localDate(a.date).getDay() + 6) % 7,
  a => a.type, a => a.poolLength, a => a.distance, a => a.movingTime, a => a.elapsedTime, a => a.timerTime,
  a => a.movingRatio, a => a.pace, a => a.heartRate, a => a.lengths, a => a.strokes,
  a => a.spm, a => a.tempo, a => a.spl, a => a.dps, a => a.tpl, a => a.lpm, a => a.swolf,
  a => a.temperature, a => a.minTemperature, a => a.maxTemperature,
  a => a.freestylePct, a => a.breaststrokePct, a => a.backstrokePct, a => a.butterflyPct,
];
const logbookGroups = [
  { name: 'Session', shown: true, titles: ['Environment', 'Pool (m)', 'Distance (m)', 'Pace /100 m'] },
  { name: 'Times', shown: true, titles: ['Moving', 'Elapsed', 'Timer', 'Moving %'] },
  { name: 'Stroke', shown: true, titles: ['Lengths', 'Strokes', 'SPM', 'Tempo (s/stroke)', 'SPL', 'DPS (m)', 'TPL (s)', 'LPM', 'SWOLF'] },
  { name: 'Sensors', shown: false, titles: ['HR avg', 'Avg temp (C)'] },
  { name: 'Stroke mix', shown: false, titles: ['Free %', 'Breast %', 'Back %', 'Fly %'] },
];
const metricDirections = new Map([
  ['Distance (m)', 'higher'], ['Moving %', 'higher'], ['Pace /100 m', 'lower'],
  ['HR avg', 'none'], ['Lengths', 'none'], ['Strokes', 'none'], ['SPM', 'higher'],
  ['Tempo (s/stroke)', 'lower'], ['SPL', 'lower'], ['DPS (m)', 'higher'],
  ['TPL (s)', 'lower'], ['LPM', 'higher'], ['SWOLF', 'lower'],
  ['Avg temp (C)', 'lower'],
  ['Free %', 'higher'], ['Breast %', 'higher'], ['Back %', 'higher'], ['Fly %', 'higher'],
]);
const techniqueMetrics = [
  ['Strokes', m => format(m.strokes, 0)], ['SPM', m => format(m.spm, 2)],
  ['Tempo (s/stroke)', m => format(m.tempo, 2)], ['SPL', m => format(m.spl, 2)],
  ['DPS (m/stroke)', m => format(m.dps, 3)], ['TPL (s/length)', m => format(m.tpl, 2)],
  ['LPM', m => format(m.lpm, 2)], ['SWOLF', m => format(m.swolf, 2)],
  ['Swim index', m => format(m.efficiency, 2)],
];
const strokeLabels = { freestyle: 'Freestyle', breaststroke: 'Breaststroke', backstroke: 'Backstroke', butterfly: 'Butterfly' };
function status(message, error = false) {
  $('status').textContent = message;
  $('status').className = error ? 'error' : '';
}
async function api(path, body) {
  const timeout = path === '/api/health' ? 115000 : cloud ? 110000 : 20000;
  const response = await fetch(path, body === undefined ? { signal: AbortSignal.timeout(timeout) } : {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error ?? `Request failed (HTTP ${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return data;
}
function setRunning(value) {
  running = value;
  for (const id of ['submit', 'demo', 'cached']) $(id).disabled = value;
  $('progress').hidden = !value;
}
addEventListener('beforeunload', event => {
  if (!running) return;
  event.preventDefault();
  event.returnValue = '';
});
function range() {
  const now = new Date();
  let from = null, to = now;
  if ($('period').value === 'custom') {
    from = $('from').value ? localDate(`${$('from').value}T00:00:00`) : null;
    to = $('to').value ? localDate(`${$('to').value}T23:59:59.999`) : now;
  } else if ($('period').value !== 'all') {
    from = new Date(now);
    from.setDate(from.getDate() - Number($('period').value) + 1);
    from.setHours(0, 0, 0, 0);
  }
  if (from && from > to) throw new Error('The start date must not be after the end date.');
  return { from, to };
}
function inRange(a, from, to) {
  const date = localDate(a.date);
  if (Number.isNaN(date.getTime())) return $('period').value === 'all';
  return (!from || date >= from) && date <= to;
}
function render() {
  const { from, to } = range();
  const annotated = annotateOutliers(dataset.activities);
  const environment = $('environment').value;
  const scope = annotated.filter(a => environment === 'all' || a.type === environment);
  const dated = scope.filter(a => inRange(a, from, to));
  const include = $('outliers').checked;
  visible = dated.filter(a => include || !a.excluded);
  const distanceRows = visible.filter(a => a.distance > 0);
  const timed = visible.filter(a => a.distance > 0 && a.movingTime > 0);
  const totalDistance = distanceRows.reduce((s, a) => s + a.distance, 0);
  const moving = visible.reduce((s, a) => s + (a.movingTime ?? 0), 0);
  const elapsed = visible.reduce((s, a) => s + (a.elapsedTime ?? 0), 0);
  $('source').textContent = demo ? 'DEMO · DATOS SINTÉTICOS' : dataset.activities.length ? cloud ? 'NUBE · POSTGRES' : 'LOCAL · SQLITE' : 'SIN DATOS';
  $('source').className = `badge${demo ? ' demo' : ''}`;
  $('distance').textContent = format(totalDistance / 1000, 2);
  const pool = visible.filter(a => a.type === 'pool').reduce((s, a) => s + (a.distance ?? 0), 0);
  $('distance-note').textContent = `${format(pool / 1000)} km piscina · ${format((totalDistance - pool) / 1000)} km aguas abiertas`;
  $('duration').textContent = `${Math.floor(moving / 3600)}h ${Math.floor(moving % 3600 / 60)}m`;
  $('moving-note').textContent = `${time(elapsed)} totales · ${percent(divide(moving * 100, elapsed))} en movimiento`;
  $('pace').textContent = paceLabel(divide(timed.reduce((s, a) => s + a.movingTime * 100, 0), timed.reduce((s, a) => s + a.distance, 0)));
  $('count').textContent = visible.length;
  $('count-note').textContent = `${dated.filter(a => a.excluded).length} marcadas o excluidas${include ? ' (incluidas en esta vista)' : ' (ocultas)'}`;
  const complete = dataset.activities.filter(a => a.fitStatus === 'complete').length;
  const history = dataset.history;
  $('coverage').textContent = demo ? 'Demo sintética: no se guarda ningún dato.'
    : `${dataset.activities.length} nados guardados · ${complete} FIT importados · ${dataset.lengths.filter(l => l.active).length} largos activos. Las sesiones de menos de 500 m se ocultan, no se borran. ${history ? `Última sincronización: ${new Date(history.syncedAt).toLocaleString('es-ES')}. ${history.truncated ? 'Límite de 5.000 actividades alcanzado: puede faltar historial anterior.' : `${history.scanned} actividades revisadas de todos los deportes.`}` : 'Conecta Garmin para crear tu base de datos.'}`;
  scatterplot($('scatter'), visible);
  distribution($('distance-hist'), visible.map(a => a.distance == null ? null : a.distance / 1000), false);
  distribution($('pace-hist'), visible.map(a => a.pace), true);
  renderWeekly(scope.filter(a => (include || !a.excluded) && localDate(a.date) <= to), from, to);
  heatmap($('heatmap'), trainingHeatmap(visible));
  swolfChart($('swolf-chart'), visible);
  renderPerformanceCharts(visible);
  renderPerformanceCorrelations(visible);
  renderTrainingCharts(trainingPatterns(visible));
  renderSummary(trainingSummary(visible), annotated.filter(a => a.type === 'open_water').length);
  renderStrokeSummary(strokeSummary(visible, dataset.lengths));
  renderStrokeMix(strokeMix(visible, dataset.lengths));
  renderRoutes();
  recordResults = personalBests(visible, dataset.lengths, Infinity, new Set(currentRecordExclusions().map(item => item.key)));
  renderRecords(recordResults);
  renderPoolOptions();
  applyLogbookFilters();
  renderQuality(dated);
  renderWarnings();
  renderOceanman(annotated.filter(a => include || !a.excluded));
  renderLago(annotated.filter(a => include || !a.excluded));
  $('export-ai').disabled = visible.length === 0;
}
function performanceRows(activities, value) {
  return activities.map(activity => ({
    id: activity.id, date: activity.date, name: activity.name, environment: activity.type, value: value(activity),
  }));
}
function renderPerformanceCorrelations(activities) {
  const definitions = [
    ['distance', 'Distancia', 'Dist'], ['movingRatio', 'Continuidad', 'Mov%'], ['pace', 'Ritmo', 'Ritmo'],
    ['heartRate', 'FC media', 'FC'], ['dps', 'Distancia/brazada', 'DPS'], ['swolf', 'SWOLF', 'SWOLF'],
    ['temperature', 'Temperatura media', 'Temp'],
  ].map(([key, label, shortLabel]) => ({ key, label, shortLabel }));
  correlationMatrixChart($('performance-correlation-matrix'), correlationMatrix(activities, definitions),
    'Correlaciones entre métricas clave de sesión', { upperTriangle: true });
}
let storyChapter = 'pace', storyComparison = null, storyRows = [];
function storyValue(row, value) {
  if (value == null) return '--';
  return row.key.endsWith('Pace') ? `${paceLabel(value)} /100 m` : `${format(value, row.digits)}${row.unit ? ` ${row.unit}` : ''}`;
}
function renderStory(activities) {
  storyRows = activities;
  storyComparison = periodComparison(activities, new Date(), Number($('story-period').value));
  const days = storyComparison.days / 7;
  $('story-changes-title').textContent = `Últimas ${days} semanas frente a las ${days} anteriores`;
  $('story-deltas').replaceChildren(...storyComparison.rows.map(row => {
    const card = document.createElement('article');
    card.className = `story-delta ${row.better == null ? 'neutral' : row.better ? 'better' : 'worse'}`;
    const label = document.createElement('span'), value = document.createElement('strong');
    const change = document.createElement('em'), before = document.createElement('small');
    label.textContent = row.label;
    value.textContent = storyValue(row, row.current);
    const sign = row.delta > 0 ? '+' : '−';
    change.textContent = row.delta == null ? 'Sin base anterior'
      : row.key.endsWith('Pace') ? `${sign}${format(Math.abs(row.delta), 0)} s`
        : row.percent != null && Math.abs(row.percent) >= 1 ? `${sign}${format(Math.abs(row.percent), 0)}%`
          : Math.abs(row.delta) < 0.5 * 10 ** -row.digits ? 'Estable' : `${sign}${format(Math.abs(row.delta), row.digits)}`;
    before.textContent = `Antes: ${storyValue(row, row.previous)}`;
    card.append(label, value, change, before);
    return card;
  }));
  showStoryChapter(storyChapter);
}
function showStoryChapter(chapter) {
  storyChapter = chapter;
  for (const button of document.querySelectorAll('[data-story]')) button.setAttribute('aria-pressed', String(button.dataset.story === chapter));
  for (const panel of document.querySelectorAll('[data-story-panel]')) panel.hidden = panel.dataset.storyPanel !== chapter;
  $('story-headline').textContent = storyComparison ? chapterHeadlines(storyComparison)[chapter] : '';
}
for (const button of document.querySelectorAll('[data-story]')) button.addEventListener('click', () => showStoryChapter(button.dataset.story));
$('story-period').addEventListener('change', () => renderStory(storyRows));
function renderPerformanceCharts(activities) {
  categoryBarChart($('longest-chart'), monthlyLongest(activities).map(row => ({ label: row.label, value: row.value })), {
    label: 'Sesión más larga por mes', yLabel: 'km', format: value => format(value, 1), color: '#9eafff', maxBars: 12,
  });
  renderStory(activities);
  sessionMetricChart($('pace-trend'), performanceRows(activities, a => a.pace), {
    label: 'Ritmo', yLabel: 'Ritmo /100 m', format: paceLabel, lowerIsBetter: true, area: true,
  });
  sessionMetricChart($('efficiency-trend'), performanceRows(activities, a =>
    a.pace > 0 && a.dps > 0 ? 100 / a.pace * a.dps : null), {
    label: 'Swim index', yLabel: 'Swim index', format: value => format(value, 2), color: '#74bdf0',
  });
  sessionMetricChart($('dps-trend'), performanceRows(activities, a => a.dps), {
    label: 'DPS', yLabel: 'Metros / brazada', format: value => format(value, 2), color: '#9eafff',
  });
  sessionMetricChart($('hr-trend'), performanceRows(activities, a => a.heartRate), {
    label: 'Frecuencia cardiaca media', yLabel: 'bpm', format: value => format(value, 0), color: '#ff8b88',
  });
  sessionMetricChart($('temperature-trend'), performanceRows(activities, a => a.temperature), {
    label: 'Temperatura media', yLabel: '°C', format: value => format(value, 1), color: '#f5bc72',
  });
  distribution($('duration-hist'), activities.map(a => a.movingTime == null ? null : a.movingTime / 60), false, {
    label: 'Distribución de minutos en movimiento', xLabel: 'Moving time (minutes)', color: '#74bdf0',
  });
  distribution($('moving-ratio-hist'), activities.map(a => a.movingRatio == null ? null : a.movingRatio * 100), false, {
    label: 'Distribución de la proporción en movimiento', xLabel: 'Moving ratio (%)',
    format: value => `${format(value, 0)}%`, color: '#f5bc72',
  });
}
function renderTrainingCharts(patterns) {
  categoryBarChart($('weekday-sessions-chart'), patterns.weekdays.map(row => ({ label: row.label, value: row.sessions })), {
    label: 'Sesiones por día', yLabel: 'sesiones', format: value => format(value, 0),
  });
  categoryBarChart($('weekday-distance-chart'), patterns.weekdays.map(row => ({ label: row.label, value: row.distanceKm })), {
    label: 'Distancia por día', yLabel: 'km', format: value => format(value, 1), color: '#74bdf0',
  });
  categoryBarChart($('hour-sessions-chart'), patterns.hours.filter((row, index) => row.sessions || index >= 5 && index <= 22)
    .map(row => ({ label: row.label, value: row.sessions })), {
    label: 'Sesiones por hora', yLabel: 'sesiones', format: value => format(value, 0), maxBars: 24,
  });
  categoryBarChart($('hour-distance-chart'), patterns.hours.filter((row, index) => row.distanceKm || index >= 5 && index <= 22)
    .map(row => ({ label: row.label, value: row.distanceKm })), {
    label: 'Distancia por hora', yLabel: 'km', format: value => format(value, 1), color: '#74bdf0', maxBars: 24,
  });
  categoryBarChart($('month-distance-chart'), patterns.months.map(row => ({ label: row.label, value: row.distanceKm })), {
    label: 'Distancia mensual', yLabel: 'km', format: value => format(value, 1), color: '#9eafff', maxBars: 18,
  });
  categoryBarChart($('month-sessions-chart'), patterns.months.map(row => ({ label: row.label, value: row.sessions })), {
    label: 'Sesiones mensuales', yLabel: 'sesiones', format: value => format(value, 0), color: '#f5bc72', maxBars: 18,
  });
  categoryBarChart($('environment-distance-chart'), patterns.environments.map((row, index) => ({
    label: row.label, value: row.distanceKm, color: index ? '#9eafff' : '#54dbcb',
  })), { label: 'Distancia por entorno', yLabel: 'km', format: value => format(value, 1), horizontal: true });
  categoryBarChart($('pool-length-chart'), patterns.poolLengths.map(row => ({ label: row.label, value: row.distanceKm })), {
    label: 'Distancia por longitud de piscina', yLabel: 'km', format: value => format(value, 1), horizontal: true,
  });
}
function renderWeekly(scope, from, to) {
  const metric = $('weekly-metric').value;
  const total = metric === 'distance' || metric === 'sessions';
  const environment = $('weekly-environment').value;
  const firstMonday = from ? new Date(from) : null;
  if (firstMonday) firstMonday.setDate(firstMonday.getDate() - (firstMonday.getDay() + 6) % 7);
  const first = firstMonday ? dateKey(firstMonday) : null;
  let weeks = weeklyTrend(total ? scope : scope.filter(activity => activity.type === environment), new Date(), metric, { splitByEnvironment: total })
    .filter(w => (!first || w.date >= first) && w.date <= dateKey(to));
  if ($('weekly-period').value !== 'all') weeks = weeks.slice(-Number($('weekly-period').value));
  $('weekly-environment-label').hidden = total;
  $('weekly-legend').hidden = !total;
  $('weekly-other-legend').hidden = !weeks.some(week => week.segments?.other > 0);
  $('weekly-method').textContent = total
    ? 'Totales por entorno; las semanas sin sesiones cuentan como cero. La semana actual está incompleta.'
    : 'Media de las sesiones medidas del entorno elegido; las semanas sin datos quedan vacías.';
  const label = metric === 'distance' ? 'Distancia (km)' : metric === 'sessions' ? 'Sesiones' : weeklyMetrics[metric].label;
  weeklyChart($('weekly'), weeks, label, { distance: total, stacked: total, format: metric === 'pace' ? paceLabel : metric === 'tempo' ? value => format(value, 2) : undefined });
}
$('weekly-metric').addEventListener('change', safeRender);
$('weekly-environment').addEventListener('change', safeRender);
$('weekly-period').addEventListener('change', safeRender);

function renderStrokeMix(mix) {
  $('stroke-coverage').textContent = mix.total
    ? `${format(mix.total / 1000, 2)} km of recorded active lengths across ${mix.sessions} of ${mix.poolSessions} pool sessions. Unclassified lengths remain in the denominator; open water and sessions without lengths are not included.`
    : 'No recorded pool lengths in this view. Open water and sessions without lengths are not included.';
  const known = mix.strokes.filter(item => Object.hasOwn(strokeLabels, item.stroke));
  $('stroke-bar').replaceChildren();
  $('stroke-bar').setAttribute('aria-label', mix.total ? known.map(item => `${strokeLabels[item.stroke]} ${percent(item.percentage)}`).join(', ') : 'No stroke data available');
  $('stroke-mix').replaceChildren();
  for (const item of known) {
    if (item.percentage > 0) {
      const segment = document.createElement('span');
      segment.className = `stroke-segment stroke-${item.stroke}`;
      segment.style.width = `${item.percentage}%`;
      $('stroke-bar').append(segment);
    }
    const card = document.createElement('div');
    card.className = `stroke-item stroke-${item.stroke}`;
    const title = document.createElement('span');
    title.textContent = strokeLabels[item.stroke];
    const value = document.createElement('strong');
    value.textContent = percent(item.percentage);
    const distance = document.createElement('small');
    distance.textContent = mix.total ? `${format(item.distance, 0)} m` : '--';
    card.append(title, value, distance);
    $('stroke-mix').append(card);
  }
}
function renderRoutes() {
  if ($('tab-routes').hidden) return;
  const include = $('outliers').checked;
  if (routeSource === dataset && routeIncludeExcluded === include) return;
  const newSource = routeSource !== dataset;
  routeSource = dataset; routeIncludeExcluded = include;
  ++routeComparisonRequest;
  if (newSource) hiddenRouteIds.clear();
  const allSwims = annotateOutliers(dataset.activities)
    .filter(a => a.type === 'open_water' && (include || !a.excluded))
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
  const counts = new Map();
  for (const point of dataset.routePoints ?? []) {
    if (Number.isFinite(point.lat) && Number.isFinite(point.lon)) counts.set(point.activityId, (counts.get(point.activityId) ?? 0) + 1);
  }
  const routes = allSwims.filter(a => counts.get(a.id) >= 2);
  $('route-count').textContent = `${routes.length} rutas GPS de todo el historial. Pulsa una ruta para ver su travesía.`;
  routeMap($('route-map'), routes, dataset.routePoints ?? []);
  routeSwims = allSwims.filter(a => a.distance > 500);
  routeVoyages = [];
  routeLoadSummary = routeSwims.length ? 'Cargando muestras FIT guardadas…' : 'Sin travesías OW de más de 500 m.';
  $('route-swims').replaceChildren();
  routeSwims.forEach((activity, index) => {
    const label = document.createElement('label'), input = document.createElement('input');
    label.className = 'voyage-toggle';
    label.style.color = voyageColor(index);
    label.title = `${activity.name} / ID ${activity.id}`;
    input.type = 'checkbox'; input.value = activity.id; input.checked = !hiddenRouteIds.has(activity.id);
    input.addEventListener('change', () => {
      if (input.checked) hiddenRouteIds.delete(activity.id);
      else hiddenRouteIds.add(activity.id);
      updateRouteComparison();
    });
    const text = document.createElement('span');
    text.textContent = `${activity.date?.slice(0, 10)} · ${format(activity.distance / 1000, 2)} km`;
    label.append(input, text);
    $('route-swims').append(label);
  });
  const group = $('route-group');
  group.replaceChildren();
  for (const year of [...new Set(routeSwims.map(a => a.date?.slice(0, 4)).filter(Boolean))]) {
    const option = document.createElement('option'); option.value = year; option.textContent = year; group.append(option);
  }
  $('route-pace-status').className = 'hint';
  $('compare-routes').hidden = true;
  updateRouteComparison();
  if (routeSwims.length) void loadRouteComparison();
}

function updateRouteComparison() {
  const voyages = routeVoyages.filter(voyage => !hiddenRouteIds.has(voyage.activity.id));
  const active = routeSwims.filter(activity => !hiddenRouteIds.has(activity.id)).length;
  for (const input of $('route-swims').querySelectorAll('input')) input.checked = !hiddenRouteIds.has(input.value);
  openWaterPaceChart($('route-pace-chart'), voyages);
  openWaterPaceChart($('route-degradation-chart'), voyages, true);
  renderRouteAnalysis(voyages);
  $('route-pace-status').textContent = `${demo ? 'DEMO SINTÉTICO. ' : ''}${active}/${routeSwims.length} travesías activadas. ${routeLoadSummary}`;
}

function renderRouteAnalysis(voyages) {
  const container = $('route-pace-analysis');
  container.replaceChildren();
  const table = document.createElement('table'), head = document.createElement('thead'), header = document.createElement('tr');
  table.className = 'voyage-metrics';
  for (const text of ['Fecha', 'km / evaluados', 'Ritmo /100 m', 'Base 500 m', 'Variab.', 'Δ tramo (s)', '1ª caída (m)',
    'Degrad. final / máx.']) {
    const cell = document.createElement('th'); cell.textContent = text; header.append(cell);
  }
  head.append(header); table.append(head);
  const body = document.createElement('tbody');
  voyages.forEach((voyage, index) => {
    const row = document.createElement('tr');
    const degradations = voyage.splits.map(split => split.degradation).filter(Number.isFinite);
    const cells = [
      voyage.activity.date?.slice(0, 10) ?? '--',
      `${format(voyage.activity.distance / 1000, 2)} / ${format(voyage.splits.length / 4, 2)}`,
      paceLabel(voyage.meanPace), paceLabel(voyage.baseline), percent(voyage.variability),
      format(voyage.consistency, 1),
      voyage.firstSlowdown == null ? '--' : `${voyage.firstSlowdown - 250}–${voyage.firstSlowdown} m`,
      `${percent(voyage.splits.at(-1)?.degradation)} / ${degradations.length ? percent(Math.max(...degradations)) : '--'}`,
    ];
    for (const [i, text] of cells.entries()) {
      const cell = document.createElement('td'); cell.textContent = text;
      if (i === 0) {
        const link = document.createElement('a');
        link.href = `#activity=${encodeURIComponent(voyage.activity.id)}`;
        link.textContent = text; link.title = `${voyage.activity.name} / ID ${voyage.activity.id}`;
        link.style.color = voyage.color ?? voyageColor(index);
        cell.replaceChildren(link);
      }
      row.append(cell);
    }
    body.append(row);
  });
  table.append(body); container.append(table);
  const note = document.createElement('p');
  note.className = 'hint';
  note.textContent = 'km / evaluados = distancia total / distancia de tramos completos. Menor ritmo es más rápido; menor variabilidad y Δ absoluto entre tramos consecutivos indica estabilidad. Las líneas son continuas solo visualmente: los huecos no aportan datos al análisis. Compara distancias y condiciones similares. -- = evidencia insuficiente. Nombre completo al pasar el cursor por la fecha.';
  container.append(note);
  for (const voyage of voyages) {
    const details = document.createElement('details'), summary = document.createElement('summary');
    summary.textContent = `${voyage.activity.date?.slice(0, 10)} · ${format(voyage.activity.distance / 1000, 2)} km · bloques y cambios`;
    summary.title = voyage.activity.name;
    const changes = document.createElement('p');
    changes.className = 'hint';
    changes.textContent = `Aceleraciones (m): ${voyage.accelerations.join(', ') || '--'}. Recuperaciones tras un tramo más lento (m): ${voyage.recoveries.join(', ') || '--'}.`;
    const blocks = document.createElement('table');
    const heading = document.createElement('tr');
    for (const text of ['Distancia', 'Ritmo /100 m', 'Degradación']) {
      const cell = document.createElement('th'); cell.textContent = text; heading.append(cell);
    }
    blocks.append(heading);
    for (const block of voyage.blocks) {
      const row = document.createElement('tr');
      for (const text of [`${block.distance - 500}–${block.distance} m`, paceLabel(block.pace), percent(block.degradation)]) {
        const cell = document.createElement('td'); cell.textContent = text; row.append(cell);
      }
      blocks.append(row);
    }
    details.append(summary, changes, blocks); container.append(details);
  }
}

async function loadRouteComparison() {
  const request = ++routeComparisonRequest, source = dataset, synthetic = demo;
  const swims = routeSwims;
  $('compare-routes').disabled = true;
  routeLoadSummary = `Cargando muestras FIT de ${swims.length} travesías…`;
  updateRouteComparison();
  if (!routeRecordCaches.has(source)) routeRecordCaches.set(source, new Map());
  const cache = routeRecordCaches.get(source), results = new Map(), errors = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, swims.length) }, async () => {
    while (next < swims.length && request === routeComparisonRequest) {
      const activity = swims[next++];
      try {
        if (!cache.has(activity.id)) cache.set(activity.id, synthetic
          ? { records: (source.records ?? []).filter(record => record.activityId === activity.id) }
          : await api(`/api/data?id=${encodeURIComponent(activity.id)}`));
        results.set(activity.id, { ...openWaterSplits(activity, cache.get(activity.id).records),
          color: voyageColor(swims.indexOf(activity)) });
      } catch (error) {
        errors.push(`${activity.date?.slice(0, 10)} / ${activity.name}: ${error.message}`);
      }
    }
  }));
  if (request !== routeComparisonRequest || source !== dataset) return;
  routeVoyages = swims.flatMap(activity => results.has(activity.id) ? [results.get(activity.id)] : []);
  const missing = routeVoyages.filter(voyage => !voyage.splits.length).length;
  routeLoadSummary = `${routeVoyages.length} analizadas; ${missing} sin tramos completos.${errors.length ? ` Error de carga: ${errors.join('; ')}` : ''}`;
  $('route-pace-status').className = errors.length ? 'warning' : 'hint';
  $('compare-routes').disabled = false;
  $('compare-routes').hidden = !errors.length;
  updateRouteComparison();
}
$('compare-routes').addEventListener('click', () => { void loadRouteComparison(); });
for (const [id, enabled, grouped] of [
  ['routes-show-all', true, false], ['routes-hide-all', false, false],
  ['routes-show-group', true, true], ['routes-hide-group', false, true],
]) $(id).addEventListener('click', () => {
  for (const activity of routeSwims) {
    if (grouped && activity.date?.slice(0, 4) !== $('route-group').value) continue;
    if (enabled) hiddenRouteIds.delete(activity.id);
    else hiddenRouteIds.add(activity.id);
  }
  updateRouteComparison();
});
function renderSummary(summary, savedOpenWater) {
  const container = $('environment-summary');
  container.replaceChildren();
  const cards = [
    { title: 'Pool', ...summary.pool },
    { title: 'Open water', ...summary.openWater },
    ...summary.poolLengths.map(row => ({ title: row.length == null ? 'Pool length unknown' : `${format(row.length, 2)} m pool`, ...row })),
  ];
  for (const cardData of cards) {
    const card = document.createElement('article');
    card.className = 'summary-card';
    const heading = document.createElement('h3');
    heading.textContent = cardData.title;
    const count = document.createElement('strong');
    count.textContent = `${cardData.sessions} sessions`;
    const share = document.createElement('small');
    share.textContent = `${percent(divide(cardData.sessions * 100, summary.totalSessions))} of filtered sessions`;
    const stats = document.createElement('dl');
    stats.className = 'environment-metrics';
    const metrics = [
      ['Total distance', `${format(cardData.distance / 1000, 2)} km`],
      ['Avg distance', `${format(cardData.averageDistance, 0)} m`],
      ['Avg pace', `${paceLabel(cardData.averagePace)} /100 m`],
      ['Avg moving time', time(cardData.averageMovingTime)],
      ['Avg HR', `${format(cardData.averageHeartRate, 0)} bpm`],
      ['Avg SPM', format(cardData.averageSpm, 1)],
      ['Avg tempo', `${format(cardData.averageTempo, 2)} s/stroke`],
      ['Avg DPS', `${format(cardData.averageDps, 2)} m/stroke`],
      ['Avg efficiency', format(cardData.averageEfficiency, 2)],
    ];
    if (cardData.title !== 'Open water') metrics.push(
      ['Avg SWOLF', format(cardData.averageSwolf, 1)],
      ['Avg SPL', format(cardData.averageSpl, 1)],
      ['Avg TPL', `${format(cardData.averageTpl, 1)} s`],
      ['Avg LPM', format(cardData.averageLpm, 1)],
    );
    for (const [label, value] of metrics) {
      const item = document.createElement('div');
      const term = document.createElement('dt');
      const definition = document.createElement('dd');
      term.textContent = label;
      definition.textContent = value;
      item.append(term, definition);
      stats.append(item);
    }
    card.append(heading, count, share, stats);
    if (cardData.title === 'Open water' && !cardData.sessions) {
      const note = document.createElement('p');
      note.textContent = savedOpenWater
        ? `${savedOpenWater} open-water sessions saved, but none match the current filters. Check timeframe, environment and excluded sessions.`
        : 'No open-water sessions are saved. Sync Garmin to retrieve your swimming history.';
      card.append(note);
    }
    container.append(card);
  }
  if (!cards.length) container.textContent = 'Ninguna sesión coincide con estos filtros.';
}

function renderStrokeSummary(groups) {
  const container = $('stroke-summary');
  container.replaceChildren();
  for (const group of groups) {
    const panel = document.createElement('article');
    panel.className = 'panel stroke-summary-panel';
    const heading = document.createElement('h3');
    heading.textContent = group.poolLength == null ? 'Pool length unknown' : `${format(group.poolLength, 2)} m pool`;
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    wrap.tabIndex = 0;
    wrap.setAttribute('aria-label', `${heading.textContent}: metrics by stroke`);
    const table = document.createElement('table');
    const head = document.createElement('thead'), header = document.createElement('tr'), body = document.createElement('tbody');
    const definitions = [
      ['Stroke', row => strokeLabels[row.stroke]], ['Sessions', row => row.sessions],
      ['Timed / recorded lengths', row => `${row.measuredLengths} / ${row.lengths}`],
      ['Counted / timed lengths', row => `${row.countedLengths} / ${row.measuredLengths}`],
      ['Distance (m)', row => format(row.distance, 2)], ['Active time', row => time(row.duration)],
      ['FIT timer', row => time(row.metrics.timerTime)], ['Pace /100 m', row => paceLabel(row.pace)],
      ...techniqueMetrics.map(([label, get]) => [label, row => get(row.metrics)]),
    ];
    for (const [label] of definitions) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      header.append(th);
    }
    for (const row of group.strokes) {
      const tr = document.createElement('tr');
      for (const [, get] of definitions) {
        const cell = document.createElement('td');
        cell.textContent = get(row);
        tr.append(cell);
      }
      body.append(tr);
    }
    head.append(header);
    table.append(head, body);
    wrap.append(table);
    panel.append(heading, wrap);
    container.append(panel);
  }
  if (!groups.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = 'No hay largos FIT activos clasificados con los filtros actuales. Sincroniza Garmin y FIT para ver métricas por estilo.';
    container.append(empty);
  }
}

function storyList(items, className) {
  const list = document.createElement('ul');
  list.className = className;
  for (const item of items) {
    const row = document.createElement('li');
    if (typeof item === 'string') row.textContent = item;
    else { row.className = item.better == null ? 'neutral' : item.better ? 'better' : 'worse'; row.textContent = item.text; }
    list.append(row);
  }
  return list;
}

function recordStory(entry, entries, category, openWater) {
  const insight = explainRecord(entry, entries, { lengths: dataset.lengths, activities: visible, openWater });
  const story = document.createElement('div');
  story.className = `record-story${insight.wasRecord ? ' was-record' : ''}`;
  const headline = document.createElement('p');
  headline.className = 'record-story-headline';
  headline.textContent = insight.headline;
  story.append(headline);
  if (insight.drivers.length) {
    const title = document.createElement('h4');
    title.textContent = insight.previous ? 'Qué cambió respecto al récord anterior' : 'Qué cambió';
    story.append(title, storyList(insight.drivers, 'story-drivers'));
  }
  if (insight.typical.length) {
    const title = document.createElement('h4');
    title.textContent = 'Frente a tu esfuerzo habitual en esta distancia';
    story.append(title, storyList(insight.typical, 'story-drivers'));
  }
  if (insight.pacing) {
    const split = insight.pacing;
    const slowest = Math.max(split.first, split.second);
    const block = document.createElement('div');
    block.className = `story-pacing ${split.shape}`;
    const title = document.createElement('h4');
    title.textContent = 'Cómo repartió el esfuerzo';
    block.append(title);
    for (const [label, pace] of [['1.ª mitad', split.first], ['2.ª mitad', split.second]]) {
      const line = document.createElement('div');
      line.className = 'story-pacing-row';
      const name = document.createElement('span'), bar = document.createElement('i'), value = document.createElement('strong');
      name.textContent = label;
      bar.style.width = `${Math.max(20, 100 - (slowest - pace) / slowest * 600)}%`;
      value.textContent = `${paceLabel(pace)} /100 m`;
      line.append(name, bar, value);
      block.append(line);
    }
    const note = document.createElement('p');
    note.className = 'hint';
    note.textContent = `${split.text} Variación entre largos: ${format(split.variation, 1)}%. Ritmos activos, sin descansos.`
      + (split.interpolated ? ' La mitad cae dentro de un largo: se reparte proporcionalmente.' : '');
    block.append(note);
    for (const [key, label, unit, digits] of [
      ['spm', 'SPM', 'brazadas/min', 1], ['tempo', 'Tempo', 's/brazada', 2], ['dps', 'DPS', 'm/brazada', 2],
    ]) {
      const first = split.firstStats[key], second = split.secondStats[key];
      if (first == null || second == null) continue;
      const metric = document.createElement('p');
      metric.className = 'hint';
      metric.textContent = `${label}: ${format(first, digits)} → ${format(second, digits)} ${unit} (1.ª → 2.ª mitad).`;
      block.append(metric);
    }
    story.append(block);
  }
  if (insight.context.length) {
    const title = document.createElement('h4');
    title.textContent = 'Contexto';
    story.append(title, storyList(insight.context, 'story-context'));
  }
  story.append(recordAdvancedStats(entry, category, openWater));
  return story;
}

function recordTimeline(entries, category, openWater) {
  const steps = recordProgression(entries, { lengths: dataset.lengths, activities: visible, openWater });
  const wrap = document.createElement('ol');
  wrap.className = 'record-timeline';
  for (const [index, step] of steps.entries()) {
    const item = document.createElement('li');
    item.className = index === steps.length - 1 ? 'current' : '';
    const when = document.createElement('time');
    when.textContent = step.entry.date?.slice(0, 10) ?? '--';
    const value = document.createElement('strong');
    value.textContent = openWater ? `${paceLabel(step.entry.pace)} /100 m` : time(step.entry.value);
    const gain = document.createElement('span');
    gain.className = 'timeline-gain';
    gain.textContent = step.gain == null ? 'Primera marca' : `−${format(step.gain, step.gain < 10 ? 1 : 0)} s`;
    const why = document.createElement('small');
    const lead = step.insight?.drivers.find(driver => driver.better) ?? step.insight?.drivers[0];
    why.textContent = lead ? lead.text : step.insight ? 'Sin cambios técnicos claros: mejor ritmo general.' : 'Punto de partida.';
    item.append(when, value, gain, why);
    wrap.append(item);
  }
  return wrap;
}

function recordAdvancedStats(entry, category, openWater) {
  const disclosure = document.createElement('details');
  disclosure.className = 'record-advanced';
  const toggle = document.createElement('summary');
  toggle.textContent = 'Ver datos exactos del esfuerzo';
  toggle.setAttribute('aria-label', `Ver datos exactos de ${category}, ${entry.date?.slice(0, 10) ?? 'sin fecha'}`);
  disclosure.addEventListener('toggle', () => {
    const action = disclosure.open ? 'Ocultar' : 'Ver';
    toggle.textContent = `${action} datos exactos del esfuerzo`;
    toggle.setAttribute('aria-label', `${action} datos exactos de ${category}, ${entry.date?.slice(0, 10) ?? 'sin fecha'}`);
  });
  const m = entry.metrics;
  const note = document.createElement('p');
  note.className = 'hint';
  note.textContent = openWater
    ? 'Métricas de toda la actividad, con distancia real y tiempo en movimiento. No se aplican métricas de largos de piscina.'
    : `Esfuerzo exacto: largos activos ${m.firstLength}–${m.lastLength} de la actividad. El tiempo y el ritmo del esfuerzo incluyen descansos y huecos; el tiempo activo, tempo y técnica usan solo esos largos, no medias de sesión. FC y temperatura no están disponibles para este esfuerzo.`;
  const values = [
    ['Distancia', `${format(m.distance, 2)} m`],
    [openWater ? 'Tiempo en movimiento' : 'Tiempo activo', time(m.activeTime)],
    [openWater ? 'Tiempo total de sesión' : 'Tiempo total del esfuerzo', time(m.elapsedTime)],
    ['FIT timer', time(m.timerTime)],
    [openWater ? 'Proporción en movimiento' : 'Activo / esfuerzo', percent(m.movingRatio == null ? null : m.movingRatio * 100)],
    ['Ritmo del récord', `${paceLabel(entry.pace)} /100 m`],
    ['Ritmo activo', `${paceLabel(m.activePace)} /100 m`],
    ...(!openWater ? [['Piscina', `${format(m.poolLength, 2)} m`], ['Largos', format(m.lengths, 0)]] : []),
    ...techniqueMetrics.map(([label, get]) => [({ 'Strokes': 'Brazadas', 'Tempo (s/stroke)': 'Tempo (s/brazada)', 'DPS (m/stroke)': 'DPS (m/brazada)', 'TPL (s/length)': 'TPL (s/largo)' })[label] ?? label, get(m)]),
    ['FC media', `${format(m.heartRate, 0)} bpm`], ['Temperatura media', `${format(m.temperature, 1)} °C`],
  ];
  const stats = document.createElement('dl');
  stats.className = 'environment-metrics record-advanced-metrics';
  for (const [label, value] of values) {
    const item = document.createElement('div');
    const term = document.createElement('dt'), definition = document.createElement('dd');
    term.textContent = label;
    definition.textContent = value;
    item.append(term, definition);
    stats.append(item);
  }
  disclosure.append(toggle, note, stats);
  return disclosure;
}

const lagoStorageKey = 'swimlab-lago-plan';
const lagoStatus = { comfortable: 'Holgado', good: 'Cómodo', tight: 'Ajustado', danger: 'Fuera de corte' };
const lagoConfidence = { high: 'alta', medium: 'media', low: 'baja', none: 'sin datos' };
let lagoActivities = [];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
function lagoSaved() {
  try { return { ...lagoDefaults, ...JSON.parse(localStorage.getItem(lagoStorageKey) ?? '{}') }; } catch { return { ...lagoDefaults }; }
}
function writeLagoForm(options) {
  $('lago-conditions').value = options.conditions;
  $('lago-strategy').value = options.strategy;
  $('lago-start').value = options.startTime;
  $('lago-feed-every').value = options.feedEveryMin;
  $('lago-feed-seconds').value = options.feedSeconds;
  $('lago-carbs').value = options.carbsPerHour;
  $('lago-wetsuit').checked = options.wetsuit;
  $('lago-pace').value = options.manualPace ? paceText(options.manualPace) : '';
}
function readLagoForm() {
  const match = /^(\d{1,2}):([0-5]\d)$/.exec($('lago-pace').value.trim());
  const number = (id, fallback, min, max) => clamp(Number.isFinite(Number($(id).value)) && $(id).value !== '' ? Number($(id).value) : fallback, min, max);
  return {
    conditions: $('lago-conditions').value, strategy: $('lago-strategy').value,
    startTime: $('lago-start').value || lagoDefaults.startTime, wetsuit: $('lago-wetsuit').checked,
    feedEveryMin: number('lago-feed-every', lagoDefaults.feedEveryMin, 20, 120),
    feedSeconds: number('lago-feed-seconds', lagoDefaults.feedSeconds, 0, 180),
    carbsPerHour: number('lago-carbs', lagoDefaults.carbsPerHour, 0, 120),
    manualPace: match ? Number(match[1]) * 60 + Number(match[2]) : null,
  };
}
function lagoNode(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function lagoList(items, className = 'lago-list') {
  const list = lagoNode('ul', null, className);
  for (const [label, value, tone] of items) {
    const row = lagoNode('li', null, tone);
    row.append(lagoNode('span', label), lagoNode('strong', value));
    list.append(row);
  }
  return list;
}
function renderLago(activities) {
  lagoActivities = activities;
  drawLago();
}
function drawLago() {
  const options = readLagoForm();
  try { localStorage.setItem(lagoStorageKey, JSON.stringify(options)); } catch { /* storage may be unavailable */ }
  const plan = racePlan(lagoActivities, new Date(), options);
  const gauge = $('lago-gauge'), evidence = $('lago-evidence'), summary = $('lago-summary');
  const km = plan.race.distanceKm;
  evidence.replaceChildren(...[
    `${plan.daysLeft} días para la prueba`, `${km} km · corte ${plan.race.cutoffSeconds / 3600} h`,
    plan.evidence?.longestOpenWaterKm ? `Tu tirada OW más larga: ${format(plan.evidence.longestOpenWaterKm, 1)} km` : null,
  ].filter(Boolean).map(text => lagoNode('span', text)));
  if (!plan.available) {
    summary.textContent = 'Todavía no hay tiradas recientes de aguas abiertas ni de piscina para proyectar tu tiempo. Escribe un ritmo propio en el plan para ver los parciales.';
    gauge.replaceChildren(lagoNode('strong', '--'), lagoNode('span', 'Sin proyección'));
    for (const id of ['lago-scenarios', 'lago-chart', 'lago-splits', 'lago-feeds', 'lago-contingency', 'lago-timeline']) $(id).replaceChildren();
  } else {
    const central = plan.scenarios.central;
    const manual = options.manualPace != null;
    const margin = Math.round(Math.abs(central.margin) / 60);
    summary.textContent = `${manual ? `Con tu ritmo propio de ${paceText(options.manualPace)}/100 m` : plan.evidence.source === 'open_water'
      ? `Con tus ${plan.evidence.samples.length} últimas tiradas en aguas abiertas`
      : 'Sin aguas abiertas recientes: proyectado desde tus tiradas de piscina (+4 % de ritmo)'}, nadarías los ${km} km en ${hms(central.totalSeconds)} incluidas ${central.stops} paradas: ${margin} min ${central.margin >= 0 ? 'por debajo' : 'por encima'} del corte.`;
    if (!manual) {
      evidence.append(lagoNode('span', `Confianza ${lagoConfidence[plan.evidence.confidence]} · extrapolas ×${format(plan.evidence.extrapolation, 1)}`));
    }
    gauge.className = `lago-gauge ${central.status}`;
    gauge.replaceChildren(lagoNode('span', 'Tiempo previsto'), lagoNode('strong', hms(central.totalSeconds)),
      lagoNode('em', lagoStatus[central.status]), lagoNode('small', `${central.margin >= 0 ? '+' : '−'}${margin} min de colchón · ${paceText(central.pace)} /100 m`));
    $('lago-scenarios').replaceChildren(...Object.values(plan.scenarios).map(item => {
      const card = lagoNode('article', null, `lago-scenario panel ${item.status}${item.id === 'central' ? ' central' : ''}`);
      const span = plan.race.cutoffSeconds * 1.15;
      const track = lagoNode('div', null, 'lago-track');
      const fill = lagoNode('i'), cutoff = lagoNode('b');
      fill.style.width = `${Math.min(100, item.totalSeconds / span * 100)}%`;
      cutoff.style.left = `${plan.race.cutoffSeconds / span * 100}%`;
      cutoff.title = 'Corte';
      track.append(fill, cutoff);
      card.append(lagoNode('span', item.label), lagoNode('strong', hms(item.totalSeconds)),
        lagoNode('small', `${paceText(item.pace)} /100 m en movimiento · ${item.stops} paradas`), track,
        lagoNode('em', `${item.margin >= 0 ? '+' : '−'}${Math.round(Math.abs(item.margin) / 60)} min ${item.margin >= 0 ? 'de colchón' : 'fuera de corte'}`));
      return card;
    }));
    racePlanChart($('lago-chart'), plan);
    $('lago-splits').replaceChildren(...plan.splits.map(split => {
      const row = document.createElement('tr');
      row.className = split.buffer < 0 ? 'behind' : '';
      const cells = [`${format(split.km, 0)}${split.feeds ? ' ●' : ''}`, paceText(split.pace), hms(split.seconds), hms(split.elapsed), split.clock,
        hms(split.cutoffLine), `${split.buffer >= 0 ? '+' : '−'}${Math.round(Math.abs(split.buffer) / 60)} min`];
      for (const text of cells) row.append(lagoNode('td', text));
      return row;
    }));
    const nutrition = plan.nutrition;
    $('lago-feeds').replaceChildren(lagoNode('h3', 'Avituallamiento y nutrición'),
      lagoNode('p', `Cada ${options.feedEveryMin} min nadando, ${options.feedSeconds} s de parada: ${plan.feeds.length} paradas.`, 'hint'),
      lagoList([
        ['Carbohidratos totales', `≈ ${nutrition.carbsTotal} g`], ['Líquido total', `≈ ${format(nutrition.fluidTotal, 1)} L`],
        ['En cada parada', `${format(nutrition.carbsPerFeed, 0)} g (${format(nutrition.gelsPerFeed, 1)} geles) y ${nutrition.fluidPerFeed} ml`],
      ]),
      lagoList(plan.feeds.map(feed => [`Parada ${feed.number} · km ${format(feed.km, 1)}`, feed.clock]), 'lago-list compact'),
      lagoNode('p', 'Prueba la pauta en entrenamientos largos. Los puntos oficiales de avituallamiento los fija la organización.', 'hint'));
    const contingency = plan.contingency;
    $('lago-contingency').replaceChildren(lagoNode('h3', 'Margen e imprevistos'),
      lagoList([
        ['Colchón sobre el corte', `${contingency.margin >= 0 ? '+' : '−'}${Math.round(Math.abs(contingency.margin) / 60)} min`, contingency.margin >= 0 ? 'good' : 'bad'],
        ['Pausas extra de 30 s que aguantas', `${contingency.pauses}`],
        ['Ritmo mínimo para el corte', `${paceText(contingency.requiredPace)} /100 m`],
        ['Reserva de ritmo', `${contingency.paceBuffer >= 0 ? '+' : '−'}${format(Math.abs(contingency.paceBuffer), 0)} s/100 m`, contingency.paceBuffer >= 0 ? 'good' : 'bad'],
        ['Colchón en el escenario prudente', `${contingency.worstMargin >= 0 ? '+' : '−'}${Math.round(Math.abs(contingency.worstMargin) / 60)} min`, contingency.worstMargin >= 0 ? 'good' : 'bad'],
        ['La brisa de las 11:30 te pilla en', `km ${format(plan.breeze.km, 1)}`],
      ]),
      lagoNode('p', 'El colchón es lo que puedes perder por calambres, corrientes, boyas o niebla sin quedarte fuera.', 'hint'));
    $('lago-timeline').replaceChildren(lagoNode('h3', 'Tu día, hora a hora'),
      lagoList(plan.timeline.map(item => [item.label, item.clock]), 'lago-list timeline'));
  }
  $('lago-milestones').replaceChildren(lagoNode('h3', 'Tiradas clave en aguas abiertas'),
    lagoList(plan.milestones.map(item => [`${item.km} km · ${item.date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })} (T−${item.weeks} sem)`,
      item.status === 'done' ? 'Hecha' : item.status === 'overdue' ? 'Pendiente' : 'Próxima', item.status])),
    lagoNode('p', `Orientativo: tu tirada OW más larga es de ${format(plan.evidence?.longestOpenWaterKm ?? 0, 1)} km. Sube la distancia de forma gradual y reduce el volumen las dos últimas semanas.`, 'hint'));
}
for (const id of ['lago-conditions', 'lago-strategy', 'lago-start', 'lago-feed-every', 'lago-feed-seconds', 'lago-carbs', 'lago-wetsuit', 'lago-pace']) $(id).addEventListener('change', drawLago);
$('lago-reset').addEventListener('click', () => { writeLagoForm(lagoDefaults); drawLago(); });
writeLagoForm(lagoSaved());

function renderOceanman(activities) {
  const now = new Date();
  const windowDays = Number($('readiness-window').value);
  const dashboard = oceanmanDashboard(activities, now, dataset.lengths, windowDays);
  latestDiagnosis = trainingDiagnosis(activities, dataset.lengths, now, dashboard);
  renderDiagnosis(latestDiagnosis);
  const readiness = dashboard.readiness;
  readinessChecks = readiness.checks;
  readinessHistory = oceanmanReadinessHistory(activities, now, dataset.lengths, windowDays);
  const trendSelect = $('readiness-trend-check');
  const selectedTrend = trendSelect.value;
  const overall = document.createElement('option');
  overall.value = 'overall'; overall.textContent = 'Índice general';
  trendSelect.replaceChildren(overall, ...readiness.checks.map(check => {
    const option = document.createElement('option');
    option.value = check.id; option.textContent = check.title;
    return option;
  }));
  trendSelect.value = [...trendSelect.options].some(option => option.value === selectedTrend) ? selectedTrend : 'overall';
  $('readiness-window-note').textContent =
    `Índice, indicadores y evolución · constancia: ${readiness.weekCount} bloques de 7 días.`;
  const percentValue = value => value == null ? '--' : `${oceanmanFormat(value, 1)}%`;
  renderOverviewDashboard(dashboard, activities, now);
  const completedActivities = activities.filter(activity => localDate(activity.date) <= now);
  weeklyChart($('overview-weekly'), weeklyTrend(completedActivities, now, 'distance', { splitByEnvironment: true }).slice(-4), 'Distancia (km)', { distance: true, stacked: true });
  $('oceanman-days').textContent = oceanmanFormat(dashboard.race.daysToRace, 0);
  $('oceanman-cutoff-pace').textContent = `${paceLabel(dashboard.race.cutoffPace)} /100 m`;
  $('readiness-score').textContent = percentValue(readiness.score);
  $('readiness-passed').textContent = `${readiness.completed} de ${readiness.checks.length} indicadores superados`;
  $('readiness-coverage').textContent = `${oceanmanFormat(readiness.evidenceWeight, 1)}% del índice con datos`;

  const rolling = $('rolling-windows');
  rolling.replaceChildren();
  for (const window of oceanmanRollingVolumes(activities, now)) {
    const card = document.createElement('article');
    card.className = 'rolling-card';
    const header = document.createElement('header');
    const heading = document.createElement('h3');
    heading.textContent = `Últimos ${window.days} días`;
    const target = document.createElement('span');
    target.textContent = `Meta ${oceanmanFormat(window.targetKm, 0)} km`;
    header.append(heading, target);
    const total = document.createElement('strong');
    total.textContent = oceanmanFormat(window.actualKm, 1);
    const unit = document.createElement('small');
    unit.textContent = ' km';
    total.append(unit);
    const track = document.createElement('div');
    track.className = 'progress-track';
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', `Progreso últimos ${window.days} días`);
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    track.setAttribute('aria-valuenow', String(Math.round(window.progress)));
    const fill = document.createElement('span');
    fill.style.width = `${window.progress}%`;
    track.append(fill);
    const caption = document.createElement('p');
    caption.textContent = window.label;
    card.append(header, total, track, caption);
    rolling.append(card);
  }
  renderOceanmanSignals(dashboard);
  renderReadinessChecks(readinessChecks);
  renderReadinessTrend(readinessHistory);
  renderOceanmanPlan(oceanmanPlanRows(activities, now), now);
}
const adviceLabels = { urgent: 'Urgente', important: 'Importante', tip: 'Mejora' };
let latestDiagnosis = null, diagnosisFilter = 'all';
const diagnosisLabels = { urgent: 'Urgente', important: 'Importante', tip: 'Mejora', good: 'En orden', nodata: 'Sin datos' };
const diagnosisAreas = ['Riesgo de lesión', 'Carga', 'Recuperación', 'Técnica', 'Continuidad', 'Estilos', 'Aguas abiertas'];
function renderDiagnosis(result) {
  const summary = $('diagnosis-summary'), groups = $('diagnosis-groups');
  summary.replaceChildren();
  for (const level of ['urgent', 'important', 'tip', 'good']) {
    summary.append(lagoNode('span', `${result.summary[level]} ${diagnosisLabels[level].toLowerCase()}${result.summary[level] === 1 || level === 'good' ? '' : 's'}`, `diag-chip ${level}`));
  }
  const injury = lagoNode('span', `Riesgo de sobrecarga: ${({ low: 'bajo', moderate: 'moderado', high: 'alto' })[result.injury.level]}`, `diag-chip injury ${result.injury.level}`);
  summary.append(injury);
  const visible = result.items.filter(item => diagnosisFilter === 'all' || (diagnosisFilter === 'alerts' ? ['urgent', 'important', 'tip'].includes(item.level) : item.level === 'good'));
  groups.replaceChildren();
  if (!visible.length) groups.append(lagoNode('p', 'No hay elementos en este filtro.', 'hint'));
  for (const area of diagnosisAreas) {
    const items = visible.filter(item => item.area === area);
    if (!items.length) continue;
    const section = lagoNode('section', null, 'diagnosis-area');
    section.append(lagoNode('h3', area));
    const grid = lagoNode('div', null, 'diagnosis-grid');
    for (const item of items) {
      const card = lagoNode('article', null, `diag-card ${item.level}`);
      const head = lagoNode('div', null, 'diag-head');
      head.append(lagoNode('span', item.title), lagoNode('em', diagnosisLabels[item.level]));
      const value = lagoNode('strong', item.value);
      card.append(head, value, lagoNode('small', item.target ? `Referencia: ${item.target}` : ''), lagoNode('p', item.detail));
      grid.append(card);
    }
    section.append(grid);
    groups.append(section);
  }
}
for (const button of document.querySelectorAll('[data-diagnosis]')) {
  button.addEventListener('click', () => {
    diagnosisFilter = button.dataset.diagnosis;
    for (const other of document.querySelectorAll('[data-diagnosis]')) other.setAttribute('aria-pressed', String(other === button));
    if (latestDiagnosis) renderDiagnosis(latestDiagnosis);
  });
}
function renderAdvice(container, dashboard, alerts = []) {
  const advice = dashboard.lastSession ? oceanmanAdvice(dashboard.readiness) : [];
  const urgent = alerts.filter(item => item.level === 'urgent' && ['Riesgo de lesión', 'Recuperación'].includes(item.area)).slice(0, 1)
    .map(item => ({ level: 'urgent', title: `${item.title}: ${item.value}`, detail: item.detail }));
  const items = urgent.length || advice.length ? [...urgent, ...advice] : [{
    level: dashboard.lastSession ? 'tip' : 'important',
    title: dashboard.lastSession ? 'Mantén la progresión' : 'Empieza con datos',
    detail: dashboard.lastSession ? 'Todos los indicadores están en su objetivo. Mantén una carga estable.'
      : 'Sincroniza Garmin o explora la demo para recibir consejos basados en tu entrenamiento.',
  }];
  container.replaceChildren(...items.map(item => {
    const row = document.createElement('li');
    row.className = `advice-item ${item.level}`;
    const badge = document.createElement('span');
    badge.className = 'advice-badge';
    badge.textContent = adviceLabels[item.level];
    const body = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = item.title;
    const detail = document.createElement('p');
    detail.textContent = item.detail;
    body.append(title, detail);
    row.append(badge, body);
    if (item.gain) {
      const gain = document.createElement('span');
      gain.className = 'advice-gain';
      gain.textContent = `hasta +${item.gain} pts`;
      row.append(gain);
    }
    return row;
  }));
}
function renderOverviewDashboard(dashboard, activities, now) {
  const score = dashboard.readiness.score;
  const scoreText = score == null ? '--' : `${oceanmanFormat(score, 0)}%`;
  const ring = $('overview-readiness-ring');
  ring.style.setProperty('--score', String(score ?? 0));
  ring.classList.toggle('has-score', score != null);
  $('overview-score').textContent = scoreText;
  $('overview-confidence').textContent = score == null ? 'Sin datos evaluables'
    : `${dashboard.readiness.evidenceWeight}% de cobertura`;
  $('overview-days').textContent = oceanmanFormat(dashboard.race.daysToRace, 0);
  $('overview-verdict').textContent = score == null
    ? 'Sincroniza tus actividades o explora el demo para calcular tu estado.'
    : score >= 85 ? 'Base sólida de evidencias. Mantén la progresión y evita que el volumen o la intensidad se disparen.'
      : score >= 70 ? 'Preparación en buena dirección; todavía hay hitos con margen de mejora.'
        : score >= 45 ? 'Base en construcción. La prioridad es cerrar el hito con mayor impacto, no sumar métricas al azar.'
          : 'La evidencia actual es todavía baja. Empieza por el siguiente hito específico.';
  renderAdvice($('overview-advice'), dashboard, latestDiagnosis?.items ?? []);
  const alertCount = (latestDiagnosis?.summary.urgent ?? 0) + (latestDiagnosis?.summary.important ?? 0);
  $('overview-diagnosis').textContent = alertCount ? `Ver diagnóstico completo · ${alertCount} ${alertCount === 1 ? 'alerta' : 'alertas'}` : 'Ver diagnóstico completo';
  renderAdvice($('oceanman-advice'), dashboard);

  const monday = new Date(now);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  const sessions = activities.filter(activity => {
    const date = localDate(activity.date);
    return date >= monday && date <= now;
  }).length;
  $('overview-week').textContent = dashboard.week.targetKm == null ? `${oceanmanFormat(dashboard.week.actualKm, 1)} km`
    : `${oceanmanFormat(dashboard.week.actualKm, 1)} / ${oceanmanFormat(dashboard.week.targetKm, 1)} km`;
  $('overview-week-note').textContent = `${sessions} sesiones · ${dashboard.week.targetKm == null ? 'sin objetivo de semana activa'
    : `${oceanmanFormat(dashboard.week.remainingKm, 1)} km hasta el objetivo`}`;
  $('overview-week-fill').style.width = `${dashboard.week.progress ?? 0}%`;
  $('overview-load').textContent = `${oceanmanFormat(dashboard.load.last7Km, 1)} km`;
  $('overview-load-note').textContent = dashboard.load.deltaPercent == null ? 'No hay base anterior comparable'
    : `${dashboard.load.deltaPercent >= 0 ? '+' : ''}${oceanmanFormat(dashboard.load.deltaPercent, 0)}% vs. 7 días anteriores`;
  $('overview-acratio').textContent = dashboard.load.ratio == null ? '--' : oceanmanFormat(dashboard.load.ratio, 2);
  $('overview-acratio-note').textContent = dashboard.load.ratio == null ? 'Necesitas más carga registrada'
    : dashboard.load.ratio > 1.3 ? 'Pico agudo de carga'
      : dashboard.load.ratio < 0.8 ? 'Carga reciente por debajo de la base'
        : 'Carga aguda alineada con la base';
  $('overview-pace').textContent = paceLabel(dashboard.openWater.pace);
  $('overview-pace-note').textContent = dashboard.openWater.paceMargin == null
    ? 'Sin tiradas OW ≥1 km con ritmo válido'
    : `${Math.abs(Math.round(dashboard.openWater.paceMargin))} s/100 m ${dashboard.openWater.paceMargin >= 0 ? 'por debajo' : 'por encima'} del corte de ${paceLabel(dashboard.openWater.cutoffPace)}`;
  $('overview-last').textContent = dashboard.lastSession ? `${oceanmanFormat(dashboard.lastSession.distance / 1000, 1)} km` : '--';
  $('overview-last-note').textContent = dashboard.lastSession
    ? `${dashboard.lastSession.name} · ${localDate(dashboard.lastSession.date).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}` : 'Sin sesiones guardadas';
}
function renderOceanmanSignals(dashboard) {
  const signalData = [
    ['Objetivo semanal', dashboard.week.targetKm == null ? '--' : `${oceanmanFormat(dashboard.week.actualKm, 1)} / ${oceanmanFormat(dashboard.week.targetKm, 1)} km`,
      `${oceanmanFormat(dashboard.week.remainingKm, 1)} km pendientes · ${dashboard.week.sessions} sesiones`],
    ['Cambio del índice', dashboard.readinessDelta == null ? '--' : `${dashboard.readinessDelta >= 0 ? '+' : ''}${oceanmanFormat(dashboard.readinessDelta, 1)} pp`,
      'Respecto a hace 28 días'],
    ['Agua abierta · 28 días', `${oceanmanFormat(dashboard.load.openWater28Km, 1)} km`,
      `${oceanmanFormat(dashboard.load.openWaterShare, 0)}% del volumen registrado`],
    ['Carga A:C', dashboard.load.ratio == null ? '--' : oceanmanFormat(dashboard.load.ratio, 2),
      '7 días respecto a la media semanal de 28'],
    ['Tiradas OW evaluables', oceanmanFormat(dashboard.openWater.sessions, 0),
      `${oceanmanFormat(dashboard.openWater.distanceKm, 1)} km en los últimos 90 días`],
  ];
  $('oceanman-signals').replaceChildren(...signalData.map(([label, value, note]) => {
    const card = document.createElement('article');
    card.className = 'signal-card';
    const caption = document.createElement('span'), strong = document.createElement('strong'), small = document.createElement('small');
    caption.textContent = label; strong.textContent = value; small.textContent = note;
    card.append(caption, strong, small);
    return card;
  }));
}
function renderReadinessChecks(checks) {
  document.querySelector('[data-check-filter="all"]').textContent = `Todos (${checks.length})`;
  const counts = Object.fromEntries(['completed', 'progress', 'pending'].map(state =>
    [state, checks.filter(check => check.status === state).length]));
  for (const [state, count] of Object.entries(counts)) {
    const button = document.querySelector(`[data-check-filter="${state}"]`);
    button.textContent = `${state === 'completed' ? 'Superados' : state === 'progress' ? 'En progreso' : 'Pendientes'} (${count})`;
  }
  const container = $('readiness-checks');
  container.replaceChildren();
  for (const [index, check] of checks.entries()) {
    if (checkFilter !== 'all' && check.status !== checkFilter) continue;
    const card = document.createElement('article');
    card.className = 'readiness-check';
    card.dataset.status = check.status;
    const top = document.createElement('div');
    top.className = 'readiness-check-top';
    const titleWrap = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = `#${index + 1} ${check.title}`;
    const weight = document.createElement('span');
    weight.className = 'weight';
    weight.textContent = `${check.weight}% del índice`;
    titleWrap.append(title, weight);
    const statusLabel = document.createElement('span');
    statusLabel.className = 'check-status';
    statusLabel.dataset.status = check.status;
    statusLabel.textContent = check.status === 'completed' ? 'Superado'
      : check.status === 'progress' ? 'En progreso' : 'Pendiente';
    top.append(titleWrap, statusLabel);
    const value = document.createElement('div');
    value.className = 'check-value';
    const current = document.createElement('strong');
    current.textContent = check.display;
    const progress = document.createElement('span');
    progress.textContent = percentValueForCheck(check.progress);
    value.append(current, progress);
    const track = document.createElement('div');
    track.className = 'progress-track';
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', `Progreso de ${check.title}`);
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    if (check.progress != null) track.setAttribute('aria-valuenow', String(Math.round(check.progress)));
    const fill = document.createElement('span');
    fill.style.width = `${check.progress ?? 0}%`;
    track.append(fill);
    const method = document.createElement('details');
    method.className = 'check-method';
    const methodToggle = document.createElement('summary');
    methodToggle.textContent = 'Por qué y cómo se mide';
    const description = document.createElement('p');
    description.textContent = check.description;
    const base = document.createElement('p');
    base.className = 'check-base';
    base.textContent = `Base: ${check.base}`;
    method.append(methodToggle, description, base);
    const milestones = document.createElement('div');
    milestones.className = 'check-milestones';
    for (const milestone of check.milestones) {
      const item = document.createElement('span');
      item.className = 'check-milestone';
      item.dataset.done = String(milestone.done);
      item.textContent = `${milestone.done ? '✓ ' : ''}${milestone.label}`;
      milestones.append(item);
    }
    card.append(top, value, track, milestones, method);
    container.append(card);
  }
  if (!container.childElementCount) {
    const empty = document.createElement('p');
    empty.className = 'record-empty';
    empty.textContent = 'No hay checks en este estado.';
    container.append(empty);
  }
}
function percentValueForCheck(value) {
  return value == null ? '--' : `${oceanmanFormat(value, 0)}%`;
}
function renderReadinessTrend(history) {
  readinessTrendChart($('readiness-trend'), history, trendPeriod, $('readiness-trend-check').value);
}
function renderOceanmanPlan(rows, now) {
  const headers = ['# WEEK', 'WEEK', 'KM Obj', 'KM Reals', 'Diff',
    'Dilluns', 'Dimarts', 'Dimecres', 'Dijous', 'Divendres', 'Dissabte', 'Diumenge',
    '# swims', 'min', 'avg', 'max', 'OW'];
  const header = document.createElement('tr');
  for (const label of headers) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    header.append(cell);
  }
  $('oceanman-plan-head').replaceChildren(header);
  const today = new Date(now);
  const currentMonday = new Date(today);
  currentMonday.setDate(currentMonday.getDate() - (currentMonday.getDay() + 6) % 7);
  const currentKey = dateKey(currentMonday);
  const completedWeeks = rows.filter(row => row.week < currentKey).length;
  $('plan-progress').textContent = `${completedWeeks} / ${rows.length} semanas cerradas`;
  const body = document.createDocumentFragment();
  const maxDailyKm = Math.max(0, ...rows.flatMap(row => row.dailyKm ?? []));
  $('plan-color-scale').textContent = `Escala diaria: 0 → ${oceanmanFormat(maxDailyKm, 2)} km (más azul = más distancia).`;
  const km = value => value == null ? '--' : oceanmanFormat(value, 1);
  const dateFormatter = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
  for (const row of rows) {
    const tr = document.createElement('tr');
    tr.className = row.week === currentKey ? 'current-week'
      : row.week < currentKey ? 'completed-week' : 'future-week';
    const weekStart = localDate(`${row.week}T12:00:00`);
    const values = [row.number, dateFormatter.format(weekStart), km(row.targetKm), km(row.actualKm),
      row.diffKm == null ? '--' : `${row.diffKm > 0 ? '+' : ''}${km(row.diffKm)}`,
      ...(row.dailyKm ?? Array(7).fill(null)).map(km),
      row.swims == null ? '--' : row.swims, km(row.minKm), km(row.averageKm), km(row.maxKm), km(row.openWaterKm)];
    for (const [index, value] of values.entries()) {
      const td = document.createElement('td');
      td.textContent = String(value);
      if (index === 4 && row.diffKm != null) td.className = row.diffKm >= 0 ? 'positive-diff' : 'negative-diff';
      if (index >= 5 && index <= 11) {
        const dailyKm = row.dailyKm?.[index - 5];
        if (dailyKm > 0 && maxDailyKm > 0) {
          td.className = 'day-volume';
          td.style.setProperty('--day-intensity', `${dailyKm / maxDailyKm * 100}%`);
          td.title = `${headers[index]}: ${oceanmanFormat(dailyKm, 2)} km`;
        }
      }
      tr.append(td);
    }
    body.append(tr);
  }
  $('oceanman-plan-body').replaceChildren(body);
}
function podiumTime(duration, label) {
  const result = document.createElement('span');
  result.className = 'podium-time';
  const caption = document.createElement('small');
  caption.textContent = label;
  const value = document.createElement('strong');
  value.textContent = Math.round(duration) >= 3600 ? time(duration) : paceLabel(duration);
  result.append(caption, value);
  return result;
}

function currentRecordExclusions() {
  if (demo) return demoRecordExclusions;
  if (recordExclusions === null) {
    try {
      const saved = JSON.parse(localStorage.getItem(recordExclusionStorageKey) ?? '[]');
      if (!Array.isArray(saved) || !saved.every(item => item && typeof item.key === 'string'
        && typeof item.category === 'string' && typeof item.date === 'string' && Number.isFinite(item.value))) {
        throw new Error('Formato de exclusiones inválido');
      }
      recordExclusions = saved;
    } catch (error) {
      recordExclusionError = `No se pudieron leer las exclusiones de récords: ${error.message}. No se pueden modificar hasta resolver el problema.`;
      recordExclusions = [];
    }
  }
  return recordExclusions;
}

function updateRecordExclusions(items) {
  if (demo) {
    demoRecordExclusions = items;
  } else {
    if (recordExclusionError) return;
    try {
      localStorage.setItem(recordExclusionStorageKey, JSON.stringify(items));
    } catch (error) {
      $('record-exclusion-error').textContent = `No se pudo guardar el cambio: ${error.message}. No se ha modificado ningún récord.`;
      return;
    }
    recordExclusions = items;
  }
  safeRender();
}

function renderRecords(records) {
  $('record-cards').replaceChildren();
  renderCompareOptions(records);
  const exclusions = currentRecordExclusions();
  $('record-exclusion-error').textContent = demo ? '' : recordExclusionError;
  const excludedList = $('record-excluded-list');
  excludedList.replaceChildren();
  $('record-excluded').hidden = !exclusions.length;
  $('record-excluded-count').textContent = exclusions.length;
  for (const item of exclusions) {
    const row = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = `${item.category} · ${item.date || 'Sin fecha'} · ${paceLabel(item.value)}${item.startSequence != null ? ` · largos ${item.startSequence}–${item.endSequence}` : ''}`;
    const restore = document.createElement('button');
    restore.type = 'button';
    restore.className = 'secondary';
    restore.textContent = 'Restaurar';
    restore.setAttribute('aria-label', `Restaurar ${label.textContent}`);
    restore.addEventListener('click', () => updateRecordExclusions(exclusions.filter(other => other.key !== item.key)));
    row.append(label, restore);
    excludedList.append(row);
  }
  const openWater = recordGroup === 'open_water';
  $('record-method').textContent = openWater
    ? 'Actividades completas de aguas abiertas dentro de ±7% de la distancia objetivo, ordenadas por tiempo en movimiento. Se muestran la distancia real y el ritmo; una sesión más corta dentro del rango puede quedar por delante. No se utilizan parciales.'
    : 'En piscina se usan tramos exactos de largos FIT, incluyendo descansos. Para un estilo se exige al menos un 90% de la distancia en ese estilo. El recuento incluye esfuerzos válidos no solapados; la clasificación conserva el mejor de cada sesión. Estilos requiere tramos iguales de mariposa, espalda, braza y crol en ese orden. Son marcas calculadas aquí, no récords oficiales de Garmin.';
  const groups = openWater ? [{ title: 'Aguas abiertas', distances: openWaterRecordDistances.map(item => item.distance) }]
    : recordGroup === 'im' ? [{ title: 'Estilos', distances: [80, 100, 160, 200, 400] }]
      : recordDistanceGroups.map(group => ({ ...group, title: ({ Sprint: 'Velocidad', 'Middle distance': 'Media distancia', 'Long distance': 'Fondo' })[group.title] ?? group.title }));
  const distances = groups.flatMap(group => group.distances);
  const categoryKey = distance => `${distance}m ${openWater ? 'open water' : recordGroup === 'im' ? 'IM' : recordGroup}`;
  const leaders = distances.map(distance => records[categoryKey(distance)][0]).filter(Boolean);
  const latest = leaders.map(entry => entry.date?.slice(0, 10)).filter(Boolean).sort().at(-1);
  const groupName = ({ freestyle: 'Crol', breaststroke: 'Braza', backstroke: 'Espalda', butterfly: 'Mariposa', im: 'Estilos', open_water: 'Aguas abiertas' })[recordGroup];
  const overview = $('record-overview');
  overview.replaceChildren();
  for (const [label, value] of [['Categoría', groupName], ['Distancias con marca', `${leaders.length} / ${distances.length}`], ['Récord vigente más reciente', latest ?? '--']]) {
    const item = document.createElement('div');
    const caption = document.createElement('span'), number = document.createElement('strong');
    caption.textContent = label;
    number.textContent = value;
    item.append(caption, number);
    overview.append(item);
  }
  recordPaceChart($('record-pace-chart'), distances.map(distance => ({ distance, entry: records[categoryKey(distance)][0] })));
  const patternPanel = $('record-patterns');
  const leaderInsights = distances.map(distance => ({ distance, list: records[categoryKey(distance)] })).filter(item => item.list.length)
    .map(item => ({ distance: item.distance, insight: explainRecord(item.list[0], item.list, { lengths: dataset.lengths, activities: visible, openWater }) }));
  const patterns = recordPatterns(leaderInsights.map(item => ({ ...item.insight, distanceLabel: `${item.distance} m` })));
  const jumps = leaderInsights.filter(item => item.insight.previous && item.insight.wasRecord)
    .map(item => ({ ...item, gain: (item.insight.previous.value - item.insight.value) / item.insight.previous.value * 100 }))
    .sort((a, b) => b.gain - a.gain);
  patternPanel.replaceChildren();
  patternPanel.hidden = !patterns.length && !jumps.length;
  if (!patternPanel.hidden) {
    const title = document.createElement('summary');
    title.textContent = 'Patrones técnicos de tus récords';
    const lines = [...patterns.map(item => item.text)];
    if (!patterns.some(item => item.key !== 'pacing')) lines.push('No hay datos técnicos comparables con una marca anterior disponible.');
    if (!openWater && !patterns.some(item => item.key === 'pacing')) lines.push('No hay suficientes largos válidos para comparar las mitades.');
    if (jumps.length) {
      const jump = jumps[0];
      lines.unshift(`Mayor salto: ${jump.distance} m (${format(jump.gain)}% menos tiempo que el récord anterior, ${jump.insight.date?.slice(0, 10)}).`);
    }
    const note = document.createElement('p');
    note.className = 'hint';
    note.textContent = 'DPS, SPM, tempo y SPL comparan cada récord con el anterior disponible según los filtros; cambios inferiores al 1% cuentan como similares. El reparto usa los récords actuales. Las distancias pueden compartir sesión. Tempo y SPM describen la misma frecuencia en unidades inversas.';
    patternPanel.append(title, note, storyList(lines, 'story-context'));
  }
  if (!leaders.length && !$('record-show-empty').checked) {
    const empty = document.createElement('p');
    empty.className = 'panel record-category-empty';
    empty.textContent = 'Todavía no hay marcas válidas en esta categoría con los filtros actuales. Activa «Mostrar distancias sin marca» para ver todas las distancias.';
    $('record-cards').append(empty);
  }
  for (const group of groups) {
    const visibleDistances = group.distances.filter(distance => $('record-show-empty').checked || records[categoryKey(distance)].length);
    if (!visibleDistances.length) continue;
    const section = document.createElement('section');
    section.className = 'record-distance-group';
    const title = document.createElement('h3');
    title.textContent = group.title;
    const grid = document.createElement('div');
    grid.className = 'record-grid';
    section.append(title, grid);
    for (const distance of visibleDistances) {
      const category = categoryKey(distance);
      const entries = records[category].slice(0, Number($('record-limit').value));
      const card = document.createElement('article');
      card.className = `record-card${entries.length ? ' has-record' : ' no-record'}`;
      const cardHeader = document.createElement('div');
      cardHeader.className = 'record-card-heading';
      const heading = document.createElement('h3');
      heading.textContent = openWater ? distance === 1852 ? 'Milla náutica · 1852 m' : openWaterRecordDistances.find(item => item.distance === distance).label
        : `${distance} m`;
      const attemptCount = records.attempts[category];
      const attempts = document.createElement('small');
      attempts.className = 'record-attempt-count';
      attempts.textContent = openWater ? `${attemptCount} ${attemptCount === 1 ? 'sesión válida' : 'sesiones válidas'}`
        : `${attemptCount} ${attemptCount === 1 ? 'esfuerzo válido' : 'esfuerzos válidos'}`;
      cardHeader.append(heading, attempts);
      card.append(cardHeader);
      if (!entries.length) {
        const empty = document.createElement('p');
        empty.className = 'record-empty';
        empty.textContent = openWater ? 'Sin sesiones válidas para esta distancia.' : 'Sin esfuerzo FIT válido para esta distancia.';
        card.append(empty);
      }
      entries.forEach((entry, index) => {
        const row = document.createElement('div');
        row.className = `podium podium-${index + 1}`;
        const rank = document.createElement('span');
        rank.className = 'rank';
        rank.textContent = ['🥇', '🥈', '🥉'][index] ?? `#${index + 1}`;
        rank.setAttribute('aria-label', `Puesto ${index + 1}`);
        const details = document.createElement('a');
        details.href = `#activity=${encodeURIComponent(entry.id)}`;
        details.className = 'activity-link';
        details.setAttribute('aria-label', `Analizar actividad ${entry.name ?? ''}, ${entry.date?.slice(0, 10) ?? 'sin fecha'}`);
        details.textContent = entry.date?.slice(0, 10) ?? 'Sin fecha';
        const stats = document.createElement('small');
        stats.textContent = `${openWater ? `${format(entry.distance, 2)} m · ` : ''}${paceLabel(entry.pace)} /100 m`;
        details.append(stats);
        row.append(rank, details, podiumTime(entry.duration, openWater ? 'En movimiento' : 'Tiempo del esfuerzo'));
        const assessment = assessRecord(entry, category, records);
        if (assessment) {
          const quality = document.createElement('div');
          quality.className = `record-quality ${assessment.kind}`;
          const badge = document.createElement('span');
          badge.className = 'record-quality-badge';
          badge.textContent = assessment.kind === 'doubtful' ? 'Dudoso' : 'Mejorable';
          const reason = document.createElement('span');
          reason.textContent = assessment.reason;
          quality.append(badge, reason);
          if (assessment.kind === 'doubtful') {
            const exclude = document.createElement('button');
            exclude.type = 'button';
            exclude.className = 'secondary';
            exclude.textContent = 'Excluir marca';
            exclude.disabled = !demo && Boolean(recordExclusionError);
            exclude.setAttribute('aria-label', `Excluir marca dudosa de ${heading.textContent} ${groupName}, ${entry.date?.slice(0, 10) ?? 'sin fecha'}`);
            exclude.addEventListener('click', () => {
              const startSequence = entry.metrics?.startSequence ?? null, endSequence = entry.metrics?.endSequence ?? null;
              const item = { key: recordEffortKey(category, entry.id, startSequence, endSequence), category,
                date: entry.date?.slice(0, 10) ?? '', value: entry.value, startSequence, endSequence };
              updateRecordExclusions([...exclusions, item]);
            });
            quality.append(exclude);
          }
          row.append(quality);
        }
        const label = `${heading.textContent} ${groupName}`;
        const more = document.createElement('details');
        more.className = 'record-why';
        const summary = document.createElement('summary');
        summary.textContent = 'Ver análisis';
        more.append(summary);
        more.addEventListener('toggle', () => {
          summary.textContent = more.open ? 'Ocultar análisis' : 'Ver análisis';
          if (more.open && more.childElementCount === 1) more.append(recordStory(entry, records[category], label, openWater));
        });
        row.append(more);
        card.append(row);
        if (distance >= 200) {
          const compare = document.createElement('button');
          compare.type = 'button';
          compare.className = 'secondary record-compare-btn';
          compare.textContent = 'Comparar';
          compare.setAttribute('aria-label', `Comparar ${heading.textContent} ${groupName} puesto ${index + 1}`);
          compare.addEventListener('click', () => sendToCompare(category, index));
          row.append(compare);
        }
      });
      if (entries.length) {
        const progression = document.createElement('details');
        progression.className = 'record-why record-progression';
        const summary = document.createElement('summary');
        summary.textContent = 'Cómo ha ido cayendo el récord';
        progression.append(summary);
        progression.addEventListener('toggle', () => {
          if (progression.open && progression.childElementCount === 1) progression.append(recordTimeline(records[category], `${heading.textContent} ${groupName}`, openWater));
        });
        card.append(progression);
      }
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'secondary record-history-toggle';
      toggle.textContent = 'Ver evolución';
      toggle.setAttribute('aria-label', `Ver evolución de ${heading.textContent} ${groupName}`);
      toggle.setAttribute('aria-expanded', 'false');
      const history = document.createElement('div');
      history.id = `record-history-${recordGroup}-${distance}`;
      history.hidden = true;
      toggle.setAttribute('aria-controls', history.id);
      const controls = document.createElement('div');
      controls.className = 'record-history-controls';
      const label = document.createElement('label');
      label.textContent = 'Agrupar por';
      const select = document.createElement('select');
      select.setAttribute('aria-label', `Agrupar evolución de ${heading.textContent} por`);
      for (const [value, name] of [['month', 'Mes'], ['week', 'Semana']]) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = name;
        select.append(option);
      }
      label.append(select);
      controls.append(label);
      const note = document.createElement('p');
      note.className = 'hint';
      note.textContent = 'Verde: mejor tiempo de cada periodo con esfuerzo. Dorado: mejor marca acumulada. Violeta discontinua: media suavizada de hasta tres periodos con esfuerzo (mínimo dos). Se aplican los filtros actuales; los huecos se conectan, no se rellenan con ceros. Las semanas empiezan en lunes.';
      const chart = document.createElement('div');
      chart.className = 'chart record-history-chart';
      const renderHistory = () => recordHistoryChart(chart, personalBestHistory(records[category], select.value), `${heading.textContent} ${groupName}`, select.value);
      select.addEventListener('change', renderHistory);
      toggle.addEventListener('click', () => {
        history.hidden = !history.hidden;
        toggle.setAttribute('aria-expanded', String(!history.hidden));
        toggle.textContent = history.hidden ? 'Ver evolución' : 'Ocultar evolución';
        toggle.setAttribute('aria-label', `${history.hidden ? 'Ver' : 'Ocultar'} evolución de ${heading.textContent} ${groupName}`);
        card.classList.toggle('history-open', !history.hidden);
        if (!history.hidden) renderHistory();
      });
      history.append(controls, note, chart);
      card.append(toggle, history);
      grid.append(card);
    }
    $('record-cards').append(section);
  }
}
const compareOrder = ['freestyle', 'breaststroke', 'backstroke', 'butterfly', 'IM', 'open water'];
const compareStrokeNames = { freestyle: 'Crol', breaststroke: 'Braza', backstroke: 'Espalda', butterfly: 'Mariposa', IM: 'Estilos', 'open water': 'Aguas abiertas' };
const compareState = { a: null, b: null, next: 'a' };
const comparePaceKeys = new Set(['pace', 'activePace', 'fastest', 'slowest', 'firstHalf', 'secondHalf']);
function compareCategories(records) {
  return Object.keys(records).filter(key => key !== 'attempts' && records[key].length).map(key => {
    const match = /^(\d+)m (.+)$/.exec(key);
    return match ? { key, distance: Number(match[1]), stroke: match[2] } : null;
  }).filter(category => category && category.distance >= 200)
    .sort((a, b) => compareOrder.indexOf(a.stroke) - compareOrder.indexOf(b.stroke) || a.distance - b.distance);
}
const compareCategoryLabel = category => `${format(category.distance, 0)} m · ${compareStrokeNames[category.stroke]}`;
const compareEnvironment = (entry, openWater) => openWater ? 'Aguas abiertas'
  : Number.isFinite(entry.metrics?.poolLength) && entry.metrics.poolLength > 0
    ? `Piscina ${format(entry.metrics.poolLength, 1)} m` : 'Piscina de longitud desconocida';
function compareSelection(side) {
  const selection = compareState[side];
  const entry = selection && recordResults?.[selection.category]?.[selection.index];
  if (!entry) return null;
  const match = /^(\d+)m (.+)$/.exec(selection.category);
  const openWater = match[2] === 'open water';
  return { entry, openWater, category: selection.category,
    label: `${side.toUpperCase()} · ${match[1]} m ${compareStrokeNames[match[2]].toLowerCase()} #${selection.index + 1}` };
}
function fillCompareSlot(side, categories) {
  const categorySelect = $(`compare-category-${side}`), entrySelect = $(`compare-entry-${side}`);
  const selection = compareState[side];
  categorySelect.replaceChildren();
  for (const stroke of compareOrder) {
    const group = categories.filter(category => category.stroke === stroke);
    if (!group.length) continue;
    const optgroup = document.createElement('optgroup');
    optgroup.label = compareStrokeNames[stroke];
    for (const category of group) {
      const option = document.createElement('option');
      option.value = category.key;
      option.textContent = compareCategoryLabel(category);
      optgroup.append(option);
    }
    categorySelect.append(optgroup);
  }
  entrySelect.replaceChildren();
  if (!selection) return;
  categorySelect.value = selection.category;
  recordResults[selection.category].slice(0, 15).forEach((entry, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    const openWater = selection.category.endsWith('open water');
    option.textContent = `${['🥇', '🥈', '🥉'][index] ?? `#${index + 1}`} ${entry.date?.slice(0, 10) ?? 'sin fecha'} · ${time(entry.value)} · ${paceLabel(entry.pace)}/100 m${openWater ? ` · ${format(entry.distance, 0)} m` : ''} · ${compareEnvironment(entry, openWater)}`;
    entrySelect.append(option);
  });
  entrySelect.value = String(selection.index);
}
function renderCompareOptions(records) {
  const categories = compareCategories(records);
  const valid = side => compareState[side] && records[compareState[side].category]?.[compareState[side].index];
  if (!categories.length) { compareState.a = compareState.b = null; }
  else if (!valid('a') || !valid('b')) {
    const rich = categories.filter(category => category.stroke === 'freestyle').reverse().concat(categories).find(category => records[category.key].length >= 2);
    if (rich) { compareState.a = { category: rich.key, index: 0 }; compareState.b = { category: rich.key, index: 1 }; }
    else { compareState.a = { category: categories[0].key, index: 0 }; compareState.b = { category: categories.at(-1).key, index: 0 }; }
  }
  fillCompareSlot('a', categories);
  fillCompareSlot('b', categories);
  renderCompare();
}
function compareValue(row, value) {
  if (value == null) return '--';
  if (row.key === 'time' || row.key === 'activeTime') return time(value);
  if (comparePaceKeys.has(row.key)) return `${paceLabel(value)} /100 m`;
  if (row.key === 'fade') return `${value >= 0 ? '+' : '−'}${format(Math.abs(value), 1)} %`;
  return `${format(value, row.digits)}${row.unit ? ` ${row.unit}` : ''}`;
}
function compareHeader(side, selection, result) {
  const card = lagoNode('article', null, `compare-card slot-${side}${result.wins[side] > result.wins[side === 'a' ? 'b' : 'a'] ? ' leader' : ''}`);
  const entry = selection.entry;
  const link = document.createElement('a');
  link.href = `#activity=${encodeURIComponent(entry.id)}`;
  link.className = 'activity-link';
  link.textContent = entry.date?.slice(0, 10) ?? 'Sin fecha';
  card.append(lagoNode('span', selection.label), lagoNode('strong', time(entry.value)), lagoNode('small', `${paceLabel(entry.pace)} /100 m${selection.openWater ? ` · ${format(entry.distance, 0)} m reales` : ''}`),
    lagoNode('small', compareEnvironment(entry, selection.openWater)),
    link, lagoNode('em', `${result.wins[side]} métricas ganadas`));
  return card;
}
function renderCompare() {
  const container = $('compare-result');
  container.replaceChildren();
  const left = compareSelection('a'), right = compareSelection('b');
  if (!left || !right) {
    container.append(lagoNode('p', 'Necesitas al menos un esfuerzo de 200 m o más para comparar.', 'empty'));
    return;
  }
  const result = compareEfforts(left, right, dataset.lengths);
  const header = lagoNode('div', null, 'compare-header');
  header.append(compareHeader('a', left, result), lagoNode('div', 'VS', 'compare-vs'), compareHeader('b', right, result));
  const total = Math.max(1, result.wins.a + result.wins.b + result.wins.tie);
  const score = lagoNode('div', null, 'compare-score');
  const bar = lagoNode('div', null, 'compare-score-bar');
  for (const [side, className] of [['a', 'win-a'], ['tie', 'win-tie'], ['b', 'win-b']]) {
    const part = lagoNode('i', null, className);
    part.style.width = `${result.wins[side] / total * 100}%`;
    bar.append(part);
  }
  score.append(lagoNode('p', result.verdict, 'compare-verdict'), bar,
    lagoNode('small', `A ${result.wins.a} · empates ${result.wins.tie} · B ${result.wins.b}${result.sameDistance ? '' : ' · distancias distintas: solo se puntúan métricas relativas y el esfuerzo más corto parte con ventaja'}`));
  const charts = lagoNode('div', null, 'compare-charts');
  const chartPanel = (title, note, className = '') => {
    const panel = lagoNode('article', null, `panel ${className}`);
    const holder = lagoNode('div', null, 'chart');
    panel.append(lagoNode('h3', title), lagoNode('p', note, 'chart-note'), holder);
    charts.append(panel);
    return holder;
  };
  const availableTimelines = ['a', 'b'].filter(side => result.timelines[side].length);
  if (availableTimelines.length) {
    const overlaps = availableTimelines.some(side => result.timelines[side].some(row => row.gap < 0));
    const missing = [['a', left], ['b', right]].filter(([side]) => !result.timelines[side].length)
      .map(([side, selection]) => `${side.toUpperCase()}: ${selection.openWater ? 'aguas abiertas no tiene largos de piscina' : 'sin largos FIT completos con tiempos válidos'}.`);
    const note = 'Líneas: tiempo acumulado, incluidos descansos y huecos (escala izquierda). Barras: ritmo de cada largo activo (escala derecha).'
      + (availableTimelines.length === 2 ? ' Cada barra representa un largo completo y se desplaza para distinguir ambos esfuerzos.' : '')
      + (availableTimelines.length === 2 && !result.samePool ? ' Los largos de distinta longitud pueden solaparse.' : '')
      + (overlaps ? ' Los pequeños solapes FIT se dibujan sin retroceder; los tiempos al final de cada largo son los registrados.' : '')
      + (missing.length ? ` ${missing.join(' ')}` : '');
    const timeline = chartPanel('Tiempo acumulado y ritmo por largo', note, 'compare-timeline-panel');
    timeline.classList.add('compare-timeline-chart');
    compareTimelineChart(timeline, result.timelines, { a: left.label, b: right.label });
    const timelineLegend = lagoNode('div', null, 'weekly-legend');
    for (const [side, selection] of [['a', left], ['b', right]]) {
      if (availableTimelines.includes(side)) timelineLegend.append(lagoNode('span', selection.label, `compare-key slot-${side}`));
    }
    timeline.parentElement.append(timelineLegend);
  } else {
    charts.append(lagoNode('p', 'Tiempo acumulado por largo no disponible: se necesitan largos FIT completos con tiempos válidos.', 'hint'));
  }
  const radar = chartPanel('Perfil del esfuerzo', '100 es el mejor de los dos en cada eje; más área, mejor perfil.');
  radarChart(radar, result.radar, left.label, right.label);
  const legend = lagoNode('div', null, 'weekly-legend');
  legend.append(lagoNode('span', left.label, 'compare-key slot-a'), lagoNode('span', right.label, 'compare-key slot-b'));
  radar.parentElement.append(legend);
  if (result.series.a.length > 1 && result.series.b.length > 1) {
    compareLineChart(chartPanel('Ritmo largo a largo', 'Segundos por 100 m en cada largo; menor es más rápido.'), result.series,
      { key: 'pace', label: 'Ritmo', yLabel: 'Ritmo /100 m', format: paceLabel, lowerBetter: true });
    compareLineChart(chartPanel('Distancia por brazada', 'Metros por brazada en cada largo; mayor es mejor.'), result.series,
      { key: 'dps', label: 'DPS', yLabel: 'm / brazada', format: value => format(value, 2) });
    compareLineChart(chartPanel('Brazadas por largo', 'Menos brazadas con el mismo ritmo implica más eficiencia.'), result.series,
      { key: 'spl', label: 'Brazadas por largo', yLabel: 'brazadas', format: value => format(value, 0), lowerBetter: true });
  } else {
    charts.append(lagoNode('p', 'No hay datos largo a largo para comparar la evolución del ritmo (aguas abiertas o FIT sin largos).', 'hint'));
  }
  const table = lagoNode('div', null, 'panel compare-table');
  table.append(lagoNode('h3', 'Métrica a métrica'));
  let group = null;
  for (const row of result.rows) {
    if (row.group !== group) { group = row.group; table.append(lagoNode('h4', group)); }
    const line = lagoNode('div', null, `compare-row ${row.winner ?? 'info'}`);
    const cellA = lagoNode('strong', compareValue(row, row.a), `cell a ${row.winner === 'a' ? 'win' : row.winner === 'b' ? 'lose' : 'neutral'}`);
    const cellB = lagoNode('strong', compareValue(row, row.b), `cell b ${row.winner === 'b' ? 'win' : row.winner === 'a' ? 'lose' : 'neutral'}`);
    const middle = lagoNode('div', null, 'compare-middle');
    const bars = lagoNode('div', null, 'compare-bars');
    const barA = lagoNode('i', null, `bar-a ${row.winner === 'a' ? 'win' : row.winner === 'b' ? 'lose' : 'neutral'}`);
    const barB = lagoNode('i', null, `bar-b ${row.winner === 'b' ? 'win' : row.winner === 'a' ? 'lose' : 'neutral'}`);
    barA.style.width = `${row.barA * 100}%`;
    barB.style.width = `${row.barB * 100}%`;
    const left50 = lagoNode('div', null, 'half-a'), right50 = lagoNode('div', null, 'half-b');
    left50.append(barA);
    right50.append(barB);
    bars.append(left50, right50);
    const caption = row.note ?? (row.winner === 'a' || row.winner === 'b' ? `${row.winner.toUpperCase()} mejor ${row.points ? `${format(row.diff, 1)} pp` : `${format(row.share * 100, row.share < 0.1 ? 1 : 0)} %`}`
      : row.winner === 'tie' ? 'Empate' : row.direction === 0 ? 'Informativo' : '');
    middle.append(lagoNode('span', row.label), bars, lagoNode('small', caption));
    line.append(cellA, middle, cellB);
    table.append(line);
  }
  container.append(header, score, charts, table);
}
function setRecordsMode(mode) {
  for (const button of document.querySelectorAll('[data-records-mode]')) button.setAttribute('aria-pressed', String(button.dataset.recordsMode === mode));
  $('records-list').hidden = mode !== 'list';
  $('records-compare').hidden = mode !== 'compare';
}
for (const button of document.querySelectorAll('[data-records-mode]')) button.addEventListener('click', () => setRecordsMode(button.dataset.recordsMode));
for (const side of ['a', 'b']) {
  $(`compare-category-${side}`).addEventListener('change', event => {
    compareState[side] = { category: event.target.value, index: 0 };
    fillCompareSlot(side, compareCategories(recordResults));
    renderCompare();
  });
  $(`compare-entry-${side}`).addEventListener('change', event => {
    compareState[side] = { ...compareState[side], index: Number(event.target.value) };
    renderCompare();
  });
}
function applyCompare(a, b) {
  compareState.a = a;
  compareState.b = b;
  const categories = compareCategories(recordResults);
  fillCompareSlot('a', categories);
  fillCompareSlot('b', categories);
  renderCompare();
}
$('compare-swap').addEventListener('click', () => applyCompare(compareState.b, compareState.a));
$('compare-top2').addEventListener('click', () => {
  const category = compareState.a?.category;
  if (category && recordResults[category].length > 1) applyCompare({ category, index: 0 }, { category, index: 1 });
  else status('Esa distancia solo tiene un esfuerzo válido; elige otra para comparar.', true);
});
$('compare-next').addEventListener('click', () => {
  const current = compareState.a && compareCategories(recordResults).filter(category => category.stroke === compareState.a.category.replace(/^\d+m /, ''));
  const position = current?.findIndex(category => category.key === compareState.a.category) ?? -1;
  const next = current?.[position + 1];
  if (next) applyCompare({ category: compareState.a.category, index: 0 }, { category: next.key, index: 0 });
  else status('No hay una distancia mayor con marca en este estilo.', true);
});
function sendToCompare(category, index) {
  compareState[compareState.next] = { category, index };
  compareState.next = compareState.next === 'a' ? 'b' : 'a';
  const categories = compareCategories(recordResults);
  fillCompareSlot('a', categories);
  fillCompareSlot('b', categories);
  renderCompare();
  setRecordsMode('compare');
  $('records-compare').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function setupLogbookDisplay() {
  const groups = $('logbook-groups');
  for (const group of logbookGroups) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = group.shown;
    input.addEventListener('change', () => {
      group.shown = input.checked;
      if (tableSort && group.titles.includes(columns[tableSort.index][0]) && !group.shown) tableSort = null;
      renderTable();
    });
    label.append(input, document.createTextNode(group.name));
    groups.append(label);
  }
  for (const [title, direction] of metricDirections) {
    const label = document.createElement('label');
    label.textContent = title;
    const select = document.createElement('select');
    select.setAttribute('aria-label', `Color target for ${title}`);
    for (const [value, text] of [['none', 'No target'], ['higher', 'Higher is better'], ['lower', 'Lower is better']]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = text;
      select.append(option);
    }
    select.value = direction;
    select.addEventListener('change', () => {
      metricDirections.set(title, select.value);
      renderTable();
    });
    label.append(select);
    $('logbook-color-targets').append(label);
  }
  $('logbook-colors').addEventListener('change', renderTable);
}
setupLogbookDisplay();
const activityCalendar = createActivityCalendar($('activity-calendar'));

function renderTable() {
  const rows = sortedVisible();
  const pageSize = $('logbook-page-size').value === 'all' ? Math.max(1, rows.length)
    : Number($('logbook-page-size').value);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  logbookPage = Math.min(logbookPage, pages);
  const pageRows = rows.slice((logbookPage - 1) * pageSize, logbookPage * pageSize);
  $('table-count').textContent = `${logbookRows.length} sesiones`;
  const shown = columns.map(([title, get], index) => ({ title, get, index }))
    .filter(({ title }) => title === 'Local date' || logbookGroups.some(group => group.shown && group.titles.includes(title)));
  const ranges = new Map();
  if ($('logbook-colors').checked) {
    for (const { title, index } of shown) {
      if (!metricDirections.has(title) || metricDirections.get(title) === 'none') continue;
      const values = logbookRows.map(sortFields[index]).filter(Number.isFinite);
      if (values.length) ranges.set(title, { min: Math.min(...values), max: Math.max(...values) });
    }
  }
  const header = document.createElement('tr');
  for (const { title, index } of shown) {
    const th = document.createElement('th');
    th.scope = 'col';
    if (tableSort?.index === index) th.setAttribute('aria-sort', tableSort.direction);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'sort-button';
    button.dataset.column = String(index);
    button.textContent = `${title}${tableSort?.index === index ? tableSort.direction === 'ascending' ? ' ↑' : ' ↓' : ' ↕'}`;
    button.setAttribute('aria-label', `Sort by ${title}`);
    button.addEventListener('click', () => {
      tableSort = { index, direction: tableSort?.index === index && tableSort.direction === 'ascending' ? 'descending' : 'ascending' };
      logbookPage = 1;
      renderTable();
      $('table-head').querySelector(`[data-column="${index}"]`).focus();
    });
    th.append(button);
    header.append(th);
  }
  $('table-head').replaceChildren(header);
  const fragment = document.createDocumentFragment();
  for (const a of pageRows) {
    const row = document.createElement('tr');
    if (a.excluded) row.className = 'excluded';
    for (const { title, get, index } of shown) {
      const cell = document.createElement('td');
      if (title === 'Local date') {
        const link = document.createElement('a');
        link.href = `#activity=${encodeURIComponent(a.id)}`;
        link.className = 'activity-link';
        link.textContent = get(a);
        link.title = a.name;
        cell.append(link);
      } else cell.textContent = get(a);
      const range = ranges.get(title);
      const direction = metricDirections.get(title);
      const rating = range ? metricRating(sortFields[index](a), range.min, range.max, direction) : null;
      if (rating) {
        cell.className = `metric-${rating}`;
        const explanation = `${rating === 'good' ? 'Green: favorable' : rating === 'poor' ? 'Red: unfavorable' : 'Yellow: middle'} relative value; ${direction === 'higher' ? 'higher' : 'lower'} is the selected target for ${title}.`;
        cell.title = explanation;
        cell.setAttribute('aria-label', `${get(a)}. ${explanation}`);
      }
      row.append(cell);
    }
    fragment.append(row);
  }
  if (!logbookRows.length) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = shown.length;
    cell.textContent = 'Ninguna sesión coincide con estos filtros.';
    row.append(cell);
    fragment.append(row);
  }
  $('sessions').replaceChildren(fragment);
  renderLogbookMobile(pageRows);
  renderLogbookSummary();
  $('logbook-prev').disabled = logbookPage <= 1;
  $('logbook-next').disabled = logbookPage >= pages;
  $('logbook-page-info').textContent = rows.length
    ? `Página ${logbookPage} de ${pages} · ${(logbookPage - 1) * pageSize + 1}–${Math.min(logbookPage * pageSize, rows.length)} de ${rows.length}`
    : 'Sin resultados';
}
function sortedVisible() {
  return tableSort ? sortSessions(logbookRows, sortFields[tableSort.index], tableSort.direction)
    : sortSessions(logbookRows, a => localDate(a.date).getTime(), 'descending');
}
function renderLogbookSummary() {
  const container = $('logbook-summary');
  const distance = logbookRows.reduce((sum, a) => sum + (a.distance ?? 0), 0);
  const paced = logbookRows.filter(a => positiveForUi(a.distance) && positiveForUi(a.movingTime));
  const pace = divide(paced.reduce((sum, a) => sum + a.movingTime * 100, 0),
    paced.reduce((sum, a) => sum + a.distance, 0));
  const complete = logbookRows.filter(a => a.fitStatus === 'complete').length;
  const openWater = logbookRows.filter(a => a.type === 'open_water')
    .reduce((sum, a) => sum + (a.distance ?? 0), 0);
  const definitions = [
    ['Sesiones', format(logbookRows.length, 0), `${format(divide(complete * 100, logbookRows.length), 0)}% con FIT completo`],
    ['Distancia', `${format(distance / 1000, 1)} km`, 'Total del resultado filtrado'],
    ['Ritmo medio', paceLabel(pace), 'Ponderado por distancia'],
    ['Aguas abiertas', `${format(openWater / 1000, 1)} km`, `${format(divide(openWater * 100, distance), 0)}% del volumen`],
    ['Última sesión', logbookRows.length ? [...logbookRows].sort((a, b) => localDate(b.date) - localDate(a.date))[0].date?.slice(0, 10) : '--',
      'Fecha local más reciente'],
  ];
  container.replaceChildren(...definitions.map(([label, value, note]) => {
    const card = document.createElement('article');
    const caption = document.createElement('span'), strong = document.createElement('strong'), small = document.createElement('small');
    caption.textContent = label; strong.textContent = value; small.textContent = note;
    card.append(caption, strong, small);
    return card;
  }));
}
function positiveForUi(value) {
  return Number.isFinite(value) && value > 0;
}
function renderLogbookMobile(rows) {
  const container = $('logbook-mobile');
  container.replaceChildren();
  for (const a of rows) {
    const card = document.createElement('article');
    card.className = `logbook-session-card${a.excluded ? ' excluded' : ''}`;
    const header = document.createElement('div');
    header.className = 'logbook-session-header';
    const heading = document.createElement('div');
    const date = document.createElement('a');
    date.className = 'activity-link';
    date.href = `#activity=${encodeURIComponent(a.id)}`;
    date.textContent = a.date?.replace('T', ' ').slice(0, 16) ?? '--';
    const name = document.createElement('strong');
    name.textContent = a.name ?? 'Sesión';
    heading.append(name, date);
    const tags = document.createElement('div');
    tags.className = 'session-tags';
    const environment = document.createElement('span');
    environment.textContent = a.type === 'open_water' ? 'OW' : `Piscina ${format(a.poolLength, 0)} m`;
    const fit = document.createElement('span');
    fit.textContent = a.fitStatus === 'complete' ? 'FIT completo' : 'FIT incompleto';
    fit.dataset.status = a.fitStatus === 'complete' ? 'complete' : 'warning';
    tags.append(environment, fit);
    header.append(heading, tags);
    const metrics = document.createElement('dl');
    for (const [label, value] of [
      ['Distancia', `${format(a.distance / 1000, 2)} km`],
      ['Ritmo', `${paceLabel(a.pace)} /100 m`],
      ['En movimiento', time(a.movingTime)],
      ['Continuidad', percent(a.movingRatio == null ? null : a.movingRatio * 100)],
      ['DPS', format(a.dps, 2)],
      ['SWOLF', format(a.swolf, 1)],
    ]) {
      const wrap = document.createElement('div'), term = document.createElement('dt'), definition = document.createElement('dd');
      term.textContent = label; definition.textContent = value;
      wrap.append(term, definition); metrics.append(wrap);
    }
    card.append(header, metrics);
    container.append(card);
  }
  if (!rows.length) {
    const empty = document.createElement('p');
    empty.className = 'record-empty';
    empty.textContent = 'No hay sesiones que coincidan con estos filtros.';
    container.append(empty);
  }
}
function renderPoolOptions() {
  const select = $('pool-filter');
  const selected = select.value;
  const lengths = [...new Set(dataset.activities.filter(a => a.type === 'pool' && a.poolLength > 0).map(a => a.poolLength))].sort((a, b) => a - b);
  select.replaceChildren();
  for (const [value, label] of [['all', 'All environments'], ['open_water', 'Open water'], ['unknown', 'Pool length unknown'],
    ...lengths.map(length => [String(length), `${format(length, 2)} m pool`])]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.append(option);
  }
  select.value = [...select.options].some(option => option.value === selected) ? selected : 'all';
}
function applyLogbookFilters() {
  const minInput = $('distance-min'), maxInput = $('distance-max');
  const minDistance = minInput.value === '' ? null : minInput.valueAsNumber;
  const maxDistance = maxInput.value === '' ? null : maxInput.valueAsNumber;
  const invalid = minInput.validity.badInput || maxInput.validity.badInput
    || minDistance != null && (!Number.isFinite(minDistance) || minDistance < 0)
    || maxDistance != null && (!Number.isFinite(maxDistance) || maxDistance < 0)
    || minDistance != null && maxDistance != null && minDistance > maxDistance;
  $('logbook-filter-error').textContent = invalid ? 'Enter valid non-negative distances; the minimum cannot exceed the maximum.' : '';
  const query = $('logbook-search').value.trim().toLocaleLowerCase();
  const fit = $('fit-filter').value;
  let filtered = invalid ? [] : filterLogbook(visible, { minDistance, maxDistance, pool: $('pool-filter').value });
  filtered = filtered.filter(a => (!query || `${a.id} ${a.name} ${a.date}`.toLocaleLowerCase().includes(query))
    && (fit === 'all' || fit === 'complete' && a.fitStatus === 'complete'
      || fit === 'incomplete' && a.fitStatus !== 'complete'));
  const recent = $('recent-filter').value;
  if (recent !== 'all') filtered = [...filtered].sort((a, b) => localDate(b.date) - localDate(a.date)).slice(0, Number(recent));
  logbookRows = filtered;
  logbookPage = 1;
  $('export').disabled = invalid || logbookRows.length === 0;
  activityCalendar.setActivities(logbookRows);
  renderTable();
}
function renderQuality(activities) {
  $('quality').replaceChildren();
  const flagged = activities.filter(a => a.reasons.length || a.review);
  $('quality-count').textContent = `${flagged.length} to review`;
  for (const a of flagged) appendReview(a, $('quality'));
  if (!flagged.length) $('quality').textContent = 'Sin sesiones sospechosas ni exclusiones manuales en esta vista.';
  const label = document.createElement('p');
  label.className = 'hint';
  label.textContent = 'Revisar otra sesión:';
  const picker = document.createElement('select');
  picker.setAttribute('aria-label', 'Choose a session to review');
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Elige una sesión…';
  picker.append(placeholder);
  for (const a of activities.filter(a => !a.reasons.length && !a.review)) {
    const option = document.createElement('option');
    option.value = a.id;
    option.textContent = `${a.date?.slice(0, 10)} / ${a.name} / ${format(a.distance, 0)} m`;
    picker.append(option);
  }
  picker.addEventListener('change', () => {
    const a = activities.find(a => a.id === picker.value);
    if (a) { appendReview(a, $('quality')); picker.value = ''; }
  });
  $('quality').append(label, picker);
}
function appendReview(a, parent) {
  const row = document.createElement('div');
  row.className = 'quality-row';
  const description = document.createElement('div');
  description.textContent = `${a.date?.slice(0, 10)} / ${a.name} / ${format(a.distance, 0)} m / ${paceLabel(a.pace)}/100 m`;
  const reason = document.createElement('small');
  reason.textContent = `${a.excluded ? 'EXCLUDED' : 'INCLUDED'}: ${a.reasons.join('; ') || 'Manual review'}`;
  description.append(reason);
  const select = document.createElement('select');
  select.setAttribute('aria-label', `Review activity ${a.id}`);
  for (const [value, text] of [['', 'Automatic'], ['include', 'Always include'], ['exclude', 'Always exclude']]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    select.append(option);
  }
  select.value = a.review ?? '';
  select.addEventListener('change', async () => {
    select.disabled = true;
    try {
      if (demo) {
        dataset.activities.find(activity => activity.id === a.id).review = select.value || null;
      } else {
        await api('/api/review', { id: a.id, decision: select.value || null });
        dataset = await fetchDataset();
      }
      render();
      status(demo ? 'Demo review updated in memory only.' : `Review saved to ${cloud ? 'PostgreSQL' : 'SQLite'}.`);
    } catch (error) {
      select.value = a.review ?? '';
      select.disabled = false;
      status(error.message, true);
    }
  });
  row.append(description, select);
  parent.append(row);
}
function renderWarnings() {
  const incomplete = dataset.activities.filter(a => a.fitStatus !== 'complete');
  const missingRoutes = dataset.activities.filter(a => a.type === 'open_water' && a.routeStatus === 'unavailable');
  $('import-count').textContent = `${incomplete.length} without complete FIT / ${missingRoutes.length} without GPS route`;
  $('import-warnings').replaceChildren();
  const explanation = document.createElement('p');
  explanation.textContent = 'Open-water sessions generally have no pool lengths: stroke percentages and pool efforts stay unavailable. Complete FIT import does not guarantee every optional field exists.';
  $('import-warnings').append(explanation);
  for (const a of incomplete) {
    const row = document.createElement('p');
    row.className = 'warning';
    row.textContent = `${a.date?.slice(0, 10)} / ${a.name}: ${a.fitStatus ?? 'pending'}. ${a.fitError ?? 'Sync to import lengths.'}`;
    $('import-warnings').append(row);
  }
  for (const a of missingRoutes) {
    const row = document.createElement('p');
    row.className = 'warning';
    row.textContent = `${a.date?.slice(0, 10)} / ${a.name}: the FIT export has no usable GPS route points.`;
    $('import-warnings').append(row);
  }
}
function safeRender() {
  try { render(); } catch (error) { $('export').disabled = true; $('export-ai').disabled = true; status(error.message, true); }
}
const tabs = [...document.querySelectorAll('[role="tab"]')];
const primaryTabs = tabs.filter(tab => !tab.hidden);
const tabPanels = new Map(tabs.map(tab => [tab.id, tab.getAttribute('aria-controls')]));
let currentTab = tabs[0];
function activateTab(tab, moveFocus = false) {
  currentTab = tab;
  for (const candidate of tabs) {
    const active = !candidate.hidden && (candidate === tab
      || (tab.id === 'training-tab' && candidate.id === 'performance-tab')
      || (tab.id === 'routes-tab' && candidate.id === 'logbook-tab'));
    candidate.setAttribute('aria-selected', String(active));
    candidate.tabIndex = active ? 0 : -1;
    candidate.setAttribute('aria-controls', active ? tabPanels.get(tab.id) : tabPanels.get(candidate.id));
    $(tabPanels.get(candidate.id)).hidden = candidate !== tab;
  }
  if (tab.id === 'routes-tab') renderRoutes();
  if (moveFocus) tab.focus();
}
function closeActivity() {
  if (activityOpenedFromDashboard) history.back();
  else location.hash = '';
}
async function showActivity() {
  const request = ++activityRequest;
  const match = /^#activity=(\d+)$/.exec(location.hash);
  const isActivity = location.hash.startsWith('#activity=');
  document.body.classList.toggle('activity-mode', isActivity);
  $('activity-detail').hidden = !isActivity;
  if (!isActivity) {
    activateTab(currentTab);
    document.title = 'GARMIN LAB / Swim';
    if (activityReturnFocus?.isConnected) activityReturnFocus.focus({ preventScroll: true });
    return;
  }
  for (const tab of tabs) $(tabPanels.get(tab.id)).hidden = true;
  const container = $('activity-detail');
  container.replaceChildren();
  const back = document.createElement('button');
  back.className = 'secondary';
  back.textContent = '← Back to dashboard';
  back.addEventListener('click', closeActivity);
  const message = document.createElement('p');
  message.className = 'hint';
  container.append(back, message);
  const activity = match ? annotateOutliers(dataset.activities).find(a => a.id === match[1]) : null;
  if (!activity) {
    message.textContent = match ? 'Activity not found in the loaded history. Return to the dashboard and load saved data or sync Garmin.' : 'Invalid activity link.';
    message.setAttribute('role', 'alert');
    document.title = 'GARMIN LAB / Swim · Activity not found';
    return;
  }
  document.title = `GARMIN LAB / Swim · ${activity.name}`;
  message.textContent = 'Cargando datos de sensores…';
  let records;
  try {
    records = demo ? { records: (dataset.records ?? []).filter(r => r.activityId === activity.id), recordsStatus: 'complete' }
      : await api(`/api/data?id=${encodeURIComponent(activity.id)}`);
  } catch (error) {
    records = { records: [], recordsStatus: activity.recordsStatus, error: error.message };
  }
  if (request !== activityRequest) return;
  try {
    renderActivity(container, activity, dataset, records, { demo, onBack: closeActivity,
      personalBestResults: recordResults, inRecordScope: visible.some(row => row.id === activity.id) });
  } catch (error) {
    message.textContent = `No se pudo analizar la actividad: ${error.message}`;
    message.setAttribute('role', 'alert');
    container.replaceChildren(back, message);
  }
}
addEventListener('hashchange', event => {
  if (!new URL(event.oldURL).hash.startsWith('#activity=') && location.hash.startsWith('#activity=')) {
    activityOpenedFromDashboard = true;
    activityReturnFocus = document.activeElement;
  }
  void showActivity();
});
for (const tab of tabs) {
  tab.addEventListener('click', () => activateTab(tab));
  tab.addEventListener('keydown', event => {
    const index = primaryTabs.indexOf(tab);
    const next = event.key === 'ArrowRight' ? (index + 1) % primaryTabs.length
      : event.key === 'ArrowLeft' ? (index + primaryTabs.length - 1) % primaryTabs.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? primaryTabs.length - 1 : -1;
    if (next >= 0) {
      event.preventDefault();
      activateTab(primaryTabs[next], true);
    }
  });
}
for (const button of document.querySelectorAll('[data-go-tab]')) {
  button.addEventListener('click', () => {
    const target = $(button.dataset.goTab);
    if (target) {
      activateTab(target);
      $(tabPanels.get(target.id)).scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
}
for (const id of ['period', 'environment', 'outliers', 'from', 'to', 'record-limit']) {
  $(id).addEventListener('change', () => {
    const custom = $('period').value === 'custom';
    $('from-label').hidden = !custom;
    $('to-label').hidden = !custom;
    safeRender();
  });
}
for (const id of ['distance-min', 'distance-max', 'logbook-search']) $(id).addEventListener('input', applyLogbookFilters);
for (const id of ['pool-filter', 'fit-filter', 'recent-filter']) $(id).addEventListener('change', applyLogbookFilters);
$('logbook-page-size').addEventListener('change', () => { logbookPage = 1; renderTable(); });
$('logbook-prev').addEventListener('click', () => { logbookPage--; renderTable(); });
$('logbook-next').addEventListener('click', () => { logbookPage++; renderTable(); });
$('clear-logbook').addEventListener('click', () => {
  $('logbook-search').value = '';
  $('distance-min').value = '';
  $('distance-max').value = '';
  $('pool-filter').value = 'all';
  $('fit-filter').value = 'all';
  $('recent-filter').value = 'all';
  logbookPage = 1;
  applyLogbookFilters();
});
for (const button of document.querySelectorAll('[data-check-filter]')) {
  button.addEventListener('click', () => {
    checkFilter = button.dataset.checkFilter;
    for (const option of document.querySelectorAll('[data-check-filter]')) {
      option.setAttribute('aria-pressed', String(option === button));
    }
    renderReadinessChecks(readinessChecks);
  });
}
for (const button of document.querySelectorAll('[data-trend-period]')) {
  button.addEventListener('click', () => {
    trendPeriod = button.dataset.trendPeriod;
    for (const option of document.querySelectorAll('[data-trend-period]')) {
      option.setAttribute('aria-pressed', String(option === button));
    }
    renderReadinessTrend(readinessHistory);
  });
}
$('readiness-trend-check').addEventListener('change', () => renderReadinessTrend(readinessHistory));
$('readiness-window').addEventListener('change', safeRender);
$('record-show-empty').addEventListener('change', () => { if (recordResults) renderRecords(recordResults); });
for (const button of $('record-groups').querySelectorAll('button')) {
  button.addEventListener('click', () => {
    recordGroup = button.dataset.recordGroup;
    $('record-pace-group').value = recordGroup;
    for (const option of $('record-groups').querySelectorAll('button')) {
      option.setAttribute('aria-pressed', String(option === button));
    }
    if (recordResults) renderRecords(recordResults);
  });
}
$('record-pace-group').addEventListener('change', () => {
  recordGroup = $('record-pace-group').value;
  for (const option of $('record-groups').querySelectorAll('button')) {
    option.setAttribute('aria-pressed', String(option.dataset.recordGroup === recordGroup));
  }
  if (recordResults) renderRecords(recordResults);
});
async function loadSaved() {
  dataset = await fetchDataset();
  demo = false;
  render();
  await showActivity();
}
async function fetchDataset() {
  const data = await api('/api/data');
  while (cloud && data.nextOffset != null) {
    const page = await api(`/api/data?offset=${data.nextOffset}`);
    data.activities.push(...page.activities);
    data.lengths.push(...page.lengths);
    data.routePoints.push(...page.routePoints);
    data.nextOffset = page.nextOffset;
  }
  return dashboardDataset(data);
}
function dashboardDataset(data) {
  data.activities = hideShortSessions(data.activities);
  const ids = new Set(data.activities.map(a => a.id));
  for (const field of ['lengths', 'routePoints', 'records']) {
    if (data[field]) data[field] = data[field].filter(row => ids.has(row.activityId));
  }
  return data;
}
async function pollSync() {
  let swimIssue = null;
  try {
    const job = cloud ? await api('/api/sync', { action: 'step' }) : await api('/api/sync');
    $('progress').max = Math.max(1, job.total);
    $('progress').value = job.done;
    status(job.message, ['error', 'partial'].includes(job.state));
    if (job.state === 'running') {
      setRunning(true);
      currentPoll = setTimeout(pollSync, 1500);
    } else {
      currentPoll = null;
      await loadSaved();
      const swimError = ['error', 'partial'].includes(job.state);
      if (swimError) swimIssue = `Natación: ${job.message}`;
      if (syncHealthAfterSwim) {
        syncHealthAfterSwim = false;
        $('progress').removeAttribute('value');
        const key = cloud ? null : sharedGarminKey();
        const errors = await syncHealth({
          today: dateKey(new Date()),
          request: body => api('/api/health', body ? { ...body, ...(cloud ? {} : { apiKey: key }) } : undefined),
          onStatus: message => status(`${message} Mantén esta página abierta hasta terminar.`),
        });
        const messages = [...(swimIssue ? [swimIssue] : []), ...errors];
        status(messages.length ? `Actualización incompleta: ${messages.join('; ')}. Se conservan los datos guardados.`
          : 'Natación, salud y peso actualizados. Datos guardados.', messages.length > 0);
      } else status(job.message, swimError);
      setRunning(false);
    }
  } catch (error) {
    syncHealthAfterSwim = false;
    setRunning(false);
    status(`Actualización interrumpida: ${[swimIssue, error.message].filter(Boolean).join('; ')}. Se conservan los datos guardados; vuelve a sincronizar para reintentar.`, true);
  }
}
$('submit').addEventListener('click', async () => {
  if (running) return;
  const apiKey = cloud ? null : sharedGarminKey();
  setRunning(true);
  status('Conectando con Garmin… Mantén esta página abierta hasta terminar.');
  try {
    await api('/api/sync', cloud ? { action: 'start' } : { apiKey });
    syncHealthAfterSwim = true;
    if (currentPoll) clearTimeout(currentPoll);
    await pollSync();
  } catch (error) { setRunning(false); status(error.message, true); }
});
$('cached').addEventListener('click', async () => {
  try { await loadSaved(); status(`Datos guardados cargados ${cloud ? 'desde la nube' : 'en local'}. No se ha consultado Garmin.`); }
  catch (error) { status(error.message, true); }
});
$('export').addEventListener('click', () => {
  const escape = value => {
    let text = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const csv = [columns.map(([title]) => title), ...sortedVisible().map(a => columns.map(([, get]) => get(a)))].map(row => row.map(escape).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `swimlab-${demo ? 'DEMO-' : ''}${dateKey(new Date())}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
$('export-ai').addEventListener('click', () => {
  try {
    const now = new Date();
    const { from, to } = range();
    const oceanmanActivities = annotateOutliers(dataset.activities).filter(a => $('outliers').checked || !a.excluded);
    const content = swimmerContext({
      activities: visible, lengths: dataset.lengths, records: recordResults,
      columns: [...columns, ['FIT status', a => a.fitStatus ?? '--'],
        ['Excluded', a => a.excluded ? 'yes' : 'no'], ['Review flags', a => a.reasons.join('; ') || '--']],
      filters: { period: $('period').selectedOptions[0].textContent, from: from ? dateKey(from) : 'sin límite',
        to: dateKey(to), environment: $('environment').selectedOptions[0].textContent, includeExcluded: $('outliers').checked },
      coverage: $('coverage').textContent, demo, asOf: now,
      readiness: oceanmanReadiness(oceanmanActivities, now, dataset.lengths, Number($('readiness-window').value)),
      rolling: oceanmanRollingVolumes(oceanmanActivities, now),
    });
    const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `swimlab-context-${demo ? 'DEMO-' : ''}${dateKey(now)}.md`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status('Markdown descargado. Revisa los datos personales y de salud antes de compartirlo con una IA.');
  } catch (error) { status(`No se pudo exportar el contexto de IA: ${error.message}`, true); }
});
$('demo').addEventListener('click', () => {
  demo = true;
  dataset = { activities: [], lengths: [], routePoints: [], records: [], history: null };
  for (let i = 0; i < 72; i++) {
    const date = new Date();
    date.setDate(date.getDate() - i * 3);
    date.setHours([7, 12, 17, 18, 19, 8][i % 6], 15, 0, 0);
    const open = i % 5 === 0;
    const count = 40 + i % 5 * 8;
    const distance = open ? 1800 + i % 4 * 400 : count * 25;
    const movingTime = distance * (1.05 + i % 7 * 0.07);
    const id = String(900000 + i);
    const activity = deriveMetrics({
      id, name: open ? 'Open-water endurance' : i % 2 ? 'Pool / technique & IM' : 'Pool / aerobic endurance',
      date: `${dateKey(date)}T${String(date.getHours()).padStart(2, '0')}:15:00`,
      type: open ? 'open_water' : 'pool', distance, movingTime, elapsedTime: movingTime / 0.82,
      timerTime: movingTime / 0.9, poolLength: open ? null : 25, lengths: open ? null : count,
      strokes: Math.round(distance / 2.1), heartRate: 120 + i % 20, swolf: 34 + i % 10,
      temperature: open ? 21 : null, minTemperature: null, maxTemperature: null,
      fitStatus: 'complete', fitError: null, review: null,
      freestylePct: open ? null : 25, breaststrokePct: open ? null : 25, backstrokePct: open ? null : 25,
      butterflyPct: open ? null : 25, otherPct: open ? null : 0,
    });
    dataset.activities.push(activity);
    for (let seconds = 0, sequence = 0; seconds <= activity.elapsedTime; seconds += 5, sequence++) {
      dataset.records.push({ activityId: id, sequence, timestamp: date.getTime() / 1000 + seconds,
        heartRate: Math.round(activity.heartRate + Math.sin(seconds / 70) * 8 + seconds / activity.elapsedTime * 5),
        distance: open ? distance * seconds / activity.elapsedTime : null,
        speed: open ? distance / activity.elapsedTime * (1 + Math.sin(seconds / 90) * 0.1) : null,
        cadence: null, temperature: open ? 21 + Math.sin(seconds / 600) : null });
    }
    if (open) {
      for (let point = 0; point < 18; point++) dataset.routePoints.push({
        activityId: id, sequence: point, lat: 0.02 + point * 0.0004,
        lon: 0.01 + Math.sin(point / 3) * 0.002,
      });
    }
    if (!open) {
      const perLength = movingTime / count;
      let start = date.getTime() / 1000, sequence = 0;
      for (let j = 0; j < count; j++) {
        const duration = perLength * (1 + (j / (count - 1) - 0.5) * 0.14 + Math.sin(j * 0.8) * 0.025);
        dataset.lengths.push({
          activityId: id, sequence: sequence++, active: true, start, duration, timerTime: duration,
          distance: 25, strokes: Math.round(12 + Math.sin(j * 0.6) * 2 + j / (count - 1) * 2),
          stroke: ['butterfly', 'backstroke', 'breaststroke', 'freestyle'][Math.floor(j / 2) % 4],
        });
        start += duration;
        if ((j + 1) % 8 === 0) {
          dataset.lengths.push({ activityId: id, sequence: sequence++, active: false, start, duration: 30,
            timerTime: 30, distance: 0, strokes: 0, stroke: 'unknown' });
          start += 30;
        } else start += 1;
      }
    }
  }
  const bad = { ...dataset.activities[1], id: '999999', name: 'Suspect sensor reading / review me', movingTime: 50, review: null };
  dataset.activities.push(deriveMetrics(bad));
  dataset = dashboardDataset(dataset);
  $('period').value = 'all';
  $('environment').value = 'all';
  $('outliers').checked = false;
  $('from-label').hidden = true;
  $('to-label').hidden = true;
  render();
  void showActivity();
  status('Demo cargada: solo datos sintéticos. El almacenamiento no ha cambiado.');
});

if (cloud) {
  $('privacy-note').textContent = 'SwimLab · panel personal independiente, sin relación con Garmin. El almacenamiento en la nube contiene datos sensibles de salud y GPS: protege los despliegues y el acceso a la base de datos.';
}
try {
  await loadSaved();
  const job = await api('/api/sync');
  if (job.state === 'running') await pollSync();
  else status(dataset.activities.length ? 'Datos guardados cargados. Sincroniza para buscar novedades.' : 'Sin datos guardados. Sincroniza o explora el demo.');
} catch (error) {
  status(`No se pudo cargar el historial local: ${error.message}`, true);
}
