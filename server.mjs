import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { connectGarmin, GarminError } from './garmin.mjs';
import { openStore } from './store.mjs';
import { healthRequest, HealthInputError } from './health-api.mjs';
import { importWeightSheet } from './health-import.mjs';

export { loadSwimming, normalizeActivities } from './garmin.mjs';
const origin = 'http://127.0.0.1:8787';
const safeError = error => {
  const allowed = /^(Garmin |FIT |The history |This database |Weekly history )/;
  return allowed.test(error.message) ? error.message : 'Local storage, network or response error. Check the database is writable and try again.';
};

export function createApp(fetcher = fetch, store = openStore(), { keyFile = new URL('.garmin-api-key', import.meta.url) } = {}) {
  let job = { state: 'idle', done: 0, total: 0, errors: [], message: 'Ready to sync.' };
  async function sync(key) {
    try {
      const garmin = await connectGarmin(key, fetcher);
      key = null;
      const history = await garmin.history();
      store.saveHistory(history);
      const pending = store.pending();
      job.total = pending.length;
      job.message = `History saved. Importing ${pending.length} FIT files.`;
      for (const id of pending) {
        try {
          store.saveFit(id, await garmin.fit(id));
        } catch (error) {
          const message = safeError(error);
          const unavailable = error instanceof GarminError && [204, 404].includes(error.status);
          store.markFit(id, unavailable ? 'unavailable' : 'error', message);
          job.errors.push({ id, message });
          console.error(`FIT ${id}: ${message}`);
          if (error instanceof GarminError && [401, 403, 429].includes(error.status)) throw error;
        }
        job.done++;
        job.message = `Imported ${job.done} / ${job.total} FIT files.`;
        await delay(750);
      }
      job.state = job.errors.length ? 'partial' : 'complete';
      job.message = job.errors.length ? 'Sync finished with FIT gaps. Review import warnings; sync again to retry errors.' : 'Sync complete. Your data is saved locally.';
    } catch (error) {
      job.state = 'error';
      job.message = safeError(error);
      console.error(`Sync failed: ${job.message}`);
    }
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    if (req.headers.host !== new URL(origin).host) { json(403, { error: 'Host not allowed. Use http://127.0.0.1:8787.' }); return; }
    try {
      if (req.method === 'GET' && req.url === '/api/data') { json(200, store.data()); return; }
      if (req.method === 'GET' && req.url === '/api/health') { json(200, store.healthData()); return; }
      if (req.method === 'GET' && req.url.startsWith('/api/data?')) {
        const query = new URL(req.url, origin).searchParams;
        const id = query.get('id');
        if (query.size !== 1 || !id || !/^\d+$/.test(id)) { json(400, { error: 'Invalid activity ID.' }); return; }
        const details = store.activityRecords(id);
        if (!details) { json(404, { error: 'Activity not found.' }); return; }
        json(200, details);
        return;
      }
      if (req.method === 'GET' && req.url === '/api/sync') { json(200, job); return; }
      if (req.method === 'POST' && ['/api/sync', '/api/review', '/api/health'].includes(req.url)) {
        if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json') {
          json(403, { error: 'Request not allowed.' }); return;
        }
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (Buffer.byteLength(body) > 4096) { json(413, { error: 'Request too large.' }); return; }
        }
        let data;
        try { data = JSON.parse(body); }
        catch { json(400, { error: 'Invalid JSON.' }); return; }
        if (req.url === '/api/review') {
          if (typeof data?.id !== 'string' || !/^\d+$/.test(data.id) || ![null, 'include', 'exclude'].includes(data.decision)) {
            json(400, { error: 'Invalid activity review.' }); return;
          }
          if (!store.review(data.id, data.decision)) { json(404, { error: 'Activity not found.' }); return; }
          json(200, { saved: true }); return;
        }
        if (req.url === '/api/health' && data?.action === 'weights') {
          try {
            const rows = await importWeightSheet(fetcher);
            store.saveHealthWeights(rows);
            json(200, { rows, saved: rows.length });
          } catch (error) {
            const tlsHint = error.cause?.code === 'SELF_SIGNED_CERT_IN_CHAIN' || error.cause?.code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'
              ? ' A corporate TLS-intercepting proxy may be blocking this request; run "npm start" (uses --use-system-ca) or set NODE_OPTIONS=--use-system-ca.' : '';
            console.error(`Weight import failed: ${error.message}.${tlsHint}`);
            json(502, { error: 'No se pudo importar el peso de la hoja publicada.' });
          }
          return;
        }
        if (job.state === 'running') { json(409, { error: 'A sync is already running.' }); return; }
        let key = data?.apiKey;
        if (key !== undefined && typeof key !== 'string') { json(400, { error: 'Enter a valid API key.' }); return; }
        if (!key?.trim()) {
          try { key = await readFile(keyFile, 'utf8'); }
          catch (error) {
            if (error.code === 'ENOENT') { json(400, { error: 'No hay clave guardada. Configura el archivo local .garmin-api-key.' }); return; }
            console.error('Cannot read the local Garmin API key file.');
            json(500, { error: 'Cannot read the local .garmin-api-key file. Check its permissions.' }); return;
          }
        }
        key = key.trim();
        if (!key || /[\r\n]/.test(key)) { json(400, { error: 'La clave guardada no es válida; revisa .garmin-api-key.' }); return; }
        if (req.url === '/api/health') {
          try {
            const result = await healthRequest(data, key, fetcher);
            if (data.action === 'night') store.saveHealthNight(result);
            else store.saveHealthBlock(result);
            json(200, result);
          }
          catch (error) {
            if (error instanceof HealthInputError) { json(400, { error: error.message }); return; }
            if (error instanceof GarminError) { json(error.status === 429 ? 429 : 502, { error: error.message }); return; }
            console.error('Health request failed.');
            json(502, { error: 'Health: error de red o respuesta inválida.' });
          }
          return;
        }
        if (job.state === 'running') { json(409, { error: 'A sync is already running.' }); return; }
        job = { state: 'running', done: 0, total: 0, errors: [], message: 'Retrieving Garmin history...' };
        void sync(key);
        json(202, job);
        return;
      }
      const files = {
        '/': ['index.html', 'text/html'],
        '/health.html': ['health.html', 'text/html'],
        '/health.js': ['health.js', 'text/javascript'],
        '/health-analytics.mjs': ['health-analytics.mjs', 'text/javascript'],
        '/garmin-auth.mjs': ['garmin-auth.mjs', 'text/javascript'],
        '/health-sync.mjs': ['health-sync.mjs', 'text/javascript'],
        '/calendar.js': ['calendar.js', 'text/javascript'],
        '/app.js': ['app.js', 'text/javascript'],
        '/charts.js': ['charts.js', 'text/javascript'],
        '/analytics.mjs': ['analytics.mjs', 'text/javascript'],
        '/record-insight.mjs': ['record-insight.mjs', 'text/javascript'],
        '/compare.mjs': ['compare.mjs', 'text/javascript'],
        '/diagnosis.mjs': ['diagnosis.mjs', 'text/javascript'],
        '/story.mjs': ['story.mjs', 'text/javascript'],
        '/lago.mjs': ['lago.mjs', 'text/javascript'],
        '/ai-export.mjs': ['ai-export.mjs', 'text/javascript'],
        '/activity.js': ['activity.js', 'text/javascript'],
        '/style.css': ['style.css', 'text/css'],
        '/leaflet.js': ['node_modules/leaflet/dist/leaflet.js', 'text/javascript'],
        '/leaflet.css': ['node_modules/leaflet/dist/leaflet.css', 'text/css'],
        '/leaflet-license.txt': ['node_modules/leaflet/LICENSE', 'text/plain'],
        '/land-10m.json': ['node_modules/world-atlas/land-10m.json', 'application/json'],
        '/topojson-client.js': ['node_modules/topojson-client/dist/topojson-client.min.js', 'text/javascript'],
        '/world-atlas-license.txt': ['node_modules/world-atlas/LICENSE', 'text/plain'],
        '/topojson-license.txt': ['node_modules/topojson-client/LICENSE', 'text/plain'],
      };
      const file = files[req.url];
      if (req.method !== 'GET' || !file) { json(404, { error: 'Route not found.' }); return; }
      const content = await readFile(new URL(file[0], import.meta.url));
      res.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8` });
      res.end(content);
    } catch (error) {
      const message = safeError(error);
      console.error(`Request failed: ${message}`);
      json(500, { error: message });
    }
  });
  server.on('close', () => store.close());
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createApp();
  server.on('error', error => { console.error(`Cannot start dashboard: ${error.message}`); process.exitCode = 1; });
  server.listen(8787, '127.0.0.1', () => console.log(`Swim analytics: ${origin}`));
}
