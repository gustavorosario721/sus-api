# Contrato de API epidemiológica — AcolheSUS

## Arquitetura

- **Vercel:** frontend React/Vite. O navegador chama a API Render por HTTP/JSON.
- **Render:** API central Express sob `/api` e Data Gateway autenticado sob `/v1/proxy`, no mesmo serviço.
- **Supabase:** PostgreSQL, leitura dos agregados pela view `public.epidemiological_annual`.
- **SINAN / Ministério da Saúde:** origem dos conjuntos anuais agregados.

No Render, configure `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `RENDER_DATA_GATEWAY_URL` (URL base do próprio serviço), `RENDER_DATA_GATEWAY_TOKEN` e `CORS_ORIGINS`. A chave secret fica exclusivamente no Render. O código mantém compatibilidade com `SUPABASE_SERVICE_ROLE_KEY`, mas prefere `SUPABASE_SECRET_KEY`.

Na Vercel, configure `VITE_API_BASE_URL=https://healthdata-data-gateway.onrender.com/api` para Production e Preview. A variável é incorporada no próximo build; não altera uma implantação já publicada. Localmente, use `VITE_API_BASE_URL=/api` com o proxy Vite.

O health check antigo do Render continua em `/health`; a API responde também em `/api/health`.

## Rota principal: `GET /api/epidemiologia/anual`

| Parâmetro | Tipo | Padrão | Regra |
|---|---|---|---|
| `doenca` | string | `dengue` | Um agravo: dengue, zika ou chikungunya |
| `doencas` | lista CSV | — | Seleção múltipla dos três agravos |
| `ano` | inteiro | `2025` | Um ano entre 2019 e 2026 |
| `anos` | lista CSV | — | Seleção múltipla de anos entre 2019 e 2026 |
| `nivel` | string | `state` | `state` ou `municipality` |
| `uf` | string | — | Sigla de UF válida |
| `codigo_municipio` | string | — | Código IBGE municipal de sete dígitos |
| `pagina` | inteiro | `1` | Página iniciada em 1 |
| `limite` | inteiro | `200` | De 1 a 500 registros |

Use `doenca` ou `doencas`, nunca ambos. Use `ano` ou `anos`, nunca ambos. Listas usam vírgulas. Para município, informe `nivel=municipality` e pelo menos `uf` ou `codigo_municipio`. Se o código for enviado sem `nivel`, o nível municipal é inferido; quando UF e código são enviados juntos, a API valida a correspondência.

**Atenção:** `codigo_municipio` aqui é o código IBGE de sete dígitos dos agregados SINAN. Endpoints DEMAS podem usar parâmetros e códigos diferentes, como `id_municip` ou códigos municipais de seis dígitos. Não reutilize códigos entre fontes sem conversão validada.

### Exemplos

```http
GET /api/epidemiologia/anual?doenca=dengue&ano=2025&nivel=state
GET /api/epidemiologia/anual?doencas=dengue,zika,chikungunya&anos=2023,2024,2025&nivel=state&uf=BA
GET /api/epidemiologia/anual?doencas=dengue,zika,chikungunya&anos=2023,2024,2025&nivel=municipality&codigo_municipio=2927408
GET /api/epidemiologia/anual?doenca=dengue&ano=2025&nivel=municipality&uf=BA&pagina=2&limite=200
```

## Resposta uniforme

A API retorna `data`, `filters`, `pagination`, `source` e `meta`.

Campos de cada linha: `disease`, `reference_year`, `territory_level`, `territory_code`, `ibge_municipality_code`, `municipality_name`, `state_uf`, `notification_count`, `probable_cases`, `confirmed_cases`, `discarded_cases`, `population`, `incidence_rate_per_100k`, `source_key`, `source_reference`, `source_updated_at`, `published_at`, `version_id` e `version_number`.

Valores numéricos são números JSON ou `null`; códigos territoriais são strings. `pagination.total` representa linhas correspondentes aos filtros, não o total de casos. `data` contém apenas a página. Somatórios no frontend sobre uma página não devem ser apresentados como total geral, exceto quando `pagination.isComplete` for verdadeiro.

## Dashboards comparativos, metodologia e privacidade

A seleção múltipla permite consultar vários agravos e anos em uma chamada. Cada linha mantém doença, ano e território, facilitando séries e gráficos comparativos e reduzindo chamadas repetidas. A resposta inclui dicionário dos indicadores, proveniência, abrangência, paginação e ressalvas metodológicas.

Nomes padronizados não tornam os indicadores epidemiologicamente equivalentes. Definições de caso, cobertura de notificação e denominadores podem variar entre agravos. Dashboards devem identificar doença, ano, unidade e metodologia. Incidência só deve ser comparada com denominadores e recortes compatíveis.

2026 é parcial. O backend limita consultas a 2019–2026 e não tenta buscar anos futuros. A API lê exclusivamente dados agregados por território e ano; não retorna notificações individuais ou identificadores pessoais.

## Compatibilidade

`GET /api/epidemiologia/dengue` permanece como adaptador legado, com aliases anteriores (`records`, `sg_uf`, `id_municip`, `municipio`). Novas integrações devem usar `/api/epidemiologia/anual`.

Os endpoints DEMAS e IBGE continuam separados, pois têm parâmetros próprios e validação conforme suas fontes.

## Testes

Os testes cobrem intervalos, filtros múltiplos, códigos IBGE, validação de UF, paginação, normalização, falhas do Supabase e exposição da API no Render. A consulta remota exige que a chave secret esteja configurada e que a view esteja publicada.
