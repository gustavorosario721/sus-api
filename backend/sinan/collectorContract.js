import { createHash } from 'node:crypto';

const ALLOWED_ROW_KEYS = new Set([
  'reference_year', 'reference_period', 'territory_level',
  'territory_code', 'dimensions', 'measures', 'source_metadata'
]);
const MAX_BATCH_ROWS = 500;
const MAX_BATCH_BYTES = 900 * 1024;
const MAX_METADATA_BYTES = 28 * 1024;

const TRANSIENT_SQLSTATE_PREFIXES = ['08', '40', '53', '57'];
const PERMANENT_SQLSTATE_PREFIXES = ['22', '23', '28', '42'];

function isPermanentRpcError(error) {
  if (error?.permanent === true) return true;
  const status = Number(error?.status ?? error?.statusCode ?? error?.response?.status);
  if (status >= 500 || [408, 425, 429].includes(status)) return false;
  if (status >= 400 && status < 500) return true;

  const code = String(error?.code ?? error?.cause?.code ?? '');
  if (PERMANENT_SQLSTATE_PREFIXES.some(prefix => code.startsWith(prefix))
    || ['42501', 'P0002', 'P0001', '22023'].includes(code)) return true;
  if (TRANSIENT_SQLSTATE_PREFIXES.some(prefix => code.startsWith(prefix))
    || ['40001', '40P01', '55P03', '57014', '57P01', '57P02', '57P03'].includes(code)) return false;

  const name = String(error?.name ?? '');
  const message = String(error?.message ?? '');
  if (/AbortError|TimeoutError/i.test(name)
    || /timeout|timed out|network|fetch failed|socket|connection reset|econn|enotfound|eai_again|temporarily unavailable/i.test(message)) {
    return false;
  }

  // Unknown failures remain retryable. Only explicit validation/auth/permission
  // failures may close a run and make its idempotency key terminal.
  return false;
}

function assertSafeObject(value, path = 'payload') {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertSafeObject(item, `${path}[${index}]`));
    return;
  }
  for (const [key, nested] of Object.entries(value)) {
    if (/(cpf|cns|patient|paciente|nome|name|birth|nasc|phone|telefone|email|address|endereco|notification_id|nu_notific)/i.test(key)) {
      throw new Error(`Campo identificável bloqueado em ${path}.`);
    }
    assertSafeObject(nested, `${path}.${key}`);
  }
}

function toSyncRow(record) {
  const row = {
    reference_year: record.reference_year,
    reference_period: record.reference_period,
    territory_level: record.territory_level,
    territory_code: record.territory_code,
    dimensions: record.dimensions,
    measures: record.measures,
    ...(record.source_metadata ? { source_metadata: record.source_metadata } : {})
  };
  for (const key of Object.keys(row)) {
    if (!ALLOWED_ROW_KEYS.has(key)) throw new Error('Campo incompatível com append_sync_batch.');
  }
  if (!Number.isInteger(row.reference_year) || row.reference_year < 1900 || row.reference_year > 2200) {
    throw new Error('Ano de referência incompatível com o núcleo Supabase.');
  }
  if (row.reference_year > new Date().getUTCFullYear() + 1) {
    throw new Error('Ano de referência excede o limite temporal do núcleo Supabase.');
  }
  if (typeof row.reference_period !== 'string' || row.reference_period.length > 40) {
    throw new Error('Período de referência incompatível com o núcleo Supabase.');
  }
  if (!['country', 'state', 'municipality'].includes(row.territory_level)) {
    throw new Error('Nível territorial incompatível com o núcleo Supabase.');
  }
  const validCode = row.territory_level === 'country' ? row.territory_code === 'BR'
    : row.territory_level === 'state' ? /^\d{2}$/.test(row.territory_code)
      : /^\d{7}$/.test(row.territory_code);
  if (!validCode) throw new Error('Código territorial incompatível com o núcleo Supabase.');
  if (!row.dimensions || typeof row.dimensions !== 'object' || Array.isArray(row.dimensions)
    || !row.measures || typeof row.measures !== 'object' || Array.isArray(row.measures)
    || (row.source_metadata !== undefined && (!row.source_metadata || typeof row.source_metadata !== 'object' || Array.isArray(row.source_metadata)))) {
    throw new Error('Dimensões/medidas devem ser objetos JSON.');
  }
  if (!Number.isInteger(row.measures.cases) || row.measures.cases < 5) {
    throw new Error('A contagem deve ser inteira e respeitar a supressão mínima de cinco.');
  }
  for (const value of Object.values(row.dimensions)) {
    if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) {
      throw new Error('Dimensões devem conter valores escalares.');
    }
    if (typeof value === 'string' && value.length > 200) throw new Error('Dimensão excede 200 caracteres.');
  }
  for (const value of Object.values(row.measures)) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1000000000000000) {
      throw new Error('Medidas devem ser números finitos e não negativos.');
    }
  }
  assertSafeObject(row);
  return row;
}

function makeBatches(rows) {
  const batches = [];
  let current = [];
  for (const row of rows) {
    const candidate = [...current, row];
    if (candidate.length > MAX_BATCH_ROWS || Buffer.byteLength(JSON.stringify(candidate)) > MAX_BATCH_BYTES) {
      if (!current.length) throw new Error('Um agregado excede o limite de 1 MiB do núcleo Supabase.');
      batches.push({ p_batch_number: batches.length + 1, p_rows: current });
      current = [row];
      if (Buffer.byteLength(JSON.stringify(current)) > MAX_BATCH_BYTES) {
        throw new Error('Um agregado excede o limite de 1 MiB do núcleo Supabase.');
      }
    } else {
      current = candidate;
    }
  }
  if (current.length) batches.push({ p_batch_number: batches.length + 1, p_rows: current });
  return batches;
}

export function createSupabaseSyncPlan(result, options = {}) {
  if (!result || !['dengue', 'chikungunya', 'zika'].includes(result.datasetKey)
    || !Array.isArray(result.records) || result.records.length === 0) {
    throw new Error('Resultado vazio ou conjunto epidemiológico não suportado.');
  }
  const sourceReference = options.sourceReference || result.records[0].source_reference;
  const sourceKey = options.sourceKey || result.records[0].source_key?.toLowerCase() || 'sinan';
  const sourceUpdatedAt = options.sourceUpdatedAt ?? result.records[0].source_updated_at ?? null;
  if (typeof sourceKey !== 'string' || !/^[a-z][a-z0-9_-]{1,79}$/.test(sourceKey)) {
    throw new Error('source_key deve seguir o identificador minúsculo exigido pelo núcleo Supabase.');
  }
  if (typeof sourceReference !== 'string' || sourceReference.length > 500 || !/^https:\/\//.test(sourceReference)) {
    throw new Error('source_reference oficial é obrigatório.');
  }
  if (result.records.some(record => record.source_reference !== sourceReference
    || (record.source_key && record.source_key.toLowerCase() !== sourceKey)
    || (record.source_updated_at ?? null) !== (sourceUpdatedAt ?? null))) {
    throw new Error('Um conjunto de sincronização deve possuir proveniência única.');
  }

  if (result.records.length > 10000000) throw new Error('Quantidade de agregados excede o limite de begin_sync.');
  const rows = result.records.map(toSyncRow);
  const identityPayload = JSON.stringify({ datasetKey: result.datasetKey, sourceKey, sourceReference, sourceUpdatedAt, rows });
  const idempotencyKey = createHash('sha256').update(identityPayload).digest('hex');
  const metadata = {
    adapter: 'sinan-parquet',
    adapter_contract_version: 1,
    source_record_count: result.sourceRecordCount,
    accepted_record_count: result.acceptedRecordCount,
    rejected_record_count: result.rejectedRecordCount,
    rejected_by_reason: result.rejectedByReason || {},
    rejected_classification_values: result.rejectedClassificationValues || {},
    classification_breakdown: result.classificationBreakdown || {},
    rejected_criterion_values: result.rejectedCriterionValues || {},
    criterion_breakdown: result.criterionBreakdown || {},
    missing_field_counts: result.missingFieldCounts || {},
    municipality_resolution: result.municipalityResolution || {},
    unresolved_municipality_record_count: result.unresolvedMunicipalityRecordCount || 0,
    state_fallback_record_count: result.stateFallbackRecordCount || 0,
    aggregate_counts_by_territory_level: result.aggregateCountsByTerritoryLevel || {},
    rows_by_territory_level: result.rowsByTerritoryLevel || {},
    aggregate_cases_by_territory_level: result.aggregateCasesByTerritoryLevel || {},
    suppressed_cases_by_territory_level: result.suppressedCasesByTerritoryLevel || {},
    reconciliation: result.reconciliation || {},
    suppressed_groups: result.suppressedGroups || 0,
    minimum_group_size: 5,
    privacy: result.privacy || { aggregated: true, piiFieldsPersisted: false, minimumGroupSize: 5 },
    aggregate_count: rows.length,
    ...options.metadata
  };
  assertSafeObject(metadata);
  if (Buffer.byteLength(JSON.stringify(metadata)) > MAX_METADATA_BYTES) {
    throw new Error('Metadados excedem o limite conservador do núcleo Supabase.');
  }

  return {
    beginArgs: {
      p_dataset_key: result.datasetKey,
      p_source_key: sourceKey,
      p_idempotency_key: idempotencyKey,
      p_source_reference: sourceReference,
      p_source_updated_at: sourceUpdatedAt,
      p_expected_record_count: rows.length,
      p_metadata: metadata
    },
    batches: makeBatches(rows),
    aggregateCount: rows.length,
    idempotencyKey
  };
}

async function invokeRpc(rpc, name, args) {
  let response;
  try {
    response = await rpc(name, args);
  } catch (cause) {
    const error = new Error('Falha de transporte durante chamada RPC.');
    error.permanent = isPermanentRpcError(cause);
    error.code = cause?.code;
    throw error;
  }
  if (response?.error) {
    const error = new Error('RPC retornou erro.');
    error.permanent = isPermanentRpcError(response.error);
    error.code = response.error.code;
    throw error;
  }
  return response?.data ?? response;
}

function contractError(message) {
  const error = new Error(message);
  error.permanent = true;
  return error;
}

export async function executeSupabaseSyncPlan(plan, rpc) {
  if (typeof rpc !== 'function') throw new TypeError('Transporte RPC injetado é obrigatório.');
  let syncId = null;
  let phase = 'begin_sync';
  try {
    const beginData = await invokeRpc(rpc, 'begin_sync', plan.beginArgs);
    syncId = beginData?.sync_id;
    if (!syncId) throw contractError('begin_sync não retornou sync_id.');
    if (beginData.status === 'published') return { ...beginData, skipped: true };
    if (!['collecting', 'validated'].includes(beginData.status)) {
      throw contractError('Estado inicial não suportado; a execução não pode ser retomada.');
    }

    if (beginData.status === 'collecting') {
      phase = 'append_sync_batch';
      for (const batch of plan.batches) {
        await invokeRpc(rpc, 'append_sync_batch', { p_sync_id: syncId, ...batch });
      }
    }

    phase = 'validate_sync';
    const validationData = await invokeRpc(rpc, 'validate_sync', { p_sync_id: syncId });
    if (validationData?.status !== 'validated' && validationData?.status !== 'published') {
      throw contractError('validate_sync não confirmou o estado validated.');
    }

    phase = 'publish_sync';
    const publicationData = await invokeRpc(rpc, 'publish_sync', { p_sync_id: syncId });
    if (publicationData?.status !== 'published') {
      throw contractError('publish_sync não confirmou a publicação.');
    }
    return publicationData;
  } catch (cause) {
    const permanent = isPermanentRpcError(cause);
    if (syncId && permanent) {
      try {
        await invokeRpc(rpc, 'record_sync_failure', {
          p_sync_id: syncId,
          p_error_code: 'COLLECTOR_SYNC_FAILED',
          p_error_message: 'Falha definitiva durante a sincronização epidemiológica.',
          p_details: { phase }
        });
      } catch {
        // Do not replace the original sanitized failure with provider details.
      }
    }
    const error = new Error(
      `Falha na etapa ${phase}; ${permanent ? 'execução encerrada por erro definitivo' : 'execução preservada para retomada idempotente'}.`
    );
    error.permanent = permanent;
    error.phase = phase;
    throw error;
  }
}
