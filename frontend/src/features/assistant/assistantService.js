const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const safeText = value => String(value ?? '').replace(/[<>\r\n]+/g, ' ').trim();

function activeFilters(context) {
  const filters = Array.isArray(context?.filters) ? context.filters : [];
  return filters.length ? filters.map(item => `${safeText(item.label)}: ${safeText(item.value)}`).join(' · ') : 'nenhum filtro adicional';
}

function coverageText(context) {
  const scope = context?.scope;
  if (scope && Number.isFinite(Number(scope.pagesRead)) && Number.isFinite(Number(scope.requestedPages))) {
    const state = scope.complete === true ? 'cobertura completa informada pela API' : scope.complete === false ? 'análise parcial' : 'cobertura não informada';
    return `${scope.pagesRead} de ${scope.requestedPages} páginas, ${scope.rowsRead ?? '—'} linhas lidas (${state})`;
  }
  if (context?.currentPage !== undefined && context?.currentPage !== null) {
    return `página ${context.currentPage}, ${context.loadedRows ?? 0} registros carregados${context.totalRecordsReported !== null && context.totalRecordsReported !== undefined ? `; total informado pela fonte: ${context.totalRecordsReported}` : ''}`;
  }
  return `${context?.loadedRows ?? 0} registros recebidos nesta resposta`;
}

/** Deterministic frontend demo adapter. Replace this function with a secure server adapter when one exists. */
export async function requestAssistantResponse({ question, context = {} }) {
  const query = normalize(question);
  const source = safeText(context.sourceLabel || context.resourceLabel || 'não informada');
  const period = safeText(context.referencePeriod || 'não informado pela fonte');
  const geographicScope = safeText(context.geographicScope || 'não identificado nesta tela');
  const filters = activeFilters(context);
  const measures = Array.isArray(context.visibleIndicators) ? context.visibleIndicators.map(safeText).filter(Boolean) : [];

  if (/\b(oi|ola|bom dia|boa tarde|boa noite|ajuda)\b/.test(query)) {
    return `Olá! Estou no modo experimental determinístico. Posso explicar os filtros, a fonte, o período e a cobertura visíveis em “${safeText(context.page || 'esta tela')}”.`;
  }
  if (/sintoma|tratamento|diagnost|qual vacina devo|posso tomar|recomendacao clinica/.test(query)) {
    return 'Esta demonstração não avalia sintomas nem recomenda tratamento, dose ou vacina para uma pessoa. Para orientação individual, procure um profissional ou serviço de saúde. Posso explicar os dados públicos exibidos nesta tela.';
  }
  if (/fonte|origem|dados vieram|procedencia|competencia|periodo|referencia/.test(query)) {
    if (!context.hasResult) return `A tela está configurada para explorar ${source}, mas ainda não consultou a fonte. Execute uma consulta para confirmar a procedência e o período retornados.`;
    return `Nesta tela, a fonte identificada é ${source}; o período de referência informado é ${period}. A consulta usa ${filters}.`;
  }
  if (/filtro|recorte|consulta atual|parametro/.test(query)) {
    return context.hasResult
      ? `O resultado atualmente exibido usa estes filtros: ${filters}. Escopo geográfico: ${geographicScope}.`
      : 'Ainda não há resultado consultado nesta tela. Preencha os filtros necessários e execute a consulta para que eu possa descrever o recorte retornado.';
  }
  if (/cobertura|nacional|todo o? brasil|brasil inteiro|todos os municipios|total geral|total de registros|quantas paginas|abrangencia|parcial|completo/.test(query)) {
    const vaccinationNote = context.isVaccination && /cobertura/.test(query)
      ? ' A cobertura de páginas da consulta não é cobertura vacinal; esta última exige denominador populacional compatível.'
      : '';
    return context.hasResult
      ? `A cobertura desta resposta é ${coverageText(context)}. Escopo geográfico: ${geographicScope}. Um total só é apresentado quando a própria fonte o informa; esta tela não transforma páginas carregadas em total nacional.${vaccinationNote}`
      : 'Ainda não há consulta nesta tela para informar cobertura geográfica ou quantidade de páginas.';
  }
  if (/municipio|munic[ií]pio|estado|uf selecionad|territorio|geograf/.test(query)) {
    return context.hasResult
      ? `O escopo geográfico identificado nesta tela é: ${geographicScope}. Filtros aplicados: ${filters}.`
      : 'Nenhum território foi identificado porque ainda não há resultado consultado nesta tela.';
  }
  if (/vacin|dose|imuniz/.test(query)) {
    if (context.hasResult && context.isVaccination) {
      const metricText = measures.length ? ` Indicadores disponibilizados pelo resultado: ${measures.join(', ')}.` : '';
      return `A tela está consultando ${source}, com referência ${period}; cobertura recebida: ${coverageText(context)}.${metricText} Quantidade de doses registradas, por si só, não representa cobertura vacinal sem denominador populacional.`;
    }
    return 'O módulo Vacinação permite consultar as bases PNI disponíveis no catálogo. Para ver indicadores, abra essa seção e execute uma consulta; não apresento números antes da resposta oficial.';
  }
  if (/contagem|taxa|incidencia|denominador|populacao|normaliz/.test(query)) {
    return 'Contagem é o número de registros ou valores publicados no recorte. Uma taxa exige um denominador adequado (por exemplo, população de referência e período compatível). A plataforma não infere esse denominador nem transforma contagens em incidência ou cobertura.';
  }
  if (/indicador|numero|valor|resultado|grafico|mostra|maior/.test(query)) {
    if (!context.hasResult) return 'Ainda não há resultados nesta tela. Depois de consultar, posso explicar a medida, a fonte e a cobertura que a resposta realmente disponibilizar.';
    const metric = safeText(context.measureLabel || 'medida não informada');
    const highlight = context.leadingGroup ? ` O maior grupo apresentado é ${safeText(context.leadingGroup.name)} (${safeText(context.leadingGroup.value)}).` : '';
    return `A tela apresenta “${metric}” para ${source}, no período ${period}, com cobertura de ${coverageText(context)}.${highlight} O valor descreve este recorte e não deve ser interpretado como risco, incidência ou total nacional sem suporte da fonte.`;
  }
  return 'Posso ajudar a entender os filtros ativos, a fonte, o período, os indicadores de vacinação e os limites de cobertura. Esta é uma demonstração determinística sem provedor de IA conectado; respondo apenas com informações disponíveis na aplicação e explicações predefinidas.';
}
