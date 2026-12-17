import test from 'node:test';
import assert from 'node:assert/strict';
import { adaptDengueRows } from './adapters/dengue.js';
import { adaptChikungunyaRows } from './adapters/chikungunya.js';
import { adaptZikaRows } from './adapters/zika.js';
import { getSinanSchema, validateSinanSchema } from './schemas.js';
const crosswalk = new Map([['292740', { status: 'matched', ibgeCode: '2927408', ufCode: '29' }]]);
function sinanRow(overrides = {}) {
  return {
    TP_NOT: '2', ID_AGRAVO: 'A90', DT_NOTIFIC: new Date('2026-01-04T00:00:00.000Z'), NU_ANO: '2026', SEM_NOT: '202601',
    SG_UF: '29', ID_MN_RESI: '292740', CLASSI_FIN: '10',
    CRITERIO: '1', NDUPLIC_N: '0', NM_PACIENT: 'NOME TESTE',
    NU_CNS: '000000000000000', ...overrides
  };
}
test('Dengue usa ano e semana de notificação, com município IBGE validado', async () => {
  const result = await adaptDengueRows(Array.from({ length: 5 }, () => sinanRow()), { crosswalk });
  assert.equal(result.sourceRecordCount, 5);
  assert.equal(result.acceptedRecordCount, 5);
  assert.equal(result.records.length, 2);
  assert.deepEqual(result.records.map(row => row.reference_year), [2026, 2026]);
  assert.deepEqual(result.records.map(row => row.reference_period), ['2026-W01', '2026-W01']);
  assert.ok(result.records.some(row => row.territory_level === 'municipality' && row.territory_code === '2927408'));
  assert.ok(result.records.some(row => row.territory_level === 'state' && row.territory_code === '29'));
  const municipality = result.records.find(row => row.territory_level === 'municipality');
  assert.equal(municipality.dimensions.period_basis, 'notification');
  assert.equal(result.reconciliation.sourceRowsBalanced, true);
  assert.equal(result.reconciliation.byTerritoryLevel.municipality.balanced, true);
  assert.equal(result.reconciliation.byTerritoryLevel.state.balanced, true);
  assert.equal(result.aggregateCasesByTerritoryLevel.municipality, 5);
  assert.equal(result.aggregateCasesByTerritoryLevel.state, 5);
  assert.deepEqual(municipality.source_metadata.source_municipality_codes, ['292740']);
});
test('agregado usa ano epidemiológico de SEM_NOT e preserva anos civis da semana', async () => {
  const rows = [
    ...Array.from({ length: 3 }, () => sinanRow({ DT_NOTIFIC: '2024-12-31', NU_ANO: '2024', SEM_NOT: '202501' })),
    ...Array.from({ length: 2 }, () => sinanRow({ DT_NOTIFIC: '2025-01-02', NU_ANO: '2025', SEM_NOT: '202501' }))
  ];
  const result = await adaptDengueRows(rows, { crosswalk });
  assert.equal(result.acceptedRecordCount, 5);
  assert.deepEqual(result.records.map(row => row.reference_year), [2025, 2025]);
  assert.deepEqual(result.records.map(row => row.reference_period), ['2025-W01', '2025-W01']);
  assert.ok(result.records.every(row => row.dimensions.source_sem_not === '202501'));
  assert.ok(result.records.every(row => row.dimensions.notification_civil_years === '2024,2025'));
});

test('Dengue exclui somente duplicidades marcadas para não contar', async () => {
  const rows = [...Array.from({ length: 5 }, () => sinanRow({ NDUPLIC_N: '1' })), sinanRow({ NDUPLIC_N: '2' })];
  const result = await adaptDengueRows(rows, { crosswalk });
  assert.equal(result.acceptedRecordCount, 5);
  assert.equal(result.rejectedByReason.duplicate, 1);
});
test('Dengue rejeita classificações descartadas ou não documentadas', async () => {
  const rows = [...Array.from({ length: 5 }, () => sinanRow()), sinanRow({ CLASSI_FIN: '5' }), sinanRow({ CLASSI_FIN: '8' }), sinanRow({ CLASSI_FIN: '99' })];
  const result = await adaptDengueRows(rows, { crosswalk });
  assert.equal(result.acceptedRecordCount, 5);
  assert.equal(result.rejectedByReason.classification, 3);
  assert.deepEqual(result.classificationBreakdown, { excluded: 1, uninterpreted: 2, missingOrZero: 0 });
});
test('Chikungunya aceita CID A92.0/classificação 13 e exclui somente duplicidade 2', async () => {
  const rows = [...Array.from({ length: 5 }, () => sinanRow({ ID_AGRAVO: 'A92.0', CLASSI_FIN: '13', NDUPLIC_N: '1' })), sinanRow({ ID_AGRAVO: 'A920', CLASSI_FIN: '13', NDUPLIC_N: '2' }), sinanRow({ ID_AGRAVO: 'A920', CLASSI_FIN: '5', NDUPLIC_N: '1' })];
  const result = await adaptChikungunyaRows(rows, { crosswalk });
  assert.equal(result.acceptedRecordCount, 5);
  assert.equal(result.rejectedByReason.duplicate, 1);
  assert.equal(result.rejectedByReason.classification, 1);
  assert.deepEqual(result.classificationBreakdown, { excluded: 1, uninterpreted: 0, missingOrZero: 0 });
  assert.ok(result.records.every(row => row.dataset_key === 'chikungunya'));
});
test('Zika mantém NDUPLIC_N=1, exclui somente 2 e não interpreta CLASSI_FIN=8', async () => {
  const rows = [
    ...Array.from({ length: 5 }, () => sinanRow({ ID_AGRAVO: 'A92.8', CLASSI_FIN: '1', NDUPLIC_N: '1' })),
    sinanRow({ ID_AGRAVO: 'A92.8', CLASSI_FIN: '8' }),
    sinanRow({ ID_AGRAVO: 'A92.8', CLASSI_FIN: '2' }),
    sinanRow({ ID_AGRAVO: 'A92.8', CLASSI_FIN: '99' }),
    sinanRow({ ID_AGRAVO: 'A92.8', CLASSI_FIN: '1', NDUPLIC_N: '2' })
  ];
  const result = await adaptZikaRows(rows, { crosswalk });
  assert.equal(result.acceptedRecordCount, 5);
  assert.equal(result.rejectedByReason.classification, 3);
  assert.equal(result.rejectedClassificationValues['8'], 1);
  assert.equal(result.rejectedClassificationValues['2'], 1);
  assert.equal(result.rejectedClassificationValues['99'], 1);
  assert.deepEqual(result.classificationBreakdown, { excluded: 1, uninterpreted: 2, missingOrZero: 0 });
  assert.equal(result.rejectedByReason.duplicate, 1);
  assert.equal(result.records[0].dimensions.classification_scope, 'confirmed_final_classification');
});
test('DT_NOTIFIC ausente, inválida ou incompatível com NU_ANO é tratada explicitamente', async () => {
  const invalidDate = await adaptDengueRows(Array.from({ length: 5 }, () => sinanRow({ DT_NOTIFIC: '2026-02-31' })));
  assert.equal(invalidDate.acceptedRecordCount, 0);
  assert.equal(invalidDate.rejectedByReason.notification_date_invalid, 5);

  const missingDate = await adaptDengueRows(Array.from({ length: 5 }, () => sinanRow({ DT_NOTIFIC: null })));
  assert.equal(missingDate.acceptedRecordCount, 0);
  assert.equal(missingDate.rejectedByReason.notification_date_missing, 5);

  const mismatchedYear = await adaptDengueRows(Array.from({ length: 5 }, () => sinanRow({ DT_NOTIFIC: new Date('2025-12-31T00:00:00.000Z'), NU_ANO: '2025', SEM_NOT: '202601' })));
  assert.equal(mismatchedYear.acceptedRecordCount, 0);
  assert.equal(mismatchedYear.rejectedByReason.date_week_mismatch, 5);
});
test('CRITERIO=3 (em investigação) não é publicado como classificação confirmada', async () => {
  const dengue = await adaptDengueRows(Array.from({ length: 5 }, () => sinanRow({ CLASSI_FIN: '10', CRITERIO: '3' })));
  assert.equal(dengue.acceptedRecordCount, 0);
  assert.equal(dengue.rejectedByReason.criterion, 5);
  assert.equal(dengue.rejectedCriterionValues['3'], 5);
  assert.equal(dengue.criterionBreakdown.underInvestigation, 5);

  const chikungunya = await adaptChikungunyaRows(Array.from({ length: 5 }, () => sinanRow({ ID_AGRAVO: 'A92.0', CLASSI_FIN: '13', CRITERIO: '3' })));
  assert.equal(chikungunya.acceptedRecordCount, 0);
  assert.equal(chikungunya.rejectedByReason.criterion, 5);
  assert.equal(chikungunya.rejectedCriterionValues['3'], 5);

  const zika = await adaptZikaRows(Array.from({ length: 5 }, () => sinanRow({ ID_AGRAVO: 'A92.8', CLASSI_FIN: '1', CRITERIO: '3' })));
  assert.equal(zika.acceptedRecordCount, 0);
  assert.equal(zika.rejectedByReason.criterion, 5);
  assert.equal(zika.rejectedCriterionValues['3'], 5);
  const unknownCriterion = await adaptZikaRows(Array.from({ length: 5 }, () => sinanRow({ ID_AGRAVO: 'A92.8', CLASSI_FIN: '1', CRITERIO: '9' })));
  assert.equal(unknownCriterion.rejectedCriterionValues['9'], 5);
  assert.equal(unknownCriterion.criterionBreakdown.unknown, 5);
});
test('classificação e critério em branco são contados como ausentes, não desconhecidos', async () => {
  const classificationMissing = await adaptDengueRows(Array.from({ length: 5 }, () => sinanRow({ CLASSI_FIN: '' })));
  assert.deepEqual(classificationMissing.classificationBreakdown, { excluded: 0, uninterpreted: 0, missingOrZero: 5 });
  const criterionMissing = await adaptDengueRows(Array.from({ length: 5 }, () => sinanRow({ CRITERIO: '' })));
  assert.deepEqual(criterionMissing.criterionBreakdown, { underInvestigation: 0, unknown: 0, missingOrZero: 5 });
});

test('supressão de grupos pequenos usa mínimo de cinco', async () => {
  const result = await adaptDengueRows(Array.from({ length: 4 }, () => sinanRow()), { crosswalk });
  assert.equal(result.records.length, 0);
  assert.equal(result.suppressedGroups, 2);
  assert.deepEqual(result.referenceYears, [2026]);
  assert.deepEqual(result.suppressedGroupsByYear, { '2026': 2 });
  assert.equal(result.privacy.minimumGroupSize, 5);
  assert.deepEqual(result.suppressedCasesByTerritoryLevel, { municipality: 4, state: 4 });
  assert.equal(result.reconciliation.byTerritoryLevel.municipality.balanced, true);
  assert.equal(result.reconciliation.byTerritoryLevel.state.balanced, true);
});
test('SEM_NOT incompatível com a semana da DT_NOTIFIC é rejeitado', async () => {
  const result = await adaptDengueRows(Array.from({ length: 5 }, () => sinanRow({ SEM_NOT: '202501' })));
  assert.equal(result.acceptedRecordCount, 0);
  assert.equal(result.rejectedByReason.date_week_mismatch, 5);
});
test('código sem crosswalk não vira município: UF é preservada e pendência contabilizada', async () => {
  const result = await adaptDengueRows(Array.from({ length: 5 }, () => sinanRow()));
  assert.equal(result.acceptedRecordCount, 5);
  assert.equal(result.unresolvedMunicipalityRecordCount, 5);
  assert.equal(result.stateFallbackRecordCount, 5);
  assert.equal(result.rowsByTerritoryLevel.state, 5);
  assert.equal(result.aggregateCasesByTerritoryLevel.state, 5);
  assert.equal(result.reconciliation.byTerritoryLevel.state.balanced, true);
  assert.deepEqual(result.records.map(row => row.territory_level), ['state']);
  assert.deepEqual(result.records[0].source_metadata.unresolved_source_municipality_codes, [
    { status: 'crosswalk_unavailable', source_code: '292740', record_count: 5 }
  ]);
  assert.deepEqual(result.unresolvedMunicipalityCodes, [
    { status: 'crosswalk_unavailable', source_code: '292740', record_count: 5 }
  ]);
});
test('fallback estadual identifica explicitamente o código municipal ausente', async () => {
  const result = await adaptDengueRows(Array.from({ length: 5 }, () => sinanRow({ ID_MN_RESI: '' })));
  assert.equal(result.acceptedRecordCount, 5);
  assert.equal(result.stateFallbackRecordCount, 5);
  assert.deepEqual(result.records.map(row => row.territory_level), ['state']);
  assert.deepEqual(result.records[0].source_metadata.unresolved_source_municipality_codes, [
    { status: 'missing', source_code: '(missing)', record_count: 5 }
  ]);
  assert.deepEqual(result.unresolvedMunicipalityCodes, [
    { status: 'missing', source_code: '(missing)', record_count: 5 }
  ]);
});

test('saídas não contêm PII nem campos demográficos individuais', async () => {
  const result = await adaptDengueRows(Array.from({ length: 5 }, () => sinanRow()), { crosswalk });
  const serialized = JSON.stringify(result);
  assert.doesNotMatch(serialized, /NM_PACIENT|NU_CNS|cpf|telefone|nome teste|000000000000000/i);
  for (const record of result.records) {
    const expected = [
      'dataset_key', 'dimensions', 'measures', 'record_key', 'reference_period',
      'reference_year', 'source_key', 'source_reference', 'territory_code', 'territory_level'
    ];
    if (record.territory_level === 'municipality') expected.push('source_metadata');
    assert.deepEqual(Object.keys(record).sort(), expected.sort());
    assert.equal(record.record_key.length, 64);
  }
});
test('esquemas inspecionados são estritos e compatíveis entre anos confirmados', () => {
  const chik2025 = getSinanSchema('chikungunya', '2025');
  const chik2026 = getSinanSchema('chikungunya', '2026');
  const zika2024 = getSinanSchema('zika', '2024');
  const zika2025 = getSinanSchema('zika', '2025');
  const zika2026 = getSinanSchema('zika', '2026');
  const dengue2026 = getSinanSchema('dengue', '2026');
  assert.deepEqual(chik2025, chik2026);
  assert.deepEqual(zika2024, zika2025);
  assert.deepEqual(zika2025, zika2026);
  assert.deepEqual(getSinanSchema('dengue', '2025'), dengue2026);
  assert.equal(validateSinanSchema('dengue', '2025', getSinanSchema('dengue', '2025')).columnCount, 121);
  assert.throws(() => validateSinanSchema('dengue', '2025', [...getSinanSchema('dengue', '2025'), { name: 'NEW_FIELD', type: 'string' }]), /desconhecido/);
  const changedType = getSinanSchema('zika', '2024').map(field => field.name === 'NU_ANO' ? { ...field, type: 'int64' } : field);
  assert.throws(() => validateSinanSchema('zika', '2024', changedType), /Tipo de coluna/);
  assert.throws(() => validateSinanSchema('dengue', '2024', []), /não inspecionada/);
});
test('campos ausentes são contabilizados independentemente do primeiro motivo de rejeição', async () => {
  const missingDateRows = Array.from({ length: 5 }, () => sinanRow({ DT_NOTIFIC: null, ID_MN_RESI: '' }));
  const missingDate = await adaptDengueRows(missingDateRows);
  assert.equal(missingDate.rejectedByReason.notification_date_missing, 5);
  assert.equal(missingDate.missingFieldCounts.DT_NOTIFIC, 5);
  assert.equal(missingDate.missingFieldCounts.ID_MN_RESI, 5);

  const missingTimeRows = Array.from({ length: 5 }, () => sinanRow({ NU_ANO: '', SEM_NOT: '' }));
  const missingTime = await adaptDengueRows(missingTimeRows);
  assert.equal(missingTime.rejectedByReason.temporal_year_missing, 5);
  assert.equal(missingTime.missingFieldCounts.NU_ANO, 5);
  assert.equal(missingTime.missingFieldCounts.SEM_NOT, 5);
});

test('ano/semana ausentes e ausência de todo território são rejeitados', async () => {
  const missingTime = await adaptDengueRows(Array.from({ length: 5 }, () => sinanRow({ NU_ANO: '', SEM_NOT: '' })));
  assert.equal(missingTime.acceptedRecordCount, 0);
  assert.equal(missingTime.rejectedByReason.temporal_year_missing, 5);
  const missingTerritory = await adaptDengueRows(Array.from({ length: 5 }, () => sinanRow({ ID_MN_RESI: '', SG_UF: '' })));
  assert.equal(missingTerritory.acceptedRecordCount, 0);
  assert.equal(missingTerritory.rejectedByReason.territory, 5);
});
test('acumulação permanece contínua entre blocos e não duplica agregações', async () => {
  async function* chunks() {
    for (const row of Array.from({ length: 2 }, () => sinanRow())) yield row;
    for (const row of Array.from({ length: 3 }, () => sinanRow())) yield row;
  }
  const result = await adaptDengueRows(chunks(), { crosswalk });
  assert.equal(result.sourceRecordCount, 5);
  assert.equal(result.acceptedRecordCount, 5);
  assert.equal(result.records.find(row => row.territory_level === 'municipality').measures.cases, 5);
  assert.equal(result.records.find(row => row.territory_level === 'state').measures.cases, 5);
});

test('ano de snapshot é observado mesmo quando todas as notificações daquele ano são rejeitadas', async () => {
  const rows = [
    ...Array.from({ length: 5 }, () => sinanRow({ NU_ANO: '2026', DT_NOTIFIC: '2026-01-04' })),
    sinanRow({ NU_ANO: '2025', DT_NOTIFIC: '2025-01-04', SEM_NOT: '202501', CLASSI_FIN: '8' })
  ];
  const result = await adaptDengueRows(rows, { crosswalk });
  assert.equal(result.acceptedRecordCount, 5);
  assert.equal(result.rejectedByReason.classification, 1);
  assert.deepEqual(result.referenceYears, [2025, 2026]);
  assert.deepEqual(result.records.map(row => row.reference_year), [2026, 2026]);
});
