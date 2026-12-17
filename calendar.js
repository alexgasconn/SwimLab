import { dateKey, localDate } from './analytics.mjs';
import { paceLabel } from './charts.js';

const number = value => new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 }).format(value);
const dayLabels = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const monthFormat = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' });
const dateFormat = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
const positive = value => Number.isFinite(value) && value > 0;
const durationLabel = seconds => {
  if (seconds == null) return '--';
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};
const atNoon = date => new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
const addDays = (date, days) => {
  const result = atNoon(date);
  result.setDate(result.getDate() + days);
  return result;
};

export function calendarPeriod(date, view) {
  const day = atNoon(date);
  if (view === 'week') {
    const start = addDays(day, -(day.getDay() + 6) % 7);
    return { start, end: addDays(start, 6), label: `${dateFormat.format(start)} – ${dateFormat.format(addDays(start, 6))}` };
  }
  if (view === 'month') {
    const start = new Date(day.getFullYear(), day.getMonth(), 1, 12);
    const end = new Date(day.getFullYear(), day.getMonth() + 1, 0, 12);
    return { start, end, label: monthFormat.format(start) };
  }
  if (view === 'year') {
    return { start: new Date(day.getFullYear(), 0, 1, 12), end: new Date(day.getFullYear(), 11, 31, 12), label: String(day.getFullYear()) };
  }
  throw new Error('Vista de calendario no válida.');
}

export function calendarStats(activities) {
  const measured = activities.filter(activity => positive(activity.distance));
  const timed = measured.filter(activity => positive(activity.movingTime));
  const durations = activities.filter(activity => positive(activity.movingTime));
  const distance = measured.reduce((sum, activity) => sum + activity.distance, 0);
  const timedDistance = timed.reduce((sum, activity) => sum + activity.distance, 0);
  const moving = timed.reduce((sum, activity) => sum + activity.movingTime, 0);
  const duration = durations.reduce((sum, activity) => sum + activity.movingTime, 0);
  return { sessions: activities.length, measured: measured.length, timed: timed.length, durationCount: durations.length,
    distance: measured.length ? distance : null, averageDistance: measured.length ? distance / measured.length : null,
    duration: durations.length ? duration : null, averageDuration: durations.length ? duration / durations.length : null,
    pace: timedDistance ? moving * 100 / timedDistance : null };
}

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

export function createActivityCalendar(container) {
  let anchor = atNoon(new Date()), view = 'month', activities = [];
  const controls = node('div', 'calendar-controls');
  const previous = node('button', 'secondary', '← Anterior');
  const next = node('button', 'secondary', 'Siguiente →');
  const today = node('button', 'secondary', 'Hoy');
  for (const button of [previous, next, today]) button.type = 'button';
  const label = node('label', '', 'Vista ');
  const select = node('select');
  for (const [value, text] of [['week', 'Semanal'], ['month', 'Mensual'], ['year', 'Anual']]) {
    const option = node('option', '', text);
    option.value = value;
    select.append(option);
  }
  select.value = view;
  label.append(select);
  const heading = node('h3', 'calendar-period');
  heading.setAttribute('aria-live', 'polite');
  controls.append(previous, today, next, label, heading);
  const totals = node('div', 'logbook-summary calendar-totals');
  const grid = node('div', 'calendar-months');
  const dialog = node('dialog', 'calendar-dialog');
  const dialogTitle = node('h3');
  dialogTitle.id = 'calendar-dialog-title';
  dialog.setAttribute('aria-labelledby', dialogTitle.id);
  const close = node('button', 'secondary', 'Cerrar');
  close.type = 'button';
  close.addEventListener('click', () => dialog.close());
  const dialogContent = node('div', 'calendar-dialog-content');
  dialog.append(dialogTitle, dialogContent, close);
  container.append(controls, totals, node('p', 'hint',
    'Usa los filtros de actividades y el periodo del calendario. El ritmo es ponderado por distancia y combina entornos si están incluidos; las sesiones sin fecha válida no aparecen.'), grid, dialog);

  function showDay(date, rows) {
    dialogTitle.textContent = dateFormat.format(date);
    dialogContent.replaceChildren();
    if (!rows.length) dialogContent.append(node('p', 'hint', 'No hay actividades en este día con los filtros actuales.'));
    for (const activity of [...rows].sort((a, b) => localDate(a.date) - localDate(b.date))) {
      const card = node('article', 'calendar-session');
      const name = node('strong', '', activity.name || 'Sesión');
      const environment = activity.type === 'open_water' ? 'Aguas abiertas' : 'Piscina';
      const distance = positive(activity.distance) ? `${number(activity.distance)} m` : 'Distancia no disponible';
      const pace = positive(activity.pace) ? `${paceLabel(activity.pace)} /100 m` : 'Ritmo no disponible';
      const duration = positive(activity.movingTime) ? `${number(activity.movingTime / 60)} min en movimiento` : 'Tiempo no disponible';
      const link = node('a', 'activity-link', 'Ver análisis de la actividad');
      link.href = `#activity=${encodeURIComponent(activity.id)}`;
      link.addEventListener('click', () => dialog.close());
      card.append(name, node('p', 'hint', `${activity.date?.replace('T', ' ').slice(11, 16) || '--:--'} · ${environment} · ${distance} · ${pace} · ${duration}`), link);
      dialogContent.append(card);
    }
    dialog.showModal();
  }

  function dayCell(date, byDay) {
    const rows = byDay.get(dateKey(date)) ?? [];
    const stats = calendarStats(rows);
    const button = node('button', `calendar-day${rows.length ? ' has-activity' : ''}`);
    button.type = 'button';
    const summary = rows.length ? `${stats.sessions} sesiones, ${stats.distance == null ? 'distancia no disponible' : `${number(stats.distance)} metros`}, ritmo ${paceLabel(stats.pace)} por 100 metros; ${stats.measured} con distancia y ${stats.timed} con ritmo` : 'sin sesiones';
    button.setAttribute('aria-label', `${dateFormat.format(date)}: ${summary}`);
    button.append(node('strong', '', String(date.getDate())));
    if (rows.length) {
      button.append(node('span', '', stats.distance == null ? '-- m' : `${number(stats.distance / 1000)} km`),
        node('small', '', `${paceLabel(stats.pace)} /100`));
      if (rows.length > 1) button.append(node('small', '', `${rows.length} sesiones`));
      if (stats.measured < rows.length) button.append(node('small', '', `${stats.measured}/${rows.length} con distancia`));
      if (stats.timed < rows.length) button.append(node('small', '', `${stats.timed}/${rows.length} con ritmo`));
    }
    button.addEventListener('click', () => showDay(date, rows));
    return button;
  }

  function renderMonth(start, byDay, week = false) {
    const month = node('section', 'calendar-month');
    if (view === 'year') month.append(node('h4', '', monthFormat.format(start)));
    const days = node('div', 'calendar-grid');
    for (const day of dayLabels) days.append(node('span', 'calendar-weekday', day));
    if (week) {
      for (let i = 0; i < 7; i++) days.append(dayCell(addDays(start, i), byDay));
    } else {
      const offset = (start.getDay() + 6) % 7;
      for (let i = 0; i < offset; i++) days.append(node('span', 'calendar-blank'));
      const count = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
      for (let day = 1; day <= count; day++) days.append(dayCell(new Date(start.getFullYear(), start.getMonth(), day, 12), byDay));
    }
    month.append(days);
    return month;
  }

  function render() {
    const period = calendarPeriod(anchor, view), from = dateKey(period.start), to = dateKey(period.end);
    const byDay = new Map(), periodRows = [];
    for (const activity of activities) {
      const date = localDate(activity.date);
      if (!Number.isFinite(date.getTime())) continue;
      const key = dateKey(date);
      if (key < from || key > to) continue;
      if (!byDay.has(key)) byDay.set(key, []);
      byDay.get(key).push(activity);
      periodRows.push(activity);
    }
    heading.textContent = period.label;
    const stats = calendarStats(periodRows);
    const cards = [
      ['Sesiones', String(stats.sessions), 'En el periodo'],
      ['Distancia total', stats.distance == null ? '--' : `${number(stats.distance / 1000)} km`, `${stats.measured}/${stats.sessions} con distancia`],
      ['Media por sesión', stats.averageDistance == null ? '--' : `${number(stats.averageDistance / 1000)} km`, 'Solo sesiones con distancia'],
      ['Ritmo medio', `${paceLabel(stats.pace)} /100 m`, `${stats.timed}/${stats.sessions} con distancia y tiempo`],
      ['Tiempo total', durationLabel(stats.duration), `${stats.durationCount}/${stats.sessions} con tiempo en movimiento`],
      ['Tiempo medio', durationLabel(stats.averageDuration), 'Por sesión con tiempo registrado'],
    ];
    totals.replaceChildren(...cards.map(([caption, value, note]) => {
      const card = node('article');
      card.append(node('span', '', caption), node('strong', '', value), node('small', '', note));
      return card;
    }));
    grid.className = `calendar-months${view === 'year' ? ' calendar-year' : ''}`;
    if (view === 'year') {
      grid.replaceChildren(...Array.from({ length: 12 }, (_, month) =>
        renderMonth(new Date(anchor.getFullYear(), month, 1, 12), byDay)));
    } else grid.replaceChildren(renderMonth(period.start, byDay, view === 'week'));
  }

  function move(direction) {
    if (view === 'week') anchor = addDays(anchor, direction * 7);
    else if (view === 'month') anchor = new Date(anchor.getFullYear(), anchor.getMonth() + direction, 1, 12);
    else anchor = new Date(anchor.getFullYear() + direction, anchor.getMonth(), 1, 12);
    render();
  }
  previous.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  today.addEventListener('click', () => { anchor = atNoon(new Date()); render(); });
  select.addEventListener('change', () => { view = select.value; render(); });
  return { setActivities(rows) { activities = rows; render(); } };
}
