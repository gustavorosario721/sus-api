# Arquivo histórico — Render Data Gateway (desativado)

> **Não siga as instruções antigas deste documento.** O HealthData Brasil não utiliza Render como parte da arquitetura atual. A infraestrutura aprovada é exclusivamente **Vercel + Supabase**.

## Arquitetura atual

- **Vercel:** frontend Vite/React, rotas HTTP e funções serverless Node.js.
- **Supabase:** PostgreSQL, Auth, armazenamento e tabelas operacionais acessadas pelo backend quando a chave server-side está configurada.
- **Fontes governamentais:** DEMAS e IBGE são consultados diretamente pelas funções serverless da Vercel, com allowlists, validação de esquema, timeouts e limites de concorrência.

Não crie Web Service, Background Worker, token Render ou gateway paralelo. Não configure RENDER_DATA_GATEWAY_URL, RENDER_DATA_GATEWAY_TOKEN ou RENDER_DATA_GATEWAY_TIMEOUT_MS para novas implantações.

## Variáveis Render legadas

Variáveis antigas podem continuar cadastradas no projeto Vercel por compatibilidade histórica. A presença delas não significa que exista um serviço Render ativo. O código do ambiente Vercel usa o caminho direto para as fontes oficiais e ignora a configuração legada do gateway.

Não remova variáveis legadas automaticamente: antes, confirme se algum ambiente não-Vercel ou deployment antigo ainda depende delas. Não copie nem revele seus valores; remova somente após auditoria e autorização do responsável.

## Desenvolvimento e documentação

O código pode conservar testes e adaptadores de compatibilidade do gateway legado. Isso não autoriza reintroduzir hospedagem ou tráfego via Render em produção. Para a configuração atual, consulte:

- DEPLOY-VERCEL.md
- .env.example
- README.md

A persistência de cache e logs operacionais requer SUPABASE_URL e SUPABASE_SECRET_KEY no ambiente server-side da Vercel. A chave nunca deve usar prefixo VITE_, aparecer no frontend ou ser commitada no repositório.
