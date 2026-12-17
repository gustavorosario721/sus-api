import test from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSinanDryRun, runSinanCollector } from './dryRunCollector.js';
import { adaptDengueZip } from './adapters/dengue.js';
import { simulateSupabaseSyncPlan } from './dryRunCollector.js';

const fixtureDirectory = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const resource = {
  key: 'dengue_fixture',
  datasetKey: 'dengue',
  version: '2025',
  zipPath: join(fixtureDirectory, 'dengue-2025.synthetic.parquet.zip'),
  adapt: adaptDengueZip,
  allowMissingNotificationDate: true
};

test('dry-run processa fixture completa e não invoca RPC real', async () => {
  const ledger = new Map();
  const result = await runSinanDryRun({ resources: [resource], ledger });
  assert.equal(result.mode, 'dry-run');
  assert.equal(result.supabaseWritesEnabled, false);
  assert.equal(result.realRpcInvocations, 0);
  assert.equal(result.results[0].status, 'published');
  assert.equal(result.results[0].simulated, true);
  assert.equal(result.results[0].simulatedVersionNumber, 1);
  assert.ok(result.results[0].batchCount >= 1);
  assert.equal(result.results[0].reconciliation.source_rows_balanced_in_each_archive, true);
  assert.equal(result.archives[0].status, 'validated');
  assert.equal(result.results[0].publishedAggregatesByYear['2026'].publishedGroups, result.results[0].publishedRecordCount);
  assert.equal(result.results[0].archiveManifest[0].archive_sha256, result.archives[0].archiveSha256);
  assert.match(result.archives[0].archiveSha256, /^[a-f0-9]{64}$/);
});

test('reexecução idêntica não duplica lotes nem publicação simulada', async () => {
  const ledger = new Map();
  const first = await runSinanDryRun({ resources: [resource], ledger });
  const second = await runSinanDryRun({ resources: [resource], ledger });
  assert.equal(first.results[0].idempotentReplay, false);
  assert.equal(second.results[0].idempotentReplay, true);
  assert.equal(second.results[0].batchCount, 0);
  assert.equal(second.results[0].publishedRecordCount, 0);
  assert.equal(ledger.size, 2);
  assert.equal(first.results[0].simulatedVersionNumber, second.results[0].simulatedVersionNumber);
});

test('falha de extração não substitui uma publicação simulada válida', async () => {
  const ledger = new Map();
  const first = await runSinanDryRun({ resources: [resource], ledger });
  const previous = [...ledger.entries()];
  const failed = await runSinanDryRun({
    resources: [{ ...resource, key: 'broken', zipPath: '/path/does/not/exist.zip' }],
    ledger
  });
  assert.equal(first.results[0].status, 'published');
  assert.equal(failed.results[0].status, 'failed');
  assert.equal(failed.results[0].errorCode, 'DISEASE_SNAPSHOT_INCOMPLETE');
  assert.deepEqual([...ledger.entries()], previous);
});

test('conteúdo novo incrementa versão e replay antigo não regride a versão atual', () => {
  const ledger = new Map();
  const first = { beginArgs: { p_idempotency_key: 'hash-a', p_dataset_key: 'dengue' }, batches: [{}], aggregateCount: 3 };
  const second = { beginArgs: { p_idempotency_key: 'hash-b', p_dataset_key: 'dengue' }, batches: [{}, {}], aggregateCount: 4 };
  assert.equal(simulateSupabaseSyncPlan(first, ledger).versionNumber, 1);
  assert.equal(simulateSupabaseSyncPlan(second, ledger).versionNumber, 2);
  assert.equal(simulateSupabaseSyncPlan(first, ledger).versionNumber, 1);
  assert.equal(ledger.get('dataset-version:dengue').versionNumber, 2);
});

test('um arquivo incompleto impede publicação parcial da mesma doença', async () => {
  const ledger = new Map();
  const valid = { ...resource, key: 'dengue_2025' };
  const broken = { ...resource, key: 'dengue_2026', zipPath: '/missing/second.zip' };
  const result = await runSinanDryRun({ resources: [valid, broken], ledger });
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].status, 'failed');
  assert.equal(result.results[0].errorCode, 'DISEASE_SNAPSHOT_INCOMPLETE');
  assert.equal(ledger.size, 0);
});

test('coletor real executa begin, lotes, validação e publicação sem simular RPC', async () => {
  const calls = [];
  const rpc = async (name, args) => {
    calls.push(name);
    if (name === 'begin_sync') return { data: { sync_id: 'sync-real-test', status: 'collecting' } };
    if (name === 'append_sync_batch') return { data: { status: 'ok', batch_number: args.p_batch_number } };
    if (name === 'validate_sync') return { data: { status: 'validated' } };
    if (name === 'publish_sync') return { data: { status: 'published', version_number: 1, published_record_count: 2 } };
    throw new Error('RPC inesperada');
  };
  const result = await runSinanCollector({ resources: [resource], rpc });
  assert.equal(result.mode, 'sync');
  assert.equal(result.supabaseWritesEnabled, true);
  assert.equal(result.realRpcInvocations, 4);
  assert.equal(result.results[0].status, 'published');
  assert.equal(result.results[0].simulated, false);
  assert.equal(result.results[0].versionNumber, 1);
  assert.equal(result.results[0].publishedRecordCount, 2);
  assert.deepEqual(calls, ['begin_sync', 'append_sync_batch', 'validate_sync', 'publish_sync']);
});

test('coletor real reconhece publicação já existente sem reenviar lotes', async () => {
  const calls = [];
  const rpc = async name => {
    calls.push(name);
    return { data: { sync_id: 'sync-already-published', status: 'published', version_number: 4, published_record_count: 2 } };
  };
  const result = await runSinanCollector({ resources: [resource], rpc });
  assert.equal(result.results[0].status, 'published');
  assert.equal(result.results[0].idempotentReplay, true);
  assert.equal(result.results[0].publishedRecordCount, 0);
  assert.equal(result.results[0].batchCount, 0);
  assert.deepEqual(calls, ['begin_sync']);
});
