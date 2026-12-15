import { metrics, dayOffset, normalizeHealth, compare, formScore, aggregate, trend } from './health-analytics.mjs';

const $ = id => document.getElementById(id);
const cloud = document.documentElement.dataset.storage === 'cloud';
const today = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();
const fmt = value => value == null || !Number.isFinite(value) ? '—' : new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(value);
let blocks = [], model = null, loading = false;
let secret = '';

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
}
function status(message, error = false) {
  $('health-status').textContent = message;
  $('health-status').className = error ? 'error' : '';
}
async function request(body) {
  const response = await fetch('/api/health', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, ...(cloud ? {} : { apiKey: secret }) }),
    signal: AbortSignal.timeout(115000),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
  return data;
}
function saveKey() {
  if (cloud) return;
  secret = $('health-key').value.trim();
  if ($('health-remember').checked && secret) localStorage.setItem('health-api-key', secret);
  else localStorage.removeItem('health-api-key');
}
if (cloud) {
  $('health-key-label').hidden = true;
  $('health-remember-label').hidden = true;
  $('health-privacy').textContent = 'Se usa GARMIN_API_KEY del servidor. Los datos no se guardan en la base de datos. El acceso es igual que Swim: protege el despliegue externamente.';
} else {
  try {
    secret = localStorage.getItem('health-api-key') ?? '';
    $('health-key').value = secret;
    $('health-remember').checked = Boolean(secret);
  } catch {
    status('El navegador no permite leer la clave recordada; puedes introducirla manualmente.', true);
  }
}
$('night-date').value = today;
$('night-date').max = today;

async function load() {
  if (loading) return;
  try { saveKey(); } catch { status('No se pudo guardar o borrar la clave en el navegador.', true); return; }
  loading = true;
  $('health-load').disabled = true;
  $('health-period').disabled = true;
  blocks = [];
  model = null;
  $('health-summary').replaceChildren();
  $('health-charts').replaceChildren();
  $('health-diagnostics').replaceChildren();
  $('health-content').hidden = false;
  const days = Math.max(35, Number($('health-period').value));
  let end = today;
  const first = dayOffset(today, 1 - days);
  try {
    while (end >= first) {
      const start = [first, dayOffset(end, -27)].sort().at(-1);
      status(`Consultando Garmin: ${start} – ${end}…`);
      blocks.push(await request({ action: 'block', from: start, to: end }));
      render();
      end = dayOffset(start, -1);
    }
    status('Consulta terminada. Revisa Diagnóstico para posibles datos ausentes.');
  } catch (error) {
    status(`Consulta interrumpida: ${error.message}. Se conservan los bloques ya recibidos en esta página.`, true);
  } finally {
    loading = false;
    $('health-load').disabled = false;
    $('health-period').disabled = false;
  }
}
$('health-connect').addEventListener('submit', event => { event.preventDefault(); void load(); });
$('health-period').addEventListener('change', () => { if (model) void load(); });
$('health-group').addEventListener('change', () => { if (model) render(); });

function card(title, value, note, className) {
  const el = node('article');
  el.append(node('span', title), node('strong', value), node('small', note, className));
  return el;
}
function render() {
  model = normalizeHealth(blocks);
  const summary = $('health-summary');
  summary.replaceChildren();
  const score = formScore(model.series, today);
  summary.append(card('Forma orientativa', score.score === null ? '—' : `${fmt(score.score)} / 100`,
    `${score.coverage}/4 métricas con datos suficientes. No es diagnóstico.`));
  for (const [key, config] of Object.entries(metrics)) {
    const rows = model.series[key], last = rows.at(-1), c = compare(rows, today);
    const sign = c.change > 0 ? '+' : '';
    const change = c.change === null ? 'Comparación insuficiente' : `${sign}${fmt(c.change)} % · 7 vs 28 días`;
    const direction = c.change === null || c.change === 0 || !config.direction ? '' : c.change * config.direction > 0 ? 'health-good' : 'health-bad';
    summary.append(card(config.label, last ? `${fmt(last.value)} ${config.unit}` : '—',
      `${last?.date ?? 'Sin datos'} · ${change} (${c.recentCount}/7, ${c.baseCount}/28)`, direction));
  }
  const h = model.hrvStatus, age = model.fitnessAge;
  const hrvLabels = { BALANCED: 'Equilibrada', UNBALANCED: 'Desequilibrada', LOW: 'Baja', POOR: 'Baja', NONE: 'Sin estado' };
  summary.append(card('Estado HRV', hrvLabels[h?.status] ?? h?.status ?? '—', h ? `${h.date} · media 7 días: ${fmt(h.weeklyAvg)} ms` : 'Sin datos'));
  summary.append(card('Edad de forma', age ? `${fmt(age.value)} años` : '—', age?.date ?? 'Sin datos'));
  const graphs = $('health-charts');
  graphs.replaceChildren();
  const first = dayOffset(today, 1 - Number($('health-period').value));
  for (const [key, config] of Object.entries(metrics)) {
    const rows = model.series[key].filter(row => row.date >= first && row.date <= today);
    const grouped = aggregate(rows, $('health-group').value);
    const chart = node('article', null, 'panel');
    chart.append(node('h3', `${config.label} ${config.unit ? `(${config.unit})` : ''}`));
    const t = trend(grouped);
    chart.append(node('p', t ? `Tendencia lineal: ${t.weekly >= 0 ? '▲' : '▼'} ${fmt(Math.abs(t.weekly))} ${config.unit}/semana` : 'Sin datos suficientes para tendencia.', 'hint'));
    if (grouped.length) drawChart(chart, grouped, compare(model.series[key], today).band, t, $('health-group').value);
    else chart.append(node('p', 'Sin datos para este periodo.', 'hint'));
    graphs.append(chart);
  }
  const diagnostics = $('health-diagnostics');
  diagnostics.replaceChildren();
  for (const block of blocks) {
    const container = node('details');
    container.append(node('summary', `${block.from} – ${block.to}`));
    for (const [name, result] of Object.entries(block.results)) {
      const detail = node('details');
      detail.append(node('summary', `${name}: ${result.error ?? 'respondió'}`), node('pre', JSON.stringify(result.data, null, 2)));
      container.append(detail);
    }
    diagnostics.append(container);
  }
}

function drawChart(container, rows, band, t, grouping) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 640 220');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Gráfica temporal. Cada punto muestra fecha y valor.');
  svg.classList.add('health-chart');
  const values = rows.map(r => r.value).concat(band ?? [], t ? [t.first, t.last] : []);
  let min = Math.min(...values), max = Math.max(...values);
  if (grouping !== 'day') min = Math.min(0, min);
  if (min === max) { min -= 1; max += 1; }
  const y = v => 190 - (v - min) / (max - min) * 160;
  const first = Date.parse(`${rows[0].date}T00:00:00Z`);
  const span = Date.parse(`${rows.at(-1).date}T00:00:00Z`) - first;
  const x = date => span ? 50 + (Date.parse(`${date}T00:00:00Z`) - first) / span * 570 : 335;
  const add = (tag, attrs) => {
    const e = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) e.setAttribute(key, value);
    svg.append(e);
    return e;
  };
  if (band) add('rect', { x: 50, y: y(band[1]), width: 570, height: y(band[0]) - y(band[1]), class: 'health-band' });
  for (const value of [min, max]) {
    const text = add('text', { x: 4, y: y(value) + 4, class: 'health-axis' });
    text.textContent = fmt(value);
  }
  if (grouping === 'day' && rows.length > 1) add('polyline', { points: rows.map(r => `${x(r.date)},${y(r.value)}`).join(' '), class: 'health-line' });
  if (t) add('line', { x1: x(rows[0].date), y1: y(t.first), x2: x(rows.at(-1).date), y2: y(t.last), class: 'health-trend' });
  for (const row of rows) {
    const mark = grouping === 'day'
      ? add('circle', { cx: x(row.date), cy: y(row.value), r: 4, class: 'health-point', tabindex: 0 })
      : add('rect', { x: x(row.date) - 5, y: y(row.value), width: 10, height: Math.max(1, 190 - y(row.value)), class: 'health-point', tabindex: 0 });
    const title = document.createElementNS(ns, 'title');
    title.textContent = `${row.date}: ${fmt(row.value)}${row.count ? ` (media de ${row.count} días)` : ''}`;
    mark.append(title);
  }
  for (const row of [rows[0], rows.at(-1)]) {
    const text = add('text', { x: x(row.date), y: 212, 'text-anchor': 'middle', class: 'health-axis' });
    text.textContent = row.date;
  }
  container.append(svg);
}

$('night-form').addEventListener('submit', async event => {
  event.preventDefault();
  const detail = $('night-detail');
  detail.textContent = 'Consultando…';
  try {
    saveKey();
    const response = await request({ action: 'night', to: $('night-date').value });
    const sleep = response.results.sleep.data, hrv = response.results.hrv.data;
    detail.replaceChildren();
    if (sleep) {
      for (const [label, key] of [['Profundo', 'deepSleepSeconds'], ['Ligero', 'lightSleepSeconds'], ['REM', 'remSleepSeconds'], ['Despierto', 'awakeSleepSeconds']]) {
        const value = typeof sleep[key] === 'number' && sleep[key] >= 0 ? `${fmt(sleep[key] / 60)} min` : '—';
        detail.append(node('p', `${label}: ${value}`));
      }
      detail.append(node('p', `SpO₂ media: ${fmt(sleep.averageSpO2Value)} % · mínima: ${fmt(sleep.lowestSpO2Value)} %`));
    } else detail.append(node('p', `Sueño: ${response.results.sleep.error ?? 'sin datos'}`));
    const readings = Array.isArray(hrv?.hrvReadings) ? hrv.hrvReadings : [];
    detail.append(node('p', `Lecturas HRV: ${readings.length}${response.results.hrv.error ? ` · ${response.results.hrv.error}` : ''}`));
    if (readings.length) {
      const list = node('details');
      list.append(node('summary', 'Ver lecturas de HRV'), node('pre', JSON.stringify(readings, null, 2)));
      detail.append(list);
    }
    const raw = node('details');
    raw.append(node('summary', 'JSON de la noche'), node('pre', JSON.stringify(response.results, null, 2)));
    detail.append(raw);
  } catch (error) { detail.textContent = `No se pudo consultar la noche: ${error.message}`; }
});
