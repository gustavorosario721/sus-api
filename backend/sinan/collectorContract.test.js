import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabaseSyncPlan, executeSupabaseSyncPlan } from './collectorContract.js';

function sampleResult(count = 2) {
  return {
    datasetKey: 'dengue', sourceRecordCount: count * 5, acceptedRecordCount: count * 5,
    rejectedRecordCount: 0, rejectedByReason: {}, municipalityResolution: { matched: count * 5 },
    unresolvedMunicipalityRecordCount: 0, stateFallbackRecordCount: 0, suppressedGroups: 0,
    records: Array.from({ length: count }, (_, index) => ({
      record_key: 'a'.repeat(64), dataset_key: 'dengue', reference_year: 2025,
      reference_period: '2025-W01', territory_level: 'municipality', territory_code: '2927408',
      dimensions: { classification_scope: 'confirmed_final_classification', period_type: 'epidemiological_week', row_index: index },
      measures: { cases: 5, notifications: 5 }, source_key: 'SINAN',
      source_reference: 'https://dadosabertos.saude.gov.br/resource/sinan.parquet.zip',
      source_metadata: { source_municipality_code_system: 'SINAN_6_DIGIT', source_municipality_codes: ['292740'] }
    }))
  };
}
test('traduz para append_sync_batch e não envia record_key SHA-256 de 64 caracteres', () => {
  const plan = createSupabaseSyncPlan(sampleResult());
  assert.equal(plan.beginArgs.p_expected_record_count, 2);
  assert.equal(plan.beginArgs.p_source_key, 'sinan');
  assert.equal(plan.batches.length, 1);
  assert.deepEqual(Object.keys(plan.batches[0].p_rows[0]).sort(), [
    'dimensions', 'measures', 'reference_period', 'reference_year', 'source_metadata',
    'territory_code', 'territory_level'
  ].sort());
  assert.equal(plan.batches[0].p_rows[0].territory_code, '2927408');
  assert.equal(plan.batches[0].p_rows[0].measures.cases, 5);
  assert.equal(plan.beginArgs.p_idempotency_key.length, 64);
  assert.ok(Buffer.byteLength(JSON.stringify(plan.beginArgs.p_metadata)) < 32768);
  assert.ok(!('record_key' in plan.batches[0].p_rows[0]));
  assert.ok(!('dataset_key' in plan.batches[0].p_rows[0]));
});
test('não permite código municipal SINAN de seis dígitos no payload Supabase', () => {
  const invalid = sampleResult();
  invalid.records[0].territory_code = '292740';
  assert.throws(() => createSupabaseSyncPlan(invalid), /Código territorial/);
});
test('metadados de execução não recebem listas grandes de códigos municipais', () => {
  const input = sampleResult();
  input.unresolvedMunicipalityCodes = Array.from({ length: 6000 }, (_, index) => ({ status: 'unknown', source_code: String(100000 + index), record_count: 1 }));
  const plan = createSupabaseSyncPlan(input);
  assert.ok(Buffer.byteLength(JSON.stringify(plan.beginArgs.p_metadata)) < 32768);
  assert.ok(!('unresolved_municipality_codes' in plan.beginArgs.p_metadata));
});
test('divide payload em lotes sequenciais de no máximo 500 agregados', () => {
  const plan = createSupabaseSyncPlan(sampleResult(501));
  assert.deepEqual(plan.batches.map(batch => batch.p_batch_number), [1, 2]);
  assert.deepEqual(plan.batches.map(batch => batch.p_rows.length), [500, 1]);
});
test('chave idempotente é estável para conteúdo e proveniência iguais', () => {
  const first = createSupabaseSyncPlan(sampleResult());
  const second = createSupabaseSyncPlan(sampleResult());
  assert.equal(first.idempotencyKey, second.idempotencyKey);
});
test('mock fiel verifica begin, lotes, validate e publish sem conexão real', async () => {
  const calls = [];
  const rpc = async (name, args) => {
    calls.push({ name, args });
    if (name === 'begin_sync') return { data: { sync_id: 'mock-sync', status: 'collecting' } };
    if (name === 'validate_sync') return { data: { status: 'validated' } };
    if (name === 'publish_sync') return { data: { status: 'published', published_record_count: 2 } };
    return { data: { status: 'ok' } };
  };
  const published = await executeSupabaseSyncPlan(createSupabaseSyncPlan(sampleResult()), rpc);
  assert.equal(published.status, 'published');
  assert.deepEqual(calls.map(call => call.name), ['begin_sync', 'append_sync_batch', 'validate_sync', 'publish_sync']);
  assert.equal(calls[1].args.p_batch_number, 1);
  assert.equal(calls[1].args.p_sync_id, 'mock-sync');
});
test('replay já publicado não reenvia lotes nem publica novamente', async () => {
  const calls = [];
  const rpc = async name => {
    calls.push(name);
    return { data: { sync_id: 'mock-sync', status: 'published', idempotent_replay: true } };
  };
  const replay = await executeSupabaseSyncPlan(createSupabaseSyncPlan(sampleResult()), rpc);
  assert.equal(replay.skipped, true);
  assert.deepEqual(calls, ['begin_sync']);
});
test('falha transitória preserva execução e checkpoints para retomada idempotente', async () => {
  const calls = [];
  const rpc = async (name, args) => {
    calls.push({ name, args });
    if (name === 'begin_sync') return { data: { sync_id: 'mock-sync', status: 'collecting' } };
    if (name === 'append_sync_batch') throw new Error('network timeout');
    return { data: { status: 'ok' } };
  };
  await assert.rejects(executeSupabaseSyncPlan(createSupabaseSyncPlan(sampleResult()), rpc));
  assert.ok(!calls.some(call => call.name === 'record_sync_failure'));
  assert.deepEqual(calls.map(call => call.name), ['begin_sync', 'append_sync_batch']);
});

test('falha explicitamente definitiva registra somente código e fase', async () => {
  const calls = [];
  const rpc = async (name, args) => {
    calls.push({ name, args });
    if (name === 'begin_sync') return { data: { sync_id: 'mock-sync', status: 'collecting' } };
    if (name === 'append_sync_batch') {
      const error = new Error('sensitive provider detail');
      error.permanent = true;
      throw error;
    }
    return { data: { status: 'failed' } };
  };
  await assert.rejects(executeSupabaseSyncPlan(createSupabaseSyncPlan(sampleResult()), rpc));
  const failure = calls.find(call => call.name === 'record_sync_failure');
  assert.equal(failure.args.p_error_code, 'COLLECTOR_SYNC_FAILED');
  assert.deepEqual(failure.args.p_details, { phase: 'append_sync_batch' });
  assert.ok(!JSON.stringify(failure).includes('sensitive provider detail'));
});

test('classifica falha de rede retornada pelo cliente Supabase como recuperável', async () => {
  const calls = [];
  const rpc = async (name) => {
    calls.push(name);
    if (name === 'begin_sync') return { data: { sync_id: 'retry-sync', status: 'collecting' } };
    if (name === 'append_sync_batch') return { data: null, error: { message: 'fetch failed', code: 'ECONNRESET' } };
    return { data: { status: 'ok' } };
  };
  await assert.rejects(executeSupabaseSyncPlan(createSupabaseSyncPlan(sampleResult()), rpc), /retomada idempotente/);
  assert.ok(!calls.includes('record_sync_failure'));
});

test('classifica autenticação e validação PostgreSQL como definitivas', async () => {
  for (const providerError of [
    { status: 401, message: 'unauthorized' },
    { code: '22023', message: 'invalid parameter' },
    { code: '42501', message: 'permission denied' }
  ]) {
    const calls = [];
    const rpc = async (name) => {
      calls.push(name);
      if (name === 'begin_sync') return { data: { sync_id: 'permanent-sync', status: 'collecting' } };
      if (name === 'append_sync_batch') return { data: null, error: providerError };
      return { data: { status: 'failed' } };
    };
    await assert.rejects(executeSupabaseSyncPlan(createSupabaseSyncPlan(sampleResult()), rpc), /erro definitivo/);
    assert.ok(calls.includes('record_sync_failure'));
  }
});

test('retoma lotes confirmados sem duplicação depois de timeout', async () => {
  const plan = createSupabaseSyncPlan(sampleResult(501));
  const accepted = new Map();
  let failOnce = true;
  const rpc = async (name, args) => {
    if (name === 'begin_sync') return { data: { sync_id: 'resume-sync', status: 'collecting' } };
    if (name === 'append_sync_batch') {
      if (args.p_batch_number === 2 && failOnce) {
        failOnce = false;
        throw Object.assign(new Error('socket timeout'), { code: 'ETIMEDOUT' });
      }
      const existing = accepted.get(args.p_batch_number);
      const digest = JSON.stringify(args.p_rows);
      if (existing && existing !== digest) return { error: { code: '22023', message: 'checkpoint mismatch' } };
      accepted.set(args.p_batch_number, digest);
      return { data: { status: 'ok', idempotent_replay: Boolean(existing) } };
    }
    if (name === 'validate_sync') return { data: { status: 'validated' } };
    if (name === 'publish_sync') return { data: { status: 'published', published_record_count: 501 } };
    return { data: { status: 'ok' } };
  };
  await assert.rejects(executeSupabaseSyncPlan(plan, rpc), /retomada idempotente/);
  assert.equal(accepted.size, 1);
  const published = await executeSupabaseSyncPlan(plan, rpc);
  assert.equal(published.status, 'published');
  assert.equal(accepted.size, 2);
});

test('conflito de sincronização ativa no begin_sync permite nova tentativa sem encerrar execução', async () => {
  const calls = [];
  const rpc = async name => {
    calls.push(name);
    if (name === 'begin_sync') return { data: null, error: { code: '55000', message: 'Já existe uma sincronização aberta para este conjunto' } };
    return { data: { status: 'ok' } };
  };
  await assert.rejects(
    executeSupabaseSyncPlan(createSupabaseSyncPlan(sampleResult()), rpc),
    /retomada idempotente/
  );
  assert.deepEqual(calls, ['begin_sync']);
});
