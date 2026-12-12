const RECORD_KEYS = [
  'data', 'dados', 'results', 'resultados', 'items', 'records', 'content', 'rows',
  'estabelecimentos', 'hospitais_leitos', 'sinan_febre_maculosa', 'lista', 'srag_2019_2026', 'hits'
];

const unwrap = item => item?._source || item;
const found = list => ({ found: true, records: list.map(unwrap).filter(Boolean) });

// Locates the record array inside a payload and reports whether a recognized
// container exists at all. `found: true` with zero records means a valid empty
// dataset; `found: false` means the structure was not recognized.
export function locateRecords(payload) {
  if (Array.isArray(payload)) return found(payload);
  if (!payload || typeof payload !== 'object') return { found: false, records: [] };

  if (Array.isArray(payload.hits?.hits)) return found(payload.hits.hits);
  if (Array.isArray(payload.hits)) return found(payload.hits);

  let emptyMatch = null;
  for (const key of RECORD_KEYS) {
    const candidate = payload[key];
    if (Array.isArray(candidate)) return found(candidate);
    if (candidate && typeof candidate === 'object') {
      const nested = locateRecords(candidate);
      if (nested.records.length) return nested;
      if (nested.found && !emptyMatch) emptyMatch = nested;
    }
  }
  for (const value of Object.values(payload)) {
    if (Array.isArray(value) && value.length && typeof value[0] === 'object') return found(value);
  }
  return emptyMatch ?? { found: false, records: [] };
}

export function extractRecords(payload) {
  return locateRecords(payload).records;
}
