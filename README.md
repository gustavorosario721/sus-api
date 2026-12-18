# AcolheSUS

Plataforma acadêmica de inteligência epidemiológica e exploração de dados públicos de saúde. A interface usa React + Vite; a API usa Node.js 22 + Express.

## Arquitetura de produção

- **Vercel:** hospeda o frontend estático React + Vite e encaminha /api/* ao Render.
- **Render:** executa a API Express, aplica regras de negócio, consulta DEMAS/IBGE e lê os agregados epidemiológicos do Supabase.
- **Supabase:** PostgreSQL, autenticação e persistência pessoal do AcolheSUS.
- O navegador nunca recebe a chave secreta do Supabase. A consulta de public.epidemiological_annual ocorre exclusivamente no backend Render com SUPABASE_SECRET_KEY.
- O serviço Render acolhesus usa node services/data-gateway/server.js, que mantém o proxy de fontes oficiais e monta a API principal.

## Navegação

- **Início** (/): apresentação institucional, escopo e estado das fontes.
- **Mapa epidemiológico** (/mapa): busca territorial e mapas 2D do Brasil a partir das malhas oficiais do IBGE.
- **Inteligência e infográficos** (/inteligencia): atlas, calendário, qualidade e tendências dos dados disponíveis.
- **Comparações territoriais** (/comparacoes): comparação entre estados e municípios.
- **Rede de saúde** (/rede) e **Vacinação** (/vacinacao).
- **Fontes e metodologia** (/fontes), **Sobre** (/sobre), **Doenças** (/doencas) e **Consultas salvas** (/salvos).

## Arquitetura de dados

- DEMAS e IBGE são consultados pelo backend Node/Express no Render; a interface não acessa diretamente as APIs oficiais.
- A view public.epidemiological_annual fornece os agregados SINAN; a API consulta essa view usando a chave secreta exclusivamente no servidor.
- Login, cadastro, recuperação de senha e OAuth Google usam Supabase Auth. A chave pública do Supabase pode estar no frontend; a chave secreta/service role e a URL de conexão do banco nunca podem ser expostas ao navegador.
- Favoritos, filtros, histórico de pesquisa, visualizações do mapa e preferência de tema sincronizada são guardados nas tabelas Supabase com RLS por usuário.
- O importador anual é executado em **Python**. Suas dependências ficam isoladas em scripts/sinan-annual/requirements.txt. Por padrão ele executa apenas dry-run. A gravação no Supabase exige o comando explícito npm run data:sinan:publish e a credencial do coletor.
- A importação processa CSVs oficiais de dengue, chikungunya e Zika (2019–2026), cruza códigos municipais com o IBGE e conserva apenas agregados territoriais. Grupos municipais com menos de cinco notificações são suprimidos. O importador não grava microdados.
- A incidência anual é calculada na view `public.epidemiological_annual` a partir da população oficial carregada em `public.territory_population`. A fonte é o IBGE/SIDRA (tabela 6579, variável 9324), com estimativas de 1º de julho. A série tem dados em 2019, 2020, 2021, 2024, 2025 e 2026; a tabela não possui estimativas para 2022 e 2023. Esses anos permanecem sem denominador, sem interpolação ou mistura com a contagem do Censo. Se faltar denominador compatível, população e incidência permanecem `null`, nunca zero. O ano epidemiológico de 2026 é parcial.
- Não são exibidos pontos de pacientes. Camadas de calor usam apenas coordenadas efetivamente publicadas de estabelecimentos e não representam incidência de doenças.

## Preparar e executar

Requer Node.js 22.x e npm.

npm ci
npm run check
npm test
npm run build
npm run dev

Configure as variáveis de ambiente listadas em .env.example. Para login e dados pessoais, informe VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no ambiente de build do frontend. Para consultar agregados anuais e operações server-side, informe SUPABASE_URL e SUPABASE_SECRET_KEY no Render. **Nunca coloque SUPABASE_SECRET_KEY, service role ou ACOLHESUS_DATABASE_URL em variáveis VITE_ ou em código frontend.**

Aplique as migrações SQL da pasta supabase/migrations no projeto Supabase antes de usar autenticação, persistência ou a view epidemiológica.

### Importador SINAN em Python

Dry-run (não escreve no banco): npm run data:sinan

Instale as dependências do importador e execute os testes/compilação:

python -m pip install -r scripts/sinan-annual/requirements.txt
npm run data:sinan:check
npm run data:sinan:test

Publicação explícita dos agregados no Supabase: npm run data:sinan:publish

### Estimativas populacionais IBGE

Dry-run (consulta e valida os 27 estados e a cobertura municipal oficial completa do SIDRA (mínimo de 5.570 registros por ano), sem gravar no banco): `npm run data:ibge-population`.

Testes e compilação: `npm run data:ibge-population:test` e `npm run data:ibge-population:check`.

Carga explícita em `public.territory_population`: `npm run data:ibge-population:publish`. O comando exige `ACOLHESUS_DATABASE_URL`, a migration `20261218160000_ibge_population_denominators.sql` aplicada e `psycopg` (já listado em `scripts/sinan-annual/requirements.txt`). A carga usa a função restrita `private.upsert_territory_population`, em lotes idempotentes; não altera tabelas de casos, não publica microdados e não executa migrations. A view anual existente passa a preencher `population` e `incidence_rate_per_100k` automaticamente após a carga. A tabela 6579 não tem observações para 2022 e 2023, portanto a incidência nesses anos continuará `null` até existir uma fonte oficial compatível.

A publicação exige ACOLHESUS_DATABASE_URL apontando para a conexão Supabase do coletor autorizado, com acesso às funções versionadas private.begin_sync, private.append_sync_batch, private.validate_sync e private.publish_sync. Opcionalmente, configure ACOLHESUS_DB_CA_CERT. A biblioteca psycopg realiza a conexão; não é necessário instalar o cliente psql. A publicação só é iniciada com --publish.

## API principal

- GET /api/health
- GET /api/sources e GET /api/sources/status
- GET /api/data/:resource
- GET /api/infografico/:resource
- GET /api/geo/estados
- GET /api/geo/estados/:uf/municipios
- GET /api/geo/municipios?codigos=...
- GET /api/geo/busca?q=...
- GET /api/epidemiologia/anual?doencas=dengue,zika&anos=2024,2025&nivel=state
- GET /api/epidemiologia/dengue (compatibilidade legada)

Consulte o contrato da API anual (docs/CONTRATO-API-EPIDEMIOLOGIA.md), integrações DEMAS/IBGE (docs/INTEGRACOES-DEMAS-IBGE.md) e publicação Vercel + Render (DEPLOY-VERCEL.md).

## Acessibilidade

Tema claro/escuro, preferências de acessibilidade, perfis de percepção de cores, controles de leitura, foco por teclado e o widget VLibras permanecem disponíveis pela interface. Os perfis de cor são alternativas de apresentação, não simulações clínicas.

## Fontes oficiais

- https://dadosabertos.saude.gov.br/dataset/arboviroses-dengue
- https://dadosabertos.saude.gov.br/dataset/arboviroses-febre-de-chikungunya
- https://dadosabertos.saude.gov.br/dataset/arboviroses-zika-virus
- https://servicodados.ibge.gov.br/api/docs/localidades
- https://www.vlibras.gov.br/doc/widget/installation/webpageintegration.html