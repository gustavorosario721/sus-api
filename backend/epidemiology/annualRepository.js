const INTEGER_FIELDS = ['notification_count','probable_cases','confirmed_cases','discarded_cases','population'];

function numericValue(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function normalizeAnnualRow(row) {
  const normalized = { ...row };
  for (const field of INTEGER_FIELDS) normalized[field] = numericValue(row[field]);
  normalized.incidence_rate_per_100k = numericValue(row.incidence_rate_per_100k);
  normalized.reference_year = Number(row.reference_year);
  normalized.territory_code = String(row.territory_code);
  normalized.ibge_municipality_code = row.ibge_municipality_code == null ? null : String(row.ibge_municipality_code);
  return normalized;
}

/** Consulta somente agregados da view anual; nunca lê microdados de notificações. */
export async function fetchAnnualEpidemiology(supabase, filters) {
  if (!supabase) {
    throw Object.assign(new Error('A consulta anual não está configurada. Configure SUPABASE_URL e SUPABASE_SECRET_KEY no serviço Render.'), {
      status: 503, code: 'ANNUAL_DATA_UNAVAILABLE'
    });
  }

  const from = (filters.pagina - 1) * filters.limite;
  let statement = supabase.from('epidemiological_annual')
    .select('*', { count: 'exact' })
    .in('disease', filters.doencas)
    .in('reference_year', filters.anos)
    .eq('territory_level', filters.nivel);

  if (filters.uf) statement = statement.eq('state_uf', filters.uf);
  if (filters.codigo_municipio) statement = statement.eq('territory_code', filters.codigo_municipio);

  const { data, error, count } = await statement
    .order('disease', { ascending: true })
    .order('reference_year', { ascending: true })
    .order('probable_cases', { ascending: false, nullsFirst: false })
    .order('territory_code', { ascending: true })
    .range(from, from + filters.limite - 1);

  if (error) throw Object.assign(new Error('Não foi possível consultar os agregados anuais no Supabase.'), {
    status: 503, code: 'ANNUAL_QUERY_FAILED'
  });

  const rows = (data || []).map(normalizeAnnualRow);
  const total = Number(count || 0);
  return {
    data: rows,
    pagination: {
      page: filters.pagina, limit: filters.limite, total,
      hasPrevious: filters.pagina > 1,
      hasNext: from + rows.length < total,
      recordsReturned: rows.length,
      isComplete: from === 0 && rows.length === total
    }
  };
}
