import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createSupabasePostgresRpc } from '../backend/sinan/postgresRpc.js';
import { runSinanCollector } from '../backend/sinan/dryRunCollector.js';

if (process.env.ACOLHESUS_CONFIRM_REAL_SYNC !== 'true') {
  throw new Error('Execução real bloqueada: confirmação explícita do workflow ausente.');
}
if (!process.env.ACOLHESUS_DATABASE_URL) {
  throw new Error('Secret ACOLHESUS_DATABASE_URL não configurado.');
}

let crosswalk;
let crosswalkVersion = 'not-pinned';
try {
  const artifact = JSON.parse(await readFile(resolve('backend/sinan/data/ibge-municipality-crosswalk.json'), 'utf8'));
  if (artifact?.crosswalk && artifact?.version) {
    crosswalk = artifact.crosswalk;
    crosswalkVersion = artifact.version + ':' + (artifact.retrieved_at || 'retrieval-date-unavailable');
  }
} catch {
  // Without the snapshot, the adapter emits only explicit state-level fallback aggregates.
}

const transport = await createSupabasePostgresRpc();
try {
  const result = await runSinanCollector({
    rpc: transport.rpc,
    crosswalk,
    crosswalkVersion
  });
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  if (result.totals.failed > 0) process.exitCode = 1;
} finally {
  await transport.close();
}
