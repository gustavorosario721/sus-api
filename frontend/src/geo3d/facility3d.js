// Funções puras do mapa 3D de estabelecimentos. Usam somente coordenadas já
// publicadas pelas consultas existentes: nenhuma posição é inventada ou ajustada.

export const FACILITY_CLASSES = Object.freeze({
  hospital: { label: 'Hospitais', color: '#e8895a' },
  ubs: { label: 'UBS e postos', color: '#1fb5a8' },
  urgencia: { label: 'Urgência e emergência', color: '#c46bd8' },
  clinica: { label: 'Clínicas e ambulatórios', color: '#4f8dff' },
  diagnostico: { label: 'Diagnóstico e apoio', color: '#7a8cff' },
  outros: { label: 'Outras unidades', color: '#5fb8d6' }
});

/** Classifica pela descrição publicada; códigos numéricos ou textos desconhecidos viram "outros". */
export function facilityClass(category) {
  const text = String(category || '').toLowerCase();
  if (/hospital|maternidade/.test(text)) return 'hospital';
  if (/\bupa\b|pronto.?atendimento|pronto.?socorro|urg[eê]ncia|emerg[eê]ncia/.test(text)) return 'urgencia';
  if (/unidade b[aá]sica|\bubs\b|posto de sa|centro de sa[uú]de|sa[uú]de da fam[ií]lia/.test(text)) return 'ubs';
  if (/cl[ií]nica|ambulat|consult[oó]rio|policl[ií]nica|especialidade/.test(text)) return 'clinica';
  if (/laborat|diagn[oó]stico|apoio|imagem/.test(text)) return 'diagnostico';
  return 'outros';
}

/**
 * Agrupa itens já projetados em tela por células de `cell` pixels.
 * Cada item: { sx, sy, ... }. Retorna grupos com centro médio e contagem.
 */
export function clusterScreenPoints(items, cell = 38) {
  const buckets = new Map();
  for (const item of items) {
    const key = `${Math.floor(item.sx / cell)}:${Math.floor(item.sy / cell)}`;
    let bucket = buckets.get(key);
    if (!bucket) { bucket = []; buckets.set(key, bucket); }
    bucket.push(item);
  }
  return [...buckets.values()].map(members => {
    const count = members.length;
    const sum = members.reduce((acc, item) => ({ sx: acc.sx + item.sx, sy: acc.sy + item.sy, hy: acc.hy + item.hy, depth: acc.depth + item.depth }), { sx: 0, sy: 0, hy: 0, depth: 0 });
    return { members, count, sx: sum.sx / count, sy: sum.sy / count, hy: sum.hy / count, depth: sum.depth / count };
  });
}

/** Distância ao ponto mais próximo dentro do raio; usada na detecção de toque. */
export function nearestHit(hits, x, y, slack = 4) {
  let best = null;
  let bestDistance = Infinity;
  for (const hit of hits) {
    const d = Math.hypot(hit.x - x, hit.y - y);
    if (d <= hit.r + slack && d < bestDistance) { best = hit; bestDistance = d; }
  }
  return best;
}
