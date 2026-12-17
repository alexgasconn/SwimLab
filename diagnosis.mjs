import { localDate, strokeMix } from './analytics.mjs';

const dayMs = 86400000;
const dayIndex = date => Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / dayMs);
const es = (value, digits = 1) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: digits }).format(value);
const mean = values => {
  const valid = values.filter(Number.isFinite);
  return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null;
};
const median = values => {
  const valid = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!valid.length) return null;
  const middle = Math.floor(valid.length / 2);
  return valid.length % 2 ? valid[middle] : (valid[middle - 1] + valid[middle]) / 2;
};
const percentChange = (now, before) => now != null && before ? (now - before) / Math.abs(before) * 100 : null;
const signed = (value, digits = 0) => `${value >= 0 ? '+' : '−'}${es(Math.abs(value), digits)}`;
const strokeNames = { freestyle: 'Crol', backstroke: 'Espalda', breaststroke: 'Braza', butterfly: 'Mariposa', other: 'Sin clasificar' };
const rank = { urgent: 0, important: 1, tip: 2, good: 3, nodata: 4 };

export function trainingDiagnosis(activities, lengths = [], asOf = new Date(), dashboard = null) {
  const today = dayIndex(asOf);
  const rows = activities.filter(a => ['pool', 'open_water'].includes(a.type) && a.distance > 0
    && !Number.isNaN(localDate(a.date).getTime()) && localDate(a.date) <= asOf)
    .map(a => ({ ...a, age: today - dayIndex(localDate(a.date)) }));
  const within = (from, to) => rows.filter(a => a.age >= from && a.age < to);
  const km = list => list.reduce((sum, a) => sum + a.distance / 1000, 0);
  const last7 = within(0, 7), last28 = within(0, 28), previous21 = within(7, 28), previous28 = within(28, 56);
  const items = [];
  const add = (area, level, title, value, target, detail) => items.push({ area, level, title, value, target, detail });

  const weekKm = km(last7), monthKm = km(last28);
  const weekTarget = dashboard?.week?.targetKm ?? null;
  add('Carga', weekKm >= 20 ? 'good' : weekKm >= 14 ? 'tip' : weekKm >= 8 ? 'important' : 'urgent', 'Carga semanal',
    `${es(weekKm)} km`, '20 km / 7 días',
    `${last7.length} sesiones en los últimos 7 días${weekTarget != null ? `; el plan de esta semana pide ${es(weekTarget)} km (${es(dashboard.week.actualKm)} hechos)` : ''}.`);
  const monthTarget = 70;
  add('Carga', monthKm >= monthTarget ? 'good' : monthKm >= monthTarget * 0.75 ? 'tip' : monthKm >= monthTarget * 0.5 ? 'important' : 'urgent',
    'Carga mensual', `${es(monthKm)} km`, `${monthTarget} km / 28 días`,
    monthKm >= monthTarget ? 'Volumen mensual en línea con la base que pide el objetivo.' : `Te faltan ${es(monthTarget - monthKm)} km en 28 días para la referencia.`);

  const ratio = last28.length >= 3 && monthKm > 0 ? weekKm / (monthKm / 4) : null;
  if (ratio == null) add('Carga', 'nodata', 'Carga aguda : crónica', '--', '0,8–1,3', 'Hacen falta al menos 3 sesiones en 28 días.');
  else add('Carga', ratio > 1.5 ? 'urgent' : ratio > 1.3 ? 'important' : ratio < 0.8 ? 'tip' : 'good', 'Carga aguda : crónica', es(ratio, 2), '0,8–1,3',
    ratio > 1.3 ? 'Tu última semana supera con claridad tu base de 4 semanas: consolida antes de subir más.'
      : ratio < 0.8 ? 'Tu última semana queda por debajo de tu base: hay margen para subir de forma gradual.' : 'Tu semana está alineada con la base de las últimas 4 semanas.');

  const baseWeek = previous21.length ? km(previous21) / 3 : null;
  const ramp = percentChange(weekKm, baseWeek);
  if (ramp == null) add('Carga', 'nodata', 'Progresión semanal', '--', '≤ +30 %', 'No hay semanas previas comparables.');
  else add('Carga', ramp > 50 ? 'urgent' : ramp > 30 ? 'important' : ramp > 15 ? 'tip' : 'good', 'Progresión semanal', `${signed(ramp)} %`, '≤ +30 %',
    `Frente a tu media de las 3 semanas anteriores (${es(baseWeek)} km/semana).`);

  const trainedDays = new Set(rows.map(a => a.age));
  const restDays = 7 - [...trainedDays].filter(age => age < 7).length;
  add('Recuperación', restDays === 0 ? 'important' : restDays >= 5 ? 'tip' : 'good', 'Días de descanso (7 días)', `${restDays}`, '1–3',
    restDays === 0 ? 'Has nadado cada día: programa al menos un día libre o muy suave.'
      : restDays >= 5 ? 'Con tan pocos días de entrenamiento la constancia pesa más que el volumen de cada sesión.' : 'Distribución de descanso razonable.');
  let streak = 0;
  if (trainedDays.has(0) || trainedDays.has(1)) for (let age = trainedDays.has(0) ? 0 : 1; trainedDays.has(age); age++) streak++;
  add('Recuperación', streak >= 6 ? 'urgent' : streak >= 4 ? 'important' : 'good', 'Días seguidos nadando', `${streak}`, '≤ 3',
    streak >= 4 ? 'Una racha larga sin día libre acumula fatiga en hombros; intercala descanso o técnica suave.' : 'Sin racha larga de entrenamiento.');
  const sinceLast = rows.length ? Math.min(...rows.map(a => a.age)) : null;
  if (sinceLast != null) add('Recuperación', sinceLast >= 7 ? 'important' : sinceLast >= 4 ? 'tip' : 'good', 'Días desde la última sesión',
    `${sinceLast}`, '≤ 3', sinceLast >= 4 ? 'Una pausa larga resta sensaciones en el agua; retoma con una sesión cómoda.' : 'Sigues activo.');

  const longestRecent = last7.length ? Math.max(...last7.map(a => a.distance / 1000)) : 0;
  const longestBase = previous21.length ? Math.max(...previous21.map(a => a.distance / 1000)) : 0;
  const spike = longestBase ? longestRecent / longestBase : null;
  const factors = [];
  let score = 0;
  if (ratio != null && ratio > 1.5) { score += 3; factors.push(`carga aguda:crónica de ${es(ratio, 2)}`); }
  else if (ratio != null && ratio > 1.3) { score += 2; factors.push(`carga aguda:crónica de ${es(ratio, 2)}`); }
  if (ramp != null && ramp > 30) { score += 2; factors.push(`semana ${signed(ramp)} % sobre tu media`); }
  else if (ramp != null && ramp > 15) { score += 1; factors.push(`semana ${signed(ramp)} % sobre tu media`); }
  if (streak >= 6) { score += 2; factors.push(`${streak} días seguidos`); }
  else if (streak >= 4) { score += 1; factors.push(`${streak} días seguidos`); }
  if (spike != null && spike > 1.5) { score += 2; factors.push(`sesión de ${es(longestRecent)} km, ${es((spike - 1) * 100, 0)} % más larga que tu máximo previo`); }
  else if (spike != null && spike > 1.3) { score += 1; factors.push(`sesión ${es((spike - 1) * 100, 0)} % más larga que tu máximo previo`); }
  const level = score >= 4 ? 'high' : score >= 2 ? 'moderate' : 'low';
  const injury = { score, level, factors };
  if (last28.length < 3) add('Riesgo de lesión', 'nodata', 'Riesgo de sobrecarga', '--', 'Bajo', 'Faltan sesiones recientes para estimarlo.');
  else add('Riesgo de lesión', level === 'high' ? 'urgent' : level === 'moderate' ? 'important' : 'good', 'Riesgo de sobrecarga',
    level === 'high' ? 'Alto' : level === 'moderate' ? 'Moderado' : 'Bajo', 'Bajo',
    factors.length ? `Señales: ${factors.join('; ')}. Estimación orientativa por volumen, no un diagnóstico; si notas dolor de hombro, descansa.`
      : 'Sin picos de volumen, rachas ni cambios bruscos de carga.');

  const pool = recent => recent.filter(a => a.type === 'pool' && a.distance >= 500);
  const pool28 = pool(last28), poolBefore = pool(previous28);
  const metric = (list, key) => mean(list.map(a => a[key]));
  const trend = key => percentChange(metric(pool28, key), metric(poolBefore, key));
  const dps = metric(pool28, 'dps'), spm = metric(pool28, 'spm'), tempo = metric(pool28, 'tempo'), swolf = metric(pool28, 'swolf');
  const dpsTrend = trend('dps'), spmTrend = trend('spm');
  if (dps == null) add('Técnica', 'nodata', 'Distancia por brazada (DPS)', '--', '', 'Sin brazadas registradas en piscina en los últimos 28 días.');
  else add('Técnica', dpsTrend != null && dpsTrend <= -3 ? 'important' : 'good', 'Distancia por brazada (DPS)', `${es(dps, 2)} m`,
    'Estable o al alza', dpsTrend == null ? 'Sin periodo anterior para comparar.'
      : `${signed(dpsTrend, 1)} % frente a las 4 semanas anteriores${dpsTrend <= -3 ? ': acortas la brazada; trabaja deslizamiento y agarre antes de añadir volumen.' : '.'}`);
  if (spm != null) add('Técnica', spmTrend != null && Math.abs(spmTrend) >= 8 ? 'tip' : 'good', 'Cadencia (SPM)', `${es(spm, 1)} brazadas/min`, 'Estable',
    spmTrend == null ? 'Sin periodo anterior para comparar.'
      : `${signed(spmTrend, 1)} % frente a las 4 semanas anteriores${dpsTrend != null && spmTrend > 3 && dpsTrend < -2 ? ': subes cadencia a costa de recorrido por brazada.' : '.'}`);
  const tempoVariation = pool28.length >= 4 ? (() => {
    const values = pool28.map(a => a.tempo).filter(Number.isFinite);
    const average = mean(values);
    return values.length >= 4 && average ? Math.sqrt(mean(values.map(value => (value - average) ** 2))) / average * 100 : null;
  })() : null;
  if (tempo != null) add('Técnica', tempoVariation != null && tempoVariation > 8 ? 'tip' : 'good', 'Tempo de brazada', `${es(tempo, 2)} s/brazada`,
    'Constante entre sesiones', tempoVariation == null ? 'Aún no hay suficientes sesiones para medir su regularidad.'
      : `Varía un ${es(tempoVariation, 1)} % entre sesiones${tempoVariation > 8 ? ': entrena con metrónomo de ritmo para fijar una cadencia repetible.' : ': buena regularidad.'}`);
  if (swolf != null) {
    const swolfTrend = trend('swolf');
    add('Técnica', swolfTrend != null && swolfTrend >= 5 ? 'important' : 'good', 'SWOLF', es(swolf, 0), 'A la baja',
      swolfTrend == null ? 'Sin periodo anterior para comparar.' : `${signed(swolfTrend, 1)} % frente a las 4 semanas anteriores.`);
  }
  const technique = dashboard?.readiness?.technique;
  if (technique?.paceFade != null) {
    const worst = Math.max(technique.paceFade, technique.dpsLoss ?? 0);
    add('Técnica', worst > 10 ? 'important' : worst > 5 ? 'tip' : 'good', 'Fatiga dentro de la serie', `${es(technique.paceFade, 1)} % ritmo · ${es(technique.dpsLoss ?? 0, 1)} % DPS`, '≤ 5 %',
      worst > 5 ? 'Pierdes ritmo o recorrido hacia el final de las series de crol: alarga las series poco a poco con el mismo ritmo.' : 'Mantienes ritmo y recorrido durante las series largas.');
  }

  const long = last28.filter(a => a.distance >= 1500 && a.movingTime > 0 && a.elapsedTime > 0);
  const movingRatio = long.length >= 3 ? median(long.map(a => a.movingTime / a.elapsedTime)) : null;
  const lowRatio = long.filter(a => a.movingTime / a.elapsedTime < 0.7).length;
  if (movingRatio == null) add('Continuidad', 'nodata', 'Proporción en movimiento', '--', '≥ 70 %', 'Hacen falta 3 sesiones de 1,5 km o más con tiempos válidos.');
  else add('Continuidad', movingRatio >= 0.7 ? 'good' : movingRatio >= 0.55 ? 'tip' : 'important', 'Proporción en movimiento', `${es(movingRatio * 100, 0)} %`, '≥ 70 %',
    `${lowRatio} de ${long.length} sesiones largas quedan por debajo del 70 %${movingRatio < 0.7 ? ': acorta los descansos entre series o enlaza bloques más largos.' : '.'}`);

  const mix = strokeMix(pool28, lengths.filter(length => pool28.some(a => a.id === length.activityId)));
  if (mix.total > 0) {
    const share = Object.fromEntries(mix.strokes.map(item => [item.stroke, item.percentage ?? 0]));
    const crawl = share.freestyle ?? 0;
    add('Estilos', crawl >= 65 ? 'good' : crawl >= 50 ? 'tip' : 'important', 'Crol sobre el total', `${es(crawl, 0)} %`, '≥ 65 %',
      `Reparto: ${mix.strokes.filter(item => item.percentage > 0.5).sort((a, b) => b.percentage - a.percentage)
        .map(item => `${strokeNames[item.stroke]} ${es(item.percentage, 0)} %`).join(' · ')}${crawl < 65 ? '. La carrera es en crol: sube su peso en las series principales.' : '.'}`);
    if ((share.other ?? 0) > 15) add('Estilos', 'tip', 'Largos sin clasificar', `${es(share.other, 0)} %`, '< 10 %', 'Hay muchos largos sin estilo reconocido; revisa que el reloj los clasifique.');
  } else add('Estilos', 'nodata', 'Crol sobre el total', '--', '≥ 65 %', 'Sin largos FIT clasificados en los últimos 28 días.');

  const openWaterKm = km(last28.filter(a => a.type === 'open_water'));
  const share = monthKm ? openWaterKm / monthKm * 100 : null;
  if (share != null) add('Aguas abiertas', share >= 35 ? 'good' : share >= 15 ? 'important' : 'urgent', 'Volumen en aguas abiertas (28 días)', `${es(share, 0)} %`, '≥ 35 %',
    share >= 35 ? 'Buen peso de entrenamiento en el entorno de la carrera.' : `Cambia ${es(monthKm * 0.35 - openWaterKm)} km de piscina por aguas abiertas en 28 días para llegar al 35 %.`);
  const margin = dashboard?.openWater?.paceMargin;
  if (margin != null) add('Aguas abiertas', margin < 0 ? 'urgent' : margin < 10 ? 'important' : 'good', 'Ritmo OW frente al corte', `${signed(margin, 0)} s/100 m`, '≥ +10 s',
    margin < 10 ? 'Tu ritmo en aguas abiertas deja poco margen sobre el corte de 2:34.' : 'Nadas por debajo del ritmo de corte con margen.');

  const distances = last28.map(a => a.distance);
  const variation = distances.length >= 6 ? Math.sqrt(mean(distances.map(value => (value - mean(distances)) ** 2))) / mean(distances) * 100 : null;
  const sessionsPerWeek = last28.length / 4;
  add('Carga', sessionsPerWeek >= 3 ? 'good' : sessionsPerWeek >= 2 ? 'tip' : 'important', 'Frecuencia semanal', `${es(sessionsPerWeek, 1)} sesiones`, '≥ 3',
    sessionsPerWeek >= 3 ? 'Constancia suficiente para progresar.' : 'Con menos de 3 sesiones semanales cuesta consolidar la carga.');
  if (variation != null) add('Carga', variation < 20 ? 'tip' : 'good', 'Variedad de sesiones', `${es(variation, 0)} %`, '≥ 20 %',
    variation < 20 ? 'Casi todas tus sesiones miden lo mismo: incluye una tirada larga y otra más corta de calidad.' : 'Combinas sesiones largas y cortas.');

  items.sort((a, b) => rank[a.level] - rank[b.level]);
  const summary = { urgent: 0, important: 0, tip: 0, good: 0, nodata: 0 };
  for (const item of items) summary[item.level]++;
  return { items, summary, injury };
}
