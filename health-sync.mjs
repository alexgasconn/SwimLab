import { dayOffset } from './health-analytics.mjs';

function blockRanges(first, last) {
  const anchor = '2024-01-01';
  const days = Math.round((Date.parse(`${first}T00:00:00Z`) - Date.parse(`${anchor}T00:00:00Z`)) / 86400000);
  const offset = ((days % 28) + 28) % 28;
  const ranges = [];
  for (let from = dayOffset(first, -offset); from <= last; from = dayOffset(from, 28)) {
    const to = [dayOffset(from, 27), last].sort()[0];
    if (to >= first) ranges.push({ from, to });
  }
  return ranges;
}

export async function syncHealth({ request, today, onStatus, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), now = Date.now() }) {
  const saved = await request();
  const blocks = saved.blocks ?? [];
  const errors = [];
  onStatus('Actualizando peso desde Google Sheets…');
  try { await request({ action: 'weights' }); }
  catch (error) { errors.push(`Peso: ${error.message}`); }
  const ranges = blockRanges(dayOffset(today, -364), today);
  for (const [index, range] of ranges.entries()) {
    const cached = blocks.find(block => block.from === range.from && block.to === range.to);
    if (cached && (cached.to < today || now - Date.parse(cached.savedAt) < 6 * 3600000)) continue;
    onStatus(`Salud: ${range.from} – ${range.to} (${index + 1}/${ranges.length})…`);
    for (let attempt = 0; ; attempt++) {
      try { await request({ action: 'block', ...range }); break; }
      catch (error) {
        if (error.status !== 429 || attempt >= 2) throw new Error(`Salud: ${error.message}${errors.length ? `; ${errors.join('; ')}` : ''}`);
        const retrySeconds = Number(/least (\d+) seconds/.exec(error.message)?.[1]) || 30;
        onStatus(`Límite de Garmin; reintentando salud en ${Math.min(retrySeconds, 60)} s…`);
        await wait(Math.min(retrySeconds, 60) * 1000);
      }
    }
    await wait(400);
  }
  return errors;
}
