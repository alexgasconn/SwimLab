import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';

await mkdir('public', { recursive: true });
const html = await readFile('index.html', 'utf8');
await writeFile('public/index.html', html.replace(/<html lang="[^"]+">/, '<html lang="es" data-storage="cloud">'));
for (const file of ['app.js', 'activity.js', 'calendar.js', 'charts.js', 'analytics.mjs', 'record-insight.mjs', 'compare.mjs', 'diagnosis.mjs', 'story.mjs', 'lago.mjs', 'ai-export.mjs', 'garmin-auth.mjs', 'health-sync.mjs', 'style.css']) {
  await copyFile(file, `public/${file}`);
}
const health = await readFile('health.html', 'utf8');
await writeFile('public/health.html', health.replace(/<html lang="[^"]+">/, '<html lang="es" data-storage="cloud">'));
for (const file of ['health.js', 'health-analytics.mjs']) await copyFile(file, `public/${file}`);
for (const [source, target] of [
  ['node_modules/world-atlas/land-10m.json', 'land-10m.json'],
  ['node_modules/topojson-client/dist/topojson-client.min.js', 'topojson-client.js'],
  ['node_modules/world-atlas/LICENSE', 'world-atlas-license.txt'],
  ['node_modules/topojson-client/LICENSE', 'topojson-license.txt'],
  ['node_modules/leaflet/dist/leaflet.js', 'leaflet.js'],
  ['node_modules/leaflet/dist/leaflet.css', 'leaflet.css'],
  ['node_modules/leaflet/LICENSE', 'leaflet-license.txt'],
]) await copyFile(source, `public/${target}`);
