# Inteligência epidemiológica

A área de inteligência usa os registros realmente carregados do recurso e dos filtros selecionados. O painel identifica a cobertura e a proveniência; páginas não recebidas não são incorporadas a totais.

## Módulos

- **Atlas epidemiológico:** mapa 2D de UFs, carregamento de municípios sob demanda, busca por nome, sigla ou código IBGE e painel textual do território selecionado.
- **Calendário:** semanas ou meses somente quando a fonte entrega dimensões temporais válidas. Ausências e grupos suprimidos não viram zero.
- **Benchmark territorial:** seleção sem limite fixo de quantidade entre UFs, municípios e combinações. A lista de opções acompanha os dados territorialmente identificáveis na consulta carregada.
- **Mapas comparativos:** um mapa 2D por território selecionado, mostrados em lotes visuais de seis mapas. A paginação controla a galeria; não restringe a quantidade de territórios selecionados. Cada cartão pode ser ampliado.
- **Qualidade e tendências:** painéis baseados em medidas e dimensões disponíveis na resposta. Incidência, risco ou séries ausentes não são estimados.

A série anual SINAN está disponível em Mapa epidemiológico e tem contrato próprio. Seus casos prováveis, notificações, confirmados e descartados são exibidos como medidas separadas. A interface carrega todas as páginas antes de calcular totais da série anual; a tabela paginada é apenas uma apresentação local.

## Comparabilidade

Contagens absolutas de territórios com populações diferentes não medem risco relativo. A incidência só pode ser calculada quando existe população oficial correspondente ao ano e ao território. Definições de caso, qualidade de encerramento, arquivo histórico e período de atualização podem variar entre doenças e anos.

O limiar de supressão empregado na série é cinco notificações. Ele reduz divulgação de grupos muito pequenos, mas não substitui uma avaliação completa de anonimização nem autorização institucional para usos adicionais.

## Cartografia

Os mapas são bidimensionais. A malha oficial do IBGE representa limites territoriais; preenchimento epidemiológico representa os agregados disponíveis. A escala de calor do mapa de estabelecimentos representa unidades com coordenadas publicadas, não concentração de pacientes ou casos.
