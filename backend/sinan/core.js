import { createHash } from 'node:crypto';
import { UF_BY_CODE, ufAbbreviation } from '../../shared/geo.js';
import { resolveSinanMunicipalityCode } from './municipalityCrosswalk.js';

export const SINAN_MIN_GROUP_SIZE = 5;
const text = value => value === null || value === undefined ? '' : String(value).trim();

function validYear(value) {
  const valueText = text(value);
  return /^\d{4}$/.test(valueText) && Number(valueText) >= 1900 && Number(valueText) <= 2100 ? valueText : null;
}
function validEpiWeek(value, year) {
  const valueText = text(value);
  if (!/^\d{6}$/.test(valueText) || valueText.slice(0, 4) !== year) return null;
  const week = Number(valueText.slice(4, 6));
  return week >= 1 && week <= 53 ? `${year}-W${String(week).padStart(2, '0')}` : null;
}
function eligible(row, config) {
  if (text(row.TP_NOT) !== '2') return 'notification_type';
  if (!config.agravos.has(text(row.ID_AGRAVO).replace('.', ''))) return 'disease_code';
  if (!config.classifications.has(text(row.CLASSI_FIN))) return 'classification';
  if (config.criteria && !config.criteria.has(text(row.CRITERIO))) return 'criterion';
  if (config.excludeDuplicates && text(row.NDUPLIC_N) === '2') return 'duplicate';
  return null;
}
function normalizedUfCode(value) {
  const raw = text(value).toUpperCase();
  if (/^\\d{2}$/.test(raw) && UF_BY_CODE[raw]) return raw;
  const abbreviation = ufAbbreviation(raw);
  if (!abbreviation) return null;
  return Object.entries(UF_BY_CODE).find(([, sigla]) => sigla === abbreviation)?.[0] ?? null;
}
function normalizedTerritory(row, crosswalk) {
  const sourceMunicipalityCode = text(row.ID_MN_RESI);
  const residenceState = normalizedUfCode(row.SG_UF);
  const resolution = resolveSinanMunicipalityCode(sourceMunicipalityCode, row.SG_UF, crosswalk);
  const mappedState = resolution.status === 'matched' ? resolution.ufCode : null;
  return {
    municipality: resolution.status === 'matched' ? resolution.ibgeCode : null,
    sourceMunicipalityCode: resolution.sourceCode,
    municipalityResolution: resolution.status,
    state: residenceState || mappedState || null
  };
}

export function createSinanAccumulator(config, options = {}) {
  const groups = new Map();
  const rejected = Object.create(null);
  const municipalityResolution = Object.create(null);
  const rejectedClassificationValues = Object.create(null);
  const rejectedCriterionValues = Object.create(null);
  const unresolvedMunicipalityCodes = new Map();
  let rowsSeen = 0;
  let acceptedRows = 0;
  let stateFallbackRows = 0;

  function addGroup({ year, period, territoryLevel, territoryCode, sourceMunicipalityCode, municipalityResolutionStatus }) {
    const key = [year, period, territoryLevel, territoryCode].join('|');
    const group = groups.get(key) || {
      year, period, territoryLevel, territoryCode, count: 0,
      sourceMunicipalityCodes: new Set(), unresolvedSourceCodes: new Map()
    };
    group.count += 1;
    if (territoryLevel === 'municipality' && sourceMunicipalityCode) {
      group.sourceMunicipalityCodes.add(sourceMunicipalityCode);
    }
    if (territoryLevel === 'state' && sourceMunicipalityCode
      && municipalityResolutionStatus !== 'matched' && /^\d{6}$/.test(sourceMunicipalityCode)) {
      const codeKey = `${municipalityResolutionStatus}:${sourceMunicipalityCode}`;
      group.unresolvedSourceCodes.set(codeKey, (group.unresolvedSourceCodes.get(codeKey) || 0) + 1);
    }
    groups.set(key, group);
  }

  function consume(row) {
    rowsSeen += 1;
    const reason = eligible(row, config);
    if (reason) {
      rejected[reason] = (rejected[reason] || 0) + 1;
      if (reason === 'classification') {
        const value = text(row.CLASSI_FIN) || '(blank)';
        rejectedClassificationValues[value] = (rejectedClassificationValues[value] || 0) + 1;
      }
      if (reason === 'criterion') {
        const value = text(row.CRITERIO) || '(blank)';
        rejectedCriterionValues[value] = (rejectedCriterionValues[value] || 0) + 1;
      }
      return;
    }
    const year = validYear(row.NU_ANO);
    const period = year && validEpiWeek(row.SEM_NOT, year);
    if (!year || !period) {
      rejected.temporal = (rejected.temporal || 0) + 1;
      return;
    }

    const territory = normalizedTerritory(row, options.crosswalk);
    municipalityResolution[territory.municipalityResolution] =
      (municipalityResolution[territory.municipalityResolution] || 0) + 1;
    if (territory.municipalityResolution !== 'matched' && territory.sourceMunicipalityCode) {
      const key = `${territory.municipalityResolution}:${territory.sourceMunicipalityCode}`;
      unresolvedMunicipalityCodes.set(key, (unresolvedMunicipalityCodes.get(key) || 0) + 1);
    }
    if (!territory.municipality && territory.state) stateFallbackRows += 1;
    if (!territory.municipality && !territory.state) {
      rejected.territory = (rejected.territory || 0) + 1;
      return;
    }

    acceptedRows += 1;
    if (territory.municipality) addGroup({
      year, period, territoryLevel: 'municipality', territoryCode: territory.municipality,
      sourceMunicipalityCode: territory.sourceMunicipalityCode
    });
    if (territory.state) addGroup({
      year, period, territoryLevel: 'state', territoryCode: territory.state,
      sourceMunicipalityCode: territory.sourceMunicipalityCode,
      municipalityResolutionStatus: territory.municipalityResolution
    });
  }

  function finish() {
    const records = [];
    let suppressedGroups = 0;
    for (const group of groups.values()) {
      if (group.count < SINAN_MIN_GROUP_SIZE) {
        suppressedGroups += 1;
        continue;
      }
      const identity = [config.datasetKey, group.year, group.period, group.territoryLevel, group.territoryCode].join('|');
      const isMunicipality = group.territoryLevel === 'municipality';
      const unresolvedSourceCodes = [...group.unresolvedSourceCodes.entries()].map(([key, recordCount]) => {
        const separator = key.indexOf(':');
        return {
          status: key.slice(0, separator),
          source_code: key.slice(separator + 1),
          record_count: recordCount
        };
      });
      const sourceMetadata = isMunicipality ? {
        source_municipality_code_system: 'SINAN_6_DIGIT',
        source_municipality_codes: [...group.sourceMunicipalityCodes].sort(),
        municipality_crosswalk_source: options.crosswalkSource || 'IBGE API de Localidades',
        municipality_crosswalk_version: options.crosswalkVersion || 'not-pinned'
      } : unresolvedSourceCodes.length ? {
        source_municipality_code_system: 'SINAN_6_DIGIT',
        unresolved_source_municipality_codes: unresolvedSourceCodes
      } : null;

      records.push({
        record_key: createHash('sha256').update(identity).digest('hex'),
        dataset_key: config.datasetKey,
        reference_year: Number(group.year),
        reference_period: group.period,
        territory_level: group.territoryLevel,
        territory_code: group.territoryCode,
        dimensions: {
          classification_scope: config.classificationScope || 'confirmed_final_classification',
          period_type: 'epidemiological_week',
          period_basis: 'notification',
          territory_code_system: isMunicipality ? 'IBGE_7_DIGIT' : 'IBGE_UF_2_DIGIT'
        },
        measures: { cases: group.count, notifications: group.count },
        source_key: 'SINAN',
        source_reference: options.sourceReference ?? config.sourceReference,
        ...(sourceMetadata ? { source_metadata: sourceMetadata } : {}),
        ...(options.sourceUpdatedAt ? { source_updated_at: options.sourceUpdatedAt } : {})
      });
    }

    records.sort((a, b) => a.reference_year - b.reference_year
      || a.reference_period.localeCompare(b.reference_period)
      || a.territory_level.localeCompare(b.territory_level)
      || a.territory_code.localeCompare(b.territory_code));

    const unresolvedMunicipalityRecordCount = Object.entries(municipalityResolution)
      .filter(([status]) => status !== 'matched')
      .reduce((sum, [, count]) => sum + count, 0);

    return {
      datasetKey: config.datasetKey,
      records,
      sourceRecordCount: rowsSeen,
      acceptedRecordCount: acceptedRows,
      rejectedRecordCount: rowsSeen - acceptedRows,
      rejectedByReason: { ...rejected },
      rejectedClassificationValues: { ...rejectedClassificationValues },
      rejectedCriterionValues: { ...rejectedCriterionValues },
      municipalityResolution: { ...municipalityResolution },
      unresolvedMunicipalityCodes: [...unresolvedMunicipalityCodes.entries()].map(([key, recordCount]) => {
        const separator = key.indexOf(':');
        return { status: key.slice(0, separator), source_code: key.slice(separator + 1), record_count: recordCount };
      }),
      unresolvedMunicipalityRecordCount,
      stateFallbackRecordCount: stateFallbackRows,
      suppressedGroups,
      aggregateCountsByTerritoryLevel: {
        municipality: records.filter(record => record.territory_level === 'municipality').length,
        state: records.filter(record => record.territory_level === 'state').length
      },
      privacy: {
        aggregated: true,
        piiFieldsPersisted: false,
        minimumGroupSize: SINAN_MIN_GROUP_SIZE,
        suppressedGroups,
        note: 'Somente contagens agregadas por semana de notificação e território são retornadas. Códigos SINAN originais são preservados apenas como metadados agregados privados; códigos não resolvidos são contabilizados sem associação presumida.'
      }
    };
  }
  return { consume, finish };
}

export async function adaptSinanRows(rows, config, options = {}) {
  const accumulator = createSinanAccumulator(config, options);
  for await (const row of rows) accumulator.consume(row);
  return accumulator.finish();
}
