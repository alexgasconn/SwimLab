import test from 'node:test';
import assert from 'node:assert/strict';
import { recordHistoryChart, recordPaceChart, openWaterPaceChart } from './charts.js';

class Node {
  constructor(name) { this.name = name; this.children = []; this.attributes = {}; this.style = {}; }
  setAttribute(key, value) { this.attributes[key] = value; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
}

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
