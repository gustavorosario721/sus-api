import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readParquetZip } from './parquet.js';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { adaptDengueZip } from './adapters/dengue.js';
import { adaptChikungunyaZip } from './adapters/chikungunya.js';
import { adaptZikaZip } from './adapters/zika.js';

const fixtureDirectory = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

test('lê fixtures Parquet sintéticas com os esquemas oficiais inspecionados', async () => {
  const cases = [
    ['dengue-2025.synthetic.parquet.zip', adaptDengueZip, '2025'],
    ['chikungunya-2025.synthetic.parquet.zip', adaptChikungunyaZip, '2025'],
    ['zika-2024.synthetic.parquet.zip', adaptZikaZip, '2024']
  ];
  for (const [name, adapter, schemaVersion] of cases) {
    const result = await adapter(join(fixtureDirectory, name), { schemaVersion });
    assert.equal(result.sourceRecordCount, 5);
    assert.equal(result.acceptedRecordCount, 5);
    assert.equal(result.records.length, 2);
    assert.ok(result.records.every(record => record.reference_year === 2026));
  }
});


test('arquivo ZIP corrompido é rejeitado sem expor conteúdo', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sinan-invalid-'));
  const path = join(directory, 'broken.zip');
  try {
    await writeFile(path, Buffer.from('not a zip file'));
    await assert.rejects(
      readParquetZip(path, { disease: 'dengue', schemaVersion: '2025', onRows() {} }),
      /ZIP inválido/
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
