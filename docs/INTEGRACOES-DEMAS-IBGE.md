# Integrações DEMAS, SINAN, Supabase e IBGE

O navegador consulta somente a API do AcolheSUS e o Supabase para autenticação e registros pessoais protegidos por RLS. O backend Node/Express mantém o catálogo DEMAS, faz proxy das rotas geográficas do IBGE e consulta a série anual agregada persistida no Supabase.

## DEMAS

A lista de recursos públicos é mantida em `backend/resources.js` e enriquecida com o Swagger oficial do Ministério da Saúde. Consultas passam por `backend/ministry.js`, com validação, agregação, cache em memória e informação explícita da cobertura/paginação. Dados parcialmente carregados não são rotulados como totais nacionais.

## SINAN anual

`scripts/sinan-annual/import-annual.mjs` consulta os catálogos públicos do Ministério da Saúde para dengue, chikungunya e Zika, de 2019 a 2026. O importador é Node.js puro e lê CSV/ZIP com leitura incremental. Ele valida agravo, ano, data de notificação e duplicidade, identifica UF e residência municipal, agrega por ano e território e suprime grupos pequenos.

A tabela municipal é cruzada com o endpoint oficial IBGE Localidades. Se o serviço oficial estiver bloqueado, o importador tenta o espelho público configurado no próprio código e valida a cobertura antes de permitir a publicação. O modo padrão `npm run data:sinan` é apenas dry-run. A gravação exige `npm run data:sinan:publish`, conexão do coletor (`ACOLHESUS_DATABASE_URL`) e cliente `psql`; a publicação é encaminhada às funções privadas de sincronização do Supabase. Não é gerado snapshot JSON local como fonte paralela.

## Supabase

O projeto Supabase guarda autenticação, perfis, favoritos, filtros, histórico, visualizações de mapas, preferências e agregados anuais. As tabelas pessoais usam Row Level Security para limitar cada registro ao respectivo usuário. `SUPABASE_SECRET_KEY` é usada apenas no backend. A chave publishable (`VITE_SUPABASE_PUBLISHABLE_KEY`) pode ser usada no navegador para operações autenticadas protegidas por RLS.

Aplique as migrações de `supabase/migrations` no projeto remoto antes de ativar essas funcionalidades. Para detalhes da view anual, consulte `docs/CONTRATO-API-EPIDEMIOLOGIA.md`.

## Rotas geográficas do IBGE

- `GET /api/geo/estados` carrega as malhas estaduais 2D.
- `GET /api/geo/estados/:uf/municipios` carrega os limites municipais da UF sob demanda.
- `GET /api/geo/municipios?codigos=...` busca códigos municipais em lotes limitados.
- `GET /api/geo/busca?q=...` consulta Localidades por nome, sigla ou código IBGE.

A busca municipal é nacional e não exige seleção prévia de região. O mapa inicia com os estados e solicita limites municipais quando necessário. A comparação territorial carrega geometrias para a página visível de mapas, respeitando o limite da rota municipal. Nenhum ponto de paciente é criado.

## Proveniência e cobertura

- Ministério da Saúde — Portal de Dados Abertos do SUS: [Dengue](https://dadosabertos.saude.gov.br/dataset/arboviroses-dengue), [Chikungunya](https://dadosabertos.saude.gov.br/dataset/arboviroses-febre-de-chikungunya), [Zika](https://dadosabertos.saude.gov.br/dataset/arboviroses-zika-virus).
- IBGE — [API Localidades](https://servicodados.ibge.gov.br/api/docs/localidades) e [malhas territoriais](https://servicodados.ibge.gov.br/api/docs/malhas).
- DEMAS — [API de Dados Abertos da Saúde](https://apidadosabertos.saude.gov.br/static/swagger.json).

A disponibilidade externa pode variar. Falhas de fonte são exibidas como indisponibilidade, sem substituir dados ausentes por zero. A proveniência e os diagnósticos de cada importação são registrados como metadados do conjunto publicado no Supabase.
