import test from 'node:test';
import assert from 'node:assert/strict';
import { syncHealth } from './health-sync.mjs';

test('combined health sync retrieves missing blocks, reuses fresh cache and always refreshes weight', async () => {
  const calls = [], saved = [];
  const now = Date.parse('2026-12-17T12:00:00Z');
  const request = async body => {
    calls.push(body);
    if (!body) return { blocks: saved };
    if (body.action === 'block') saved.push({ ...body, savedAt: new Date(now).toISOString() });
    return {};
  };
  const options = { request, today: '2026-12-17', now, onStatus() {}, wait: async () => {} };
  assert.deepEqual(await syncHealth(options), []);
  const blocks = calls.filter(call => call?.action === 'block');
  assert.equal(blocks.length, 14);
  assert.ok(blocks[0].from <= '2025-12-18');
  assert.equal(blocks.at(-1).to, '2026-12-17');
  calls.length = 0;
  assert.deepEqual(await syncHealth(options), []);
  assert.deepEqual(calls.map(call => call?.action ?? 'saved'), ['saved', 'weights']);
});

test('health sync reports weight failure, retries rate limits and propagates block failures', async () => {
  let attempts = 0;
  const waits = [];
  const request = async body => {
    if (!body) return { blocks: [] };
    if (body.action === 'weights') throw new Error('sheet unavailable');
    attempts++;
    if (attempts === 1) throw Object.assign(new Error('wait at least 3 seconds'), { status: 429 });
    if (attempts === 3) throw new Error('Garmin offline');
    return {};
  };
  await assert.rejects(syncHealth({ request, today: '2026-12-17', onStatus() {}, wait: async ms => waits.push(ms) }),
    /Salud: Garmin offline; Peso: sheet unavailable/);
  assert.deepEqual(waits, [3000, 400]);
});

test('health sync exposes weight failures even when all Garmin blocks succeed', async () => {
  const errors = await syncHealth({
    today: '2026-12-17', onStatus() {}, wait: async () => {},
    request: async body => {
      if (!body) return { blocks: [] };
      if (body.action === 'weights') throw new Error('sheet unavailable');
      return {};
    },
  });
  assert.deepEqual(errors, ['Peso: sheet unavailable']);
});
