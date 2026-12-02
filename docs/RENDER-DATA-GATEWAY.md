# Render Data Gateway — HealthData Brasil

## Objetivo

O Render passa a executar as chamadas HTTP server-to-server às fontes públicas do Ministério da Saúde (DEMAS) e do IBGE. O backend principal da Vercel continua expondo os endpoints consumidos pelo frontend.

O fluxo é:

1. O frontend solicita dados ao backend da Vercel.
2. A Vercel valida recurso e filtros conforme o catálogo e o Swagger oficial.
3. A Vercel consulta o Render usando um token privado.
4. O Render valida novamente a URL de destino e consulta somente os hosts/caminhos autorizados.
5. A resposta retorna à Vercel, onde continuam a sanitização, a normalização de domínio, a agregação, os indicadores, o cache persistente e os logs de sincronização existentes.
6. O frontend recebe a resposta pública já tratada pela Vercel.

## Limites de segurança

- O Render não é um proxy genérico: aceita somente HTTPS para `apidadosabertos.saude.gov.br` e `servicodados.ibge.gov.br`.
- Os caminhos do DEMAS são limitados ao catálogo público de `backend/resources.js` e ao Swagger oficial.
- Os recursos que permanecem em `RESTRICTED_RESOURCES` continuam bloqueados.
- Os endpoints do IBGE são limitados às malhas e listas de localidades usadas pelo projeto.
- Somente o método GET é usado contra fontes externas.
- O endpoint `POST /v1/proxy` exige Bearer token. O segredo existe apenas em variáveis server-side do Render e da Vercel; nunca recebe prefixo `VITE_`.
- O Render não persiste respostas, não recebe tokens de usuários e não aplica regras de autenticação do usuário final.
- O Render não substitui a sanitização atual em `backend/privacy.js`, nem as regras de supressão de pequenos grupos.
- O endpoint `GET /health` é público para o health check da plataforma e não revela configuração ou segredos.

## Criar o serviço no Render

Use o repositório `gustavorosario721/sus-api` e a branch de implementação.

| Configuração | Valor |
|---|---|
| Service type | Web Service |
| Runtime | Node |
| Plan | Free |
| Root Directory | vazio (raiz do repositório) |
| Build Command | `npm ci` |
| Start Command | `node services/data-gateway/server.js` |
| Health Check Path | `/health` |
| Região sugerida | Virginia (mais próxima do Nordeste brasileiro entre as regiões oferecidas) |

Não configure o serviço como Background Worker. O processo é um Web Service HTTP e escuta a porta fornecida por `PORT`.

### Variáveis do Render

- `NODE_ENV=production`
- `RENDER_DATA_GATEWAY_TOKEN`: segredo aleatório forte, com pelo menos 32 bytes.

Gere um segredo aleatório fora do repositório (por exemplo, com um gerenciador de senhas ou `openssl rand -hex 32`). Cadastre o mesmo valor nos ambientes do Render e da Vercel. Não inclua esse valor em commit, arquivo .env versionado, frontend ou logs.

## Variáveis da Vercel

Cadastre no projeto `sus-api`, como variáveis server-side:

- `RENDER_DATA_GATEWAY_URL=https://<servico>.onrender.com` (sem barra final)
- `RENDER_DATA_GATEWAY_TOKEN`: o mesmo segredo configurado no Render.
- `RENDER_DATA_GATEWAY_TIMEOUT_MS=90000`: permite o despertar da instância gratuita. Pode ser ajustado conforme os testes.

Depois de configurar as variáveis, faça um novo deployment da Vercel para que as Functions recebam o ambiente atualizado.

## Migração e comportamento

- Com URL e token ausentes, a aplicação mantém temporariamente o caminho direto atual para as fontes. Isso permite publicar primeiro o serviço sem interromper as consultas.
- Com somente uma das duas variáveis configurada, o backend sinaliza `misconfigured` e não faz fallback silencioso.
- Com as duas variáveis configuradas, as chamadas ao DEMAS e ao IBGE passam pelo Render.
- Se o Render estiver indisponível após ativado, a consulta retorna o erro já tratado pelo backend. Não há bypass automático para as APIs externas.
- O cache existente da aplicação continua na Vercel/Supabase; o Render não depende de disco persistente.

## Desenvolvimento local

1. Inicie API e frontend com `npm run dev`.
2. Em outro terminal, inicie o gateway com `npm run dev:gateway`.
3. Configure `RENDER_DATA_GATEWAY_URL=http://localhost:10000` e um token de teste somente em seu arquivo `.env` local não versionado.
4. Configure o mesmo token no processo local do gateway.
5. Não reutilize um token de produção em desenvolvimento.

## Verificação

- `GET https://<servico>.onrender.com/health` deve retornar `status: ok`.
- O endpoint `POST /v1/proxy` sem token deve retornar 401.
- Uma URL fora da allowlist deve retornar 403.
- O backend da Vercel deve reportar `dataGateway.mode = render` em `/api/health` após a configuração.
- Consulte dengue, Zika, chikungunya, dados do CNES e mapas territoriais; compare paginação, proveniência, cache e resultados com a versão anterior.
- Confirme que nenhum recurso de `RESTRICTED_RESOURCES` passou a ser acessível.

## Limitações operacionais

O plano gratuito do Render pode suspender o Web Service após inatividade. A primeira chamada pode demorar mais por causa do cold start. O timeout do salto Vercel–Render é separado do timeout da API upstream; ambos permanecem limitados no código. O serviço não foi projetado para receber dados pessoais, persistir grandes arquivos ou executar tarefas longas em background.
