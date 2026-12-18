const validValues = values => (values || [])
  .filter(value => value !== null && value !== undefined && value !== '')
  .map(Number)
  .filter(value => Number.isFinite(value) && value >= 0)
  .sort((a, b) => a - b);

/** Limites por quantis reduzem o efeito de uma UF muito populosa dominar o mapa. */
export function quantileBreaks(values) {
  const sorted = validValues(values);
  if (!sorted.length) return [0, 0, 0, 0];
  return [0.2, 0.45, 0.7, 1].map(quantile => {
    const index = Math.max(0, Math.min(sorted.length - 1, Math.ceil(sorted.length * quantile) - 1));
    return sorted[index];
  });
}

export function quantileLabelRanges(breaks, format = value => String(value)) {
  const [a, b, c, d] = breaks || [0, 0, 0, 0];
  return [
    `Até ${format(a)}`,
    `${format(a)}–${format(b)}`,
    `${format(b)}–${format(c)}`,
    `${format(c)}–${format(d)}`
  ];
}


/**
 * Intervalos da legenda correspondentes às classes realmente pintadas no mapa.
 * Limites repetidos (comuns em distribuições com muitos zeros) não geram faixas vazias.
 */
export function quantileLegendRanges(breaks, format = value => String(value)) {
  const [low = 0, middle = 0, upper = 0] = breaks || [];
  const thresholds = [low, middle, upper].map(Number);
  const classes = ['is-low', 'is-mid', 'is-upper-mid'];
  const ranges = [];
  let previous = null;

  thresholds.forEach((threshold, index) => {
    if (!Number.isFinite(threshold) || (previous !== null && threshold <= previous)) return;
    ranges.push({
      className: classes[index],
      label: previous === null
        ? `Até ${format(threshold)}`
        : `Acima de ${format(previous)} até ${format(threshold)}`
    });
    previous = threshold;
  });

  const highestThreshold = Number.isFinite(thresholds[2]) ? thresholds[2] : 0;
  const maximum = Number.isFinite(Number(breaks?.[3])) ? Number(breaks[3]) : highestThreshold;
  if (maximum > highestThreshold) {
    ranges.push({
      className: 'is-high',
      label: `Acima de ${format(highestThreshold)}`
    });
  }
  return ranges;
}
