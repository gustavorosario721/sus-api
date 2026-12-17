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

Variáveis `VITE_*` são incorporadas no build e só entram em vigor na próxima publicação. A chave publishable serve para Auth e funcionalidades de conta. Nunca coloque `SUPABASE_SECRET_KEY` em variável `VITE_*`.

## Variáveis Render

No serviço Render `acolhesus`, mantenha o comando que inicia `services/data-gateway/server.js`. Esse servidor agora também monta a API principal sob `/api`, preservando `/health` e `/v1/proxy`.

Configure no ambiente Render:

- `SUPABASE_URL=https://aujivolkrxcqddzjcbiw.supabase.co`
- `SUPABASE_SECRET_KEY` — chave secret do projeto, server-side
- `RENDER_DATA_GATEWAY_URL=https://healthdata-data-gateway.onrender.com`
- `RENDER_DATA_GATEWAY_TOKEN` — token já usado pelo Data Gateway
- `CORS_ORIGINS` — domínios Vercel exatos autorizados, separados por vírgula

A chave secret deve ficar somente no Render. Nunca a copie para o navegador, para variável `VITE_*) ou para o Git.

## Verificação

- `GET https://healthdata-data-gateway.onrender.com/health` — health check do Data Gateway.
- `GET https://healthdata-data-gateway.onrender.com/api/health` — health check da API AcolheSUS.
- `GET https://healthdata-data-gateway.onrender.com/api/epidemiologia/anual?doencas=dengue,zika&anos=2024,2025&nivel=state` — consulta anual comparativa (requer chave secret e view disponível).

O build local valida a compilação, não a conectividade real com o Supabase. A consulta integrada deve ser verificada após a configuração da chave secret e da view.

## Desenvolvimento local

Use `VITE_API_BASE_URL=/api`; o proxy Vite encaminha para `http://localhost:4000`.

```bash
npm ci
npm run check
npm test
npm run build
npm run dev
```
