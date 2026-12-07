const IBGE_BASE = 'https://servicodados.ibge.gov.br/api/v3/malhas';

function withGeoJsonFormat(url) {
  const parsed = new URL(url);
  parsed.searchParams.set('formato', 'application/vnd.geo+json');
  parsed.searchParams.set('qualidade', 'minima');
  return parsed.toString();
}

function stateCodeFromFeature(feature) {
  const raw = feature?.properties?.codarea
    ?? feature?.properties?.CD_UF
    ?? feature?.properties?.cd_uf
    ?? feature?.id;
  const digits = String(raw ?? '').replace(/\D/g, '');
  const code = digits.length > 2 ? digits.slice(-2) : digits.padStart(2, '0');
  return IBGE_UFS.some(state => state.id === code) ? code : null;
}

function isUsableStateFeature(feature) {
  const geometry = feature?.geometry;
  return Boolean(
    geometry
    && ['Polygon', 'MultiPolygon'].includes(geometry.type)
    && Array.isArray(geometry.coordinates)
    && geometry.coordinates.length > 0
  );
}

function normalizeStateFeatures(features, fallbackState = null) {
  const byCode = new Map();
  for (const feature of features || []) {
    if (!isUsableStateFeature(feature)) continue;
    const code = stateCodeFromFeature(feature) || fallbackState;
    if (!code || byCode.has(code)) continue;
    const state = IBGE_UFS.find(item => item.id === code);
    const properties = { ...(feature.properties || {}), codarea: code };
    if (!properties.nome && !properties.name && !properties.NM_UF) properties.nome = state?.sigla || code;
    byCode.set(code, { ...feature, type: 'Feature', id: code, properties });
  }
  return [...byCode.values()];
}

export const IBGE_UFS = [
  { id: '11', sigla: 'RO' }, { id: '12', sigla: 'AC' }, { id: '13', sigla: 'AM' },
  { id: '14', sigla: 'RR' }, { id: '15', sigla: 'PA' }, { id: '16', sigla: 'AP' },
  { id: '17', sigla: 'TO' }, { id: '21', sigla: 'MA' }, { id: '22', sigla: 'PI' },
  { id: '23', sigla: 'CE' }, { id: '24', sigla: 'RN' }, { id: '25', sigla: 'PB' },
  { id: '26', sigla: 'PE' }, { id: '27', sigla: 'AL' }, { id: '28', sigla: 'SE' },
  { id: '29', sigla: 'BA' }, { id: '31', sigla: 'MG' }, { id: '32', sigla: 'ES' },
  { id: '33', sigla: 'RJ' }, { id: '35', sigla: 'SP' }, { id: '41', sigla: 'PR' },
  { id: '42', sigla: 'SC' }, { id: '43', sigla: 'RS' }, { id: '50', sigla: 'MS' },
  { id: '51', sigla: 'MT' }, { id: '52', sigla: 'GO' }, { id: '53', sigla: 'DF' }
];

export function asFeatureCollection(data) {
  if (data?.type === 'FeatureCollection' && Array.isArray(data.features)) {
    return { type: 'FeatureCollection', features: data.features };
  }
  if (data?.type === 'Feature') {
    return { type: 'FeatureCollection', features: [data] };
  }
  return { type: 'FeatureCollection', features: [] };
}

/**
 * A rota /malhas/estados exige um identificador; chamar apenas /estados
 * devolve 404. Primeiro tentamos a malha nacional com divisão por UF. Se o
 * serviço não retornar as 27 unidades, buscamos cada UF por seu código IBGE.
 */
export async function loadBrazilStateGeoJSON(get, deadline = null) {
  // Preserve valid features from a partial national response. The fallback
  // should request only missing UFs, not discard and refetch the entire country.
  const featuresByCode = new Map();
  const nationalUrl = withGeoJsonFormat(`${IBGE_BASE}/paises/BR?intrarregiao=UF`);
  try {
    if (deadline?.expired()) throw new Error('prazo da consulta esgotado');
    const response = await get(nationalUrl, {
      timeout: 15000,
      headers: { Accept: 'application/geo+json, application/json' },
      maxContentLength: 12 * 1024 * 1024
    });
    const collection = asFeatureCollection(response?.data);
    const features = normalizeStateFeatures(collection.features);
    for (const feature of features) featuresByCode.set(feature.properties.codarea, feature);
    // A resposta nacional só é considerada completa quando contém as 27 UFs
    // válidas e distintas. Respostas parciais acionam o fallback por código.
    if (features.length === IBGE_UFS.length) {
      return {
        type: 'FeatureCollection',
        features,
        source: 'IBGE — Malhas territoriais',
        geography: 'Unidades da Federação',
        completeness: 'complete',
        missingStates: []
      };
    }
  } catch {
    // O endpoint nacional pode estar indisponível ou retornar payload parcial.
  }

  let cursor = 0;
  const workers = Array.from({ length: 6 }, async () => {
    while (cursor < IBGE_UFS.length) {
      const state = IBGE_UFS[cursor++];
      if (featuresByCode.has(state.id)) continue;
      if (deadline?.expired()) {
        continue;
      }
      const url = withGeoJsonFormat(`${IBGE_BASE}/estados/${state.id}`);
      try {
        const response = await get(url, {
          timeout: 12000,
          headers: { Accept: 'application/geo+json, application/json' },
          maxContentLength: 2 * 1024 * 1024
        });
        const collection = asFeatureCollection(response?.data);
        const normalized = normalizeStateFeatures(collection.features, state.id);
        const matchingFeature = normalized.find(feature => feature.properties.codarea === state.id);
        if (matchingFeature) featuresByCode.set(state.id, matchingFeature);
      } catch {
        // Uma UF indisponível é listada em missingStates no resultado parcial.
      }
    }
  });
  await Promise.all(workers);

  const features = IBGE_UFS.map(state => featuresByCode.get(state.id)).filter(Boolean);
  const actualMissing = IBGE_UFS.filter(state => !featuresByCode.has(state.id)).map(state => state.sigla);
  if (features.length < 20) {
    const message = 'O serviço cartográfico do IBGE não retornou malhas suficientes para montar o mapa das Unidades da Federação.';
    throw Object.assign(new Error(message), {
      status: 502,
      upstreamStatus: 502,
      code: 'IBGE_GEO_UNAVAILABLE',
      publicMessage: message,
      missingStates: actualMissing
    });
  }

  return {
    type: 'FeatureCollection',
    features,
    source: 'IBGE — API de Malhas Geográficas',
    geography: 'Unidades da Federação',
    completeness: actualMissing.length ? 'partial' : 'complete',
    missingStates: actualMissing
  };
}
