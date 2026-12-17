import test from 'node:test';
import assert from 'node:assert/strict';
import { renderActivity } from './activity.js';
import { activityAnalysis, personalBests } from './analytics.mjs';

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
    ].map((row, sequence) => ({ ...row, activityId: 'a', sequence, start: sequence === 1 ? 24 : sequence * 25 }));
    const dataset = { activities: [activity], lengths, routePoints: [] };
    assert.ok(activityAnalysis(activity, lengths, []).warnings.some(warning => warning.includes('FIT length intervals overlap')));
    const results = personalBests(dataset.activities, lengths.map(row => ({ ...row, start: row.sequence * 25 })), Infinity);
    const container = new Element('div');
    renderActivity(container, activity, dataset, { records: [] }, { personalBestResults: results, inRecordScope: true });
    assert.ok(byText(container, '🥇'));
    assert.ok(descendants(container).some(item => item.attributes['aria-label'] === '50 m · Crol: puesto 1, 0m 50s'));
    const setButton = descendants(container).find(item => item.attributes['aria-label'] === 'Ver serie 2: 25 metros, 1 largos');
    assert.ok(setButton);
    setButton.events.click();
    assert.equal(byText(container, 'Series y largos').attributes['aria-selected'], 'true');
    assert.ok(byText(container, 'Serie 2 · 25 m'));
    const charts = labeledSelect(container, 'Serie ');
    const paceChart = () => descendants(container).find(item => item.name === 'svg' && item.attributes['aria-label']?.startsWith('Ritmo /100 m versus'));
    assert.match(paceChart().attributes['aria-label'], /1 recorded values/);
    charts.value = 'all';
    charts.events.change();
    assert.match(paceChart().attributes['aria-label'], /3 recorded values/);
    charts.value = '2';
    charts.events.change();
    assert.match(paceChart().attributes['aria-label'], /1 recorded values/);
    const metric = labeledSelect(container, 'Métrica ');
    metric.value = 'spl';
    metric.events.change();
    assert.ok(descendants(container).some(item => item.name === 'svg'
      && item.attributes['aria-label']?.startsWith('Brazadas / largo versus') && item.attributes['aria-label'].includes('1 recorded values')));
    const technique = descendants(container).filter(item => item.textContent === 'Serie ' && item.name === 'label')[1].children.find(item => item.name === 'select');
    technique.value = '2';
    technique.events.change();
    assert.ok(byText(container, '1 largos de crol a 25 m. Los gráficos conservan el índice original; los huecos son largos de otros estilos.'));
    const evolution = labeledSelect(container, 'Evolución de ');
    evolution.value = 'tempo';
    evolution.events.change();
    assert.ok(byText(container, 'Evolución · Tempo'));
    technique.value = 'all';
    technique.events.change();
    assert.equal(evolution.value, 'tempo');
    assert.ok(byText(container, 'Evolución · Tempo'));
    const relation = labeledSelect(container, 'Relación ');
    relation.value = 'heartRate:pace';
    relation.events.change();
    assert.ok(byText(container, 'FC ↔ ritmo'));
    assert.ok(byText(container, 'Ritmo frente a otras sesiones'));
    const grouping = labeledSelect(container, 'Vista de datos ');
    grouping.value = 'sets';
    grouping.events.change();
    assert.ok(descendants(container).some(item => item.name === 'h4' && item.textContent === 'Serie 1 · 50 m · 2 largos'));
    assert.ok(descendants(container).some(item => item.name === 'h4' && item.textContent === 'Serie 2 · 25 m · 1 largos'));
    assert.ok(byText(container, 'Descanso registrado · 0m 10s'));
    grouping.value = 'lengths';
    grouping.events.change();
    assert.equal(descendants(container).some(item => item.name === 'h4' && item.textContent === 'Serie 1 · 50 m · 2 largos'), false);
    assert.equal(descendants(container).some(item => String(item.textContent ?? '').includes('FIT length intervals overlap')), false);
    assert.equal(descendants(container).some(item => String(item.textContent ?? '').includes('usable active lengths')), false);

    renderActivity(container, activity, dataset, { records: [] }, { personalBestResults: results, inRecordScope: false });
    assert.ok(byText(container, 'Esta actividad no está incluida en los filtros actuales de Personal bests; no se puede evaluar su posición.'));
    assert.equal(byText(container, '🥇'), undefined);
    renderActivity(container, activity, dataset, { records: [], error: 'Fallo de lectura' }, { personalBestResults: results, inRecordScope: true });
    assert.ok(descendants(container).some(item => String(item.textContent ?? '').includes('No se pudieron cargar los sensores: Fallo de lectura')));
    const incomplete = { ...dataset, lengths: [{ ...lengths[0], duration: null }] };
    renderActivity(container, { ...activity, fitStatus: 'error', fitError: 'FIT inválido' }, incomplete, { records: [] });
    assert.ok(descendants(container).some(item => String(item.textContent ?? '').includes('No se pudo importar el archivo FIT: FIT inválido')));
    assert.ok(descendants(container).some(item => String(item.textContent ?? '').includes('largos no tienen distancia o tiempo válido')));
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
    for (const [index, medal] of ['🥇', '🥈', '🥉', '#4', '#5'].entries()) {
      renderActivity(container, activities[index], dataset, { records: [] }, { personalBestResults: results, inRecordScope: true });
      assert.ok(byText(container, medal));
      assert.ok(descendants(container).some(item => item.attributes['aria-label']?.startsWith(`1000 m · Aguas abiertas: puesto ${index + 1},`)));
    }
    renderActivity(container, activities[5], dataset, { records: [] }, { personalBestResults: results, inRecordScope: true });
    assert.ok(byText(container, 'Ningún esfuerzo de esta sesión aparece en el top 5 con los datos y filtros actuales.'));
  } finally {
    globalThis.document = previousDocument;
    globalThis.Node = previousNode;
  }
});
