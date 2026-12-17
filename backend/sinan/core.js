import { createHash } from 'node:crypto';
import { ufAbbreviation, ufFromMunicipalityCode } from '../../shared/geo.js';

export const SINAN_MIN_GROUP_SIZE = 5;

const text = value => value === null || value === undefined ? '' : String(value).trim();

function validYear(value) {
  const valueText = text(value);
  return /^\d{4}$/.test(valueText) && Number(valueText) >= 1900 && Number(valueText) <= 2100
    ? valueText : null;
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
  if (config.excludeDuplicates && ['1', '2'].includes(text(row.NDUPLIC_N))) return 'duplicate';
  return null;
}

function normalizedTerritory(row) {
  const municipality = text(row.ID_MN_RESI);
  const residenceState = ufAbbreviation(row.SG_UF);
  const municipalityState = ufFromMunicipalityCode(municipality);
  const municipalityValid = /^\d{6}$/.test(municipality)
    && municipalityState
    && (!residenceState || residenceState === municipalityState);

  return {
    municipality: municipalityValid ? municipality : null,
    state: residenceState || municipalityState || null
  };
}

export function createSinanAccumulator(config, options = {}) {
  const groups = new Map();
  const rejected = Object.create(null);
  let rowsSeen = 0;
  let acceptedRows = 0;

  function addGroup({ year, period, territoryLevel, territoryCode }) {
    const key = [year, period, territoryLevel, territoryCode].join('|');
    const group = groups.get(key) || {
      year, period, territoryLevel, territoryCode, count: 0
    };
    group.count += 1;
    groups.set(key, group);
  }

  function consume(row) {
    rowsSeen += 1;
    const reason = eligible(row, config);
    if (reason) {
      rejected[reason] = (rejected[reason] || 0) + 1;
      return;
    }

    const year = validYear(row.NU_ANO);
    const period = year && validEpiWeek(row.SEM_NOT, year);
    if (!year || !period) {
      rejected.temporal = (rejected.temporal || 0) + 1;
      return;
    }

    const territory = normalizedTerritory(row);
    if (!territory.municipality && !territory.state) {
      rejected.territory = (rejected.territory || 0) + 1;
      return;
    }

    acceptedRows += 1;
    if (territory.municipality) {
      addGroup({
        year, period, territoryLevel: 'municipality',
        territoryCode: territory.municipality
      });
    }
    if (territory.state) {
      addGroup({
        year, period, territoryLevel: 'state',
        territoryCode: territory.state
      });
    }
  }

  function finish() {
    const records = [];
    let suppressedGroups = 0;
    for (const group of groups.values()) {
      if (group.count < SINAN_MIN_GROUP_SIZE) {
        suppressedGroups += 1;
        continue;
      }
      const identity = [
        config.datasetKey, group.year, group.period,
        group.territoryLevel, group.territoryCode
      ].join('|');
      records.push({
        record_key: createHash('sha256').update(identity).digest('hex'),
        dataset_key: config.datasetKey,
        reference_year: Number(group.year),
        reference_period: group.period,
        territory_level: group.territoryLevel,
        territory_code: group.territoryCode,
        dimensions: {
          classification_scope: 'probable',
          period_type: 'epidemiological_week',
          territory_code_system: group.territoryLevel === 'municipality' ? 'SINAN_6_DIGIT' : 'UF'
        },
        measures: { cases: group.count, notifications: group.count },
        source_key: 'SINAN',
        source_reference: options.sourceReference ?? config.sourceReference,
        ...(options.sourceUpdatedAt ? { source_updated_at: options.sourceUpdatedAt } : {})
      });
    }

    records.sort((a, b) => a.reference_year - b.reference_year
      || a.reference_period.localeCompare(b.reference_period)
      || a.territory_level.localeCompare(b.territory_level)
      || a.territory_code.localeCompare(b.territory_code));

    return {
      datasetKey: config.datasetKey,
      records,
      sourceRecordCount: rowsSeen,
      acceptedRecordCount: acceptedRows,
      rejectedRecordCount: rowsSeen - acceptedRows,
      rejectedByReason: { ...rejected },
      suppressedGroups,
      privacy: {
        aggregated: true,
        piiFieldsPersisted: false,
        minimumGroupSize: SINAN_MIN_GROUP_SIZE,
        suppressedGroups,
        note: 'Somente contagens agregadas por semana epidemiológica e território são retornadas. Códigos municipais permanecem no padrão SINAN de seis dígitos; nenhum identificador individual é emitido.'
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
