import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { buildIbgeMunicipalityCrosswalk, IBGE_LOCALITIES_API } from '../backend/sinan/municipalityCrosswalk.js';

const outputPath = resolve(process.argv[2] || 'backend/sinan/data/ibge-municipality-crosswalk.json');
const response = await fetch(IBGE_LOCALITIES_API, {
  headers: { Accept: 'application/json' },
  signal: AbortSignal.timeout(30000)
});
if (!response.ok) throw new Error(`IBGE Localidades respondeu HTTP ${response.status}.`);
const municipalities = await response.json();
const built = buildIbgeMunicipalityCrosswalk(municipalities);
if (built.stats.matchedCodes < 5000 || built.stats.ambiguousCodes > 0 || built.stats.invalidOfficialRows > 0) {
  throw new Error('Tabela oficial IBGE incompleta ou ambígua; crosswalk não será gerado.');
}
const payload = {
  source: built.source,
  source_url: IBGE_LOCALITIES_API,
  version: built.version,
  retrieved_at: new Date().toISOString(),
  mapping_rule: 'correspondência exata entre os seis dígitos SINAN e os seis primeiros dígitos do código IBGE de sete dígitos; sem associação por nome',
  stats: built.stats,
  crosswalk: Object.fromEntries(built.crosswalk)
};
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, JSON.stringify(payload, null, 2) + '\n', { flag: 'w' });
process.stdout.write(JSON.stringify({ outputPath, stats: built.stats }) + '\n');
