// Normaliza os formatos de resposta usados pelo endpoint de dados e por envelopes compatíveis.
// Mantém somente séries efetivamente agregadas pelo backend; não recalcula totais a partir
// de linhas já sanitizadas, pois isso poderia subcontar doses ou enfraquecer a regra de privacidade.
function firstAvailableSeries(candidates) {
  const source = candidates.find(value => Array.isArray(value) && value.length > 0) || [];
  return source.map(item => ({
    name: String(item?.name ?? item?.label ?? item?.period ?? '').trim(),
    value: Number(item?.value ?? item?.total ?? item?.count)
  })).filter(item => item.name && Number.isFinite(item.value) && item.value >= 0);
}

export function normalizeVaccinationChartData(result) {
  // A página chama este normalizador também no estado inicial, antes de qualquer consulta.
  // Preservar null impede que a interface confunda "sem consulta" com um resultado vazio.
  if (result == null) {
    return { payload: null, records: [], years: [], states: [] };
  }

  const payload = result?.payload ?? result?.data?.payload ?? result?.data ?? result;
  const analytics = payload?.analytics ?? payload?.data?.analytics ?? result?.analytics ?? {};
  const aggregates = payload?.analyticsAggregates ?? payload?.data?.analyticsAggregates ?? {};
  return {
    payload,
    records: Array.isArray(payload?.records) ? payload.records : Array.isArray(payload?.data?.records) ? payload.data.records : [],
    years: firstAvailableSeries([analytics.byYear, analytics.timeSeries, aggregates.byYear]),
    states: firstAvailableSeries([analytics.byState, analytics.byTerritory, aggregates.byState])
  };
}
