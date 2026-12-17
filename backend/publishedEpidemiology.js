import { getPublicSupabase } from './supabase.js';

const PUBLIC_COLUMNS = [
  'dataset_key', 'version_number', 'record_key', 'reference_year',
  'reference_period', 'territory_level', 'territory_code', 'dimensions',
  'measures', 'source_key', 'source_reference', 'source_updated_at', 'published_at'
].join(',');

/**
 * Read-only access to the currently published, privacy-filtered SINAN snapshot.
 * Returns null on unavailable configuration, query errors or empty snapshots so
 * callers can preserve the existing DEMAS path without changing its contract.
 */
export async function fetchPublishedEpidemiology(datasetKey, params = {}, client = getPublicSupabase()) {
  if (!['dengue', 'zika', 'chikungunya'].includes(datasetKey) || !client) return null;

  try {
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

    const { data, error } = await query
      .order('reference_year', { ascending: true })
      .order('territory_code', { ascending: true })
      .limit(5000);

    if (error || !Array.isArray(data) || data.length === 0) return null;

    return {
      source: 'SINAN — snapshots epidemiológicos publicados pelo AcolheSUS',
      records: data.map(row => ({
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
      totalRecordsReported: data.length,
      pagination: { mode: 'snapshot', returned: data.length, limit: 5000, hasMore: data.length === 5000 },
      fetchedAt: new Date().toISOString(),
      sourceStatus: { status: 'available', source: 'SINAN', publication: 'current' },
      cache: { hit: false, persisted: false },
      analytics: null,
      reference: 'Somente agregados publicados. A versão corrente é filtrada por RLS; grupos pequenos são suprimidos no processo de publicação.',
      sourceMetadata: {
        source_key: data[0].source_key,
        source_reference: data[0].source_reference,
        source_updated_at: data[0].source_updated_at,
        version_number: data[0].version_number
      }
    };
  } catch {
    // Fonte nova nunca pode derrubar a consulta DEMAS existente.
    return null;
  }
}
