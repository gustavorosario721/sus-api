import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readParquetZip, createParquetChunkAssembler } from './parquet.js';
import { SINAN_READ_COLUMNS } from './schemas.js';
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
    const result = await adapter(join(fixtureDirectory, name), { schemaVersion, allowMissingNotificationDate: true });
    assert.equal(result.sourceRecordCount, 5);
    assert.equal(result.acceptedRecordCount, 5);
    assert.equal(result.records.length, 1);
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

test('monta blocos Parquet em lotes sem perder nem duplicar linhas', () => {
  const rows = [];
  const assembler = createParquetChunkAssembler(batch => rows.push(...batch), 4);
  for (const [rowStart, rowEnd] of [[0, 2], [2, 4]]) {
    for (const columnName of SINAN_READ_COLUMNS) {
      assembler.add({
        rowStart, rowEnd, columnName,
        columnData: Array.from({ length: rowEnd - rowStart }, (_, index) => `${columnName}-${rowStart + index}`)
      });
    }
  }
  assert.equal(assembler.finish(), 4);
  assert.equal(rows.length, 4);
  assert.equal(new Set(rows.map(row => row.TP_NOT)).size, 4);
});

test('rejeita faixas Parquet sobrepostas ou com lacunas', () => {
  const overlapping = createParquetChunkAssembler(() => {});
  for (const columnName of SINAN_READ_COLUMNS) {
    overlapping.add({ rowStart: 0, rowEnd: 2, columnName, columnData: ['a', 'b'] });
  }
  for (const columnName of SINAN_READ_COLUMNS.slice(0, -1)) {
    overlapping.add({ rowStart: 1, rowEnd: 3, columnName, columnData: ['c', 'd'] });
  }
  const finalColumn = SINAN_READ_COLUMNS.at(-1);
  assert.throws(() => overlapping.add({
    rowStart: 1, rowEnd: 3, columnName: finalColumn, columnData: ['c', 'd']
  }), /sobrepostas/);

  const gap = createParquetChunkAssembler(() => {}, 4);
  for (const columnName of SINAN_READ_COLUMNS) {
    gap.add({ rowStart: 1, rowEnd: 3, columnName, columnData: ['a', 'b'] });
  }
  assert.throws(() => gap.finish(), /lacunas/);
});
