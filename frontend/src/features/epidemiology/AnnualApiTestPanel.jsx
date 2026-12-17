import { useState } from 'react';
import { Activity, AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react';
import { getAnnualEpidemiology } from '../../api.js';
import { formatNumber } from '../../lib/data.js';

const DISEASES = [
  ['dengue', 'Dengue'],
  ['chikungunya', 'Chikungunya'],
  ['zika', 'Zika']
];
const YEARS = Array.from({ length: 8 }, (_, index) => String(2019 + index));

export default function AnnualApiTestPanel() {
  const [diseases, setDiseases] = useState(['dengue', 'chikungunya', 'zika']);
  const [years, setYears] = useState(['2024', '2025']);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const run = async () => {
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const response = await getAnnualEpidemiology({
        doencas: diseases.join(','),
        anos: years.join(','),
        nivel: 'state',
        pagina: '1',
        limite: '200'
      });
      setResult(response);
    } catch (requestError) {
      setError(requestError.message || 'Falha ao consultar a nova API.');
    } finally {
      setLoading(false);
    }
  };

  const rows = result?.data || [];
  const totals = rows.reduce((acc, row) => {
    acc.notifications += Number(row.notification_count || 0);
    acc.probable += Number(row.probable_cases || 0);
    acc.confirmed += Number(row.confirmed_cases || 0);
    return acc;
  }, { notifications: 0, probable: 0, confirmed: 0 });

  return (
    <section className="data-query-card annual-api-test-card" aria-labelledby="annual-api-test-title">
      <div className="query-card-header">
        <div>
          <span className="eyebrow">INTEGRAÇÃO · NOVO CONTRATO REST</span>
          <h2 id="annual-api-test-title">Teste da API epidemiológica</h2>
          <p>Consulta múltiplas doenças e anos diretamente pelo endpoint padronizado do Render.</p>
        </div>
        <Activity size={20} />
      </div>
      <div className="query-controls annual-api-test-controls">
        <div className="field-wrap">
          <label htmlFor="api-test-diseases">Doenças</label>
          <select id="api-test-diseases" className="form-select" multiple size={3}
            value={diseases} onChange={event => setDiseases(Array.from(event.target.selectedOptions, option => option.value))}>
            {DISEASES.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>
          <small>Use Ctrl (ou toque) para selecionar mais de uma.</small>
        </div>
        <div className="field-wrap">
          <label htmlFor="api-test-years">Anos</label>
          <select id="api-test-years" className="form-select" multiple size={3}
            value={years} onChange={event => setYears(Array.from(event.target.selectedOptions, option => option.value))}>
            {YEARS.map(year => <option value={year} key={year}>{year}{year === '2026' ? ' · parcial' : ''}</option>)}
          </select>
          <small>Série permitida: 2019–2026.</small>
        </div>
        <button type="button" className="btn-primary-custom" onClick={run} disabled={loading || !diseases.length || !years.length}>
          {loading ? <><span className="spinner-border spinner-border-sm" /> Consultando…</> : <><Activity size={15} /> Testar novo backend</>}
        </button>
      </div>
      {error && <div className="error-panel" role="alert"><AlertCircle size={18} /><div><b>A API não concluiu a consulta</b><p>{error}</p><small>Confira a disponibilidade do Render, as credenciais Supabase e a publicação dos agregados.</small></div></div>}
      {result && <>
        <div className="infographic-provenance">
          <span><CheckCircle2 size={14} /> Resposta recebida</span>
          <b>{result.source?.publisher || 'Ministério da Saúde — SINAN'}</b>
          <span>Contrato: {result.meta?.schemaVersion || 'não informado'}</span>
          <span>Tempo: {formatNumber(result.meta?.elapsedMs || 0)} ms</span>
          <span>{formatNumber(result.pagination?.total || 0)} registros encontrados</span>
        </div>
        <div className="dashboard-indicator-grid annual-kpis">
          <article className="metric-card"><div className="metric-head"><span>Notificações</span></div><strong>{formatNumber(totals.notifications)}</strong><small>Soma dos registros retornados nesta página</small></article>
          <article className="metric-card"><div className="metric-head"><span>Casos prováveis</span></div><strong>{formatNumber(totals.probable)}</strong><small>Agregados no recorte consultado</small></article>
          <article className="metric-card"><div className="metric-head"><span>Confirmados</span></div><strong>{formatNumber(totals.confirmed)}</strong><small>Agregados no recorte consultado</small></article>
          <article className="metric-card"><div className="metric-head"><span>Linhas retornadas</span></div><strong>{formatNumber(rows.length)}</strong><small>Limite desta consulta: 200</small></article>
        </div>
        {result.meta?.comparability?.warning && <div className="methodology-warning"><AlertCircle size={16} /><span>{result.meta.comparability.warning}</span></div>}
        <section className="infographic-table-panel annual-table-panel">
          <div className="table-heading"><b>Amostra da resposta do backend</b><span>{formatNumber(rows.length)} linhas</span></div>
          <div className="table-responsive data-table-wrap">
            <table className="table data-table">
              <thead><tr><th>Doença</th><th>Ano</th><th>UF</th><th>Notificações</th><th>Casos prováveis</th></tr></thead>
              <tbody>{rows.slice(0, 30).map((row, index) => <tr key={row.id || [row.disease, row.reference_year, row.territory_code, index].join('-')}>
                <td>{DISEASES.find(([value]) => value === row.disease)?.[1] || row.disease}</td>
                <td>{row.reference_year}</td>
                <td>{row.state_uf || row.territory_code}</td>
                <td>{formatNumber(row.notification_count)}</td>
                <td>{formatNumber(row.probable_cases)}</td>
              </tr>)}</tbody>
            </table>
            {!rows.length && <div className="empty-state"><b>Consulta concluída, mas sem linhas publicadas.</b><span>O endpoint respondeu corretamente; verifique se há agregados para os filtros escolhidos.</span></div>}
          </div>
        </section>
        <details className="infographic-advanced">
          <summary>Ver metadados técnicos da resposta</summary>
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 11, marginTop: 12 }}>{JSON.stringify({ filters: result.filters, pagination: result.pagination, meta: result.meta }, null, 2)}</pre>
        </details>
      </>}
      {!result && !error && !loading && <p className="infographic-chart-meta">Nenhuma consulta executada nesta sessão. Selecione os filtros e teste o endpoint /api/epidemiologia/anual.</p>}
    </section>
  );
}
