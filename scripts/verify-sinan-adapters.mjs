import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { adaptDengueZip } from '../backend/sinan/adapters/dengue.js';
import { adaptChikungunyaZip } from '../backend/sinan/adapters/chikungunya.js';
import { adaptZikaZip } from '../backend/sinan/adapters/zika.js';

const resources = [
  { key: 'dengue_2025', version: '2025', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Dengue/parquet/DENGBR25.parquet.zip', adapt: adaptDengueZip },
  { key: 'dengue_2026', version: '2026', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Dengue/parquet/DENGBR26.parquet.zip', adapt: adaptDengueZip },
  { key: 'chikungunya_2025', version: '2025', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Chikungunya/parquet/CHIKBR25.parquet.zip', adapt: adaptChikungunyaZip },
  { key: 'chikungunya_2026', version: '2026', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Chikungunya/parquet/CHIKBR26.parquet.zip', adapt: adaptChikungunyaZip },
  { key: 'zika_2024', version: '2024', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR24.parquet.zip', adapt: adaptZikaZip },
  { key: 'zika_2025', version: '2025', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR25.parquet.zip', adapt: adaptZikaZip },
  { key: 'zika_2026', version: '2026', url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR26.parquet.zip', adapt: adaptZikaZip }
];

let crosswalk;
let crosswalkVersion = 'unavailable';
try {
  const artifact = JSON.parse(await readFile(resolve('backend/sinan/data/ibge-municipality-crosswalk.json'), 'utf8'));
  if (artifact?.crosswalk && artifact?.version) {
    crosswalk = artifact.crosswalk;
    crosswalkVersion = `${artifact.version}:${artifact.retrieved_at || 'retrieval-date-unavailable'}`;
  }
} catch {
  // Without this artifact, only state aggregates are emitted and unresolved
  // municipality codes remain explicitly counted.
}

const directory = await mkdtemp(join(tmpdir(), 'acolhesus-sinan-real-'));
const results = [];
try {
  for (const resource of resources) {
    const response = await fetch(resource.url, { signal: AbortSignal.timeout(120000) });
    if (!response.ok || !response.body) throw new Error(`Download oficial falhou para ${resource.key}: HTTP ${response.status}`);
    const zipPath = join(directory, `${resource.key}.zip`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(zipPath));
    const archiveBytes = await readFile(zipPath);
    const archiveSha256 = createHash('sha256').update(archiveBytes).digest('hex');
    const archiveStats = await stat(zipPath);
    const result = await resource.adapt(zipPath, { schemaVersion: resource.version, crosswalk, crosswalkVersion });
    results.push({
      archiveSha256,
      archiveSizeBytes: archiveStats.size,
      resource: resource.key,
      schemaVersion: resource.version,
      sourceRecordCount: result.sourceRecordCount,
      acceptedRecordCount: result.acceptedRecordCount,
      rejectedRecordCount: result.rejectedRecordCount,
      rejectedByReason: result.rejectedByReason,
      rejectedClassificationValues: result.rejectedClassificationValues,
      classificationBreakdown: result.classificationBreakdown,
      rejectedCriterionValues: result.rejectedCriterionValues,
      criterionBreakdown: result.criterionBreakdown,
      missingFieldCounts: result.missingFieldCounts,
      municipalityResolution: result.municipalityResolution,
      unresolvedMunicipalityCodeCount: result.unresolvedMunicipalityCodes.length,
      unresolvedMunicipalityCodeSamples: result.unresolvedMunicipalityCodes.slice(0, 20),
      unresolvedMunicipalityRecordCount: result.unresolvedMunicipalityRecordCount,
      stateFallbackRecordCount: result.stateFallbackRecordCount,
      suppressedGroups: result.suppressedGroups,
      aggregateCountsByTerritoryLevel: result.aggregateCountsByTerritoryLevel,
      rowsByTerritoryLevel: result.rowsByTerritoryLevel,
      aggregateCasesByTerritoryLevel: result.aggregateCasesByTerritoryLevel,
      suppressedCasesByTerritoryLevel: result.suppressedCasesByTerritoryLevel,
      reconciliation: result.reconciliation,
      publishedGroupCount: result.records.length,
      referenceYears: [...new Set(result.records.map(record => record.reference_year))].sort()
    });
  }
  process.stdout.write(JSON.stringify(results, null, 2) + '\n');
} finally {
  await rm(directory, { recursive: true, force: true });
}
