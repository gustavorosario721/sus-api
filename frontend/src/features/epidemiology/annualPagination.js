import { annualCanonicalTerritoryRowKey, annualTerritoryRowKey } from './annualMetricUtils.js';

function incomplete(message, details = {}) {
  return Object.assign(new Error(message), { code: 'ANNUAL_QUERY_INCOMPLETE', details });
}

/**
 * Percorre todas as páginas do endpoint anual e só devolve sucesso quando o total
 * exato informado pelo Supabase foi recebido, sem páginas inconsistentes ou linhas
 * duplicadas. A função nunca reclassifica uma resposta parcial como completa.
 */
export async function fetchCompleteAnnualPages(fetchPage, params, { signal, maxPages = 1000 } = {}) {
  const records = [];
  const seen = new Set();
  const canonicalSeen = new Set();
  let expectedTotal = null;
  let page = 1;
  let pageSize = Number(params?.limite || 5000);
  let lastResponse = null;

  while (page <= maxPages) {
    if (signal?.aborted) throw Object.assign(new Error('Consulta cancelada.'), { name: 'AbortError' });
    const response = await fetchPage({ ...params, pagina: String(page) }, { signal });
    if (!Array.isArray(response?.data) || !response?.pagination) {
      throw incomplete(`A página ${page} não retornou dados e metadados de paginação válidos.`);
    }

    const pagination = response.pagination;
    const total = Number(pagination.total);
    const reportedPage = Number(pagination.page ?? page);
    const reportedLimit = Number(pagination.limit ?? pageSize);
    const returned = Number(pagination.recordsReturned ?? response.data.length);
    if (!Number.isSafeInteger(total) || total < 0 || reportedPage !== page
      || !Number.isSafeInteger(reportedLimit) || reportedLimit < 1
      || returned !== response.data.length) {
      throw incomplete(`Os metadados da página ${page} são inconsistentes.`, { page, total, reportedPage, reportedLimit, returned, actual: response.data.length });
    }
    if (page === 1) {
      expectedTotal = total;
      pageSize = reportedLimit;
    } else if (total !== expectedTotal || reportedLimit !== pageSize) {
      throw incomplete('O total ou o limite da consulta mudou durante a paginação.', { expectedTotal, receivedTotal: total, pageSize, receivedLimit: reportedLimit });
    }

    for (const row of response.data) {
      const key = annualTerritoryRowKey(row);
      if (!key) throw incomplete(`A página ${page} contém um registro sem identificação territorial confiável.`);
      if (seen.has(key)) throw incomplete(`A consulta retornou registro territorial duplicado: ${key}.`, { duplicateKey: key, page });
      const canonicalKey = annualCanonicalTerritoryRowKey(row);
      if (canonicalSeen.has(canonicalKey)) {
        throw incomplete(`A consulta retornou duas representações do mesmo código municipal (seis e sete dígitos): ${canonicalKey}.`, { canonicalKey, page });
      }
      seen.add(key);
      canonicalSeen.add(canonicalKey);
      records.push(row);
    }

    const shouldHaveNext = records.length < expectedTotal;
    if (Boolean(pagination.hasNext) !== shouldHaveNext) {
      throw incomplete(`A paginação da página ${page} não corresponde ao total informado pela fonte.`, {
        page, recordsReceived: records.length, expectedTotal, hasNext: Boolean(pagination.hasNext)
      });
    }
    lastResponse = response;
    if (!shouldHaveNext) break;
    if (!response.data.length) throw incomplete(`A página ${page} veio vazia, mas a fonte informou que existem mais registros.`);
    page += 1;
  }

  if (page > maxPages) throw incomplete(`A consulta excedeu o limite de segurança de ${maxPages} páginas.`);
  if (records.length !== expectedTotal) {
    throw incomplete(`Consulta incompleta: ${records.length} de ${expectedTotal} registros foram recebidos.`, { received: records.length, expected: expectedTotal });
  }

  return {
    ...lastResponse,
    data: records,
    pagination: {
      ...(lastResponse?.pagination || {}),
      page: 1,
      limit: pageSize,
      total: expectedTotal,
      hasPrevious: false,
      hasNext: false,
      recordsReturned: records.length,
      pagesFetched: page,
      isComplete: true
    }
  };
}
