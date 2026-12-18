# Publicação na Vercel

O projeto publica a interface Vite e as rotas `/api/*` como funções Node por `api/index.js`. O Supabase continua sendo o banco de dados e a camada de autenticação; não remova as variáveis Supabase na Vercel.

## Configuração

- Root Directory: `.`
- Install Command: `npm ci`
- Build Command: `npm run build`
- Output Directory: `frontend/dist`
- Node.js: `22.x`

### Variáveis do frontend (Build Environment)

- `VITE_SUPABASE_URL`: URL do projeto Supabase.
- `VITE_SUPABASE_PUBLISHABLE_KEY`: chave publishable/anon do Supabase.
- `VITE_API_BASE_URL`: `/api` (padrão do projeto).

### Variáveis server-side (Environment Variables)

- `SUPABASE_URL`: URL do projeto Supabase.
- `SUPABASE_SECRET_KEY`: chave secreta do Supabase, exclusiva do servidor.
- `HEALTH_API_BASE_URL`: `https://apidadosabertos.saude.gov.br`.
- `HEALTH_API_SWAGGER_URL`: `https://apidadosabertos.saude.gov.br/static/swagger.json`.
- `CORS_ORIGINS`: lista de origens permitidas quando aplicável.

Nunca cadastre `SUPABASE_SECRET_KEY`, service role ou `ACOLHESUS_DATABASE_URL` em variáveis `VITE_`, no frontend ou no repositório.

## Banco Supabase

Antes do primeiro deploy, aplique em ordem as migrações SQL de `supabase/migrations`. Elas criam o perfil, favoritos, filtros, histórico, visualizações de mapa, preferências, políticas RLS e a view epidemiológica anual. Configure também a URL de redirecionamento de autenticação no painel Supabase para o domínio publicado e habilite Google OAuth somente se o provedor estiver configurado.

A rota `/api/epidemiologia/anual` lê a view `public.epidemiological_annual` no Supabase. Sem `SUPABASE_URL` e `SUPABASE_SECRET_KEY` no ambiente server-side, a rota responde como indisponível; não existe fallback para JSON local.

## Carga anual SINAN

O importador é executado em Python 3.12. As dependências estão em `scripts/sinan-annual/requirements.txt`; instale-as no ambiente que executará a carga.

1. Execute `npm run data:sinan` para processar a série oficial em dry-run e revisar a cobertura. Esse comando não grava nada no banco.
2. Para publicar, configure `ACOLHESUS_DATABASE_URL` com a conexão do coletor autorizado do Supabase e, quando necessário, `ACOLHESUS_DB_CA_CERT`. Instale `psql` no ambiente de execução.
3. Instale as dependências com `python -m pip install -r scripts/sinan-annual/requirements.txt` e execute `npm run data:sinan:publish` deliberadamente. O comando usa `psycopg` para publicar os agregados por meio das funções privadas e versionadas do Supabase; não exige `psql`.

O workflow `.github/workflows/sinan-annual-validation.yml` valida importação e cobertura sem escrita por padrão. A publicação automatizada só é executada por `workflow_dispatch` com a opção de publicação habilitada e os segredos de ambiente configurados.

## Verificação

- `/api/health` — estado da API.
- `/api/geo/estados` — malha oficial estadual.
- `/api/geo/busca?q=Campinas` — busca territorial pelo IBGE.
- `/api/epidemiologia/anual?doencas=dengue,zika&anos=2024,2025&nivel=state` — agregados da view Supabase.

## Desenvolvimento

```bash
npm ci
npm run check
npm test
npm run build
npm run dev
```

O comando `npm run dev` inicia a API local em `http://localhost:4000` e o Vite em `http://localhost:5173`.
