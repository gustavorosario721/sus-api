# Publicação do frontend AcolheSUS na Vercel

A Vercel hospeda somente a interface Vite. A API principal Node.js/Express e o Data Gateway autenticado estão no serviço Render `acolhesus`.

## Projeto Vercel

- Framework: Vite
- Root Directory: `.`
- Install Command: `npm ci`
- Build Command: `npm run build`
- Output Directory: `frontend/dist`
- Node.js: `22.x`

## Variáveis Vercel

Configure para Production e Preview:

| Nome | Valor |
|---|---|
| `VITE_API_BASE_URL` | `https://healthdata-data-gateway.onrender.com/api` |
| `VITE_SUPABASE_URL` | URL do projeto Supabase |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Chave publishable do Supabase |

Variáveis `VITE_*` são incorporadas durante o build e entram em vigor somente na próxima publicação. A chave publishable serve para Auth e funcionalidades de conta. Nunca coloque `SUPABASE_SECRET_KEY` em variável `VITE_*`.

## Variáveis Render

No serviço Render `acolhesus`, mantenha o comando atual que inicia `services/data-gateway/server.js`. Esse servidor também monta a API principal sob `/api`, preservando as rotas `/health` e `/v1/proxy`.

Configure no ambiente Render:

- `SUPABASE_URL=https://aujivolkrxcqddzjcbiw.supabase.co`
- `SUPABASE_SECRET_KEY` — chave secret do projeto, exclusivamente server-side
- `RENDER_DATA_GATEWAY_URL=https://healthdata-data-gateway.onrender.com`
- `RENDER_DATA_GATEWAY_TOKEN` — token existente do Data Gateway
- `CORS_ORIGINS` — domínios Vercel exatos autorizados, separados por vírgula

A chave secret deve ficar somente no Render. Nunca a copie para o navegador, para qualquer variável `VITE_*` ou para o Git.

## Verificação

- `GET https://healthdata-data-gateway.onrender.com/health` — health check do Data Gateway existente.
- `GET https://healthdata-data-gateway.onrender.com/api/health` — health check da API AcolheSUS.
- `GET https://healthdata-data-gateway.onrender.com/api/epidemiologia/anual?doencas=dengue,zika&anos=2024,2025&nivel=state` — consulta anual comparativa, depois de configurar a chave secret e confirmar a view.

O build local valida a compilação, não a conectividade real com o Supabase. Para validar integração de dados, teste a consulta anual após configurar a chave no Render.

## Desenvolvimento local

Use `VITE_API_BASE_URL=/api`; o proxy Vite encaminha para `http://localhost:4000`.

```bash
npm ci
npm run check
npm test
npm run build
npm run dev
```
