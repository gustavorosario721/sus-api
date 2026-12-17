import { mkdtemp, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { adaptDengueZip } from '../backend/sinan/adapters/dengue.js';
import { adaptChikungunyaZip } from '../backend/sinan/adapters/chikungunya.js';
import { adaptZikaZip } from '../backend/sinan/adapters/zika.js';

const resources = [
  {
    key: 'dengue_2025', disease: 'dengue', version: '2025',
    url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Dengue/parquet/DENGBR25.parquet.zip',
    adapt: adaptDengueZip
  },
  {
    key: 'chikungunya_2025', disease: 'chikungunya', version: '2025',
    url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Chikungunya/parquet/CHIKBR25.parquet.zip',
    adapt: adaptChikungunyaZip
  },
  {
    key: 'chikungunya_2026', disease: 'chikungunya', version: '2026',
    url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Chikungunya/parquet/CHIKBR26.parquet.zip',
    adapt: adaptChikungunyaZip
  },
  {
    key: 'zika_2024', disease: 'zika', version: '2024',
    url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR24.parquet.zip',
    adapt: adaptZikaZip
  },
  {
    key: 'zika_2026', disease: 'zika', version: '2026',
    url: 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR26.parquet.zip',
    adapt: adaptZikaZip
  }
];

const directory = await mkdtemp(join(tmpdir(), 'acolhesus-sinan-real-'));
const results = [];
try {
  for (const resource of resources) {
    const response = await fetch(resource.url);
    if (!response.ok || !response.body) {
      throw new Error(`Download oficial falhou para ${resource.key}: HTTP ${response.status}`);
    }
    const zipPath = join(directory, `${resource.key}.zip`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(zipPath));
    const result = await resource.adapt(zipPath, { schemaVersion: resource.version });
    results.push({
      resource: resource.key,
      schemaVersion: resource.version,
      sourceRecordCount: result.sourceRecordCount,
      acceptedRecordCount: result.acceptedRecordCount,
      rejectedRecordCount: result.rejectedRecordCount,
      suppressedGroups: result.suppressedGroups,
      publishedGroupCount: result.records.length,
      referenceYears: [...new Set(result.records.map(record => record.reference_year))].sort()
    });
  }
  process.stdout.write(JSON.stringify(results, null, 2) + '\n');
} finally {
  await rm(directory, { recursive: true, force: true });
}
