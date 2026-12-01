// Escala e estados visuais do mapa territorial.
// Regra central: ausência de registro NÃO é representada como zero.

export const RAMP = ['#d4f0f5', '#9ad9e5', '#55b5c9', '#23809c', '#0d4b6e'];

export const STATUS = Object.freeze({
  WITH_RECORDS: 'with_records',       // há registros para o território nesta consulta
  NO_RECORDS: 'no_records',           // consulta feita, mas nenhum registro exibido para o território
  NOT_QUERIED: 'not_queried',         // ainda não há consulta
  GEOMETRY_PENDING: 'geometry_pending' // malha ainda não carregada
});

export const STATUS_LABEL = {
  [STATUS.WITH_RECORDS]: 'Com registros nesta consulta',
  [STATUS.NO_RECORDS]: 'Sem registro exibido nesta consulta (não equivale a zero)',
  [STATUS.NOT_QUERIED]: 'Consulte os dados para colorir o território',
  [STATUS.GEOMETRY_PENDING]: 'Malha territorial ainda não carregada'
};

export function statusOf({ hasQuery, value, geometryReady = true }) {
  if (!geometryReady) return STATUS.GEOMETRY_PENDING;
  if (!hasQuery) return STATUS.NOT_QUERIED;
  return value > 0 ? STATUS.WITH_RECORDS : STATUS.NO_RECORDS;
}

/**
 * Quebras por quantis sobre valores positivos. Determinístico: mesma entrada,
 * mesma classificação. Com poucos valores, algumas faixas podem ficar vazias.
 */
export function buildScale(values, classes = RAMP.length) {
  const positive = values.filter(value => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (!positive.length) return { thresholds: [], classes, min: 0, max: 0, counts: Array(classes).fill(0) };
  const thresholds = [];
  for (let index = 1; index < classes; index += 1) {
    const position = Math.max(0, Math.floor((index * positive.length) / classes) - 1);
    const threshold = positive[position];
    if (thresholds[thresholds.length - 1] !== threshold) thresholds.push(threshold);
  }
  const scale = {
    thresholds,
    classes,
    min: positive[0],
    max: positive[positive.length - 1],
    counts: Array(thresholds.length + 1).fill(0)
  };
  for (const value of positive) scale.counts[classIndex(value, scale)] += 1;
  return scale;
}

export function classIndex(value, scale) {
  for (let index = 0; index < scale.thresholds.length; index += 1) {
    if (value <= scale.thresholds[index]) return index;
  }
  return scale.thresholds.length;
}

/** Altura de extrusão: territórios sem registro ficam rasos; com registro, crescem com o valor. */
export function heightFor(status, value, scale) {
  if (status !== STATUS.WITH_RECORDS || !scale.max) return 0.006;
  const normalized = Math.min(1, value / scale.max);
  return 0.035 + 0.2 * Math.pow(normalized, 0.7);
}

const DARK_NEUTRAL = {
  [STATUS.NO_RECORDS]: { top: '#41556a', wall: '#2b3a4c' },
  [STATUS.NOT_QUERIED]: { top: '#2a3c51', wall: '#1d2b3c' },
  [STATUS.GEOMETRY_PENDING]: { top: '#26364a', wall: '#1b2838' }
};
const LIGHT_NEUTRAL = {
  [STATUS.NO_RECORDS]: { top: '#c9d6df', wall: '#94a8b6' },
  [STATUS.NOT_QUERIED]: { top: '#e8eef3', wall: '#bccbd6' },
  [STATUS.GEOMETRY_PENDING]: { top: '#eef3f6', wall: '#cbd7e0' }
};

function shade(hex, factor) {
  const value = hex.replace('#', '');
  const channels = [0, 2, 4].map(offset => Math.round(parseInt(value.slice(offset, offset + 2), 16) * factor));
  return `rgb(${channels.map(channel => Math.max(0, Math.min(255, channel))).join(',')})`;
}

export function styleFor(status, index, isDark) {
  if (status === STATUS.WITH_RECORDS) {
    const top = RAMP[index] ?? RAMP[RAMP.length - 1];
    return { top, wall: shade(top, 0.62) };
  }
  return (isDark ? DARK_NEUTRAL : LIGHT_NEUTRAL)[status] || (isDark ? DARK_NEUTRAL : LIGHT_NEUTRAL)[STATUS.NOT_QUERIED];
}

export function formatIndicator(value, indicator) {
  if (indicator === 'share') {
    return `${(value * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 0 })}%`;
  }
  return Number(value || 0).toLocaleString('pt-BR');
}

/** Intervalos legíveis para a legenda, em contagem ou percentual. */
export function legendRanges(scale, indicator) {
  const fmt = value => formatIndicator(value, indicator);
  const bounds = [scale.min, ...scale.thresholds, scale.max];
  return scale.counts.map((count, index) => {
    const from = bounds[index];
    const to = bounds[index + 1];
    const label = from === to
      ? fmt(from)
      : index === 0
        ? `${fmt(from)} a ${fmt(to)}`
        : `mais de ${fmt(from)} até ${fmt(to)}`;
    return { color: RAMP[index] ?? RAMP[RAMP.length - 1], label, count };
  }).filter(entry => entry.count > 0);
}
