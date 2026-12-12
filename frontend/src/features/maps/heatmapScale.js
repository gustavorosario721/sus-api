// Escala única da camada de concentração da rede (mapa de calor).
// A mesma definição alimenta a expressão de pintura do MapLibre e a legenda,
// para que ambas nunca divirjam. Representa densidade de estabelecimentos
// georreferenciados da consulta atual, não prevalência nem risco.

export const HEATMAP_COLOR_STOPS = [
  { density: 0, color: 'rgba(23,142,165,0)' },
  { density: 0.25, color: '#53c0bd' },
  { density: 0.55, color: '#e2d878' },
  { density: 0.82, color: '#df8845' },
  { density: 1, color: '#b4444b' }
];

export function heatmapColorExpression() {
  return ['interpolate', ['linear'], ['heatmap-density'],
    ...HEATMAP_COLOR_STOPS.flatMap(stop => [stop.density, stop.color])];
}

// Gradiente da legenda: ignora o trecho transparente inicial para que a faixa
// mostre cores visíveis do menor ao maior valor.
export function heatmapLegendGradient() {
  const visible = HEATMAP_COLOR_STOPS.filter(stop => stop.density > 0);
  const parts = visible.map(stop => `${stop.color} ${Math.round(stop.density * 100)}%`);
  return `linear-gradient(to right, ${parts.join(', ')})`;
}

export const HEATMAP_LEGEND = Object.freeze({
  title: 'Concentração da rede',
  low: 'Menor concentração',
  high: 'Maior concentração',
  note: 'Densidade de estabelecimentos georreferenciados nesta página. Não representa prevalência, incidência nem risco.'
});
