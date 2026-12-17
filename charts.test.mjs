import test from 'node:test';
import assert from 'node:assert/strict';
import { recordHistoryChart, recordPaceChart, openWaterPaceChart, readinessTrendChart, correlationMatrixChart, weeklyChart, racePlanChart, routeMap, compareTimelineChart } from './charts.js';
import { correlationMatrix, dateKey } from './analytics.mjs';

class Node {
  constructor(name) { this.name = name; this.children = []; this.attributes = {}; this.style = { setProperty() {} }; this.events = {}; this.dataset = {}; }
  setAttribute(key, value) { this.attributes[key] = value; }
  addEventListener(name, callback) { this.events[name] = callback; }
  showModal() { this.open = true; }
  close() { this.open = false; if (this.events.close) this.events.close(); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  get childElementCount() { return this.children.length; }
}

test('effort timeline overlays individual pace bars and elapsed lines on independent scales', () => {
  const previous = globalThis.document;
  globalThis.document = { createElement: name => new Node(name), createElementNS: (_, name) => new Node(name) };
  try {
    const container = new Node('div');
    const a = [
      { from: 0, to: 25, start: 0, end: 25, duration: 25, pace: 100, gap: 0 },
      { from: 25, to: 50, start: 30, end: 60, duration: 30, pace: 120, gap: 5 },
      { from: 50, to: 75, start: 59.5, end: 95, duration: 35.5, pace: 142, gap: -0.5 },
    ];
    const b = [{ from: 0, to: 50, start: 0, end: 50, duration: 50, pace: 100, gap: 0 }];
    compareTimelineChart(container, { a, b }, { a: 'A', b: 'B' });
    const marks = container.children[0].children;
    const bars = marks.filter(node => node.attributes.class?.startsWith('effort-timeline-bar'));
    const lines = marks.filter(node => node.attributes.class?.startsWith('effort-timeline-line'));
    assert.equal(bars.length, 4);
    assert.equal(lines.length, 2);
    assert.ok(marks.indexOf(lines[0]) > marks.indexOf(bars.at(-1)));
    assert.match(bars[1].attributes['aria-label'], /pausa o hueco previo 5 s/);
    assert.match(bars[2].attributes['aria-label'], /solape FIT 0.5 s/);
    assert.equal(bars[1].attributes.tabindex, '0');
    const coordinates = [...lines[0].attributes.d.matchAll(/[ML]([\d.]+),([\d.]+)/g)].map(match => [Number(match[1]), Number(match[2])]);
    assert.equal(coordinates[2][0], coordinates[3][0]);
    assert.ok(coordinates[3][1] < coordinates[2][1]);
    assert.equal(coordinates[4][1], coordinates[5][1]);
    assert.ok(marks.some(node => node.textContent === 'Tiempo acumulado'));
    assert.ok(marks.some(node => node.textContent === 'Ritmo /100 m'));
    compareTimelineChart(container, { a, b: [] }, { a: 'A', b: 'B' });
    assert.equal(container.children[0].children.filter(node => node.attributes.class?.startsWith('effort-timeline-line')).length, 1);
  } finally { globalThis.document = previous; }
});

test('online route tiles send only the application origin as referrer', () => {
  const previous = { document: globalThis.document, L: globalThis.L, ResizeObserver: globalThis.ResizeObserver, MutationObserver: globalThis.MutationObserver };
  let tileOptions;
  const layer = { on() { return this; }, addTo() { return this; }, bindPopup() { return this; }, bindTooltip() { return this; } };
  globalThis.document = { createElement: name => new Node(name), body: new Node('body') };
  globalThis.L = {
    map: () => ({ fitBounds() {}, remove() {}, invalidateSize() {} }),
    tileLayer: (_url, options) => { tileOptions = options; return layer; },
    polyline: () => layer, circleMarker: () => layer,
  };
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.MutationObserver = class { observe() {} disconnect() {} };
  try {
    const container = new Node('div');
    routeMap(container, [{ id: '1', type: 'open_water', name: 'Swim', date: '2026-01-01' }], [
      { activityId: '1', sequence: 0, lat: 40, lon: -3 },
      { activityId: '1', sequence: 1, lat: 40.1, lon: -3.1 },
    ]);
    assert.equal(tileOptions.referrerPolicy, 'origin');
    assert.match(container.children[0].textContent, /origen de esta aplicación/);
  } finally { Object.assign(globalThis, previous); }
});

test('weekly stacked chart keeps environment segments proportional and labels zero weeks', () => {
  const previous = globalThis.document;
  globalThis.document = { createElement: name => new Node(name), createElementNS: (_, name) => new Node(name) };
  try {
    const container = new Node('div');
    weeklyChart(container, [
      { date: '2026-11-02', value: 5, rolling: 3, segments: { pool: 2, open_water: 3, other: 0 }, partial: false },
      { date: '2026-11-09', value: 0, rolling: 2, segments: { pool: 0, open_water: 0, other: 0 }, partial: true },
      { date: '2026-11-16', value: 1, rolling: 2, segments: { pool: 0, open_water: 0, other: 1 }, partial: false },
    ], 'Distancia (km)', { distance: true, stacked: true });
    const marks = container.children[0].children;
    const pool = marks.find(node => node.attributes.class === 'weekly-segment weekly-pool');
    const open = marks.find(node => node.attributes.class === 'weekly-segment weekly-open_water');
    assert.ok(Math.abs(Number(open.attributes.height) / Number(pool.attributes.height) - 1.5) < 1e-10);
    assert.ok(Math.abs(Number(open.attributes.y) + Number(open.attributes.height) - Number(pool.attributes.y)) < 1e-10);
    assert.match(pool.attributes['aria-label'], /Piscina: 2.*Aguas abiertas: 3.*Total: 5/);
    assert.equal(pool.attributes.tabindex, '0');
    const zero = marks.find(node => node.attributes.class === 'weekly-zero');
    assert.match(zero.attributes['aria-label'], /semana actual incompleta.*Total: 0/);
    assert.match(marks.find(node => node.attributes.class === 'weekly-segment weekly-other').attributes['aria-label'], /Sin clasificar: 1.*Total: 1/);
    assert.equal(marks.filter(node => node.name === 'path' && node.attributes.stroke === '#f5bc72').length, 1);
  } finally { globalThis.document = previous; }
});

test('race plan chart draws the cutoff, the scenario band and one marker per feed', () => {
  const previous = globalThis.document;
  globalThis.document = { createElement: name => new Node(name), createElementNS: (_, name) => new Node(name) };
  try {
    const container = new Node('div');
    const splits = [1, 2, 3, 4].map(km => ({ km, length: 1, elapsed: km * 1500, clock: '10:00', buffer: 600 }));
    const scenario = totalSeconds => ({ totalSeconds });
    racePlanChart(container, { available: true, race: { distanceKm: 4, cutoffSeconds: 7200 }, options: { feedSeconds: 30 },
      scenarios: { optimistic: scenario(5400), central: scenario(6000), cautious: scenario(6600) }, splits,
      feeds: [{ number: 1, movingSeconds: 3000, km: 2, clock: '10:50' }] });
    const marks = container.children[0].children;
    assert.equal(marks.filter(node => node.attributes.class === 'race-feed').length, 1);
    assert.equal(marks.filter(node => node.attributes.class === 'race-cutoff').length, 1);
    assert.equal(marks.filter(node => node.attributes.class === 'race-band').length, 1);
    assert.equal(marks.filter(node => node.attributes.class === 'data-point').length, 4);
    racePlanChart(container, { available: false });
    assert.equal(container.children[0].textContent, 'No eligible data in this view.');
  } finally { globalThis.document = previous; }
});

test('open-water comparison shares a scale and joins available points without inventing missing splits', () => {
  const previous = globalThis.document;
  globalThis.document = {
    createElement: name => new Node(name),
    createElementNS: (_, name) => new Node(name),
  };
  try {
    const container = new Node('div');
    const voyages = [
      { activity: { name: 'A' }, splits: [{ distance: 250, pace: 120 }, { distance: 500, pace: 130 }, { distance: 1000, pace: 120 }] },
      { activity: { name: 'B' }, splits: [{ distance: 250, pace: 120 }] },
    ];
    openWaterPaceChart(container, voyages);
    const svg = container.children[0];
    assert.deepEqual(svg.children.filter(node => node.name === 'text' && ['250', '500', '750', '1000'].includes(node.textContent))
      .map(node => node.textContent), ['250', '500', '750', '1000']);
    const paths = svg.children.filter(node => node.name === 'path');
    assert.equal(paths.length, 1);
    assert.match(paths[0].attributes.d, / C/);
    assert.equal((paths[0].attributes.d.match(/ C/g) ?? []).length, 2);
    const dots = svg.children.filter(node => node.name === 'circle');
    assert.equal(dots.length, 4);
    assert.equal(dots[0].attributes.cy, dots[3].attributes.cy);
    assert.notEqual(dots[0].attributes.fill, dots[3].attributes.fill);
    assert.equal(container.children[1].children.length, 2);
    openWaterPaceChart(container, [{ activity: { name: 'Broken' }, splits: [
      { distance: 250, pace: 120, runIndex: 0 }, { distance: 500, pace: 130, runIndex: 1 },
    ] }]);
    assert.equal(container.children[0].children.filter(node => node.name === 'path').length, 1);
    assert.equal(container.children[0].children.filter(node => node.name === 'circle').length, 2);
    openWaterPaceChart(container, voyages, true);
    assert.equal(container.children[0].name, 'p');
    assert.match(container.children[0].textContent, /No eligible data/);
  } finally {
    globalThis.document = previous;
  }
});

test('readiness chart exposes every historical breakdown and leaves missing check values as gaps', () => {
  const previous = globalThis.document;
  globalThis.document = {
    createElement: name => new Node(name),
    createElementNS: (_, name) => new Node(name),
  };
  try {
    const container = new Node('div');
    const history = [0, 1, 2].map((index) => ({
      date: `2026-11-0${index + 1}`, score: 20 + index, evidenceWeight: 75,
      checks: [
        { id: 'volume', title: 'Volumen', progress: index === 1 ? null : index === 2 ? 0 : 40, weight: 25, available: index !== 1 },
        { id: 'technique', title: 'Técnica', progress: null, weight: 5, available: false },
      ],
    }));
    readinessTrendChart(container, history, 'day', 'volume');
    const [svg, dateLabel, popup] = container.children;
    const [popupHeader, navigation, detail] = popup.children;
    const path = svg.children.find(node => node.attributes.class === 'readiness-line');
    assert.equal((path.attributes.d.match(/M/g) ?? []).length, 2);
    const points = svg.children.filter(node => node.attributes.class === 'readiness-point');
    assert.equal(points.length, 2);
    assert.ok(!popup.open);
    points[0].events.click();
    assert.equal(popup.open, true);
    assert.equal(popupHeader.children[0].textContent, 'Desglose de preparación');
    assert.match(navigation.children[1].textContent, /1 de noviembre de 2026/);
    assert.equal(detail.children[0].children[0].children[1].textContent, '20%');
    const [volume, technique] = detail.children[2].children;
    assert.equal(volume.children[0].children[1].textContent, '40%');
    assert.equal(volume.children[2].textContent, 'Aporta 10 de 25 puntos');
    assert.equal(volume.children[1].attributes['aria-valuenow'], '40');
    assert.match(volume.className, /is-selected/);
    assert.equal(technique.children[0].children[1].textContent, 'Sin datos');
    assert.equal(technique.children[2].textContent, 'Sin datos · hasta 5 puntos');
    assert.equal(technique.children[1].attributes['aria-valuetext'], 'Sin datos');
    assert.equal(navigation.children[0].disabled, true);
    navigation.children[2].events.click();
    assert.match(navigation.children[1].textContent, /2 de noviembre de 2026/);
    assert.equal(detail.children[2].children[0].children[0].children[1].textContent, 'Sin datos');
    navigation.children[2].events.click();
    assert.equal(detail.children[2].children[0].children[0].children[1].textContent, '0%');
    assert.equal(detail.children[2].children[0].children[2].textContent, 'Aporta 0 de 25 puntos');
    assert.equal(navigation.children[2].disabled, true);
    navigation.children[0].events.click();
    navigation.children[0].events.click();
    assert.match(navigation.children[1].textContent, /1 de noviembre de 2026/);
    popup.events.keydown({ key: 'Escape', preventDefault() {} });
    assert.equal(popup.open, false);
    points[0].events.click();
    popupHeader.children[1].events.click();
    assert.equal(popup.open, false);
    const dateSelector = dateLabel.children[0];
    dateSelector.value = '2026-11-02';
    dateSelector.events.change();
    assert.equal(popup.open, true);
    assert.match(navigation.children[1].textContent, /2 de noviembre de 2026/);
    assert.equal(detail.children[2].children[0].children[0].children[1].textContent, 'Sin datos');
    readinessTrendChart(container, history, 'day', 'overall');
    assert.equal(container.children[0].children.filter(node => node.attributes.class === 'readiness-point').length, 3);
    readinessTrendChart(container, history, 'week', 'overall');
    assert.equal(container.children[0].children.filter(node => node.attributes.class === 'readiness-point').length, 2);
    const many = Array.from({ length: 120 }, (_, index) => ({
      ...history[0], date: dateKey(new Date(2026, 0, index + 1)),
    }));
    readinessTrendChart(container, many, 'day', 'overall');
    assert.equal(container.children[0].children.filter(node => node.attributes.class === 'readiness-point').length, 120);
  } finally { globalThis.document = previous; }
});

test('compact correlation chart hides self-correlations and mirrored pairs', () => {
  const previous = globalThis.document;
  globalThis.document = {
    createElement: name => new Node(name),
    createTextNode: text => ({ textContent: text }),
  };
  try {
    const container = new Node('div');
    const metrics = [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }];
    const rows = Array.from({ length: 5 }, (_, i) => ({ a: i, b: i * 2 }));
    correlationMatrixChart(container, correlationMatrix(rows, metrics), 'Test', { upperTriangle: true });
    const body = container.children[1].children[0].children[1];
    assert.equal(body.children[0].children[2].textContent, '1.00');
    assert.equal(body.children[1].children[1].className, 'correlation-redundant');
    assert.equal(body.children[0].children[1].className, 'correlation-redundant');
  } finally { globalThis.document = previous; }
});

test('personal best pace chart labels every target distance, including missing records', () => {
  const previous = globalThis.document;
  globalThis.document = {
    createElement: name => new Node(name),
    createElementNS: (_, name) => new Node(name),
  };
  try {
    const container = new Node('div');
    const rows = [40, 50, 80, 100].map(distance => ({ distance }));
    rows[1].entry = { id: 'a', name: 'Swim', date: '2026-01-01', pace: 100 };
    recordPaceChart(container, rows);
    const svg = container.children[0];
    assert.deepEqual(svg.children.filter(node => node.name === 'text' && ['40', '50', '80', '100'].includes(node.textContent))
      .map(node => node.textContent), ['40', '50', '80', '100']);
    assert.equal(svg.children.filter(node => node.name === 'a').length, 1);
    recordPaceChart(container, rows.map(({ distance }) => ({ distance })));
    assert.match(container.children[1].textContent, /40, 50, 80, 100/);
  } finally {
    globalThis.document = previous;
  }
});

test('personal best trend smooths the last three recorded periods and needs two periods', () => {
  const previous = globalThis.document;
  globalThis.document = {
    createElement: name => new Node(name),
    createElementNS: (_, name) => new Node(name),
  };
  try {
    const container = new Node('div');
    const rows = [100, 160, 130, 190].map((value, index) => {
      const entry = { id: String(index), name: 'Swim', date: `2026-0${index + 1}-01`, value };
      return { date: entry.date, entry, best: { ...entry, value: 100 } };
    });
    recordHistoryChart(container, rows.slice(0, 1), '100m freestyle', 'month');
    assert.equal(container.children[0].children.filter(node => node.attributes.class === 'record-history-trend').length, 0);
    recordHistoryChart(container, rows, '100m freestyle', 'month');
    const trend = container.children[0].children.find(node => node.attributes.class === 'record-history-trend');
    assert.equal(trend.attributes['stroke-dasharray'], '6 5');
    assert.match(trend.attributes.d, /^M[\d.]+,[\d.]+ Q/);
    const lastY = Number(trend.attributes.d.match(/([\d.]+),([\d.]+)$/)[2]);
    const expectedY = 215 - (160 - 89.2) / 111.6 * 195;
    assert.ok(Math.abs(lastY - expectedY) < 1e-8);
    recordHistoryChart(container, rows.slice(0, 2), '100m freestyle', 'week');
    assert.ok(container.children[0].children.some(node => node.attributes.class === 'record-history-trend'));
  } finally {
    globalThis.document = previous;
  }
});
