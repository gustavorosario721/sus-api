function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function invalidResponseError(reason, context = '') {
  return Object.assign(new Error(`Resposta upstream inválida (${reason})${context ? `: ${context}` : ''}`), {
    code: 'UPSTREAM_INVALID_RESPONSE',
    invalidResponse: true,
    reason
  });
}

export function isGeoJsonPayload(data) {
  if (!isPlainObject(data)) return false;
  if (data.type === 'FeatureCollection') return Array.isArray(data.features);
  return data.type === 'Feature';
}
