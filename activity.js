import { activityAnalysis, lengthTrend, lengthCorrelation, correlationMatrix, positive } from './analytics.mjs';
import { metricChart, lengthRibbon, routeMap, paceLabel, strokeColors, strokeNames, correlationMatrixChart } from './charts.js';

const format = value => Number.isFinite(value) ? new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(value) : '--';
const formatTempo = value => Number.isFinite(value) ? new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value) : '--';
const time = value => {
  if (!Number.isFinite(value)) return '--';
  const seconds = Math.round(value);
  return `${Math.floor(seconds / 3600) ? Math.floor(seconds / 3600) + 'h ' : ''}${Math.floor(seconds % 3600 / 60)}m ${seconds % 60}s`;
};
const strokeName = value => ({ freestyle: 'Crol', backstroke: 'Espalda', breaststroke: 'Braza', butterfly: 'Mariposa' })[value] ?? 'Sin clasificar';
const node = (tag, className, text) => {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text != null) result.textContent = text;
  return result;
};
function card(container, label, value, note) {
  const result = node('article', 'summary-card');
  result.append(node('h3', '', label), node('strong', '', value), node('small', '', note));
  container.append(result);
}
function panel(container, title, note) {
  const result = node('article', 'panel detail-panel');
  const heading = node('div', 'detail-panel-heading');
  heading.append(node('h3', '', title));
  result.append(heading);
  if (note) result.append(node('p', 'hint', note));
  const content = node('div', 'detail-chart');
  result.append(content);
  container.append(result);
  return content;
}
function chartLegend(container, items) {
  const legend = node('div', 'detail-chart-legend');
  for (const [color, label] of items) {
    const item = node('span');
    const dot = node('i');
    dot.style.background = color;
    item.append(dot, document.createTextNode(label));
    legend.append(item);
  }
  container.append(legend);
}
function table(container, headings, values) {
  const wrap = node('div', 'table-wrap detail-table');
  wrap.tabIndex = 0;
  wrap.setAttribute('aria-label', headings.join(', '));
  const result = node('table');
  const head = node('thead'), header = node('tr'), body = node('tbody');
  for (const title of headings) {
    const th = node('th', '', title);
    th.scope = 'col';
    header.append(th);
  }
  head.append(header);
  for (const valuesRow of values) {
    const tr = node('tr');
    for (const value of valuesRow) {
      const td = node('td');
      if (value instanceof Node) td.append(value);
      else td.textContent = value == null ? '--' : String(value);
      tr.append(td);
    }
    body.append(tr);
  }
  result.append(head, body);
  wrap.append(result);
  container.append(wrap);
}

export function renderActivity(container, activity, dataset, recordData, { demo = false, onBack, personalBestResults = null, inRecordScope = false } = {}) {
  const details = activityAnalysis(activity, dataset.lengths, recordData.records);
  container.replaceChildren();
  const back = node('button', 'secondary activity-back', '← Volver a actividades');
  back.type = 'button';
  back.addEventListener('click', onBack);
  const hero = node('header', 'activity-hero');
  const title = node('div');
  title.append(node('p', 'eyebrow', `${demo ? 'DEMO · ' : ''}${activity.type === 'pool' ? 'PISCINA' : 'AGUAS ABIERTAS'} · ANÁLISIS DE ACTIVIDAD`));
  const heading = node('h1', '', activity.name);
  heading.tabIndex = -1;
  title.append(heading, node('p', 'subtitle', `${activity.date?.replace('T', ' ') ?? '--'} · ${activity.type === 'pool' ? `Piscina de ${format(activity.poolLength)} m` : 'Natación con GPS'}`));
  hero.append(title);
  const quick = node('div', 'activity-quick');
  for (const [label, value, unit] of [
    ['Distancia', format(Number.isFinite(activity.distance) ? activity.distance / 1000 : null), 'km'],
    ['En movimiento', time(activity.movingTime), 'tiempo activo'],
    ['Ritmo medio', paceLabel(activity.pace), '/100 m'],
  ]) {
    const metric = node('div', 'activity-hero-metric');
    metric.append(node('span', '', label), node('strong', '', value), node('small', '', unit));
    quick.append(metric);
  }
  hero.append(quick);
  container.append(back, hero);
  if (activity.review === 'exclude' || activity.excluded) container.append(node('p', 'detail-warning', 'Esta actividad está excluida o marcada para revisión; sus datos siguen visibles.'));
  if (recordData.error) container.append(node('p', 'detail-warning', `No se pudieron cargar los sensores: ${recordData.error}. Vuelve a abrir la actividad para reintentarlo.`));
  else if (activity.fitStatus === 'error') container.append(node('p', 'detail-warning', `No se pudo importar el archivo FIT: ${activity.fitError ?? 'error desconocido'}. Vuelve a sincronizar para reintentarlo.`));
  const invalidLengths = details.rows.filter(row => row.active && row.pace == null).length;
  if (invalidLengths) container.append(node('p', 'detail-warning', `${invalidLengths} largos no tienen distancia o tiempo válido y no aparecen en los gráficos de ritmo.`));
  if (details.rows.length && details.timed.length !== details.rows.length) container.append(node('p', 'detail-warning', 'Algunos largos no tienen hora válida y no aparecen en la cronología ni en la alineación de sensores.'));
  const recordedDistance = details.active.reduce((sum, row) => sum + row.distance, 0);
  if (activity.type === 'pool' && details.active.length && Number.isFinite(activity.distance)
    && Math.abs(recordedDistance - activity.distance) > Math.max(2, activity.distance * 0.02)) {
    container.append(node('p', 'detail-warning', 'La distancia de los largos disponibles no coincide con el total de la sesión.'));
  }
  const nav = node('div', 'tabs detail-tabs');
  nav.setAttribute('role', 'tablist');
  nav.setAttribute('aria-label', 'Activity analysis sections');
  const sections = {};
  const tabButtons = [];
  const activate = key => {
    for (const button of tabButtons) {
      const active = button.dataset.section === key;
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
      sections[button.dataset.section].hidden = !active;
    }
  };
  for (const [key, label] of [['summary', 'Resumen'], ['lengths', 'Series y largos'], ['technique', 'Técnica'], ['sensors', 'Sensores y GPS']]) {
    const button = node('button', '', label);
    button.type = 'button';
    button.id = `activity-${key}-tab`;
    button.dataset.section = key;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', `activity-${key}`);
    button.addEventListener('click', () => activate(key));
    button.addEventListener('keydown', event => {
      const index = tabButtons.indexOf(button);
      const next = event.key === 'ArrowRight' ? (index + 1) % tabButtons.length
        : event.key === 'ArrowLeft' ? (index + tabButtons.length - 1) % tabButtons.length
          : event.key === 'Home' ? 0 : event.key === 'End' ? tabButtons.length - 1 : -1;
      if (next >= 0) { event.preventDefault(); activate(tabButtons[next].dataset.section); tabButtons[next].focus(); }
    });
    tabButtons.push(button);
    nav.append(button);
    const section = node('section', 'activity-section');
    section.id = `activity-${key}`;
    section.setAttribute('role', 'tabpanel');
    section.setAttribute('aria-labelledby', button.id);
    sections[key] = section;
  }
  container.append(nav, ...Object.values(sections));
  activate('summary');
  let selectSet;
  renderSummary(sections.summary, activity, details, personalBestResults, inRecordScope, number => {
    activate('lengths');
    selectSet(number);
  });
  selectSet = renderLengths(sections.lengths, details);
  renderTechnique(sections.technique, details, activity, dataset.activities);
  renderSensors(sections.sensors, details, activity, dataset);
  heading.focus({ preventScroll: true });
}

function renderActivityRecords(container, activity, results, inScope) {
  const section = node('section', 'panel activity-records');
  section.append(node('p', 'eyebrow', 'TUS MEJORES MARCAS'), node('h2', '', 'Personal bests · top 5'));
  if (!results || !inScope) {
    section.append(node('p', 'hint', 'Esta actividad no está incluida en los filtros actuales de Personal bests; no se puede evaluar su posición.'));
  } else {
    const matches = Object.entries(results).filter(([category]) => category !== 'attempts').flatMap(([category, entries]) =>
      entries.slice(0, 5).flatMap((entry, index) => entry.id === activity.id ? [{ category, entry, rank: index + 1 }] : []))
      .sort((a, b) => a.rank - b.rank);
    section.append(node('p', 'hint', 'Posiciones actuales con los filtros del panel, no necesariamente las que tenías el día de la sesión.'));
    if (!matches.length) section.append(node('p', 'hint', 'Ningún esfuerzo de esta sesión aparece en el top 5 con los datos y filtros actuales.'));
    else {
      const list = node('div', 'activity-record-list');
      for (const { category, entry, rank } of matches) {
        const parts = /^(\d+)m (.+)$/.exec(category);
        const style = parts?.[2] === 'open water' ? 'Aguas abiertas' : parts?.[2] === 'IM' ? 'Estilos' : strokeName(parts?.[2]);
        const label = parts ? `${parts[1]} m · ${style}` : category;
        const record = node('article', `activity-record rank-${rank}`);
        const medal = node('span', 'activity-medal', ['🥇', '🥈', '🥉'][rank - 1] ?? `#${rank}`);
        medal.setAttribute('aria-hidden', 'true');
        const info = node('div');
        info.append(node('span', '', label), node('strong', '', time(entry.value)), node('small', '', `Puesto ${rank}`));
        record.setAttribute('aria-label', `${label}: puesto ${rank}, ${time(entry.value)}`);
        record.append(medal, info);
        list.append(record);
      }
      section.append(list);
    }
  }
  container.append(section);
}

function setSelector(blocks, labelText) {
  const label = node('label', 'detail-style-filter', labelText);
  const select = node('select');
  const all = node('option', '', 'Todos los largos');
  all.value = 'all';
  select.append(all);
  for (const block of blocks) {
    const option = node('option', '', `Serie ${block.number} · ${format(block.distance)} m · ${block.rows.length} largos`);
    option.value = String(block.number);
    select.append(option);
  }
  label.append(select);
  return { label, select };
}

function selectedSetRows(details, selection) {
  if (selection === 'all') return details.active;
  const block = details.blocks.find(item => String(item.number) === selection);
  return block ? block.rows.filter(row => row.pace != null) : [];
}

function renderExecutiveReadout(container, activity, savedActivities) {
  const wrapper = node('section', 'activity-comparison panel');
  wrapper.append(node('p', 'eyebrow', 'CONTEXTO'), node('h3', '', 'Ritmo frente a otras sesiones'));
  const comparable = savedActivities.filter(a => a.type === activity.type && a.pace > 0);
  const sorted = comparable.map(a => a.pace).sort((a, b) => a - b);
  const median = sorted.length ? (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2 : null;
  const paceDelta = median && activity.pace ? (activity.pace / median - 1) * 100 : null;
  wrapper.append(node('strong', 'activity-comparison-value', paceDelta == null ? '--' : `${paceDelta >= 0 ? '+' : ''}${format(paceDelta)}%`),
    node('p', 'hint', median ? `Respecto a la mediana de ${comparable.length} sesiones ${activity.type === 'pool' ? 'de piscina' : 'de aguas abiertas'} guardadas (${paceLabel(median)} /100 m). Incluye sesiones excluidas y esta si tiene ritmo válido. No se igualan distancia ni tipo de entrenamiento; negativo es más rápido.` : 'Sin sesiones del mismo entorno con ritmo válido.'));
  if (comparable.length) {
    const comparison = node('details');
    comparison.append(node('summary', '', `Ver las ${comparable.length} sesiones de referencia`));
    comparison.addEventListener('toggle', () => {
      if (!comparison.open || comparison.children.length > 1) return;
      const list = node('ul');
      for (const session of comparable) {
        const item = node('li');
        const link = node('a', 'activity-link', `${session.date?.slice(0, 10) ?? '--'} · ${session.name} · ${format(session.distance)} m · ${paceLabel(session.pace)} /100 m`);
        link.href = `#activity=${encodeURIComponent(session.id)}`;
        item.append(link);
        list.append(item);
      }
      comparison.append(list);
    });
    wrapper.append(comparison);
  }
  container.append(wrapper);
}

function renderSummary(container, activity, details, personalBestResults, inRecordScope, onSetSelect) {
  const cards = node('div', 'summary-grid detail-stats');
  card(cards, 'Tiempo total', time(activity.elapsedTime), 'Incluye pausas');
  card(cards, 'En movimiento', `${format(activity.movingRatio == null ? null : activity.movingRatio * 100)}%`, 'Proporción del tiempo total');
  card(cards, 'Frecuencia cardiaca media', `${format(activity.heartRate)} bpm`, 'Resumen de la sesión');
  if (activity.type === 'pool') card(cards, 'SWOLF medio', format(activity.swolf), 'Resumen de la sesión');
  else card(cards, 'Brazadas registradas', format(activity.strokes), 'Resumen de la sesión');
  container.append(cards);
  if (details.blocks.length) {
    const sets = node('section', 'panel activity-sets');
    sets.append(node('p', 'eyebrow', 'ASÍ HA SIDO TU ENTRENAMIENTO'), node('h2', '', 'Series de la sesión'),
      node('p', 'hint', 'Cada descanso registrado separa una serie. Selecciona una para ver sus largos.'));
    const sequence = node('div', 'activity-set-sequence');
    for (const block of details.blocks) {
      const item = node('button', 'activity-set-chip');
      item.type = 'button';
      item.style.setProperty('--stroke-color', strokeColors[block.stroke] ?? '#78879a');
      item.setAttribute('aria-label', `Ver serie ${block.number}: ${format(block.distance)} metros, ${block.rows.length} largos`);
      item.append(node('small', '', `SERIE ${block.number}`), node('strong', '', `${format(block.distance)} m`),
        node('span', '', `${block.rows.length} largos`));
      item.addEventListener('click', () => onSetSelect(block.number));
      sequence.append(item);
    }
    sets.append(sequence);
    const knownDistances = details.blocks.map(block => block.distance).filter(Number.isFinite);
    if (knownDistances.length) sets.append(node('p', 'hint', `Serie más larga: ${format(Math.max(...knownDistances))} m.`));
    container.append(sets);
  }
  renderActivityRecords(container, activity, personalBestResults, inRecordScope);
  if (!details.rows.length) {
    if (activity.type === 'pool') container.append(node('p', 'empty', 'No hay largos guardados. Sincroniza Garmin para completar el análisis de series.'));
    return;
  }
  const overview = node('div', 'chart-grid');
  const mix = panel(overview, 'Distancia por estilo', 'Basada en los largos registrados; los estilos sin clasificar permanecen en el total.');
  const recorded = details.rows.filter(r => r.active && positive(r.distance));
  const total = recorded.reduce((sum, r) => sum + r.distance, 0);
  const bar = node('div', 'stroke-bar');
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', 'Stroke distance shares; the unfilled part is unclassified recorded distance.');
  mix.append(bar);
  const values = [];
  for (const stroke of Object.keys(strokeNames)) {
    const rows = recorded.filter(r => r.stroke === stroke);
    if (!rows.length) continue;
    const distance = rows.reduce((sum, r) => sum + r.distance, 0);
    const timed = rows.filter(r => r.pace != null);
    const duration = timed.reduce((sum, r) => sum + r.duration, 0);
    const timedDistance = timed.reduce((sum, r) => sum + r.distance, 0);
    const segment = node('span', 'stroke-segment');
    segment.style.width = `${distance / total * 100}%`;
    segment.style.setProperty('--stroke-color', strokeColors[stroke]);
    segment.title = `${strokeName(stroke)} ${format(distance / total * 100)}%`;
    bar.append(segment);
    const label = node('span', 'stroke-tag', strokeName(stroke));
    label.style.setProperty('--stroke-color', strokeColors[stroke]);
    values.push([label, `${format(distance)} m`, `${format(total ? distance / total * 100 : null)}%`, rows.length, `${paceLabel(timedDistance ? duration * 100 / timedDistance : null)}/100 m`]);
  }
  table(mix, ['Estilo', 'Distancia', 'Porcentaje', 'Largos', 'Ritmo'], values);
  container.append(overview);
}

function intervalMetrics(values) {
  const list = node('span', 'interval-metrics');
  for (const [label, value] of values) {
    const item = node('span');
    item.append(node('small', '', label), node('strong', '', value));
    list.append(item);
  }
  return list;
}

function renderLengths(container, details) {
  container.append(node('h2', '', 'Series y largos'), node('p', 'hint', 'La línea muestra largos activos y descansos registrados. Los huecos sin datos no se consideran descansos.'));
  if (!details.rows.length) { container.append(node('p', 'empty', 'No hay largos disponibles para esta actividad.')); return () => {}; }
  const timeline = panel(container, 'Cronología', 'Los colores identifican los estilos; gris indica descanso registrado.');
  lengthRibbon(timeline, details.rows, details.origin);
  chartLegend(timeline, [['#54dbcb', 'Largos activos'], ['#516072', 'Descanso'], ['#f5bc72', 'Sin registro']]);
  for (const gap of details.intervals.filter(interval => interval.kind === 'gap')) {
    timeline.append(node('p', 'hint', `Intervalo sin registro en ${time(gap.start - details.origin)}: ${time(gap.duration)}. No se asume descanso.`));
  }
  const { label: chartLabel, select: chartSelect } = setSelector(details.blocks, 'Serie ');
  const metricLabel = node('label', 'detail-style-filter', 'Métrica ');
  const metricSelect = node('select');
  for (const [value, text] of [['pace', 'Ritmo'], ['spl', 'Brazadas']]) {
    const option = node('option', '', text);
    option.value = value;
    metricSelect.append(option);
  }
  metricLabel.append(metricSelect);
  const controls = node('div', 'activity-chart-controls');
  controls.append(chartLabel, metricLabel);
  const selectedDetails = node('div', 'activity-selected-set');
  const grid = node('div', 'chart-grid');
  container.append(controls, selectedDetails, grid);
  const renderCharts = () => {
    grid.replaceChildren();
    selectedDetails.replaceChildren();
    const block = details.blocks.find(item => String(item.number) === chartSelect.value);
    if (block) {
      const summary = node('article', 'panel activity-set-detail');
      summary.style.setProperty('--stroke-color', strokeColors[block.stroke] ?? '#78879a');
      const title = node('div', 'activity-set-detail-heading');
      title.append(node('h3', '', `Serie ${block.number} · ${format(block.distance)} m`),
        node('span', 'badge', block.mixed ? 'Estilos combinados' : strokeName(block.stroke)));
      const m = block.metrics;
      summary.append(title, intervalMetrics([
        ['Largos', String(block.rows.length)], ['Inicio', Number.isFinite(block.start) && details.origin != null ? time(block.start - details.origin) : '--'],
        ['Tiempo activo', time(block.duration)], ['Tiempo transcurrido', time(block.elapsed)], ['Ritmo /100 m', paceLabel(block.pace)],
        ['Brazadas', format(m.strokes)], ['SPL', format(m.spl)], ['DPS (m)', format(m.dps)], ['SPM', format(m.spm)],
        ['Tempo (s)', formatTempo(m.tempo)], ['TPL (s)', format(m.tpl)], ['LPM', format(m.lpm)], ['SWOLF', format(m.swolf)],
        ['Swim index', format(m.efficiency)], ['Timer FIT', time(m.timerTime)], ['FC (bpm)', format(m.heartRate)], ['Muestras FC', format(m.hrSamples)],
      ]));
      const tiles = node('div', 'block-lengths');
      for (const row of block.rows) {
        const tile = node('span', 'length-tile', row.index);
        tile.tabIndex = 0;
        tile.style.setProperty('--stroke-color', strokeColors[row.stroke] ?? '#78879a');
        tile.title = `Largo ${row.index} · ${strokeName(row.stroke)}: ${format(row.distance)} m · ${time(row.duration)} · ${paceLabel(row.pace)}/100 m · ${format(row.strokes)} brazadas · tempo ${formatTempo(row.tempo)} s/brazada`;
        tile.setAttribute('aria-label', tile.title);
        tiles.append(tile);
      }
      summary.append(tiles);
      for (const gap of block.gaps) summary.append(node('p', 'hint', `Intervalo sin registro en ${time(gap.start - details.origin)}: ${time(gap.duration)}. No se asume descanso.`));
      selectedDetails.append(summary);
    }
    const rows = selectedSetRows(details, chartSelect.value);
    const pace = metricSelect.value === 'pace';
    const chart = panel(grid, pace ? 'Ritmo por largo' : 'Brazadas por largo', pace
      ? 'Menos es más rápido. Puntos = largos exactos; línea dorada = media móvil de 5 largos. Separa estilos por color.'
      : 'Brazadas registradas por el dispositivo; los valores ausentes no se rellenan con medias de sesión.');
    metricChart(chart, rows, { yKey: pace ? 'pace' : 'spl', yLabel: pace ? 'Ritmo /100 m' : 'Brazadas / largo',
      ...(pace ? { format: paceLabel } : {}), rollingWindow: 5 });
    chartLegend(chart, [['#54dbcb', 'Valor de cada largo'], ['#f5bc72', 'Tendencia de 5 largos']]);
  };
  chartSelect.addEventListener('change', renderCharts);
  metricSelect.addEventListener('change', renderCharts);
  renderCharts();
  const data = panel(container, 'Datos exactos por largo', 'Duración y SWOLF usan tiempo FIT del largo. FC es la media de muestras situadas dentro del intervalo, no un resumen Garmin de largo.');
  const groupLabel = node('label', 'detail-style-filter', 'Vista de datos ');
  const groupSelect = node('select');
  for (const [value, text] of [['lengths', 'Todos los largos'], ['sets', 'Agrupar por series']]) {
    const option = node('option', '', text);
    option.value = value;
    groupSelect.append(option);
  }
  groupLabel.append(groupSelect);
  const dataOutput = node('div');
  data.append(groupLabel, dataOutput);
  const headings = ['#', 'Estilo / estado', 'Inicio +min', 'Distancia m', 'Duración s', 'Timer s', 'Ritmo /100', 'Brazadas', 'DPS m', 'SPM', 'Tempo s/brazada', 'LPM', 'SWOLF', 'FC bpm', 'Muestras FC'];
  const renderTable = (target, rows) => table(target, headings,
    rows.map(r => [r.index ?? 'Descanso', r.active ? strokeName(r.stroke) : 'Descanso registrado',
      format(Number.isFinite(r.start) && details.origin != null ? (r.start - details.origin) / 60 : null),
      r.active ? format(r.distance) : '0', format(r.duration), format(r.timerTime), paceLabel(r.pace),
      r.active ? format(r.strokes) : '--', format(r.dps), format(r.spm), formatTempo(r.tempo), format(r.lpm), format(r.swolf), format(r.heartRate), r.hrSamples]));
  const renderData = () => {
    dataOutput.replaceChildren();
    if (groupSelect.value !== 'sets') { renderTable(dataOutput, details.rows); return; }
    const firstRows = new Map(details.blocks.map(block => [block.rows[0], block]));
    for (const row of details.rows) {
      const block = firstRows.get(row);
      if (block) {
        const group = node('section', 'activity-data-group');
        group.append(node('h4', '', `Serie ${block.number} · ${format(block.distance)} m · ${block.rows.length} largos`));
        renderTable(group, block.rows);
        dataOutput.append(group);
      } else if (!row.active) {
        dataOutput.append(node('p', 'hint', `Descanso registrado · ${time(row.duration)}`));
        renderTable(dataOutput, [row]);
      }
    }
  };
  groupSelect.addEventListener('change', renderData);
  renderData();
  return number => {
    chartSelect.value = String(number);
    renderCharts();
    chartSelect.focus();
  };
}

function renderTechnique(container, details, activity, savedActivities) {
  container.append(node('h2', '', 'Técnica y evolución'), node('p', 'hint', 'Compara largos del mismo estilo y longitud. Las relaciones son descriptivas y no demuestran causalidad.'));
  const metrics = node('div', 'detail-metric-chips');
  const sessionMetrics = activity.type === 'pool'
    ? [['Brazadas', activity.strokes, ''], ['DPS', activity.dps, 'm/brazada'], ['SPL', activity.spl, 'brazadas/largo'],
      ['SPM', activity.spm, 'brazadas/min'], ['LPM', activity.lpm, 'largos/min'], ['TPL', activity.tpl, 's/largo']]
    : [['SPM', activity.spm, 'brazadas/min']];
  for (const [name, value, unit] of sessionMetrics) metrics.append(node('span', 'badge', `${name} ${format(value)} ${unit}`.trim()));
  metrics.append(node('span', 'badge', `Tempo ${formatTempo(activity.tempo)} s/brazada`));
  container.append(metrics, node('p', 'hint', 'Tempo = 60 / SPM, según el recuento registrado por el dispositivo.'));
  renderExecutiveReadout(container, activity, savedActivities);
  const available = Object.keys(strokeNames).filter(stroke => details.active.some(r => r.stroke === stroke));
  if (!available.length) { container.append(node('p', 'empty', 'No hay largos de piscina clasificados y con tiempo para analizar la técnica.')); return; }
  const label = node('label', 'detail-style-filter', 'Analizar estilo ');
  const select = node('select');
  for (const stroke of available) {
    const option = node('option', '', strokeName(stroke));
    option.value = stroke;
    select.append(option);
  }
  label.append(select);
  const { label: setLabel, select: setSelect } = setSelector(details.blocks, 'Serie ');
  const metricDefinitions = [
    ['pace', 'Ritmo', 'Ritmo /100 m', paceLabel], ['swolf', 'SWOLF', 'SWOLF', format],
    ['dps', 'Distancia por brazada', 'DPS (m/brazada)', format], ['spl', 'Brazadas por largo', 'SPL', format],
    ['spm', 'Frecuencia de brazada', 'SPM (brazadas/min)', format], ['tempo', 'Tempo', 'Tempo (s/brazada)', formatTempo],
    ['lpm', 'Frecuencia de largos', 'LPM (largos/min)', format],
  ];
  const metricLabel = node('label', 'detail-style-filter', 'Evolución de ');
  const metricSelect = node('select');
  for (const [key, title] of metricDefinitions) {
    const option = node('option', '', title);
    option.value = key;
    metricSelect.append(option);
  }
  metricLabel.append(metricSelect);
  const relationDefinitions = [
    ['dps', 'pace', 'Ritmo ↔ distancia por brazada', 'DPS (m/brazada)', 'Ritmo /100 m', format, paceLabel],
    ['spl', 'swolf', 'Brazadas ↔ SWOLF', 'Brazadas / largo', 'SWOLF', format, format],
    ['heartRate', 'pace', 'FC ↔ ritmo', 'FC (bpm)', 'Ritmo /100 m', format, paceLabel],
  ];
  const relationLabel = node('label', 'detail-style-filter', 'Relación ');
  const relationSelect = node('select');
  for (const [xKey, yKey, title] of relationDefinitions) {
    const option = node('option', '', title);
    option.value = `${xKey}:${yKey}`;
    relationSelect.append(option);
  }
  relationLabel.append(relationSelect);
  const controls = node('div', 'activity-chart-controls');
  controls.append(label, setLabel, metricLabel, relationLabel);
  const output = node('div');
  container.append(controls, output);
  const render = () => {
    output.replaceChildren();
    const rows = selectedSetRows(details, setSelect.value).filter(r => r.stroke === select.value && r.distance === activity.poolLength);
    output.append(node('p', 'hint', `${rows.length} largos de ${strokeName(select.value).toLowerCase()} a ${format(activity.poolLength)} m. Los gráficos conservan el índice original; los huecos son largos de otros estilos.`));
    const trends = node('div', 'summary-grid detail-trends');
    for (const [key, title, unit, formatter] of [['pace', 'Cambio de ritmo', '/100 m', paceLabel], ['dps', 'Cambio de DPS', 'm/brazada', format], ['swolf', 'Cambio de SWOLF', '', format], ['tempo', 'Cambio de tempo', 's/brazada', formatTempo]]) {
      const trend = lengthTrend(rows, key);
      card(trends, title, trend.change == null ? '--' : `${trend.change >= 0 ? '+' : ''}${format(trend.change)}%`,
        trend.first == null ? `${trend.n} largos válidos; se necesitan al menos 8` : `Mediana del primer y último cuarto: ${formatter(trend.first)} → ${formatter(trend.last)} ${unit} (n=${trend.n}).`);
    }
    output.append(trends);
    const grid = node('div', 'chart-grid');
    const [key, title, unit, formatter] = metricDefinitions.find(item => item[0] === metricSelect.value);
    const chart = panel(grid, `Evolución · ${title}`, key === 'pace'
      ? 'Menor es más rápido. Línea dorada: media móvil de 5 largos.'
      : key === 'tempo' ? 'Un tempo mayor indica una frecuencia de brazada menor. Línea dorada: media móvil de 5 largos.'
        : 'Línea dorada: media móvil de 5 largos.');
    metricChart(chart, rows, { yKey: key, yLabel: unit, format: formatter, maxGap: 1, color: strokeColors[select.value], rollingWindow: 5 });
    chartLegend(chart, [[strokeColors[select.value], 'Largo medido'], ['#f5bc72', 'Media móvil 5 largos']]);
    const [xKey, yKey, relationTitle, xLabel, yLabel, xFormat, yFormat] =
      relationDefinitions.find(item => `${item[0]}:${item[1]}` === relationSelect.value);
    const correlation = lengthCorrelation(rows, xKey, yKey);
    metricChart(panel(grid, relationTitle, `Pearson r: ${correlation.r == null ? 'no evaluable (se necesitan 5 pares y variación)' : format(correlation.r)} · n=${correlation.n}. La línea discontinua es un ajuste descriptivo.`),
      rows, { xKey, yKey, xLabel, yLabel, xFormat, format: yFormat, scatter: true, regression: correlation, color: strokeColors[select.value] });
    output.append(grid);
    const matrixPanel = node('article', 'panel detail-panel correlation-panel');
    const matrixHeading = node('div', 'detail-panel-heading');
    matrixHeading.append(node('span', 'panel-kicker', 'MATRIZ COMPLETA'), node('h3', '', 'Dónde se concentran las relaciones'));
    matrixPanel.append(matrixHeading, node('p', 'hint', 'Todas las métricas medibles del largo. Busca asociaciones fuertes, pero separa siempre variables que comparten fórmula. -- significa menos de 5 pares válidos o valores sin variación.'));
    const correlationContainer = node('div', 'correlation-matrix');
    const definitions = [
      ['distance', 'Distancia', 'm'], ['duration', 'Duración', 'Dur'], ['timerTime', 'Timer FIT', 'Timer'],
      ['pace', 'Ritmo', 'Pace'], ['strokes', 'Brazadas', 'Braz'], ['spm', 'Brazadas/min', 'SPM'],
      ['tempo', 'Tempo', 'Tempo'], ['spl', 'Brazadas/largo', 'SPL'], ['dps', 'Metros/brazada', 'DPS'],
      ['tpl', 'Tiempo/largo', 'TPL'], ['lpm', 'Largos/min', 'LPM'], ['swolf', 'SWOLF', 'SWOLF'],
      ['heartRate', 'FC alineada', 'FC'], ['efficiency', 'Swim index', 'Index'],
    ].map(([key, label, shortLabel]) => ({ key, label, shortLabel }));
    const matrixRows = rows.map(row => ({ ...row,
      efficiency: row.pace > 0 && row.dps > 0 ? 100 / row.pace * row.dps : null,
    }));
    correlationMatrixChart(correlationContainer, correlationMatrix(matrixRows, definitions),
      `Correlaciones de ${strokeName(select.value)}`);
    matrixPanel.append(correlationContainer);
    output.append(matrixPanel);
  };
  select.addEventListener('change', render);
  setSelect.addEventListener('change', render);
  metricSelect.addEventListener('change', render);
  relationSelect.addEventListener('change', render);
  render();
}

function renderSensors(container, details, activity, dataset) {
  container.append(node('h2', '', 'La señal realmente registrada'), node('p', 'hint', 'Muestras FIT con tiempo real; no se interpola FC. Los cortes indican datos ausentes o grandes huecos de grabación. Sin zonas personales configuradas, no se inventan umbrales fisiológicos.'));
  const cards = node('div', 'summary-grid');
  card(cards, 'Rango de FC registrada', `${format(details.hr.min)}–${format(details.hr.max)} bpm`, `${details.hr.count} muestras válidas`);
  card(cards, 'Mediana de FC', `${format(details.hr.median)} bpm`, 'Mediana de muestras, no ponderada por tiempo');
  card(cards, 'FC media de sesión', `${format(activity.heartRate)} bpm`, 'Resumen Garmin separado; puede diferir');
  container.append(cards);
  const samples = details.samples.map(r => ({ ...r, minutes: (r.timestamp - details.origin) / 60,
    pace: positive(r.speed) ? 100 / r.speed : null }));
  const grid = node('div', 'chart-grid');
  metricChart(panel(grid, 'Frecuencia cardiaca en el tiempo', details.hr.count ? 'Bpm real. Los huecos no se unen y cada punto muestra su valor al pasar el cursor o recibir foco.' : 'No existen muestras temporales de FC. La media de sesión no se dibuja como una curva falsa.'),
    samples, { xKey: 'minutes', yKey: 'heartRate', xLabel: 'Minutos desde el primer registro', yLabel: 'FC (bpm)', maxGap: details.hr.gapLimit / 60, color: '#ee8bc5' });
  if (activity.type === 'open_water') {
    const map = panel(grid, 'Ruta de aguas abiertas', 'Mapa OpenStreetMap de las coordenadas FIT guardadas. Se consultan teselas de la zona visible; no se envía la ruta GPS.');
    const route = dataset.routePoints.filter(p => p.activityId === activity.id);
    if (route.length >= 2) routeMap(map, [activity], route);
    else map.append(node('p', 'empty', 'No saved GPS route is available for this activity.'));
    metricChart(panel(grid, 'Ritmo GPS en el tiempo', '100 / velocidad FIT. Menor es más rápido. El GPS puede oscilar; velocidad cero o ausente no se convierte en ritmo.'),
      samples, { xKey: 'minutes', yKey: 'pace', xLabel: 'Minutos desde el primer registro', yLabel: 'Ritmo /100 m', format: paceLabel, maxGap: details.hr.gapLimit / 60, color: '#9eafff' });
    metricChart(panel(grid, 'Progresión de distancia', 'Distancia acumulada FIT; no se recalcula a partir del mapa. La pendiente representa distancia ganada por minuto.'),
      samples, { xKey: 'minutes', yKey: 'distance', xLabel: 'Minutos desde el primer registro', yLabel: 'Distancia (m)', maxGap: details.hr.gapLimit / 60 });
  }
  if (samples.some(r => Number.isFinite(r.temperature))) {
    metricChart(panel(grid, 'Temperatura del sensor', 'Lectura del dispositivo; puede no equivaler a la temperatura del agua.'),
      samples, { xKey: 'minutes', yKey: 'temperature', xLabel: 'Minutos desde el primer registro', yLabel: 'Temperatura (°C)', maxGap: details.hr.gapLimit / 60, color: '#f5bc72' });
  }
  if (samples.some(r => Number.isFinite(r.cadence))) {
    metricChart(panel(grid, 'Cadencia FIT registrada', 'Valor bruto del archivo FIT; no se dobla ni se convierte en LPM de piscina.'),
      samples, { xKey: 'minutes', yKey: 'cadence', xLabel: 'Minutos desde el primer registro', yLabel: 'Cadencia FIT', maxGap: details.hr.gapLimit / 60 });
  }
  container.append(grid);
}
