const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const safeText = value => String(value ?? '').replace(/[<>\r\n]+/g, ' ').trim().slice(0, 180);

const PAGE_GUIDES = {
  '/': 'Na Visão geral, use os cartões e os atalhos para entrar nos módulos. Os indicadores só devem ser interpretados junto da fonte, do período e do recorte informado.',
  '/mapa': 'No Mapa interativo, arraste para navegar, use a roda ou os controles para aproximar e afastar e selecione uma UF para abrir a visão municipal. O painel Camadas controla limites, rede de saúde, concentração de registros e atrativos turísticos. Alterne entre 3D e 2D nos controles do mapa. Clique em um atrativo para ver o nome, a categoria e a referência cartográfica. Os monumentos são modelos cartográficos ilustrativos, não réplicas arquitetônicas em escala real.',
  '/rede': 'Na Rede de saúde, escolha a consulta disponível no catálogo, informe os filtros necessários e execute a busca. Os pontos georreferenciados podem ser explorados no mapa; agrupamentos ajudam a navegar quando há muitos estabelecimentos. O código CNES identifica o estabelecimento quando retornado pela fonte.',
  '/epidemiologia': 'Em Epidemiologia, escolha a doença ou agravo e o recorte territorial e temporal disponível. Leia sempre a medida, a competência e o escopo. Contagem de registros não é automaticamente incidência ou risco: isso exige denominador e método epidemiológico compatíveis.',
  '/vacinacao': 'Em Vacinação, selecione uma base do PNI no catálogo, preencha os filtros realmente necessários e consulte. Depois confira fonte, competência, página e registros recebidos. Doses registradas não são sinônimo de cobertura vacinal: cobertura exige população-alvo e denominador compatíveis.',
  '/analises': 'No Infográfico, escolha o recurso, faça uma consulta e transforme somente os dados retornados em gráficos e leituras visuais. Confira os filtros, a fonte e as notas metodológicas antes de comparar grupos.',
  '/fontes': 'Em Fontes e metodologia, consulte de onde vêm os dados, os limites de cada integração, a referência temporal e a forma como os resultados são tratados. Quando uma informação não estiver disponível na resposta oficial, a plataforma deve sinalizar essa ausência.',
  '/salvos': 'Em Consultas salvas, você pode voltar a uma consulta que tenha sido salva, conferir os filtros registrados e retomar a exploração. Salvar uma consulta não congela os dados da fonte: uma nova execução pode retornar valores diferentes.',
  '/perfil': 'No Perfil profissional, revise os dados da conta e as preferências disponíveis. Evite cadastrar informações pessoais desnecessárias; a plataforma deve trabalhar apenas com o mínimo necessário.'
};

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

function has(query, pattern) {
  return pattern.test(query);
}

export function resolveAssistantNavigation(question) {
  const query = normalize(question);
  const routes = [
    { path: '/mapa', label: 'Abrir mapa interativo', pattern: /\b(mapa|3d|2d|ponto turistico|atrativo|cristo redentor|elevador lacerda|territorio|municipio no mapa)\b/ },
    { path: '/rede', label: 'Abrir rede de saúde', pattern: /\b(ubs|posto de saude|hospital|estabelecimento|cnes|unidade de saude|rede de saude)\b/ },
    { path: '/vacinacao', label: 'Abrir vacinação', pattern: /\b(vacina|vacinacao|imunizacao|pni|dose aplicada)\b/ },
    { path: '/epidemiologia', label: 'Abrir epidemiologia', pattern: /\b(dengue|zika|chikungunya|arbovirose|epidemiologia|incidencia)\b/ },
    { path: '/fontes', label: 'Consultar fontes e metodologia', pattern: /\b(fonte|origem|procedencia|metodologia|api oficial|dados abertos)\b/ },
    { path: '/analises', label: 'Abrir infográfico', pattern: /\b(infografico|grafico|visualizacao|analise visual)\b/ },
    { path: '/salvos', label: 'Ver consultas salvas', pattern: /\b(consulta salva|consultas salvas|salvei|salvar consulta)\b/ },
    { path: '/perfil', label: 'Abrir perfil profissional', pattern: /\b(perfil|minha conta|preferencias)\b/ }
  ];
  const route = routes.find(item => item.pattern.test(query));
  return route ? { path: route.path, label: route.label } : null;
}

/** Ajuda contextual local: não envia a pergunta nem dados da tela para um serviço externo. */
export async function requestAssistantResponse({ question, context = {} }) {
  const query = normalize(question);
  const source = safeText(context.sourceLabel || context.resourceLabel || 'não informada');
  const period = safeText(context.referencePeriod || 'não informado pela fonte');
  const geographicScope = safeText(context.geographicScope || 'não identificado nesta tela');
  const filters = activeFilters(context);
  const measures = Array.isArray(context.visibleIndicators) ? context.visibleIndicators.map(safeText).filter(Boolean) : [];

  if (!query) return 'Escreva uma dúvida ou escolha uma das sugestões para começar.';

  if (has(query, /\b(oi|ola|bom dia|boa tarde|boa noite|obrigad[oa])\b/)) {
    return 'Olá! Eu sou a gotinha guia do acolheSUS. Posso ensinar a usar os módulos, orientar a navegação do mapa 3D e explicar filtros, fontes e indicadores. O que você gostaria de fazer?';
  }

  if (has(query, /sintoma|tratamento|diagnost|qual vacina devo|posso tomar|recomendacao clinica|dose devo tomar|estou doente|tenho febre/)) {
    return 'Não consigo avaliar sintomas, indicar tratamento, prescrever doses ou decidir qual vacina uma pessoa deve tomar. Para orientação individual, procure uma unidade de saúde ou um profissional habilitado. Posso ajudar a localizar informações públicas e explicar os dados publicados, sem substituir atendimento.';
  }

  if (has(query, /como usar|como uso|como funciona|como faco|me ajuda|me ajude|passo a passo|por onde comeco|o que consigo fazer|onde encontro|explique esta tela|ajuda nesta pagina/)) {
    const guide = PAGE_GUIDES[context.path] || PAGE_GUIDES['/'];
    return `${guide}\n\nDica: também posso explicar a fonte, o período, os filtros e os limites do resultado que estiver visível nesta tela.`;
  }

  if (has(query, /mapa|3d|2d|camada|atrativo|turismo|cristo|lacerda|navegar no territorio/)) {
    if (context.path === '/mapa') return PAGE_GUIDES['/mapa'];
    return 'O mapa interativo permite explorar as Unidades da Federação, municípios, rede de saúde e atrativos turísticos. No modo 3D, arraste para girar a visão, aproxime com a roda do mouse e use Camadas para ligar ou desligar os elementos. Clique em uma UF para detalhar os municípios.';
  }

  if (has(query, /fonte|origem|dados vieram|procedencia|competencia|periodo|referencia/)) {
    if (!context.hasResult) return `A tela está configurada para explorar ${source}, mas ainda não há uma consulta concluída para confirmar a fonte e o período efetivamente retornados. Execute a consulta e confira a procedência exibida no resultado. Você também pode abrir Fontes e metodologia.`;
    return `Nesta tela, a fonte identificada é ${source}; o período de referência informado é ${period}. A consulta usa ${filters}.`;
  }

  if (has(query, /filtro|recorte|consulta atual|parametro/)) {
    return context.hasResult
      ? `O resultado atualmente exibido usa estes filtros: ${filters}. Escopo geográfico: ${geographicScope}.`
      : 'Ainda não há resultado consultado nesta tela. Preencha os filtros necessários e execute a consulta para que eu possa descrever o recorte retornado.';
  }

  if (has(query, /cobertura|nacional|todo o? brasil|brasil inteiro|todos os municipios|total geral|total de registros|quantas paginas|abrangencia|parcial|completo/)) {
    const vaccinationNote = context.isVaccination && /cobertura/.test(query)
      ? ' Atenção: cobertura de páginas consultadas não é cobertura vacinal; esta última exige denominador populacional compatível.'
      : '';
    return context.hasResult
      ? `A cobertura desta resposta é ${coverageText(context)}. Escopo geográfico: ${geographicScope}. Um total só é apresentado quando a própria fonte o informa; esta tela não transforma páginas carregadas em total nacional.${vaccinationNote}`
      : 'Ainda não há consulta nesta tela para informar cobertura geográfica ou quantidade de páginas.';
  }

  if (has(query, /municipio|munic[ií]pio|estado|uf selecionad|territorio|geograf/)) {
    return context.hasResult
      ? `O escopo geográfico identificado nesta tela é: ${geographicScope}. Filtros aplicados: ${filters}.`
      : 'Nenhum território foi identificado porque ainda não há resultado consultado nesta tela.';
  }

  if (has(query, /vacin|dose|imuniz|pni/)) {
    if (context.hasResult && context.isVaccination) {
      const metricText = measures.length ? ` Indicadores disponibilizados pelo resultado: ${measures.join(', ')}.` : '';
      return `A tela está consultando ${source}, com referência ${period}; cobertura recebida: ${coverageText(context)}.${metricText} Quantidade de doses registradas, por si só, não representa cobertura vacinal sem denominador populacional.`;
    }
    return 'O módulo Vacinação permite consultar as bases PNI disponíveis no catálogo. Para visualizar indicadores, abra essa seção e execute uma consulta; não apresento números antes da resposta oficial.';
  }

  if (has(query, /contagem|taxa|incidencia|denominador|populacao|normaliz|risco epidemiologico/)) {
    return 'Contagem é o número de registros ou valores publicados no recorte. Uma taxa exige um denominador adequado (por exemplo, população de referência e período compatível). A plataforma não infere esse denominador nem transforma contagens em incidência, risco ou cobertura.';
  }

  if (has(query, /salvar|exportar|baixar|csv|compartilhar/)) {
    return 'Use os controles de ação disponíveis junto da consulta para salvar ou exportar quando o módulo oferecer essas opções. As consultas salvas guardam o recorte e os filtros; ao executar novamente, os dados podem mudar conforme a atualização da fonte.';
  }

  if (has(query, /lgpd|privacidade|dados pessoais|seguranca/)) {
    return 'O acolheSUS foi concebido para explorar dados públicos agregados e informações de estabelecimentos. Evite inserir dados pessoais ou informações de pacientes nas perguntas. Esta ajuda é local e não envia a conversa a um provedor externo.';
  }

  if (has(query, /indicador|numero|valor|resultado|grafico|mostra|maior/)) {
    if (!context.hasResult) return 'Ainda não há resultados nesta tela. Depois de consultar, posso explicar a medida, a fonte e a cobertura que a resposta realmente disponibilizar.';
    const metric = safeText(context.measureLabel || 'medida não informada');
    const highlight = context.leadingGroup ? ` O maior grupo apresentado é ${safeText(context.leadingGroup.name)} (${safeText(context.leadingGroup.value)}).` : '';
    return `A tela apresenta “${metric}” para ${source}, no período ${period}, com cobertura de ${coverageText(context)}.${highlight} O valor descreve este recorte e não deve ser interpretado como risco, incidência ou total nacional sem suporte da fonte.`;
  }

  return `Posso orientar você na página “${safeText(context.page || 'Visão geral')}”, explicar como navegar nos módulos e ajudar a interpretar filtros, fonte, período e cobertura. Minha ajuda é guiada e local, baseada nas regras e informações disponíveis no acolheSUS; não é um serviço clínico nem um provedor de IA conectado.`;
}
