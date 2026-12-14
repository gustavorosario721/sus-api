# Arquivos alterados — overhaul de experiência 10/12/2026

| Arquivo | Alteração |
|---|---|
| `frontend/index.html` | Aplica o tema armazenado antes do primeiro paint e antecipa conexão com OpenFreeMap. |
| `frontend/src/App.jsx` | Leitura segura e persistência do tema claro/escuro, atualização da meta theme-color e sincronização com preferência Supabase existente. |
| `frontend/src/main.jsx` | Carrega a camada final de estilos de experiência depois dos estilos anteriores. |
| `frontend/src/experience-overhaul.css` | Liquid Glass translúcido, paleta clara/escura, cartões de vacinação, mapa, ajuda, responsividade, foco e otimização em telas móveis. |
| `frontend/src/features/assistant/AssistantContext.jsx` | Contexto global, estado de abertura e contexto por rota. |
| `frontend/src/features/assistant/AssistantDock.jsx` | Dock de ajuda com mensagens, perguntas sugeridas, copiar, minimizar, fechar e navegação real. |
| `frontend/src/features/assistant/assistantService.js` | Guia local contextual e mapeamento de perguntas para os módulos, com limite clínico explícito. |
| `frontend/src/features/assistant/DropAssistantAvatar.jsx` | Mascote vetorial da gotinha guia. |
| `frontend/src/features/assistant/assistantService.test.js` | Testes da ajuda contextual, navegação e limite clínico. |
| `frontend/src/features/vaccination/VaccinationMascot.jsx` | CTA da mascote para abrir o assistente e atribuição correta da ilustração. |
| `frontend/src/features/maps/BrazilGeospatialMap.jsx` | Inclinação 3D, ResizeObserver, contornos, maior visibilidade das extrusões e otimização de antialias em mobile. |
| `frontend/src/features/maps/tourist3d.js` | Geometrias procedurais específicas para 27 pontos; ligação explícita de Cristo Redentor e Elevador Lacerda aos seus modelos próprios. |
| `frontend/src/features/maps/tourist3d.test.js` | Testes de geometria, cobertura por UF e modelos dedicados. |
| `README.md`, `IMPLEMENTATION_REPORT.md`, `TEST_RESULTS.md` | Documentação do escopo, limites e validação desta atualização. |

# Changed files

All paths are repository-relative. Every file is new or modified; none is deleted. Line endings are CRLF.

| Path | Status | Reason | Main change | Related finding |
|---|---|---|---|---|
| `DEPLOY-VERCEL.md` | modified | Document new deployment variables and their recommended values (no secret values). | Adds RENDER_DATA_GATEWAY_* and HEALTH_ALLOW_DIRECT_UPSTREAM rows. | F-01, F-05 |
| `backend/app.js` | modified | Geographic routes and centralized error mapping. | Shared request deadline and bounded fan-out for /api/geo/*; partial results cached 5 min; mesh payload validated; error handler maps every failure through toClientError; ibgeSourceFailure keeps source wording. | F-01, F-03, F-04, F-06 |
| `backend/concurrency.js` | new | New bounded-concurrency helper. | mapWithConcurrency: results in input order, per-item rejection capture, never more than the limit in flight. | F-06 |
| `backend/concurrency.test.js` | new | Tests for bounded concurrency. | Limit enforced, rejections isolated, empty/zero-limit safe. | F-06 |
| `backend/dataGateway.js` | modified | Gateway client rewrite. | Shared deadline; lazy HTTP client with injectable transport; gateway call clamped to remaining budget; gateway budget passed to gateway; errors marked as gateway/upstream; fail-closed in production unless HEALTH_ALLOW_DIRECT_UPSTREAM=true; status reports blocked mode. | F-01, F-04, F-05 |
| `backend/dataGateway.request.test.js` | new | Tests for the gateway client using injected transports. | Modes, fail-closed behavior, timeout clamping, deadline exhaustion, error marking, Accept injection guard. | F-01, F-04, F-05 |
| `backend/dataShape.js` | modified | Record extraction split into a locator. | locateRecords reports whether a recognized container exists; extractRecords keeps its previous results. | F-03 |
| `backend/deadline.js` | new | New request-deadline helper. | createDeadline (injectable clock) and a deadline-exceeded error classified as timeout. | F-01 |
| `backend/deadline.test.js` | new | Tests for the deadline helper. | Remaining budget, expiry, invalid budgets, error classification. | F-01 |
| `backend/fixtures/upstream/README.md` | new | Explains the fixtures. | States they are structural, not captured responses. | F-03 |
| `backend/fixtures/upstream/demas-arbovirus-array.json` | new | Structural fixture: valid top-level array. | Used by response-validation tests. | F-03 |
| `backend/fixtures/upstream/demas-elasticsearch-hits.json` | new | Structural fixture: hits envelope. | Used by response-validation tests. | F-03 |
| `backend/fixtures/upstream/demas-empty-array.json` | new | Structural fixture: valid empty array. | Valid empty dataset. | F-03 |
| `backend/fixtures/upstream/demas-empty-data-wrapper.json` | new | Structural fixture: valid empty wrapper. | Valid empty dataset. | F-03 |
| `backend/fixtures/upstream/demas-facilities-data-wrapper.json` | new | Structural fixture: facilities wrapper. | Valid response. | F-03 |
| `backend/fixtures/upstream/demas-missing-expected-fields.json` | new | Structural fixture: no expected fields. | Must be rejected. | F-03 |
| `backend/fixtures/upstream/demas-non-object-records.json` | new | Structural fixture: non-object rows. | Must be rejected. | F-03 |
| `backend/fixtures/upstream/demas-unexpected-object.json` | new | Structural fixture: unrecognized object. | Must be rejected. | F-03 |
| `backend/fixtures/upstream/demas-zero-total.json` | new | Structural fixture: explicit zero total. | Valid empty dataset. | F-03 |
| `backend/fixtures/upstream/ibge-empty-collection.json` | new | Structural fixture: empty IBGE collection. | Valid empty collection. | F-03 |
| `backend/fixtures/upstream/ibge-state-collection.json` | new | Structural fixture: IBGE state collection. | Valid response. | F-03 |
| `backend/fixtures/upstream/ibge-unexpected-object.json` | new | Structural fixture: unrecognized IBGE object. | Must be rejected. | F-03 |
| `backend/fixtures/upstream/non-json-body.html` | new | Structural fixture: HTML body returned with 200. | Must be rejected, not treated as empty. | F-03 |
| `backend/ibge.deadline.test.js` | new | Tests for the IBGE loader under a deadline. | No requests after budget expiry; bounded fallback. | F-01, F-06 |
| `backend/ibge.js` | modified | IBGE state loader. | Accepts a deadline; skips the national call and remaining state calls once expired; failure carries a public message. | F-01, F-04 |
| `backend/ministry.js` | modified | DEMAS integration. | Shared deadline through schema, retries and fetch; retry via one policy; response validated before sanitizing or caching; errors mapped by toClientError; prototype-safe catalog lookup; source status separates gateway from source problems and validates the probe body. | F-01, F-03, F-04, F-06, F-10 |
| `backend/ministry.pipeline.test.js` | new | End-to-end pipeline tests with mocked transports. | Valid/invalid/empty/non-JSON responses, caching rules, gateway 401 and 403 classification, fail-closed production, retry counts, prototype keys, source-status layering. | F-03, F-04, F-05, F-06, F-10 |
| `backend/privacy.js` | modified | Field allowlist helper. | Adds hasRecognizedFields; no change to sanitization or aggregation rules. | F-03 |
| `backend/resources.js` | modified | Resource catalog. | Adds getPublicResource (Object.hasOwn lookup). Catalog contents unchanged. | F-10 |
| `backend/resources.test.js` | new | Tests for catalog lookups. | Legitimate IDs resolve; inherited properties do not. | F-10 |
| `backend/responseValidation.js` | new | New upstream response validator. | inspectRecordPayload (non_json, empty_body, unexpected_structure, missing_expected_fields, no_object_records), invalidResponseError, isGeoJsonPayload. | F-03 |
| `backend/responseValidation.test.js` | new | Fixture-based validation tests. | Valid, empty, malformed, non-JSON, unexpected, and IBGE payloads. | F-03 |
| `backend/retryPolicy.js` | new | New retry policy. | One bounded runner shared by all calls; backend and gateway predicates; Retry-After respected within deadline. | F-06 |
| `backend/retryPolicy.test.js` | new | Retry-budget tests. | Attempt bounds, non-retryable failures, deadline cutoff, Retry-After, layer rules. | F-06 |
| `backend/timeoutBudget.test.js` | new | Timeout hierarchy tests. | Ordering of all budgets; backend budget mirrors vercel.json maxDuration. | F-01 |
| `backend/upstreamErrors.js` | new | New error classifier and client error mapper. | Source and gateway kinds with codes, statuses, scope and Portuguese messages; toClientError; internal errors left unchanged. | F-04 |
| `backend/upstreamErrors.test.js` | new | Status-mapping tests. | Gateway vs source separation, body codes, transport errors, no secret leakage in messages. | F-04 |
| `docs/RENDER-DATA-GATEWAY.md` | modified | Gateway documentation. | Timeout budget, retries, rate limits, query policy, error codes, production fail-closed, manual checks. | F-01, F-02, F-05, F-11 |
| `frontend/src/App.jsx` | modified | Error panel guidance. | Help text for CLIENT_TIMEOUT, GATEWAY_* and UPSTREAM_INVALID_RESPONSE. No other UI change. | F-04, F-12 |
| `frontend/src/api.js` | modified | Browser request helper. | Shared client timeout constant; client-side timeout mapped to CLIENT_TIMEOUT; caller cancellation unchanged; import.meta.env read safely. | F-01, F-12 |
| `frontend/src/api.test.js` | new | Tests for the timeout mapping. | Stable code and message; cancellation passthrough; timeout ordering. | F-01, F-12 |
| `package.json` | modified | Syntax-check list. | Adds node --check for the new and changed modules so npm run build covers them. No dependency change. | — |
| `services/data-gateway/app.js` | modified | Gateway HTTP app. | Auth before proxy limiter; failed-auth limiter; global ceiling keyed on trusted caller; bounded concurrency; query policy; upstream errors as structured JSON; non-JSON 2xx refused; gateway budget honored. | F-02, F-03, F-04, F-06, F-11 |
| `services/data-gateway/queryPolicy.test.js` | new | Query-policy tests. | Accepted and rejected parameters per endpoint family; IBGE values; denial codes. | F-11 |
| `services/data-gateway/security.js` | modified | Gateway allowlist. | explainUpstreamUrl returns specific denial codes; endpoint query policy; IBGE values restricted to those used; existing host/path/token checks unchanged. | F-11, F-04 |
| `services/data-gateway/semaphore.js` | new | New concurrency semaphore. | Bounded in-flight upstream requests with timed queue; idempotent release. | F-02, F-06 |
| `services/data-gateway/semaphore.test.js` | new | Semaphore tests. | Limit, FIFO handoff, timeout removal, idempotent release, invalid limit. | F-02 |
| `shared/timeouts.js` | new | New single source of timeout constants. | Browser, Vercel, backend, gateway, and per-attempt budgets with documented ordering. | F-01 |


## Atualização adicional — Cristo Redentor em 3D

| Path | Status | Main change |
|---|---|---|
| `frontend/src/features/maps/tourist3d.js` | modified | Adiciona geometria cartográfica própria para o Cristo Redentor: pedestal em degraus, túnica, ombros, braços e mãos abertos, pescoço e cabeça. Exporta ID estável do marco e mantém os modelos genéricos dos demais atrativos. |
| `frontend/src/features/maps/tourist3d.test.js` | modified | Adiciona teste de existência do ponto RJ e das partes fundamentais do modelo 3D. |
| `frontend/src/features/maps/BrazilGeospatialMap.jsx` | modified | Adiciona fonte/camada independente do Cristo, visível por padrão no 3D, marcador 2D alternativo, rótulo, controle próprio e popup com referência OSM. Exclui o Cristo da camada genérica para evitar duplicação. |
| `docs/MARCADORES-TURISTICOS-3D.md` | modified | Documenta a nova geometria e os limites da representação simbólica. |
| `docs/INTEGRACAO-MAPA-3D-CLAUDE.md` | modified | Atualiza o escopo da integração e as verificações pendentes. |
| `README.md` | modified | Registra o destaque cartográfico 3D do Cristo Redentor. |


## Atualização adicional — Elevador Lacerda e cobertura turística nacional — 10/12/2026

| Path | Status | Main change |
|---|---|---|
| `frontend/src/features/maps/tourist3d.js` | modified | Adiciona `LACERDA_ELEVATOR_ID` e modelo cartográfico próprio do Elevador Lacerda com duas torres em alturas distintas, mirantes, passarela, volumes art déco e detalhes verticais. |
| `frontend/src/features/maps/tourist3d.test.js` | modified | Adiciona teste do modelo específico do Elevador Lacerda, validação da localização em Salvador/BA e das partes 3D essenciais. |
| `frontend/src/features/maps/BrazilGeospatialMap.jsx` | modified | Ativa por padrão a camada dos 26 atrativos estaduais + DF e atualiza o rótulo e a atribuição cartográfica para 27 referências. Mantém o Cristo Redentor em camada independente. |
| `docs/MARCADORES-TURISTICOS-3D.md` | modified | Documenta a geometria do Elevador Lacerda, a cobertura de 27 UFs e a camada turística ativada por padrão. |
| `docs/INTEGRACAO-MAPA-3D-CLAUDE.md` | modified | Atualiza o resumo da integração com o modelo próprio do Elevador Lacerda e a visibilidade nacional. |

## Continuidade — acessibilidade e mapa — 14/12/2026

| Path | Status | Main change |
|---|---|---|
| `frontend/src/App.jsx` | modified | Expõe o painel de acessibilidade no cabeçalho e em telas de autenticação/carregamento. |
| `frontend/src/components/AccessibilityPanel.jsx` | new | Preferências locais de escala tipográfica, contraste, leitura simplificada, alvos maiores e movimento reduzido. |
| `frontend/src/experience-overhaul.css` | modified | Estilo do painel e regras visuais das preferências de acessibilidade. |
| `frontend/src/features/maps/BrazilGeospatialMap.jsx` | modified | Rótulos completos das UFs, seleção textual de UF/município, atribuição dos atrativos, fallback de DEM e respeito a movimento reduzido durante tours. |
| `frontend/src/features/maps/BrazilGeospatialMap.css` | modified | Estilos da navegação textual e mensagens de fallback. |
| `frontend/src/features/maps/mapGeoData.test.js` | modified | Teste de cobertura dos nomes completos das 27 UFs. |
| `docs/RELATORIO-ENTREGA-14-12-2026.md` | new | Relatório de escopo, validação, limitações e instalação. |
