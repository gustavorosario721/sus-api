import { locateRecords } from './dataShape.js';
import { hasRecognizedFields } from './privacy.js';

// Validates the structure of an upstream payload already parsed by the HTTP client.
// Derived from the existing record-container conventions (see dataShape.js and
// ministry.test.js). It does not invent DEMAS schemas: it only checks that a
// recognized container exists and that at least one row carries fields the
// profile allowlist already expects.
const ZERO_TOTAL_KEYS = ['total_registros', 'totalRegistros', 'total', 'count', 'total_count', 'totalCount'];

function fail(reason) {
  return { ok: false, empty: false, records: [], reason };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function declaresZeroTotal(payload) {
  return ZERO_TOTAL_KEYS.some(key => Object.hasOwn(payload, key) && payload[key] === 0);
}

export function inspectRecordPayload(payload, profileName) {
  if (payload === undefined || payload === null || payload === '') return fail('empty_body');
  if (typeof payload === 'string') return fail('non_json');
  if (typeof payload !== 'object') return fail('unexpected_type');

  const located = locateRecords(payload);
  if (!located.found) {
    if (declaresZeroTotal(payload)) return { ok: true, empty: true, records: [], reason: null };
    return fail('unexpected_structure');
  }
  if (located.records.length === 0) return { ok: true, empty: true, records: [], reason: null };

  const rows = located.records.filter(isPlainObject);
  if (rows.length === 0) return fail('no_object_records');
  if (!rows.some(row => hasRecognizedFields(row, profileName))) return fail('missing_expected_fields');
  return { ok: true, empty: false, records: rows, reason: null };
}

export function invalidResponseError(reason, context = '') {
  return Object.assign(new Error(`Resposta upstream inválida (${reason})${context ? `: ${context}` : ''}`), {
    code: 'UPSTREAM_INVALID_RESPONSE',
    invalidResponse: true,
    reason
  });
}

// Used by the gateway for IBGE geographic payloads.
export function isGeoJsonPayload(data) {
  if (!isPlainObject(data)) return false;
  if (data.type === 'FeatureCollection') return Array.isArray(data.features);
  return data.type === 'Feature';
}
