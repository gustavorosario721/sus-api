import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { consolidateSinanSnapshots } from './consolidate.js';
import { createSupabaseSyncPlan } from './collectorContract.js';

const digest = value => createHash('sha256').update(value).digest('hex');

function makeRecord(year, territoryCode, cases, extra = {}) {
  return {
    dataset_key: 'dengue',
    record_key: digest(`dengue|${year}|2026-W01|state|${territoryCode}`),
    reference_year: year,
    reference_period: '2026-W01',
    territory_level: 'state',
    territory_code: territoryCode,
    dimensions: { period_basis: 'notification' },
    measures: { cases },
    source_key: 'SINAN',
    source_reference: 'https://dadosabertos.saude.gov.br/dataset/arboviroses-dengue',
    source_updated_at: null,
    source_metadata: {},
    ...extra
  };
}

function makeSnapshot({ key, version, year, records, updatedAt = '2026-11-28T02:00:00-03:00', suppressed = 0 }) {
  const result = {
    datasetKey: 'dengue',
    records,
    referenceYears: [year],
    sourceRecordCount: 100,
    acceptedRecordCount: 80,
    rejectedRecordCount: 20,
    rejectedByReason: { classification: 20 },
    rejectedClassificationValues: { '8': 20 },
    classificationBreakdown: { excluded: 20, uninterpreted: 0, missingOrZero: 0 },
    rejectedCriterionValues: {},
    criterionBreakdown: { underInvestigation: 0, unknown: 0, missingOrZero: 0 },
    missingFieldCounts: {},
    municipalityResolution: { matched: 80 },
    unresolvedMunicipalityRecordCount: 0,
    stateFallbackRecordCount: 0,
    suppressedGroups: suppressed,
    suppressedGroupsByYear: { [String(year)]: suppressed },
    suppressedCasesByTerritoryLevelByYear: { [String(year)]: { municipality: 0, state: suppressed * 2 } },
    reconciliation: { sourceRowsBalanced: true }
  };
  return {
    resource: {
      key,
      version: String(version),
      updatedAt,
      url: `https://s3.sa-east-1.amazonaws.com/example/${key}.parquet.zip`,
      sha256: digest(key),
      sizeBytes: 1024
    },
    result
  };
}

test('consolida anos disjuntos em uma única versão histórica com proveniência', () => {
  const a = makeSnapshot({ key: 'dengue_2025', version: 2025, year: 2025, records: [makeRecord(2025, '29', 12)] });
  const b = makeSnapshot({ key: 'dengue_2026', version: 2026, year: 2026, records: [makeRecord(2026, '29', 20)] });
  const result = consolidateSinanSnapshots('dengue', [a, b]);

  assert.deepEqual(result.referenceYears, [2025, 2026]);
  assert.equal(result.records.length, 2);
  assert.equal(result.records.reduce((sum, row) => sum + row.measures.cases, 0), 32);
  assert.deepEqual(result.publishedAggregatesByYear['2025'].casesByTerritoryLevel, { municipality: 0, state: 12 });
  assert.deepEqual(result.publishedAggregatesByYear['2026'].casesByTerritoryLevel, { municipality: 0, state: 20 });
  assert.deepEqual(result.archiveManifest[0].aggregates_by_year['2025'].cases_by_territory_level, { municipality: 0, state: 12 });
  assert.equal(result.records[0].source_reference, 'https://dadosabertos.saude.gov.br/dataset/arboviroses-dengue');
  assert.equal(result.records[0].source_key, 'SINAN');
  assert.equal(result.records[0].source_metadata.source_files[0].resource_key, 'dengue_2025');
  assert.equal(result.records[0].source_metadata.source_files[0].archive_sha256, digest('dengue_2025'));

  const plan = createSupabaseSyncPlan(result, { sourceKey: 'sinan' });
  assert.equal(plan.beginArgs.p_dataset_key, 'dengue');
  assert.equal(plan.beginArgs.p_source_reference, result.records[0].source_reference);
  assert.equal(plan.aggregateCount, 2);
  assert.equal(plan.beginArgs.p_metadata.privacy.piiFieldsPersisted, false);
  assert.equal(plan.beginArgs.p_metadata.privacy.minimumGroupSize, 5);
});

test('sobreposição escolhe snapshot mais recente por ano e nunca soma snapshots concorrentes', () => {
  const older = makeSnapshot({
    key: 'dengue_2025',
    version: 2025,
    year: 2026,
    records: [makeRecord(2026, '29', 10), makeRecord(2026, '31', 5)]
  });
  const newer = makeSnapshot({
    key: 'dengue_2026',
    version: 2026,
    year: 2026,
    records: [makeRecord(2026, '29', 12), makeRecord(2026, '33', 7)]
  });
  const result = consolidateSinanSnapshots('dengue', [older, newer]);

  assert.equal(result.records.length, 2);
  assert.deepEqual(result.records.map(row => row.territory_code), ['29', '33']);
  assert.equal(result.records.reduce((sum, row) => sum + row.measures.cases, 0), 19);
  assert.deepEqual(result.reconciliation.selected_snapshots_by_year, { '2026': 'dengue_2026' });
  const overlap = result.reconciliation.overlapping_years[0].comparisons[0];
  assert.equal(overlap.changedGroupsSameKey, 1);
  assert.equal(overlap.onlyInFirst, 1);
  assert.equal(overlap.onlyInSecond, 1);
  assert.deepEqual(overlap.firstCasesByTerritoryLevel, { municipality: 0, state: 19 });
  assert.deepEqual(overlap.secondCasesByTerritoryLevel, { municipality: 0, state: 15 });
});

test('atualização oficial prevalece sobre sufixo anual quando timestamps divergem', () => {
  const newerByDate = makeSnapshot({
    key: 'dengue_2025_revised',
    version: 2025,
    year: 2026,
    updatedAt: '2026-12-01T00:00:00Z',
    records: [makeRecord(2026, '29', 17)]
  });
  const higherVersionOlderDate = makeSnapshot({
    key: 'dengue_2026',
    version: 2026,
    year: 2026,
    updatedAt: '2026-11-28T00:00:00Z',
    records: [makeRecord(2026, '29', 12)]
  });
  const result = consolidateSinanSnapshots('dengue', [higherVersionOlderDate, newerByDate]);
  assert.equal(result.records[0].measures.cases, 17);
  assert.equal(result.reconciliation.selected_snapshots_by_year['2026'], 'dengue_2025_revised');
});

test('empate de atualização usa versão do snapshot e chave como desempate estável', () => {
  const first = makeSnapshot({ key: 'dengue_2025', version: 2025, year: 2026, records: [makeRecord(2026, '29', 10)] });
  const second = makeSnapshot({ key: 'dengue_2026', version: 2026, year: 2026, records: [makeRecord(2026, '29', 11)] });
  const resultA = consolidateSinanSnapshots('dengue', [first, second]);
  const resultB = consolidateSinanSnapshots('dengue', [second, first]);
  assert.equal(resultA.records[0].measures.cases, 11);
  assert.equal(resultB.records[0].measures.cases, 11);
  assert.equal(resultA.reconciliation.selected_snapshots_by_year['2026'], 'dengue_2026');
});

test('anos com todos os grupos suprimidos permanecem no histórico sem publicar linha', () => {
  const suppressed = makeSnapshot({ key: 'dengue_2025', version: 2025, year: 2025, records: [], suppressed: 3 });
  const result = consolidateSinanSnapshots('dengue', [suppressed]);
  assert.deepEqual(result.referenceYears, [2025]);
  assert.equal(result.records.length, 0);
  assert.equal(result.suppressedGroups, 3);
  assert.deepEqual(result.suppressedGroupsByYear, { '2025': 3 });
  assert.equal(result.suppressedCasesByTerritoryLevel.state, 6);
});

test('rejeita snapshots sem hash, URL oficial ou com doença divergente', () => {
  const valid = makeSnapshot({ key: 'dengue_2025', version: 2025, year: 2025, records: [makeRecord(2025, '29', 12)] });
  assert.throws(() => consolidateSinanSnapshots('dengue', [{ ...valid, resource: { ...valid.resource, sha256: null } }]), /proveniência/);
  assert.throws(() => consolidateSinanSnapshots('dengue', [{ ...valid, resource: { ...valid.resource, url: 'http://example.com/a.zip' } }]), /proveniência/);
  assert.throws(() => consolidateSinanSnapshots('zika', [valid]), /proveniência/);
});

test('não persiste PII e preserva proveniência do arquivo selecionado', () => {
  const a = makeSnapshot({ key: 'dengue_2025', version: 2025, year: 2025, records: [makeRecord(2025, '29', 12)] });
  const result = consolidateSinanSnapshots('dengue', [a]);
  const json = JSON.stringify(result);
  assert.doesNotMatch(json, /CPF|CNS|NM_PACIENT|NU_NOTIFIC|patient_name/i);
  assert.equal(result.privacy.piiFieldsPersisted, false);
  assert.equal(result.privacy.minimumGroupSize, 5);
});

test('bloqueia consolidação se qualquer arquivo não reconciliar as linhas de origem', () => {
  const valid = makeSnapshot({ key: 'dengue_2025', version: 2025, year: 2025, records: [makeRecord(2025, '29', 12)] });
  const invalid = {
    ...valid,
    resource: { ...valid.resource, key: 'dengue_2026', version: '2026' },
    result: { ...valid.result, reconciliation: { sourceRowsBalanced: false } }
  };
  assert.throws(() => consolidateSinanSnapshots('dengue', [valid, invalid]), /reconciliação de linhas/);
});
