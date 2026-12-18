# AcolheSUS — reconstrução da experiência de gráficos

Data: 18/12/2026

## Escopo

A camada de visualização de gráficos da Visão geral foi reconstruída na cópia de trabalho do ZIP anterior. A infraestrutura epidemiológica, os endpoints, a persistência, os filtros principais, a tabela completa, o mapa e o comparador de séries foram preservados.

## Componentes antigos removidos

- `AnnualInfographicSuite.jsx`: componente antigo de central de infográficos substituído integralmente.
- `annual-infographics.css`: folha de estilos da central antiga substituída.
- `CHART_OPTIONS` e a interface de escolha manual de tipos de gráfico.
- Implementações e caminhos de visualização que só existiam para as opções antigas: radar, treemap, pizza/rosca, histograma, box plot, violino, dot plot, dispersão/bolhas, matriz de calor e variações de área/cascata/Pareto.
- Regras CSS órfãs associadas à antiga seleção e aos gráficos antigos.

Foram preservadas as classes de apresentação ainda utilizadas pela proveniência dos dados, pela tela inicial da consulta e pela tabela. O `AnnualComparisonPanel` também foi preservado: seus campos configuram séries epidemiológicas independentes, não uma lista de tipos de gráfico.

## Componentes novos

- `frontend/src/features/epidemiology/AnnualChartSuite.jsx`: seção de gráficos contextualizada da consulta principal.
- `frontend/src/features/epidemiology/annual-charts.css`: estilos responsivos da nova seção.
- `frontend/src/features/epidemiology/annualChartData.js`: preparação pura dos dados para rankings, comparações e evolução temporal.
- `frontend/src/features/epidemiology/annualChartData.test.js`: testes específicos da nova camada de preparação.

`AnnualEpidemiologyPage.jsx` passou a importar e renderizar `AnnualChartSuite` no lugar do componente antigo.

## Tipos de gráficos mantidos

1. Barras horizontais: ranking territorial para uma combinação de doença e ano.
2. Barras horizontais agrupadas: comparação de combinações de doença/ano na consulta atual.
3. Linhas: evolução anual automática quando a consulta contém uma única doença em dois ou mais anos.

O resumo numérico das séries é apresentado junto da comparação. Não foram adicionados gráficos proporcionais porque a distribuição territorial dos casos é mais bem comparada diretamente por barras e não havia uma necessidade epidemiológica que justificasse uma pizza/rosca.

## Alimentação e regras dos dados

- A nova seção recebe `rows`, `filters`, `sourceLabel` e `scopeLabel` diretamente da consulta já executada pela Visão geral.
- Não dispara requisições independentes para construir os gráficos.
- A origem é o conjunto completo já carregado pela estratégia de paginação existente; não utiliza somente uma página da tabela.
- Casos prováveis são agregados somente quando todos os registros do grupo têm valor numérico publicado.
- Incidência é recalculada como soma dos casos prováveis dividida pela soma da população compatível, multiplicada por 100 mil. Taxas individuais não são somadas.
- Valores ausentes permanecem indisponíveis; zero publicado permanece zero.
- A série temporal só é gerada para uma doença em vários anos, evitando ligar doenças diferentes em uma única linha.
- A identidade de cada território considera nível e código territorial, evitando fundir municípios homônimos.
- O ano de 2026 é identificado como parcial.

## Relação com filtros e comparações

A consulta principal determina as doenças, anos e território representados. Uma única combinação produz ranking territorial; múltiplas combinações produzem barras agrupadas e resumo por série. Uma única doença consultada em vários anos também produz a evolução temporal.

O comparador independente (`AnnualComparisonPanel`) continua permitindo adicionar, editar e remover séries com doença, ano e território próprios. Seu gráfico de comparação usa os resultados dessas séries e mantém a escolha simples entre casos prováveis e incidência, sem reintroduzir o antigo menu de tipos de gráfico.

## Validação

- `node scripts/check-source.mjs`: aprovado; sintaxe validada em 102 arquivos.
- Testes direcionados da camada nova, métricas, comparações e paginação: 25 aprovados, 0 falhas.
- `npm test`: 249 testes encontrados; 242 aprovados e 7 bloqueados por dependências ausentes (`express` e `zod`).
- `npm ci --ignore-scripts --no-audit --no-fund --prefer-offline`: excedeu o tempo limite do ambiente; instalação não foi concluída.
- Build Vite e validação visual em navegador: não executados, pois as dependências do frontend (incluindo Vite, React e Recharts) não ficaram disponíveis após o timeout.

## Limitações conhecidas

A validação de lógica da camada de dados foi executada, mas ainda é necessária uma execução do build e uma inspeção visual com as dependências instaladas. Nenhuma mudança foi feita no backend, banco de dados, autenticação, serviços publicados ou integrações externas.
