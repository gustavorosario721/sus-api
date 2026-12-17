import test from 'node:test';
import assert from 'node:assert/strict';
import { adaptDengueRows } from './adapters/dengue.js';
import { adaptChikungunyaRows } from './adapters/chikungunya.js';
import { adaptZikaRows } from './adapters/zika.js';
import { getSinanSchema, validateSinanSchema } from './schemas.js';

function sinanRow(overrides = {}) {
  return {
    TP_NOT: '2',
    ID_AGRAVO: 'A90',
    NU_ANO: '2026',
    SEM_NOT: '202601',
    SG_UF: '29',
    ID_MN_RESI: '292740',
    CLASSI_FIN: '10',
    CRITERIO: '1',
    NDUPLIC_N: '0',
    NM_PACIENT: 'NOME TESTE',
    NU_CNS: '000000000000000',
    ...overrides
  };
}

test('Dengue usa ano e semana dos registros, não o ano no nome do arquivo', async () => {
  const rows = Array.from({ length: 5 }, () => sinanRow());
  const result = await adaptDengueRows(rows);
  assert.equal(result.sourceRecordCount, 5);
  assert.equal(result.acceptedRecordCount, 5);
  assert.equal(result.records.length, 2);
  assert.deepEqual(result.records.map(row => row.reference_year), [2026, 2026]);
  assert.deepEqual(result.records.map(row => row.reference_period), ['2026-W01', '2026-W01']);
  assert.ok(result.records.some(row => row.territory_level === 'municipality' && row.territory_code === '292740'));
  assert.ok(result.records.some(row => row.territory_level === 'state' && row.territory_code === 'BA'));
});

test('Dengue rejeita classificações descartadas ou não documentadas', async () => {
  const rows = [
    ...Array.from({ length: 5 }, () => sinanRow()),
    sinanRow({ CLASSI_FIN: '5' }),
    sinanRow({ CLASSI_FIN: '8' })
  ];
  const result = await adaptDengueRows(rows);
  assert.equal(result.acceptedRecordCount, 5);
  assert.equal(result.rejectedByReason.classification, 2);
});

test('Chikungunya aceita CID A92.0 e classificação final 13', async () => {
  const rows = Array.from({ length: 5 }, () => sinanRow({
    ID_AGRAVO: 'A92.0', CLASSI_FIN: '13'
  }));
  const result = await adaptChikungunyaRows(rows);
  assert.equal(result.acceptedRecordCount, 5);
  assert.equal(result.records.length, 2);
  assert.ok(result.records.every(row => row.dataset_key === 'chikungunya'));
});

test('Zika conta apenas classificação confirmada documentada e exclui descartados/duplicidades', async () => {
  const rows = [
    ...Array.from({ length: 5 }, () => sinanRow({
      ID_AGRAVO: 'A92.8', CLASSI_FIN: '1'
    })),
    sinanRow({ ID_AGRAVO: 'A92.8', CLASSI_FIN: '8' }),
    sinanRow({ ID_AGRAVO: 'A92.8', CLASSI_FIN: '2' }),
    sinanRow({ ID_AGRAVO: 'A92.8', CLASSI_FIN: '1', NDUPLIC_N: '2' })
  ];
  const result = await adaptZikaRows(rows);
  assert.equal(result.acceptedRecordCount, 5);
  assert.equal(result.rejectedByReason.classification, 2);
  assert.equal(result.rejectedByReason.duplicate, 1);
});

test('supressão de pequenos grupos usa o mínimo de cinco registros', async () => {
  const result = await adaptDengueRows(Array.from({ length: 4 }, () => sinanRow()));
  assert.equal(result.records.length, 0);
  assert.equal(result.suppressedGroups, 2);
  assert.equal(result.privacy.minimumGroupSize, 5);
});

test('período inconsistente com NU_ANO e território inválido são rejeitados', async () => {
  const rows = Array.from({ length: 5 }, () => sinanRow({ SEM_NOT: '202501', ID_MN_RESI: '' }));
  const result = await adaptDengueRows(rows);
  assert.equal(result.acceptedRecordCount, 0);
  assert.equal(result.rejectedByReason.temporal, 5);
});

test('saídas não contêm PII nem campos demográficos individuais', async () => {
  const result = await adaptDengueRows(Array.from({ length: 5 }, () => sinanRow()));
  const serialized = JSON.stringify(result);
  assert.doesNotMatch(serialized, /NM_PACIENT|NU_CNS|cpf|telefone|nome teste|000000000000000/i);
  for (const record of result.records) {
    assert.deepEqual(Object.keys(record).sort(), [
      'dataset_key', 'dimensions', 'measures', 'record_key', 'reference_period',
      'reference_year', 'source_key', 'source_reference', 'territory_code', 'territory_level'
    ].sort());
  }
});

test('esquemas inspecionados são estritos e compatíveis entre anos confirmados', () => {
  const chik2025 = getSinanSchema('chikungunya', '2025');
  const chik2026 = getSinanSchema('chikungunya', '2026');
  const zika2024 = getSinanSchema('zika', '2024');
  const zika2026 = getSinanSchema('zika', '2026');
  assert.deepEqual(chik2025, chik2026);
  assert.deepEqual(zika2024, zika2026);
  assert.equal(validateSinanSchema('dengue', '2025', getSinanSchema('dengue', '2025')).columnCount, 121);
  assert.throws(() => validateSinanSchema('dengue', '2025', [...getSinanSchema('dengue', '2025'), { name: 'NEW_FIELD', type: 'string' }]), /desconhecido/);
  const changedType = getSinanSchema('zika', '2024').map(field => field.name === 'NU_ANO' ? { ...field, type: 'int64' } : field);
  assert.throws(() => validateSinanSchema('zika', '2024', changedType), /Tipo de coluna/);
  assert.throws(() => validateSinanSchema('dengue', '2024', []), /não inspecionada/);
});

test('município ausente usa somente a UF de residência, sem inventar município', async () => {
  const rows = Array.from({ length: 5 }, () => sinanRow({ ID_MN_RESI: '' }));
  const result = await adaptDengueRows(rows);
  assert.equal(result.acceptedRecordCount, 5);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].territory_level, 'state');
  assert.equal(result.records[0].territory_code, 'BA');
});

test('ano/semana ausentes e ausência de todo território são rejeitados', async () => {
  const missingTime = await adaptDengueRows(
    Array.from({ length: 5 }, () => sinanRow({ NU_ANO: '', SEM_NOT: '' }))
  );
  assert.equal(missingTime.acceptedRecordCount, 0);
  assert.equal(missingTime.rejectedByReason.temporal, 5);

  const missingTerritory = await adaptDengueRows(
    Array.from({ length: 5 }, () => sinanRow({ ID_MN_RESI: '', SG_UF: '' }))
  );
  assert.equal(missingTerritory.acceptedRecordCount, 0);
  assert.equal(missingTerritory.rejectedByReason.territory, 5);
});
