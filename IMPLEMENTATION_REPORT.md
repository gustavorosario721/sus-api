# Relatório técnico — AcolheSUS

**Data:** 18/12/2026  
**Escopo:** correções focadas no mapa 2D, sincronização territorial, agregação anual e confiabilidade de paginação.  
**Base preservada:** React + Vite, Node.js, Supabase/PostgreSQL e APIs oficiais já presentes no repositório.

## 1. Resultado desta intervenção

Foi feita uma intervenção de código na base existente. Ela corrige problemas identificados no fluxo de consulta anual e no processamento territorial, adiciona testes de regressão e preserva a integração Supabase existente.

**Atenção:** esta entrega não equivale à certificação integral do produto nem comprova funcionamento em produção. A suíte de testes focada passou; a suíte completa ficou parcialmente bloqueada por dependências npm ausentes nesta cópia de trabalho. Também não foi possível validar a aplicação no navegador conectada ao Supabase ou às fontes oficiais em tempo real.

## 2. Problemas encontrados e corrigidos

### Paginação e completude

- A consulta anual podia tratar uma resposta como completa sem confirmar que todas as páginas haviam sido recebidas.
- A paginação agora percorre as páginas sequencialmente, confere metadados e quantidade total, detecta páginas truncadas, metadados inconsistentes, registros repetidos e códigos municipais potencialmente duplicados em formatos de seis e sete dígitos.
- A consulta interrompida ou incompleta não é marcada como completa.
- O tamanho de página foi reduzido para 500 para diminuir o risco de truncamento por limites comuns de resposta do PostgREST.
- O fluxo respeita cancelamento de requisições.

### Agregação e indicadores

- Foi centralizada a agregação anual usada pelos infográficos.
- Casos absolutos são agregados como contagens, sem converter ausência de informação em zero.
- Incidência é recalculada por `soma dos casos / soma da população × 100.000`; taxas não são somadas.
- Quando falta denominador populacional necessário, a incidência agregada permanece indisponível.
- Foram adicionadas chaves de identidade territorial para detectar repetição de linhas e colisões entre códigos municipais de seis e sete dígitos. O código não inventa dígitos verificadores nem tenta resolver associação ambígua por semelhança de nomes.
- Valores ausentes no heatmap permanecem ausentes, em vez de serem apresentados como zero.
- Visualizações aditivas como pizza, rosca, treemap e Pareto não são usadas para taxas de incidência.

### Sincronização da tela anual e do mapa

- Ao selecionar uma UF, o mapa pode carregar separadamente o conjunto municipal da UF, mantendo os dados estaduais para os componentes cujo escopo continua estadual.
- No escopo municipal, os dados de município e os contornos estaduais são mantidos como conjuntos distintos.
- A agregação usada para colorir o mapa evita somar linhas duplicadas.
- O botão de consulta manual deixou de passar `1` como argumento de território, o que podia ser interpretado como uma seleção indevida.
- O reposicionamento do mapa evita repetir `fitBounds` em todos os ciclos de renderização.
- As buscas territoriais abortam requisições anteriores e descartam resultados antigos, evitando que uma resposta atrasada substitua uma pesquisa mais recente.
- A busca por código municipal legado de seis dígitos só aceita correspondência inequívoca com a malha; ambiguidades são informadas e não recebem um dígito fabricado.

### Mensagens e contexto dos infográficos

- A mensagem de falha da consulta anual foi ajustada para apontar a leitura da view Supabase, sem sugerir que executar o importador corrigiria uma falha de leitura.
- Os infográficos recebem o rótulo do escopo territorial e exibem contexto metodológico e de cobertura.
- A referência à dimensão populacional foi uniformizada para `territory_population`.
- O selo da tela de recursos foi corrigido para refletir o mapa Leaflet 2D utilizado naquela funcionalidade.

## 3. Arquivos alterados ou adicionados

**Alterados:**

- `frontend/src/api.js`
- `frontend/src/features/epidemiology/AnnualEpidemiologyPage.jsx`
- `frontend/src/features/epidemiology/AnnualInfographicSuite.jsx`
- `frontend/src/features/maps/EpidemiologicalMap2D.jsx`
- `frontend/src/features/resources/ResourceExplorer.jsx`

**Adicionados:**

- `frontend/src/features/epidemiology/annualMetricUtils.js`
- `frontend/src/features/epidemiology/annualMetricUtils.test.js`
- `frontend/src/features/epidemiology/annualPagination.js`
- `frontend/src/features/epidemiology/annualPagination.test.js`

## 4. Recursos preservados

- Frontend React/Vite e backend Node.js.
- Cliente Supabase existente, autenticação e estrutura de persistência já presentes no repositório.
- Migrações SQL, views, políticas RLS e demais arquivos de banco existentes.
- Integrações oficiais existentes com Ministério da Saúde e IBGE.
- Importador SINAN em Node.js e o modo padrão de dry-run.
- Mapa 2D baseado em React Leaflet/GeoJSON na página epidemiológica.
- Componentes e páginas existentes de análise e comparação, sem substituir sua arquitetura.
- Regra de supressão de grupos com menos de cinco notificações no importador; nenhum valor suprimido foi reconstruído.

A implementação antiga e não referenciada `BrazilGeospatialMap.jsx`, assim como a dependência legada MapLibre, continuam no repositório. Elas não foram removidas para evitar apagar código fora do fluxo principal sem uma revisão específica. O mapa epidemiológico principal permanece baseado em Leaflet 2D.

## 5. Supabase, banco e contratos

- **Nenhuma migração SQL foi criada ou executada nesta intervenção.**
- **Nenhuma tabela, view ou política RLS foi apagada ou recriada.**
- **Nenhuma gravação foi realizada no Supabase remoto.**
- **Nenhum endpoint do backend teve seu contrato alterado.** A função auxiliar de busca no frontend passou a aceitar opções de requisição/cancelamento, mantendo a chamada anterior compatível.
- A migração local existente referencia `public.territory_population`. Os arquivos disponíveis não permitem confirmar a estrutura atual do banco remoto; isso requer conexão com o projeto Supabase real.

## 6. Testes e verificações executados

| Verificação | Resultado |
|---|---:|
| `npm run check` | Aprovado — 103 arquivos Node.js verificados |
| Testes focados de mapa, território, agregação, paginação e códigos municipais | **29/29 aprovados** |
| Análise sintática JSX de `AnnualEpidemiologyPage.jsx`, `AnnualInfographicSuite.jsx` e `EpidemiologicalMap2D.jsx` | Aprovada — 3/3 arquivos |
| Suíte geral `npm test` | **238/245 aprovados; 7 bloqueados** |
| Build Vite de produção | Não validado |
| Testes E2E em navegador | Não executados |
| Integração real com Supabase e APIs oficiais | Não validada nesta execução |

Os sete testes que impediram a suíte completa de passar falharam ao importar dependências ausentes da instalação local: `express` e `zod`. Os arquivos de teste afetados são `backend/app.query.test.js`, `backend/epidemiology/annualFilters.test.js`, `backend/epidemiology/annualRoutes.test.js`, `backend/infographicScope.test.js`, `backend/ministry.pipeline.test.js`, `backend/ministry.test.js` e `services/data-gateway/app.integration.test.js`.

A instalação `npm ci` não concluiu neste ambiente. Como o script `npm run build` executa `npm run check` e `npm test` antes de chamar o Vite, a execução é interrompida nos testes bloqueados; por isso não há confirmação de build de produção.

## 7. Limitações que permanecem

1. É necessário concluir `npm ci` em ambiente com acesso ao registry npm e repetir a suíte completa e o build Vite.
2. É necessário testar no navegador a navegação Brasil → região → UF → município e a atualização simultânea de indicadores, tabelas, gráficos e mapa.
3. É necessário validar consultas, autenticação, RLS e leitura da view contra o projeto Supabase remoto, usando as variáveis de ambiente reais.
4. É necessário validar limites, disponibilidade e paginação das fontes oficiais ao vivo. Os testes desta entrega usam respostas controladas e não substituem testes de integração com essas fontes.
5. A suíte de comparação já existente foi preservada, mas não recebeu nesta intervenção uma reconstrução completa de todos os cenários e controles descritos no prompt.
6. Nem todos os tipos de infográfico listados no prompt foram criados do zero ou revalidados visualmente. Esta intervenção concentrou-se na consistência matemática e nos gráficos anuais existentes.
7. Os códigos municipais de seis dígitos são tratados com cautela e com detecção de ambiguidades; uma tabela oficial de correspondência entre todas as fontes precisa ser validada antes de declarar a normalização nacional completa.
8. As geometrias municipais são carregadas por UF no fluxo existente; o comportamento real de rede, cache e desempenho deve ser confirmado com uso interativo no navegador.

## 8. Como executar e concluir a validação local

Na raiz do projeto, com Node.js 22:

```bash
npm ci
npm run check
npm test
npm run build
npm run dev
```

O comando `npm run dev` inicia API e frontend conforme os scripts do projeto. Para a tela conectada, configure as variáveis indicadas em `.env.example` sem compartilhar credenciais.

Para validar o importador SINAN sem publicar dados:

```bash
npm run data:sinan
```

O comando abaixo é uma operação explícita de publicação e só deve ser executado após revisar os dados e configurar o ambiente Supabase apropriado:

```bash
npm run data:sinan:publish
```

## 9. Segurança da entrega

Esta cópia foi preparada sem `node_modules`, sem `.git` e sem arquivo `.env` com segredos. O `.env.example` foi mantido. Não foi feito deploy e não houve escrita no banco remoto.
