# Publicação Vercel + Render + Supabase

A arquitetura de produção é dividida em três serviços:

- **Vercel:** hospeda somente o frontend React + Vite.
- **Render:** executa a API Node.js + Express, consulta as fontes oficiais e lê os agregados do Supabase.
- **Supabase:** mantém PostgreSQL, autenticação e persistência da plataforma.

O navegador chama caminhos relativos /api/*. O vercel.json encaminha essas requisições para https://healthdata-data-gateway.onrender.com/api/*. As rotas de dados não são executadas como Vercel Functions.

## Vercel — frontend

- Root Directory: .
- Install Command: npm ci
- Build Command: npm run build
- Output Directory: frontend/dist
- Node.js: 22.x

Variáveis de ambiente de build:
- VITE_SUPABASE_URL: URL do projeto Supabase.
- VITE_SUPABASE_PUBLISHABLE_KEY: chave publishable/anon, usada somente pelo Supabase Auth no navegador.
- VITE_API_BASE_URL: /api (padrão; o rewrite do Vercel encaminha ao Render).

Não configure SUPABASE_SECRET_KEY, service role ou URL de conexão PostgreSQL em variáveis VITE_*.

## Render — API AcolheSUS

O serviço Render existente é:
- Nome: acolhesus
- URL: https://healthdata-data-gateway.onrender.com
- Repositório: gustavorosario721/sus-api
- Branch: main
- Root Directory: .
- Build Command: npm ci
- Start Command: node services/data-gateway/server.js
- Health Check: /health

O processo services/data-gateway/server.js inicia o Data Gateway e monta a API principal Express. Portanto, o mesmo serviço expõe /v1/proxy, /health e todos os endpoints /api/*.

Variáveis necessárias no Render:
- NODE_ENV=production
- CORS_ORIGINS: origens locais e domínios Vercel autorizados.
- SUPABASE_URL: URL do projeto Supabase.
- SUPABASE_SECRET_KEY: chave secreta do Supabase, exclusivamente server-side.
- RENDER_DATA_GATEWAY_URL=https://healthdata-data-gateway.onrender.com
- RENDER_DATA_GATEWAY_TOKEN: token interno compartilhado entre a API e o endpoint /v1/proxy.
- HEALTH_API_BASE_URL=https://apidadosabertos.saude.gov.br
- HEALTH_API_SWAGGER_URL=https://apidadosabertos.saude.gov.br/static/swagger.json

O Render injeta PORT automaticamente. Não publique a chave secreta nem o token interno no frontend ou no repositório.

**Atenção à configuração atual:** a inspeção do serviço Render encontrou SUPABASE_URL, mas não encontrou SUPABASE_SECRET_KEY. A rota anual do Supabase continuará respondendo como indisponível até que essa variável seja cadastrada no serviço. Cadastre o valor diretamente em Environment no Render Dashboard; não o envie pelo chat.

## Supabase

A rota GET /api/epidemiologia/anual consulta public.epidemiological_annual pelo cliente server-side do Supabase. A chave secreta permanece somente no Render. A view é derivada das tabelas epidemiológicas existentes; esta configuração não exige migrations, DDL ou nova publicação dos dados.

Login e sessão do usuário continuam usando Supabase Auth no frontend com a chave publishable.

## Importação anual SINAN

O importador permanece em Python 3.12. Suas dependências estão em scripts/sinan-annual/requirements.txt.

- npm run data:sinan: dry-run, sem gravação no banco.
- npm run data:sinan:test: testes unitários.
- npm run data:sinan:check: compilação Python.
- npm run data:sinan:publish: publicação explícita dos agregados no Supabase.

A mudança de hospedagem da API não altera o importador nem exige executar novamente a publicação já realizada.

## Verificação

- GET https://healthdata-data-gateway.onrender.com/health — saúde do serviço Render.
- GET /api/health pelo domínio Vercel — API encaminhada ao Render.
- GET /api/epidemiologia/anual?doencas=dengue,zika&anos=2024,2025&nivel=state — agregados anuais do Supabase.

## Desenvolvimento local

npm ci
npm run check
npm test
npm run build
npm run dev

O comando npm run dev inicia a API local em http://localhost:4000 e o Vite em http://localhost:5173.