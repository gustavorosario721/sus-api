# Contrato da série epidemiológica anual

## Fonte e persistência

A série anual é persistida no Supabase, na view `public.epidemiological_annual`. A API consulta os agregados com o cliente de serviço server-side (`SUPABASE_URL` + `SUPABASE_SECRET_KEY`); nenhuma chave secreta é entregue ao navegador. A ausência de configuração Supabase resulta em HTTP 503 com `ANNUAL_DATA_UNAVAILABLE`. Não existe fallback para arquivo JSON local ou números de demonstração.

A carga de origem SINAN é feita pelo importador Python `scripts/sinan-annual/import_annual.py`. `npm run data:sinan` é dry-run e não realiza gravação. A publicação exige a opção explícita `npm run data:sinan:publish`, `ACOLHESUS_DATABASE_URL` e `psycopg`, que executa as funções privadas versionadas do Supabase. O processo descobre os arquivos oficiais de dengue, chikungunya e Zika para 2019–2026, cruza os códigos municipais com o IBGE, agrega e transmite lotes ao pipeline de sincronização Supabase.

A importação guarda totais anuais por UF e município de residência, remove duplicidades segundo os campos documentados do SINAN e suprime grupos com menos de cinco notificações. Microdados não são publicados na view anual.

## Rotas

- `GET /api/epidemiologia/anual`
- `GET /api/epidemiologia/dengue` — adaptador legado que consulta a mesma view Supabase.

Parâmetros da rota anual:

| Parâmetro | Valores |
|---|---|
| `doenca` / `doencas` | dengue, chikungunya, zika; lista CSV aceita na forma múltipla |
| `ano` / `anos` | 2019 a 2026; lista CSV aceita na forma múltipla |
| `nivel` | `state` ou `municipality` |
| `uf` | sigla válida; opcional para município, quando omitida consulta o Brasil |
| `codigo_municipio` | código IBGE de sete dígitos |
| `pagina` | inteiro a partir de 1 |
| `limite` | inteiro de 1 a 5.000 |

Use `doenca` ou `doencas`, e `ano` ou `anos`. `codigo_municipio` só é aceito com `nivel=municipality`. Se também houver UF, ela precisa corresponder ao prefixo IBGE do código municipal.

Exemplos:

- `/api/epidemiologia/anual?doenca=dengue&ano=2025&nivel=state`
- `/api/epidemiologia/anual?doencas=dengue,zika&anos=2024,2025&nivel=state`
- `/api/epidemiologia/anual?doenca=chikungunya&ano=2025&nivel=municipality`
- `/api/epidemiologia/anual?doenca=dengue&ano=2025&nivel=municipality&uf=BA`
- `/api/epidemiologia/anual?doenca=dengue&ano=2025&codigo_municipio=2927408`

## Resposta

A resposta inclui:

- `data`: linhas agregadas por doença, ano e nível territorial.
- `filters`: filtros normalizados.
- `pagination`: total filtrado, página, limite e indicação de páginas restantes.
- `source`: Ministério da Saúde — SINAN, proveniência dos recursos e horário da carga.
- `meta`: escopo, indicadores, privacidade e observação de comparabilidade.

Campos importantes em cada linha: `disease`, `reference_year`, `territory_level`, `territory_code`, `ibge_municipality_code`, `state_uf`, `municipality_name`, `notification_count`, `probable_cases`, `confirmed_cases`, `discarded_cases`, `population`, `incidence_rate_per_100k` e `source_reference`.

## Denominador populacional e incidência

A dimensão `public.territory_population` é carregada pelo script `scripts/ibge-population/import_population.py`, que consulta a API oficial de Agregados do IBGE/SIDRA, tabela 6579, variável 9324 (População residente estimada). O script coleta separadamente os níveis N3 (27 UFs) e N6 (municípios), para cada ano de 2019 a 2026, usando código IBGE de dois e sete dígitos, respectivamente. A carga é idempotente via upsert da chave territorial + ano.

- Dry-run: `npm run data:ibge-population`.
- Testes: `npm run data:ibge-population:test`.
- Publicação explícita: `npm run data:ibge-population:publish`.

A carga exige `ACOLHESUS_DATABASE_URL` e `psycopg`; não exige migration porque `territory_population` e a view `epidemiological_annual` já existem. A view associa os denominadores por `territory_level`, `territory_code` e `reference_year` e calcula `incidence_rate_per_100k = probable_cases / population * 100000`. População ausente ou inválida não é convertida em zero; a incidência permanece `null`. O ano de referência populacional é 1º de julho, conforme a operação estatística do IBGE.

Casos prováveis seguem a definição publicada para as três arboviroses: casos suspeitos notificados, exceto casos descartados. Casos confirmados permanecem uma medida separada, baseada na classificação final e nos critérios de encerramento válidos. A população vem das estimativas IBGE/SIDRA do mesmo ano e território. 2026 é parcial.

## Privacidade e limites

A API não retorna notificações individuais. Grupos territoriais com menos de cinco notificações são suprimidos durante a carga. Esse limiar é uma medida técnica básica, não uma garantia de anonimização completa; os agregados ainda precisam ser usados conforme as normas institucionais e a LGPD.

As contagens descrevem registros do SINAN e não são previsão, risco individual, diagnóstico ou atendimento médico. Comparações entre doenças exigem leitura das definições específicas e do período de cada arquivo.

## Geografia

A dimensão de residência usa `ID_MN_RESI` e o cruzamento oficial do IBGE. A busca territorial do aplicativo passa pelo backend em `GET /api/geo/busca`. O mapa usa as malhas 2D do IBGE, carregadas sob demanda. Consulte também `docs/INTEGRACOES-DEMAS-IBGE.md`.
