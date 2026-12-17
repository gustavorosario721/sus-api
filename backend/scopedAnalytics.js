import { sanitizeRawRows } from './privacy.js';
import { buildAnalytics } from './analytics.js';

// Limite de páginas por análise do infográfico. Mantém a chamada dentro do orçamento
// do Vercel e a carga sobre a fonte e o gateway limitada.
export const INFOGRAPHIC_PAGE_LIMIT_DEFAULT = 1000;
export const INFOGRAPHIC_PAGE_LIMIT_MAX = 1000;
export const INFOGRAPHIC_ROW_LIMIT = 1000;

// pageRows: uma lista de linhas brutas por página, na ordem em que foram lidas.
// As linhas de todas as páginas passam pela regra de privacidade juntas. Assim, o limiar
// de grupos mínimos é aplicado ao total do recorte, e não a cada página separadamente.
export function buildScopedAnalytics(resource, resourceId, pageRows, options = {}) {
  const { totalRecordsReported = null, complete = false, requestedPages = pageRows.length, duplicatePageDetected = false, duplicatePageNumber = null } = options;
  const allRows = pageRows.flat();
  const sanitized = sanitizeRawRows(resource, allRows, totalRecordsReported);
  const analytics = buildAnalytics(resourceId, sanitized.records, totalRecordsReported, {
    sourceRecordCount: sanitized.sourceRecordCount ?? sanitized.records.length,
    suppressedGroups: sanitized.privacy?.suppressedGroups ?? 0,
    analyticsAggregates: sanitized.analyticsAggregates
  });
  return {
    analytics,
    privacy: sanitized.privacy,
    scope: {
      requestedPages,
      pagesRead: pageRows.length,
      rowsRead: allRows.length,
      totalRecordsReported,
      complete,
      duplicatePageDetected,
      duplicatePageNumber,
      note: duplicatePageDetected
        ? `A fonte repetiu a página ${duplicatePageNumber ?? 'seguinte'}; a leitura foi interrompida para evitar dupla contagem. A análise é parcial.`
        : complete
          ? 'A análise cobre todos os registros retornados pela fonte para os filtros aplicados.'
          : requestedPages >= INFOGRAPHIC_PAGE_LIMIT_MAX
          ? `A leitura foi interrompida antes de a fonte confirmar o fim do conjunto (${allRows.length} registros lidos em ${pageRows.length} páginas). O resultado é parcial.`
          : `A análise cobre ${pageRows.length} de ${requestedPages} páginas solicitadas (${allRows.length} registros lidos). Refine os filtros para cobrir o recorte completo.`
    }
  };
}
