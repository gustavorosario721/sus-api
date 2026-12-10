import { AlertCircle, ArrowRight, ClipboardList, ExternalLink } from 'lucide-react';
import { getField } from '../geo3d/territorialData.js';
export function PageHeading({ eyebrow, title, description, right }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{right && <div className="heading-right">{right}</div>}</div>;
}
export function StatusPill({ status }) {
  const labels = { online: 'Disponível', ok: 'Operacional', degraded: 'Parcialmente indisponível', timeout: 'Tempo esgotado', invalid_response: 'Resposta inválida', cached: 'Em cache', cached_stale: 'Cache desatualizado', restricted: 'Acesso restrito', limited: 'Limitada', unavailable: 'Indisponível', unverified: 'Não verificada' };
  const tone = status === 'online' || status === 'ok' ? 'status-online' : ['restricted', 'limited', 'degraded', 'timeout', 'invalid_response'].includes(status) ? 'status-warning' : 'status-muted';
  return <span className={`status-pill ${tone}`}><span />{labels[status] || 'Verificar fonte'}</span>;
}
export function Loading({ label = 'Consultando fonte oficial…' }) {
  return <div className="loading-state" role="status" aria-live="polite" aria-busy="true"><span className="spinner-border spinner-border-sm" aria-hidden="true" /><span>{label}</span></div>;
}
export function ErrorPanel({ error, onRetry, resource, filters = {} }) {
  const message = error?.message || 'A fonte oficial não respondeu à consulta.';
  const dengueYearUnavailable = resource === 'dengue'
    && Boolean(filters?.nu_ano)
    && ['UPSTREAM_TIMEOUT', 'UPSTREAM_UNAVAILABLE', 'UPSTREAM_INVALID_RESPONSE'].includes(error?.code);
  const help = dengueYearUnavailable
    ? 'A API DEMAS de Dengue não está concluindo consultas filtradas por ano. O Ministério da Saúde publica os arquivos anuais do SINAN em separado; esse arquivo é um pacote de microdados e ainda não é importado automaticamente pelo HealthData Brasil.'
    : error?.code === 'INVALID_DATE' || error?.code === 'INVALID_QUERY_PARAMETER' || error?.code === 'UPSTREAM_INVALID_FILTER'
    ? 'Revise os filtros selecionados. Datas devem seguir o padrão AAAA-MM-DD; os campos avançados podem ficar vazios.'
    : error?.code === 'UPSTREAM_RATE_LIMIT'
      ? 'Aguarde alguns instantes antes de consultar novamente. Os filtros preenchidos foram mantidos.'
      : error?.code === 'UPSTREAM_TIMEOUT' || error?.code === 'UPSTREAM_UNAVAILABLE'
        ? 'O serviço oficial pode estar lento ou temporariamente indisponível. Tente novamente sem alterar seus filtros.'
        : error?.code === 'UPSTREAM_RESTRICTED'
          ? 'Este conjunto de dados pode estar com acesso temporariamente limitado pela fonte oficial.'
          : error?.code === 'CLIENT_TIMEOUT' || error?.code === 'GATEWAY_TIMEOUT'
            ? 'A consulta demorou além do esperado, o que pode acontecer no primeiro acesso após um período de inatividade do serviço. Tente novamente em instantes; seus filtros foram mantidos.'
            : error?.code?.startsWith('GATEWAY_')
              ? 'O problema está no serviço intermediário de consulta da plataforma, não nos seus filtros. Tente novamente em alguns minutos.'
              : error?.code === 'UPSTREAM_INVALID_RESPONSE'
                ? 'A fonte oficial respondeu em formato inesperado. Nenhum dado desta consulta foi apresentado como atualizado.'
                : 'Se o problema continuar, consulte o estado das integrações em “Fontes e metodologia”.';
  return <div className="error-panel" role="alert">
    <AlertCircle size={20} />
    <div><b>Não foi possível concluir esta consulta</b><p>{message}</p><small>{help}</small>
      {dengueYearUnavailable && <a className="error-source-link" href="https://dadosabertos.saude.gov.br/dataset/arboviroses-dengue" target="_blank" rel="noreferrer">Abrir os arquivos anuais oficiais de Dengue no Portal de Dados Abertos <ExternalLink size={12} /></a>}
      {error?.upstreamStatus ? <details className="error-technical"><summary>Detalhe técnico</summary><span>A fonte oficial retornou HTTP {error.upstreamStatus}.</span></details> : null}
    </div>
    {onRetry && <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => onRetry()}>Tentar novamente</button>}
  </div>;
}
export function DataTable({ rows, compact = false, onRowClick, selectedId = null }) {
  if (!rows?.length) return <div className="empty-state"><ClipboardList size={21} /><b>Nenhum registro disponível nesta resposta</b><span>A fonte não retornou registros públicos para os filtros utilizados, ou alguns grupos foram suprimidos por privacidade.</span></div>;
  const columns = [...new Set(rows.flatMap(row => Object.keys(row || {})))].slice(0, compact ? 5 : 10);
  return <div className="table-responsive data-table-wrap"><table className="table data-table"><thead><tr>{columns.map(column => <th key={column}>{column.replaceAll('_', ' ')}</th>)}</tr></thead><tbody>{rows.map((row, index) => {
    const rowId = String(getField(row, ['codigo_cnes', 'codigo_estabelecimento_saude', 'cnes', 'co_cnes', 'nu_cnes', 'id']) ?? index);
    return <tr key={index} className={selectedId === rowId ? 'row-selected' : ''} aria-label={onRowClick ? `Selecionar registro ${rowId}` : undefined} aria-selected={onRowClick ? selectedId === rowId : undefined} onClick={onRowClick ? () => onRowClick(rowId, row, index) : undefined} onKeyDown={onRowClick ? event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onRowClick(rowId, row, index); }
    } : undefined} tabIndex={onRowClick ? 0 : undefined}>
      {columns.map(column => {
    const value = row?.[column];
    return <td key={column}>{value === null || value === undefined || value === '' ? '—' : ['string', 'number', 'boolean'].includes(typeof value) ? String(value) : '—'}</td>;
  })}</tr>;
  })}</tbody></table></div>;
}
