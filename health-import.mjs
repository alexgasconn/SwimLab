export const defaultWeightSheetUrl = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQHBxexfNwpTBj3uAfTsa-3Y3ZUK7d88pfQBroQdkVtHHABVCvoWVsQdim3MtbQjOCgGukDvqiO3hOB/pub?output=csv&gid=0';

export function parseCsv(text) {
  const rows = [];
  let row = [], value = '', quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') { value += '"'; index++; }
      else quoted = !quoted;
    } else if (char === ',' && !quoted) {
      row.push(value);
      value = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[index + 1] === '\n') index++;
      row.push(value);
      if (row.some(cell => cell.trim())) rows.push(row);
      row = [];
      value = '';
    } else value += char;
  }
  row.push(value);
  if (row.some(cell => cell.trim())) rows.push(row);
  return rows;
}

const normalizedHeader = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();
function parseDate(value) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const [, day, month, year] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date.toISOString().slice(0, 10) : null;
}
function parseWeight(value) {
  const raw = value.trim().replace(/\s*kg$/i, '');
  const normalized = raw.includes(',')
    ? raw.replace(/\./g, '').replace(',', '.')
    : raw;
  const number = Number(normalized);
  return Number.isFinite(number) && number > 20 && number < 500 ? number : null;
}

export function parseWeightSheet(csv) {
  const rows = parseCsv(csv);
  const headerIndex = rows.findIndex(row => row.some(cell => normalizedHeader(cell) === 'dia')
    && row.some(cell => normalizedHeader(cell) === 'pes'));
  if (headerIndex < 0) throw new Error('La hoja publicada no contiene las columnas "Dia" y "Pes".');
  const dateIndex = rows[headerIndex].findIndex(cell => normalizedHeader(cell) === 'dia');
  const weightIndex = rows[headerIndex].findIndex(cell => normalizedHeader(cell) === 'pes');
  const values = new Map();
  for (const row of rows.slice(headerIndex + 1)) {
    const date = parseDate(row[dateIndex] ?? '');
    const value = parseWeight(row[weightIndex] ?? '');
    if (date && value !== null) values.set(date, { date, value, source: 'google-sheets' });
  }
  if (!values.size) throw new Error('La hoja publicada no contiene filas válidas de fecha y peso.');
  return [...values.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export async function importWeightSheet(fetcher = fetch, url = process.env.HEALTH_WEIGHT_SHEET_URL ?? defaultWeightSheetUrl) {
  const response = await fetcher(url, {
    headers: { Accept: 'text/csv,*/*', 'User-Agent': 'SwimLab Garmin Analytics' },
    signal: AbortSignal.timeout(30000), redirect: 'follow',
  });
  if (!response.ok) throw new Error(`La hoja de peso respondió HTTP ${response.status}.`);
  return parseWeightSheet(await response.text());
}
