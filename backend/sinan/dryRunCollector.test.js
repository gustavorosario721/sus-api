import test from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSinanDryRun } from './dryRunCollector.js';
import { adaptDengueZip } from './adapters/dengue.js';

const fixtureDirectory = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const resource = {
  key: 'dengue_fixture',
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
  assert.ok(result.results[0].batchCount >= 1);
  assert.equal(result.results[0].reconciliation.sourceRowsBalanced, true);
});

test('reexecução idêntica não duplica lotes nem publicação simulada', async () => {
  const ledger = new Map();
  const first = await runSinanDryRun({ resources: [resource], ledger });
  const second = await runSinanDryRun({ resources: [resource], ledger });
  assert.equal(first.results[0].idempotentReplay, false);
  assert.equal(second.results[0].idempotentReplay, true);
  assert.equal(second.results[0].batchCount, 0);
  assert.equal(second.results[0].publishedRecordCount, 0);
  assert.equal(ledger.size, 1);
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
  assert.deepEqual([...ledger.entries()], previous);
});
