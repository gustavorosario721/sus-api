# Relatório de aprimoramentos — Visão geral do AcolheSUS

Data: 18/12/2026

## Escopo

As alterações foram realizadas somente na cópia de trabalho extraída do ZIP recebido. A arquitetura Vercel + Render + Supabase foi preservada. Não foram executados deploys, migrations, gravações no Supabase ou operações no GitHub. O backend e o contrato de `GET /api/epidemiologia/anual` permaneceram inalterados.

## Alterações

- A consulta guarda os filtros efetivamente aplicados junto do resultado. Mapa, indicadores e infográficos passam a usar esse recorte aplicado, mesmo enquanto o usuário edita filtros para uma próxima consulta.
- A legenda textual do mapa explicita que a camada representa a primeira combinação de doença e ano selecionada, pois uma camada coroplética representa um indicador por vez.
- A seleção territorial compartilhada é passada ao mapa. Seleções de estado e município continuam acionando a consulta principal; a seleção é refletida no recorte de indicadores, gráficos e tabela.
- A tabela apresenta todas as linhas retornadas pela rotina `fetchCompleteAnnualPages`, sem botões de paginação. A rotina existente continua validando total, metadados, duplicidades e conclusão das páginas. A tabela mantém rolagem interna e usa `content-visibility` para reduzir trabalho de renderização fora da área visível.
- Foi adicionada uma área de comparação com até oito séries independentes. Cada série permite escolher doença, ano e Brasil, UF ou município. A busca municipal usa o endpoint existente `/api/geo/busca`; a consulta usa o endpoint anual já existente.
- O comparador apresenta casos prováveis e incidência em unidades separadas, com gráfico de barras, tabela de resultados e alertas para 2026 parcial, diferenças metodológicas entre doenças e escalas territoriais diferentes.
- A incidência comparativa é recalculada como soma de casos prováveis dividida pela soma da população do mesmo ano e recorte, multiplicada por 100 mil. Se algum denominador necessário estiver ausente, a taxa consolidada fica indisponível.
- As cores dos gráficos individuais passaram a acompanhar a identidade visual da doença selecionada.
- Foi adicionada uma mensagem quando existem filtros editados que ainda não foram aplicados, evitando que resultados anteriores sejam confundidos com a próxima consulta.

## Arquivos alterados ou adicionados

- `frontend/src/features/epidemiology/AnnualEpidemiologyPage.jsx`
- `frontend/src/features/epidemiology/AnnualInfographicSuite.jsx`
- `frontend/src/features/epidemiology/AnnualComparisonPanel.jsx` (novo)
- `frontend/src/features/epidemiology/annualComparison.js` (novo)
- `frontend/src/features/epidemiology/annualComparison.test.js` (novo)
- `frontend/src/features/epidemiology/annual-infographics.css`
- `frontend/src/features/maps/EpidemiologicalMap2D.jsx`

## Validação executada

- Testes focados de comparação, agregação, paginação completa e escopo territorial: 23 aprovados, 0 falhas.
- `node scripts/check-source.mjs`: aprovado; 100 arquivos JavaScript validados.
- `npm test`: não concluiu com sucesso neste ambiente. 237 testes passaram e 7 arquivos de teste não puderam carregar dependências ausentes (`express` e `zod`) após a instalação de dependências não conseguir concluir por indisponibilidade/timeout do registry npm.
- `npm ci` foi tentado em modo normal e offline. O modo normal excedeu o tempo disponível; o modo offline falhou porque o pacote `zustand@5.1.0` não estava no cache local.
- Consequentemente, o build de produção do Vite e a validação visual em navegador não puderam ser executados. Nenhum teste ou build foi declarado aprovado sem execução.

## Limitações conhecidas

- O mapa coroplético representa uma doença e um ano por vez: usa a primeira combinação aplicada quando a consulta contém múltiplas doenças/anos. Essa limitação é explicitada na interface.
- A comparação nacional agrega os registros estaduais retornados pela API. A taxa só é apresentada quando todos os registros do agregado possuem casos e população válidos.
- A comparação temporal em linhas permanece disponível na suíte de infográficos para anos incluídos na consulta principal. O novo comparador prioriza barras para não conectar séries independentes de territórios diferentes como se fossem uma única trajetória temporal.
- A validação visual responsiva e o build final dependem da instalação completa das dependências no ambiente do projeto.
