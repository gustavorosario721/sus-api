import { getPublicSupabase } from './supabase.js';

const PUBLIC_COLUMNS = [
  'dataset_key', 'version_number', 'record_key', 'reference_year',
  'reference_period', 'territory_level', 'territory_code', 'dimensions',
  'measures', 'source_key', 'source_reference', 'source_updated_at', 'published_at'
].join(',');

const PAGE_SIZE = 1000;

/**
 * Read-only access to the currently published, privacy-filtered SINAN snapshot.
 * Fetches bounded pages and keeps the legacy response contract. Any page error
 * returns null so callers can preserve the existing DEMAS path.
 */
export async function fetchPublishedEpidemiology(datasetKey, params = {}, client = getPublicSupabase()) {
  if (!['dengue', 'zika', 'chikungunya'].includes(datasetKey) || !client) return null;

  try {
    const baseQuery = () => {
      let query = client.from('epidemiological_public')
        .select(PUBLIC_COLUMNS)
        .eq('dataset_key', datasetKey)
        .eq('is_current', true);

      const year = params.nu_ano ?? params.ano ?? params.ano_referencia;
      if (year && /^\\d{4}$/.test(String(year))) query = query.eq('reference_year', Number(year));

      const municipality = params.id_municip ?? params.id_municipio ?? params.codigo_municipio;
      if (municipality && /^\\d{7}$/.test(String(municipality))) {
        query = query.eq('territory_level', 'municipality').eq('territory_code', String(municipality));
      }
      return query
        .order('reference_year', { ascending: true })
        .order('territory_code', { ascending: true })
        .order('record_key', { ascending: true });
    };

    const rows = [];
    const seen = new Set();
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await baseQuery().range(offset, offset + PAGE_SIZE - 1);
      if (error || !Array.isArray(data)) return null;
      for (const row of data) {
        const identity = row.record_key || [
          row.dataset_key, row.version_number, row.reference_year,
          row.reference_period, row.territory_level, row.territory_code
        ].join('|');
        if (seen.has(identity)) continue;
        seen.add(identity);
        rows.push(row);
      }
      if (data.length < PAGE_SIZE) break;
    }

    if (rows.length === 0) return null;
    return {
      source: 'SINAN — snapshots epidemiológicos publicados pelo AcolheSUS',
      records: rows.map(row => ({
        reference_year: row.reference_year,
        reference_period: row.reference_period,
        territory_level: row.territory_level,
        territory_code: row.territory_code,
        dimensions: row.dimensions || {},
        measures: row.measures || {},
        cases: Number(row.measures?.cases || 0),
        source_reference: row.source_reference,
        source_updated_at: row.source_updated_at,
        published_at: row.published_at,
        version_number: row.version_number
      })),
      totalRecordsReported: rows.length,
      pagination: { mode: 'snapshot', returned: rows.length, pageSize: PAGE_SIZE, pagesFetched: Math.ceil(rows.length / PAGE_SIZE), hasMore: false },
      fetchedAt: new Date().toISOString(),
      sourceStatus: { status: 'available', source: 'SINAN', publication: 'current' },
      cache: { hit: false, persisted: false },
      analytics: null,
      reference: 'Somente agregados publicados. A versão corrente é filtrada por RLS; grupos pequenos são suprimidos no processo de publicação.',
      sourceMetadata: {
        source_key: rows[0].source_key,
        source_reference: rows[0].source_reference,
        source_updated_at: rows[0].source_updated_at,
        version_number: rows[0].version_number
      }
    };
  } catch {
    // Fonte nova nunca pode derrubar a consulta DEMAS existente.
    return null;
  }
}
