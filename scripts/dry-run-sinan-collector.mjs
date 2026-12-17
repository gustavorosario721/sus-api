import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { runSinanDryRun } from '../backend/sinan/dryRunCollector.js';

let crosswalk;
let crosswalkVersion = 'not-pinned';
try {
  const artifact = JSON.parse(await readFile(resolve('backend/sinan/data/ibge-municipality-crosswalk.json'), 'utf8'));
  if (artifact?.crosswalk && artifact?.version) {
    crosswalk = artifact.crosswalk;
    crosswalkVersion = `${artifact.version}:${artifact.retrieved_at || 'retrieval-date-unavailable'}`;
  }
} catch {
  // Without the snapshot, the adapter emits only explicit state-level fallback aggregates.
}

const result = await runSinanDryRun({ crosswalk, crosswalkVersion });
process.stdout.write(JSON.stringify(result, null, 2) + '\n');
if (result.totals.failed > 0) process.exitCode = 1;
