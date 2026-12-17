import test from 'node:test';
import assert from 'node:assert/strict';
import { trainingDiagnosis } from './diagnosis.mjs';

const asOf = new Date('2026-12-17T12:00:00');
const session = (daysAgo, distance, extra = {}) => {
  const date = new Date(2026, 11, 17 - daysAgo, 8);
  return { id: `s${daysAgo}-${distance}`, date: date.toISOString().slice(0, 19), type: 'pool', distance, movingTime: distance * 1.3,
    elapsedTime: distance * 1.5, dps: 1.1, spm: 30, tempo: 2, swolf: 40, ...extra };
};

test('diagnosis flags an overload spike, missing rest days and a long streak', () => {
  const activities = [9, 14, 20].map(age => session(age, 1500)).concat([0, 1, 2, 3, 4, 5, 6].map(age => session(age, 3000)));
  const result = trainingDiagnosis(activities, [], asOf);
  const find = title => result.items.find(item => item.title === title);
  assert.equal(result.injury.level, 'high');
  assert.equal(find('Riesgo de sobrecarga').level, 'urgent');
  assert.equal(find('Días de descanso (7 días)').level, 'important');
  assert.equal(find('Días seguidos nadando').value, '7');
  assert.equal(find('Carga semanal').level, 'good');
  assert.equal(find('Volumen en aguas abiertas (28 días)').level, 'urgent');
  assert.ok(result.items.every((item, index) => index === 0 || ['urgent', 'important', 'tip', 'good', 'nodata'].indexOf(result.items[index - 1].level) <= ['urgent', 'important', 'tip', 'good', 'nodata'].indexOf(item.level)));
});

test('diagnosis reports missing data instead of inventing values', () => {
  const result = trainingDiagnosis([], [], asOf);
  assert.equal(result.injury.level, 'low');
  assert.equal(result.items.find(item => item.title === 'Riesgo de sobrecarga').level, 'nodata');
  assert.equal(result.items.find(item => item.title === 'Carga aguda : crónica').value, '--');
});

test('diagnosis compares technique with the previous four weeks', () => {
  const recent = [1, 4, 8, 11].map(age => session(age, 2000, { dps: 0.9, spm: 36 }));
  const earlier = [30, 34, 38, 42].map(age => session(age, 2000, { dps: 1.1, spm: 30 }));
  const result = trainingDiagnosis([...recent, ...earlier], [], asOf);
  const dps = result.items.find(item => item.title === 'Distancia por brazada (DPS)');
  assert.equal(dps.level, 'important');
  assert.match(result.items.find(item => item.title === 'Cadencia (SPM)').detail, /subes cadencia a costa de recorrido/);
});
