# Relatório de implementação — overhaul de experiência (10/12/2026)

## Escopo realizado

- Assistente Gotinha: contexto de rota, perguntas sugeridas por módulo, respostas locais e guiadas, cópia de respostas e botões que navegam para os módulos. O assistente não chama IA remota, não transmite as perguntas e mantém limites explícitos para orientação clínica.
- Mascote da vacinação: CTA para abrir o mesmo assistente global e explicação clara de que a personagem de gota é uma ilustração original do acolheSUS, não uma personagem oficial do Ministério da Saúde.
- Mapa: melhoria de inclinação, redimensionamento responsivo via `ResizeObserver`, controle de camadas e estilos de contorno para modelos. Foram adicionados modelos procedurais específicos aos 27 pontos do cadastro, com peças dedicadas para Cristo Redentor e Elevador Lacerda.
- Liquid Glass e temas: nova folha de estilos carregada por último, materiais mais translúcidos, reflexos, contraste para os temas claro/escuro, aplicação antecipada do tema no HTML e persistência existente em localStorage/Supabase.
- Responsividade: ajustes para 900px, 680px e 420px, uso de safe-area, menor blur e antialias reduzido em telas móveis, foco visível e respeito a `prefers-reduced-motion`.

## Limites e decisões

Os 27 modelos turísticos são geometrias cartográficas procedurais construídas com extrusões MapLibre. Eles diferenciam formas e elementos de cada atração, mas não são malhas arquitetônicas de alta fidelidade, arquivos GLB ou levantamentos de engenharia. A camada mantém um atrativo por UF, não pretende ser um inventário completo de turismo. A gotinha funciona como ajuda contextual local; não é uma IA conectada a modelos externos e não interpreta dados que a tela não tenha recebido.

Não houve mudanças intencionais nos contratos da API, rotas de backend, esquema do Supabase ou dependências declaradas. O projeto foi alterado em cópia de trabalho; não houve commit, push ou deploy.

# Relatório histórico — HealthData Brasil (snapshot anterior)

> Este documento descreve uma auditoria feita sobre um ZIP anterior do repositório, não sobre o commit de produção 161a041 nem sobre o PR #11. Não use seus números de testes ou declarações de deploy como estado atual. A validação atual do PR #11 deve ser consultada no GitHub/Vercel.

## Relatório histórico anterior

## 1. Scope and method

- Source of truth: the uploaded archive `sus-api-cpct.zip`. This package was produced from that snapshot. It has **not** been checked against the current GitHub `main`; the commit SHA was not available.
- Work was done in a scratch copy. The modified files were then applied to a fresh extraction of the original archive, and the full test suite was run there (170/170 passing). The patch therefore applies cleanly to the original tree.
- No commit, push, merge, deploy, or environment change was made. No secret, token, or `.env` file is included.
- Line endings: all files keep the repository's CRLF convention.

## 2. Summary of corrections

| Area | Correction |
|---|---|
| Response validation (F-03) | New validator rejects non-JSON 2xx bodies, unrecognized containers, and rows with no field the profile allowlist expects. Valid empty datasets are still accepted and cached. Invalid responses are never cached or logged as success; they return `UPSTREAM_INVALID_RESPONSE`. The gateway refuses non-JSON 2xx bodies with the same code. |
| Error classification (F-04) | Gateway failures are marked and classified separately from source failures. Invalid gateway token → `GATEWAY_AUTHENTICATION_FAILED`, never `UPSTREAM_RESTRICTED`. Misconfiguration → `GATEWAY_CONFIGURATION_ERROR`. Path/query rejections, rate limiting, busy state, and gateway timeouts each have a code. A source 403 forwarded through the gateway still reports as a source restriction, with the real upstream status. `/api/sources/status` reports gateway problems as `unverified` with `apiLayer: gateway`, not as the source being down. |
| Timeout hierarchy (F-01) | One source of truth (`shared/timeouts.js`): browser 65 s > Vercel function 60 s > backend request budget 50 s > gateway call (5–50 s, clamped to the remaining budget) > per-attempt upstream (1–15 s). One deadline per request is shared by schema lookup, retries, and fan-out. A test asserts the backend budget mirrors `vercel.json`. |
| Retry chain (F-06) | Retries are applied in one layer per hop. Backend → gateway: transport failures only. Gateway → DEMAS/IBGE: transient statuses and network errors, within the deadline. Non-retryable classes (validation, oversize, auth, path/query rejection, 4xx other than 408/425/429) fail immediately. Municipal fan-out is bounded (5 mesh requests, 3 name requests in flight). |
| Gateway rate limiting (F-02) | The limiter runs after authentication and is keyed on the single trusted caller, not on the client address (which is the Vercel egress and would share one bucket across visitors). Default ceiling 600/min (was 300). Concurrency to DEMAS/IBGE is bounded (default 6), with a 2 s queue wait before `GATEWAY_BUSY`. Failed authentication attempts are limited per address separately. No client-supplied header is trusted as identity. |
| Query validation (F-11) | Strict allowlists where the repository documents the contract: arbovirus endpoints (`nu_ano`, `id_municip`, `sg_uf`, `limit`, `offset`, `pagina`, with documented value formats; `campos` refused), no-parameter operations (tipos de unidade, CNES lookup), and the three IBGE values the backend sends. Other DEMAS operations take parameters from the live Swagger, so the gateway checks syntax and size only. This residual is documented. |
| Production fallback (F-05) | With no gateway configured in production, external requests fail closed (`GATEWAY_CONFIGURATION_ERROR`) instead of silently calling DEMAS/IBGE directly. The direct path needs the explicit `HEALTH_ALLOW_DIRECT_UPSTREAM=true`. Development and tests keep direct mode. `/api/health` reports `mode: blocked`. |
| Catalog lookup (F-10) | `getPublicResource` uses `Object.hasOwn`. `constructor`, `__proto__`, and `toString` return 404 and never trigger a schema lookup. |
| Browser (F-12) | A client-side timeout surfaces as `CLIENT_TIMEOUT` with a Portuguese message instead of the raw browser text. A user's own cancellation is unchanged. |
| Geographic routes | Shared deadline per request. The national IBGE call is skipped once the budget is spent. Partial results are cached for 5 minutes, not 12–24 hours. The mesh payload is structurally validated. All routes map errors through one function. |
| Documentation | `docs/RENDER-DATA-GATEWAY.md` (timeout budget, retries, rate limits, query policy, error codes, manual verification steps) and `DEPLOY-VERCEL.md` (new variables; no values for secrets). The "temporary direct fallback" statement is corrected. |

## 3. Findings status

| ID | Status | Notes |
|---|---|---|
| F-01 Timeout hierarchy | **Addressed** in code and docs | Runtime timing on Preview not yet measured. Env change recommended (section 6). |
| F-02 Shared rate-limit bucket | **Partially addressed** | Keying fixed; ceiling is now a global, sized safeguard. Per-visitor limits are not possible without a trusted identity the architecture does not have. In-memory counters are per gateway instance (single instance on Render Free). |
| F-03 Response validation | **Addressed, with residual uncertainty** | Validation uses structural fixtures derived from existing conventions. Real DEMAS/IBGE captures were not available; a legitimate shape not in those conventions would be rejected (visible as an error, not as false data). |
| F-04 Error classification | **Addressed** | Covered by unit tests and end-to-end pipeline tests with mocked transports. |
| F-05 Production fallback | **Addressed** | Depends on production having the gateway variables set (see section 6). |
| F-06 Retry and concurrency | **Partially addressed** | Nested retries removed; deadline and bounded fan-out applied. Not implemented: in-flight request coalescing (identical concurrent requests still each reach the source). |
| F-10 Prototype keys | **Addressed** | |
| F-11 Query parameters | **Partially addressed** | Strict where the contract is documented; syntax-only for Swagger-driven DEMAS operations (documented residual). |
| F-12 Client timeout text | **Addressed** | |
| F-07 Retention of cache and log rows | **Not addressed** (out of scope: database) | |
| F-08 Per-page arbovirus aggregation | **Not addressed** (out of scope: counting and suppression rules) | Separate technical and product review required. |
| F-13, F-14 Dead schema, `updated_at` | **Not addressed** (out of scope: database) | |
| F-15 No backend auth layer | **Not addressed** | No change needed for current public routes. Required before any authenticated endpoint. |

## 4. Technical decisions

- **Pure modules, minimal dependencies.** Classification, retry policy, deadlines, validation, concurrency, and the query policy are dependency-free so they can be tested without installing packages. The HTTP client (`axios`) is loaded lazily and can be replaced in tests.
- **No new validation library.** The structural check reuses the container conventions already in `dataShape.js` and the field allowlists in `privacy.js`. A schema library would require inventing DEMAS schemas, which the brief prohibits.
- **Stale data on upstream failure is kept.** If a previous successful result exists, it is still served on failure (flagged `cached_stale` with a warning). Invalid responses are never written to cache as success.
- **Internal errors are no longer labeled as source outages.** Previously every failure in the fetch path was reported as "source unavailable" (502). Now only upstream failures are classified; programming errors return a generic 500.
- **Gateway rate-limit key.** Keying on a constant for the trusted caller was chosen over keying on forwarded headers, which are client-controllable.
- **Partial geographic results have a short TTL** so a transient outage does not pin an incomplete map for a day.

## 5. Potential regressions

1. **Strict arbovirus query allowlist.** A parameter the backend sends that is not in the list (for example a Swagger-only name) would now be refused by the gateway with `GATEWAY_REQUEST_REJECTED`. Based on the code and docs, the backend sends only the listed names, but this was not confirmed against live traffic.
2. **Structural validation on real responses.** A legitimate DEMAS response whose rows carry none of the profile's expected fields would now fail with `UPSTREAM_INVALID_RESPONSE`. Previously it produced an empty table. Check `/api/sources/status` and one query per resource on Preview.
3. **Production fail-closed.** If production lacks the gateway variables, all external queries will fail. Verify `/api/health` shows `mode: render` before deploying.
4. **Gateway behavior change.** Upstream HTTP errors are now returned as JSON with `UPSTREAM_HTTP_ERROR` and `upstreamStatus`, not as the upstream body. Clients other than this backend would need to adapt; none were found in the repository.
5. **Timeouts.** Requests that previously waited up to 90 s on a cold start now fail at about 45–50 s with `GATEWAY_TIMEOUT`, and the user can retry. The first request after inactivity may still fail; this is the accepted trade-off.
6. **Partial IBGE results** are no longer cached for a day.

## 6. Required deployment configuration (manual; not changed by this package)

- **Vercel, Preview and Production:** confirm `RENDER_DATA_GATEWAY_URL` and `RENDER_DATA_GATEWAY_TOKEN` are set (they are, according to the brief). Optionally set `RENDER_DATA_GATEWAY_TIMEOUT_MS=45000`; the code clamps any value to 5000–50000 and enforces the request deadline regardless.
- **Vercel:** leave `HEALTH_ALLOW_DIRECT_UPSTREAM` **unset**. Set it to `true` only as a deliberate, temporary exception.
- **Render:** the gateway code changed. Auto-deploy from `main` will redeploy it when this change is merged. Optional: `DATA_GATEWAY_RATE_LIMIT` (default 600), `DATA_GATEWAY_MAX_CONCURRENCY` (default 6), `DATA_GATEWAY_AUTH_FAILURE_LIMIT` (default 60).
- **Supabase:** no change.

## 7. Manual verification steps before production

1. After deploy to Preview: `GET /api/health` → `mode: render`.
2. `GET /api/sources/status` → `api` is `online` or `unverified`; when the gateway is reachable, `apiLayer` is `source`.
3. One query per resource family (dengue, a CNES listing, vaccination, municipal map) → `sourceStatus: online` or a clear, classified error.
4. Measure the first request after 15+ minutes of inactivity. Expect success within about 50 s or `GATEWAY_TIMEOUT` with a successful retry.
5. `POST /v1/proxy` on the gateway: no token → 401; wrong token → 401 (not 403); disallowed host → 403 `GATEWAY_UPSTREAM_NOT_ALLOWED`; disallowed arbovirus parameter → 400 `GATEWAY_QUERY_NOT_ALLOWED`.
6. `npm test` and `npm run build` with the real dependencies installed (see section 8).

## 8. Known limitations and what could not be verified

- **Dependencies were not installed.** The sandbox had no network access. The tests were run with minimal stand-ins for `zod` (the subset `ministry.js` uses) and `@supabase/supabase-js`. Only the test process was affected; no stub is in this package. The real `zod` must be exercised by `npm test` before merge.
- **Express routes were not exercised.** `backend/app.js` and `services/data-gateway/app.js` were syntax-checked only. HTTP-level behavior (status codes, rate-limit headers, the failed-auth limiter ordering) is unverified.
- **No live calls.** No DEMAS, IBGE, Vercel, Render, or Supabase endpoint was contacted.
- **Frontend build not run.** `App.jsx` was parsed with the TypeScript JSX parser (zero diagnostics), not bundled with Vite.
- **Fixtures are structural, not captured.** See F-03 above.

## 9. Outstanding items

- F-07, F-08, F-13, F-14 (database and epidemiological rules; excluded by the brief).
- In-flight request coalescing (F-06 remainder).
- Capture real DEMAS and IBGE responses from an authorized environment to replace the structural fixtures.
- Measure cold-start duration on Render Free and adjust the timeout budget if needed.


## 10. Atualização de marcos turísticos 3D — 10/12/2026

- O cadastro já contém 27 atrativos, um por unidade federativa (26 estados + DF), com referências OSM. O conjunto continua sendo uma seleção ilustrativa, não um inventário turístico completo.
- O Elevador Lacerda (Salvador/BA, OSM `way/59224731`) agora usa modelo 3D específico composto por duas torres em cotas distintas, volumes art déco, mirantes e passarela superior.
- O Cristo Redentor mantém sua geometria independente.
- A camada turística dos demais atrativos passou a começar ativada; pode ser desligada pelo painel de camadas.
- As geometrias são polígonos extrudados pelo MapLibre, não malhas GLB/GLTF nem réplicas arquitetônicas em escala real.
- Validação desta atualização: `node --test frontend/src/features/maps/tourist3d.test.js` — 5/5 testes aprovados; `npm run check` — aprovado.
- `npm test`: 186 testes descobertos, 182 aprovados e 4 não executados por dependências ausentes (`express` e `zod`): `backend/app.query.test.js`, `backend/infographicScope.test.js`, `backend/ministry.pipeline.test.js` e `backend/ministry.test.js`.
- O build Vite e a inspeção visual no navegador não foram executados nesta atualização.

---

# Continuidade de implementação — 14/12/2026

Esta rodada adicionou o painel global de acessibilidade e preferências persistentes, escala tipográfica, alto contraste, leitura simplificada, alvos maiores e redução de movimento. O painel também é exibido nas telas de entrada/autenticação.

No mapa, os nomes completos das 27 UFs passam a ser usados nos rótulos. Foi acrescentada uma alternativa textual de seleção de UF e município, com uso da API territorial existente. Os popups turísticos exibem a fonte OSM, link validado e atribuição ODbL. Falhas nos tiles DEM/hillshade agora desativam o relevo externo e mantêm a visualização territorial, com aviso claro; a preferência por movimento reduzido interrompe tours e órbitas.

O relatório detalhado, com arquivos, funcionalidades, validação, fontes e limitações ainda abertas, está em `docs/RELATORIO-ENTREGA-14-12-2026.md`. Esta atualização não altera contratos do backend, API, Supabase ou autenticação.
