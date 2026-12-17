import test from 'node:test';
import assert from 'node:assert/strict';
import { renderActivity } from './activity.js';
import { personalBests } from './analytics.mjs';

class Element {
  constructor(name) {
    this.name = name;
    this.children = [];
    this.attributes = {};
    this.dataset = {};
    this.style = { setProperty() {} };
    this.events = {};
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, callback) { this.events[name] = callback; }
  focus() {}
  get value() { return this._value ?? (this.name === 'select' ? this.children[0]?.value : ''); }
  set value(value) { this._value = value; }
}

const descendants = element => [element, ...(element.children ?? []).flatMap(descendants)];
const byText = (root, text) => descendants(root).find(item => item.textContent === text);
const labeledSelect = (root, text) => byText(root, text).children.find(item => item.name === 'select');

test('activity shows current top five, ordered sets, set-filtered charts and grouped exact lengths', () => {
  const previousDocument = globalThis.document, previousNode = globalThis.Node;
  globalThis.Node = Element;
  globalThis.document = {
    createElement: name => new Element(name),
    createElementNS: (_, name) => new Element(name),
    createTextNode: text => ({ textContent: text }),
  };
  try {
    const activity = { id: 'a', name: 'Swim', date: '2026-01-01', type: 'pool', distance: 75,
      poolLength: 25, lengths: 3, movingTime: 75, elapsedTime: 85, pace: 100 };
    const lengths = [
      { active: true, duration: 25, distance: 25, strokes: 10, stroke: 'freestyle' },
      { active: true, duration: 25, distance: 25, strokes: 10, stroke: 'freestyle' },
      { active: false, duration: 10 },
      { active: true, duration: 25, distance: 25, strokes: 10, stroke: 'freestyle' },
    ].map((row, sequence) => ({ ...row, activityId: 'a', sequence, start: sequence * 25 }));
    const dataset = { activities: [activity], lengths, routePoints: [] };
    const results = personalBests(dataset.activities, lengths, Infinity);
    const container = new Element('div');
    renderActivity(container, activity, dataset, { records: [] }, { personalBestResults: results, inRecordScope: true });
    assert.ok(byText(container, '#1 · 50m freestyle · 0m 50s'));
    assert.ok(byText(container, '50 – 25 m'));
    const charts = labeledSelect(container, 'Gráficas por serie ');
    const paceChart = () => descendants(container).find(item => item.name === 'svg' && item.attributes['aria-label']?.startsWith('Ritmo /100 m versus'));
    assert.match(paceChart().attributes['aria-label'], /3 recorded values/);
    charts.value = '2';
    charts.events.change();
    assert.match(paceChart().attributes['aria-label'], /1 recorded values/);
    const technique = labeledSelect(container, 'Serie ');
    technique.value = '2';
    technique.events.change();
    assert.ok(byText(container, '1 largos de freestyle a 25 m. Los gráficos conservan el índice original; los huecos son largos de otros estilos.'));
    const grouping = labeledSelect(container, 'Vista de datos ');
    grouping.value = 'sets';
    grouping.events.change();
    assert.ok(descendants(container).some(item => item.name === 'summary' && item.textContent === 'Serie 1 · 50 m · 2 largos'));
    assert.ok(descendants(container).some(item => item.name === 'summary' && item.textContent === 'Serie 2 · 25 m · 1 largos'));
    assert.ok(byText(container, 'Descanso registrado · 0m 10s'));
    grouping.value = 'lengths';
    grouping.events.change();
    assert.equal(descendants(container).some(item => item.name === 'summary' && item.textContent === 'Serie 1 · 50 m · 2 largos'), false);

    renderActivity(container, activity, dataset, { records: [] }, { personalBestResults: results, inRecordScope: false });
    assert.ok(byText(container, 'Esta actividad no está incluida en los filtros actuales de Personal bests; no se puede evaluar su posición.'));
    assert.equal(byText(container, '#1 · 50m freestyle · 0m 50s'), undefined);
  } finally {
    globalThis.document = previousDocument;
    globalThis.Node = previousNode;
  }
});

test('top five excludes sixth place and handles missing lengths', () => {
  const previousDocument = globalThis.document, previousNode = globalThis.Node;
  globalThis.Node = Element;
  globalThis.document = {
    createElement: name => new Element(name),
    createElementNS: (_, name) => new Element(name),
    createTextNode: text => ({ textContent: text }),
  };
  try {
    const activities = Array.from({ length: 6 }, (_, index) => ({
      id: String(index), name: 'Swim', date: '2026-01-01', type: 'open_water',
      distance: 1000, movingTime: 1000 + index * 10, elapsedTime: 1100, pace: 100 + index,
    }));
    const dataset = { activities, lengths: [], routePoints: [] };
    const results = personalBests(activities, [], Infinity);
    const container = new Element('div');
    renderActivity(container, activities[4], dataset, { records: [] }, { personalBestResults: results, inRecordScope: true });
    assert.ok(byText(container, '#5 · 1000m open water · 17m 20s'));
    renderActivity(container, activities[5], dataset, { records: [] }, { personalBestResults: results, inRecordScope: true });
    assert.ok(byText(container, 'Ningún esfuerzo de esta sesión aparece en el top 5 con los datos y filtros actuales.'));
  } finally {
    globalThis.document = previousDocument;
    globalThis.Node = previousNode;
  }
});
