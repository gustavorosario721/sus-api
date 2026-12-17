import { createHash } from 'node:crypto';

const DATASET_REFERENCES = Object.freeze({
  dengue: 'https://dadosabertos.saude.gov.br/dataset/arboviroses-dengue',
  chikungunya: 'https://dadosabertos.saude.gov.br/dataset/arboviroses-febre-de-chikungunya',
  zika: 'https://dadosabertos.saude.gov.br/dataset/arboviroses-zika-virus'
});

const sumObjects = (snapshots, field) => snapshots.reduce((total, snapshot) => {
  for (const [key, value] of Object.entries(snapshot.result[field] || {})) {
    total[key] = (total[key] || 0) + Number(value || 0);
  }
  return total;
}, Object.create(null));

function compareSnapshotsForYear(candidates, year) {
  const maps = candidates.map(snapshot => new Map(
    snapshot.result.records
      .filter(record => record.reference_year === year)
      .map(record => [record.record_key, record])
  ));
  const [first, ...others] = maps;
  const comparisons = others.map((other, index) => {
    let identicalGroups = 0;
    let changedGroupsSameKey = 0;
    for (const [key, recordA] of first) {
      const recordB = other.get(key);
      if (!recordB) continue;
      if (JSON.stringify(recordA.measures) === JSON.stringify(recordB.measures)
        && JSON.stringify(recordA.dimensions) === JSON.stringify(recordB.dimensions)) identicalGroups += 1;
      else changedGroupsSameKey += 1;
    }
    const casesByTerritoryLevel = records => ({
      municipality: [...records.values()].filter(record => record.territory_level === 'municipality')
        .reduce((sum, record) => sum + Number(record.measures?.cases || 0), 0),
      state: [...records.values()].filter(record => record.territory_level === 'state')
        .reduce((sum, record) => sum + Number(record.measures?.cases || 0), 0)
    });
    const firstCasesByTerritoryLevel = casesByTerritoryLevel(first);
    const secondCasesByTerritoryLevel = casesByTerritoryLevel(other);
    return {
      firstResource: candidates[0].resource.key,
      secondResource: candidates[index + 1].resource.key,
      firstGroups: first.size,
      secondGroups: other.size,
      identicalGroups,
      changedGroupsSameKey,
      onlyInFirst: [...first.keys()].filter(key => !other.has(key)).length,
      onlyInSecond: [...other.keys()].filter(key => !first.has(key)).length,
      firstCasesByTerritoryLevel,
      secondCasesByTerritoryLevel
    };
  });
  return comparisons;
}

function snapshotOrder(a, b) {
  const updatedA = Date.parse(a.resource.updatedAt || '') || 0;
  const updatedB = Date.parse(b.resource.updatedAt || '') || 0;
  if (updatedA !== updatedB) return updatedB - updatedA;
  const versionA = Number(a.resource.version);
  const versionB = Number(b.resource.version);
  if (versionA !== versionB) return versionB - versionA;
  return String(a.resource.key).localeCompare(String(b.resource.key));
}

/**
 * Build one disease-wide historical snapshot from validated annual archives.
 * For overlapping reference years, the latest official snapshot wins; counts
 * are never added across overlapping snapshots.
 */
export function consolidateSinanSnapshots(datasetKey, snapshots) {
  if (!Object.hasOwn(DATASET_REFERENCES, datasetKey) || !Array.isArray(snapshots) || snapshots.length === 0) {
    throw new Error('Conjunto histórico vazio ou doença não suportada.');
  }

  const validated = snapshots.map(snapshot => {
    const resource = snapshot?.resource;
    const result = snapshot?.result;
    if (result?.datasetKey !== datasetKey || !Array.isArray(result.records)
      || !Array.isArray(result.referenceYears) || !result.referenceYears.length
      || !resource?.key || !/^https:\/\//.test(resource.url || '')
      || !Number.isInteger(Number(resource.version))
      || !/^[a-f0-9]{64}$/i.test(resource.sha256 || '')
      || !Number.isInteger(resource.sizeBytes) || resource.sizeBytes <= 0) {
      throw new Error('Arquivo anual sem validação, versão ou proveniência verificável.');
    }
    if (resource.updatedAt && !Number.isFinite(Date.parse(resource.updatedAt))) {
      throw new Error('Data de atualização da fonte inválida.');
    }
    return snapshot;
  });

  if (validated.some(snapshot => snapshot.result.reconciliation?.sourceRowsBalanced !== true)) {
    throw new Error('Arquivo anual não passou na reconciliação de linhas; publicação bloqueada.');
  }

  const years = [...new Set(validated.flatMap(snapshot => snapshot.result.referenceYears))].sort((a, b) => a - b);
  const selectedByYear = new Map();
  const overlapReport = [];

  for (const year of years) {
    const candidates = validated
      .filter(snapshot => snapshot.result.referenceYears.includes(year))
      .sort(snapshotOrder);
    if (!candidates.length) throw new Error('Ano de referência sem arquivo validado.');
    selectedByYear.set(year, candidates[0]);
    if (candidates.length > 1) {
      overlapReport.push({
        referenceYear: year,
        selectedResource: candidates[0].resource.key,
        selectionRule: 'updated_at_desc_then_snapshot_version_desc_then_resource_key',
        comparisons: compareSnapshotsForYear(candidates, year)
      });
    }
  }

  const recordsByKey = new Map();
  for (const year of years) {
    const selected = selectedByYear.get(year);
    for (const record of selected.result.records.filter(item => item.reference_year === year)) {
      if (recordsByKey.has(record.record_key)) {
        throw new Error('Chave agregada repetida após seleção determinística de snapshots.');
      }
      const resource = selected.resource;
      const sourceFile = {
        resource_key: resource.key,
        snapshot_version: String(resource.version),
        source_url: resource.url,
        archive_sha256: resource.sha256,
        archive_size_bytes: resource.sizeBytes,
        source_updated_at: resource.updatedAt || null
      };
      recordsByKey.set(record.record_key, {
        ...record,
        source_key: 'SINAN',
        source_reference: DATASET_REFERENCES[datasetKey],
        source_updated_at: null,
        source_metadata: {
          ...(record.source_metadata || {}),
          source_files: [sourceFile]
        }
      });
    }
  }

  const records = [...recordsByKey.values()].sort((a, b) =>
    a.reference_year - b.reference_year
      || a.reference_period.localeCompare(b.reference_period)
      || a.territory_level.localeCompare(b.territory_level)
      || a.territory_code.localeCompare(b.territory_code)
  );

  const aggregateCountsByTerritoryLevel = {
    municipality: records.filter(record => record.territory_level === 'municipality').length,
    state: records.filter(record => record.territory_level === 'state').length
  };
  const aggregateCasesByTerritoryLevel = {
    municipality: records.filter(record => record.territory_level === 'municipality')
      .reduce((sum, record) => sum + Number(record.measures.cases || 0), 0),
    state: records.filter(record => record.territory_level === 'state')
      .reduce((sum, record) => sum + Number(record.measures.cases || 0), 0)
  };

  const suppressedGroupsByYear = {};
  const suppressedCasesByTerritoryLevel = { municipality: 0, state: 0 };
  for (const year of years) {
    const result = selectedByYear.get(year).result;
    suppressedGroupsByYear[String(year)] = Number(result.suppressedGroupsByYear?.[String(year)] || 0);
    const yearSuppressed = result.suppressedCasesByTerritoryLevelByYear?.[String(year)] || {};
    suppressedCasesByTerritoryLevel.municipality += Number(yearSuppressed.municipality || 0);
    suppressedCasesByTerritoryLevel.state += Number(yearSuppressed.state || 0);
  }

  const publishedAggregatesByYear = Object.fromEntries(years.map(year => {
    const yearRecords = records.filter(record => record.reference_year === year);
    const selectedResult = selectedByYear.get(year).result;
    const sumLevel = level => yearRecords.filter(record => record.territory_level === level)
      .reduce((sum, record) => sum + Number(record.measures?.cases || 0), 0);
    const countLevel = level => yearRecords.filter(record => record.territory_level === level).length;
    const suppressed = selectedResult.suppressedCasesByTerritoryLevelByYear?.[String(year)] || {};
    return [String(year), {
      selectedResource: selectedByYear.get(year).resource.key,
      publishedGroups: yearRecords.length,
      groupsByTerritoryLevel: {
        municipality: countLevel('municipality'),
        state: countLevel('state')
      },
      casesByTerritoryLevel: {
        municipality: sumLevel('municipality'),
        state: sumLevel('state')
      },
      suppressedGroups: Number(selectedResult.suppressedGroupsByYear?.[String(year)] || 0),
      suppressedCasesByTerritoryLevel: {
        municipality: Number(suppressed.municipality || 0),
        state: Number(suppressed.state || 0)
      }
    }];
  }));

  const archiveManifest = validated.map(snapshot => ({
    resource_key: snapshot.resource.key,
    snapshot_version: String(snapshot.resource.version),
    source_url: snapshot.resource.url,
    archive_sha256: snapshot.resource.sha256,
    archive_size_bytes: snapshot.resource.sizeBytes,
    source_updated_at: snapshot.resource.updatedAt || null,
    source_record_count: snapshot.result.sourceRecordCount,
    accepted_record_count: snapshot.result.acceptedRecordCount,
    rejected_record_count: snapshot.result.rejectedRecordCount,
    reference_years: snapshot.result.referenceYears,
    published_group_count: snapshot.result.records.length,
    aggregates_by_year: Object.fromEntries(snapshot.result.referenceYears.map(year => {
      const yearRecords = snapshot.result.records.filter(record => record.reference_year === year);
      const sumLevel = level => yearRecords.filter(record => record.territory_level === level)
        .reduce((sum, record) => sum + Number(record.measures?.cases || 0), 0);
      return [String(year), {
        published_groups: yearRecords.length,
        cases_by_territory_level: {
          municipality: sumLevel('municipality'),
          state: sumLevel('state')
        },
        suppressed_groups: Number(snapshot.result.suppressedGroupsByYear?.[String(year)] || 0),
        suppressed_cases_by_territory_level: snapshot.result.suppressedCasesByTerritoryLevelByYear?.[String(year)] || {}
      }];
    }))
  }));

  const sourceRecordCount = validated.reduce((sum, snapshot) => sum + snapshot.result.sourceRecordCount, 0);
  const acceptedRecordCount = validated.reduce((sum, snapshot) => sum + snapshot.result.acceptedRecordCount, 0);
  const rejectedRecordCount = validated.reduce((sum, snapshot) => sum + snapshot.result.rejectedRecordCount, 0);
  const selectedSnapshotsByYear = Object.fromEntries([...selectedByYear].map(([year, snapshot]) => [
    year, snapshot.resource.key
  ]));

  const reconciliation = {
    strategy: 'latest_validated_snapshot_per_reference_year',
    selection_rule: 'updated_at_desc_then_snapshot_version_desc_then_resource_key',
    counts_are_per_archive_scans_and_may_include_overlapping_source_rows: true,
    selected_snapshots_by_year: selectedSnapshotsByYear,
    source_archives: archiveManifest,
    overlapping_years: overlapReport,
    source_rows_balanced_in_each_archive: validated.every(snapshot => snapshot.result.reconciliation?.sourceRowsBalanced === true),
    aggregate_count: records.length,
    aggregate_cases_by_territory_level: aggregateCasesByTerritoryLevel,
    published_aggregates_by_year: publishedAggregatesByYear
  };

  return {
    datasetKey,
    records,
    referenceYears: years,
    publishedAggregatesByYear,
    sourceRecordCount,
    acceptedRecordCount,
    rejectedRecordCount,
    rejectedByReason: sumObjects(validated, 'rejectedByReason'),
    rejectedClassificationValues: sumObjects(validated, 'rejectedClassificationValues'),
    classificationBreakdown: sumObjects(validated, 'classificationBreakdown'),
    rejectedCriterionValues: sumObjects(validated, 'rejectedCriterionValues'),
    criterionBreakdown: sumObjects(validated, 'criterionBreakdown'),
    missingFieldCounts: sumObjects(validated, 'missingFieldCounts'),
    municipalityResolution: sumObjects(validated, 'municipalityResolution'),
    unresolvedMunicipalityRecordCount: validated.reduce((sum, snapshot) => sum + snapshot.result.unresolvedMunicipalityRecordCount, 0),
    stateFallbackRecordCount: validated.reduce((sum, snapshot) => sum + snapshot.result.stateFallbackRecordCount, 0),
    suppressedGroups: Object.values(suppressedGroupsByYear).reduce((sum, count) => sum + count, 0),
    suppressedGroupsByYear,
    aggregateCountsByTerritoryLevel,
    aggregateCasesByTerritoryLevel,
    suppressedCasesByTerritoryLevel,
    reconciliation,
    archiveManifest,
    privacy: {
      aggregated: true,
      piiFieldsPersisted: false,
      minimumGroupSize: 5
    }
  };
}

export function hashArchiveBytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}
