# Validação da atualização UX/mapa 3D — 10/12/2026

## Ambiente

- Node.js v22.16.0.
- O arquivo ZIP não contém `node_modules`; não foi possível concluir o build Vite sem instalar as dependências.

## Verificações executadas

| Verificação | Resultado |
|---|---|
| `npm run check` | Aprovado (exit code 0) |
| Testes direcionados — assistente e modelos turísticos | 8/8 aprovados |
| Parser JSX/TSX do TypeScript (26 arquivos JSX) | 0 erros de sintaxe |
| Suíte completa `npm test` | 185/189 aprovados; 4 não iniciaram por dependências ausentes (`express` e `zod`) |
| `vite build` / inspeção visual em navegador | Não executado neste ambiente |

## Observação

Os quatro testes gerais que não iniciaram falharam na resolução de pacotes externos ausentes antes da execução da lógica testada; não foram classificados como falhas funcionais da atualização. A validação final deve ser refeita após `npm ci`, com `npm run build`, e uma revisão visual em desktop e dispositivos móveis. Não houve deploy.

> **Nota:** este arquivo contém resultados de uma execução anterior. Não representa os testes atuais do commit 161a041 nem do PR #11. Consulte a execução de build/preview do PR #11 para o resultado mais recente.

# Test results

## Environment

- Node.js v22.23.5 (sandbox).
- No `npm ci` was possible: the sandbox has no network access and the npm cache was empty. Dependency-free tests run as written. Tests that import `zod` or `@supabase/supabase-js` were run against minimal stand-ins supplied by a loader hook (`--import` of a register module outside the project). The stand-ins are not part of this package.
- `axios` was not available. `backend/dataGateway.js` now loads it lazily, and the tests replace the transport, so `axios` is never imported during tests.

## Command (final verification)

Run from a fresh extraction of the original archive with the patch applied:

```
node --import <stub-register.mjs> --test $(find backend services shared frontend/src -name "*.test.js" | sort)
npm run check
```

Without the stub harness, the same command with real dependencies installed (`npm ci && npm test`) is the required check before merge; it has not been executed here.

## Result

| Metric | Value |
|---|---|
| Tests executed | 170 |
| Passed | 170 |
| Failed | 0 |
| Skipped | 0 |
| `npm run check` | exit 0 |

## Per-file results (modified tree, clean apply)

| Test file | Pass | Fail |
|---|---|---|
| backend/concurrency.test.js | 3 | 0 |
| backend/dataGateway.request.test.js | 13 | 0 |
| backend/dataGateway.test.js | 3 | 0 |
| backend/deadline.test.js | 3 | 0 |
| backend/geoMunicipal.test.js | 5 | 0 |
| backend/ibge.deadline.test.js | 2 | 0 |
| backend/ibge.test.js | 3 | 0 |
| backend/ministry.pipeline.test.js | 12 | 0 |
| backend/ministry.test.js | 24 | 0 |
| backend/resources.test.js | 3 | 0 |
| backend/responseValidation.test.js | 13 | 0 |
| backend/retryPolicy.test.js | 11 | 0 |
| backend/timeoutBudget.test.js | 4 | 0 |
| backend/upstreamErrors.test.js | 14 | 0 |
| backend/validation.test.js | 3 | 0 |
| frontend/src/api.test.js | 3 | 0 |
| frontend/src/geo3d/colorScale.test.js | 8 | 0 |
| frontend/src/geo3d/projection.test.js | 11 | 0 |
| frontend/src/geo3d/renderer.test.js | 5 | 0 |
| frontend/src/geo3d/territorialData.test.js | 9 | 0 |
| services/data-gateway/queryPolicy.test.js | 8 | 0 |
| services/data-gateway/security.test.js | 5 | 0 |
| services/data-gateway/semaphore.test.js | 5 | 0 |
| **Total** | **170** | **0** |

## Baseline (original archive, same harness)

| Test file | Pass | Fail |
|---|---|---|
| backend/dataGateway.test.js | 0 | 1 (could not load: `axios` missing) |
| backend/ministry.test.js | 0 | 1 (could not load: imports `axios` through `dataGateway.js`) |
| backend/geoMunicipal.test.js | 5 | 0 |
| backend/ibge.test.js | 3 | 0 |
| backend/validation.test.js | 3 | 0 |
| services/data-gateway/security.test.js | 5 | 0 |

The two suites that previously could not load now run and pass; the original test assertions were not modified.

## Mutation checks

Two deliberate breakages were applied to a throwaway copy:

1. Response validation disabled (`if (!inspection.ok) throw …` replaced by a no-op): 2 tests failed in `ministry.pipeline.test.js`.
2. Upstream status extraction through the gateway reverted to the gateway's own HTTP status: 2 tests failed (one pipeline, one classification).

The suite therefore detects regressions in the behavior it claims to cover.

## Test-driven fixes made during verification

- `toClientError` read the gateway's HTTP status instead of the upstream status reported in the body (caught by `upstreamErrors.test.js`). Fixed.
- A test expected an oversized response to be retried; oversized responses are not retried. Expectation corrected.
- A timeout-budget test compared seconds with milliseconds. Unit conversion added to the test.

## Not executed

| Item | Reason |
|---|---|
| `backend/app.js` HTTP routes | Express not installed; syntax-checked only |
| `services/data-gateway/app.js` HTTP behavior (auth ordering, limiter headers, `GATEWAY_BUSY`) | Express and express-rate-limit not installed; syntax-checked only |
| Real `zod` schema behavior in `ministry.js` | Stand-in used; real package must be exercised with `npm test` |
| Real `@supabase/supabase-js` behavior | Stand-in used; no persistence was exercised |
| Vite build of the frontend | Not run; `App.jsx` parsed with the TypeScript JSX parser: 0 syntax diagnostics (original file: 0) |
| Live DEMAS, IBGE, Vercel, Render, Supabase calls | Forbidden for automated tests and not possible without network |
| Cold-start duration on Render Free | Requires a deployed Preview |
| Concurrency under real load | Not measured |


## Atualização do Cristo Redentor 3D — 10/12/2026

- `node --test frontend/src/features/maps/tourist3d.test.js`: 4/4 testes aprovados, incluindo pedestal, túnica, cabeça e braços abertos do Cristo Redentor.
- `npm run check`: aprovado.
- `npm test`: 181 testes aprovados; 4 testes não iniciaram por ausência dos pacotes `express` e `zod` em `node_modules`.
- A instalação completa com `npm ci` excedeu o limite de execução do ambiente; portanto, o build Vite e a validação visual em navegador não foram confirmados nesta sessão.
- O modelo é uma representação cartográfica estilizada por extrusões GeoJSON, não uma malha escultórica de alta precisão nem um arquivo GLB/GLTF.


## Atualização Elevador Lacerda + atrativos nacionais 3D — 10/12/2026

- `node --test frontend/src/features/maps/tourist3d.test.js`: **5 aprovados, 0 falhas**. Inclui cadastro 27/27 UFs, geometria genérica para todos, validação de coordenadas, modelo do Cristo Redentor e modelo do Elevador Lacerda.
- `npm run check`: **aprovado** (exit 0).
- `npm test`: 186 testes descobertos, 182 aprovados e 4 não executados porque faltam dependências: `express` em `backend/app.query.test.js` e `zod` em `backend/infographicScope.test.js`, `backend/ministry.pipeline.test.js` e `backend/ministry.test.js`.
- `npm run build`/Vite e a inspeção visual em navegador não foram executados; o parser JSX ainda precisa ser validado com as dependências instaladas.

## Validação da continuidade — 14/12/2026

- `npm run check`: **aprovado** (exit code 0).
- Testes direcionados: **27/27 aprovados** (mapGeoData, immersive, tourist3d, heatmapScale e assistantService).
- Suíte integral `node --test`: **202 aprovados; 4 não iniciaram** por dependências ausentes: `express` em `backend/app.query.test.js`; `zod` em `backend/infographicScope.test.js`, `backend/ministry.pipeline.test.js` e `backend/ministry.test.js`.
- Parser TypeScript: 26 arquivos JSX/TSX analisados, 0 diagnósticos de sintaxe.
- PostCSS: `experience-overhaul.css` e `BrazilGeospatialMap.css` analisados sem erro.
- `npm ci`: tentativa nesta sessão excedeu o limite de execução; o modo offline não encontrou todos os pacotes no cache.
- `npm run build`: interrompido após a etapa de testes, antes do `vite build`; não é possível declarar build aprovado.
- Inspeção visual e integração com serviços externos: não executadas.

A lista de pendências e o procedimento de instalação constam em `docs/RELATORIO-ENTREGA-14-12-2026.md`.
