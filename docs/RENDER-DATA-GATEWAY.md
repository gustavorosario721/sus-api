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
- `RENDER_DATA_GATEWAY_TIMEOUT_MS=45000`: tempo máximo de espera pela chamada ao gateway, incluindo o despertar da instância gratuita. Valores fora da faixa de 5000 a 50000 ms são limitados a essa faixa. O prazo total da requisição (50 s) continua valendo, mesmo com um valor maior.

Depois de configurar as variáveis, faça um novo deployment da Vercel para que as Functions recebam o ambiente atualizado.

## Migração e comportamento

- Em produção, com URL e token ausentes, as consultas externas são bloqueadas (fail-closed) e retornam `GATEWAY_CONFIGURATION_ERROR`. A aplicação não contorna o gateway em silêncio.
- Fora de produção (desenvolvimento local e testes automatizados), sem configuração, a aplicação usa o consumo direto.
- Para uma migração controlada, `HEALTH_ALLOW_DIRECT_UPSTREAM=true` permite o caminho direto em produção. Esse valor é explícito e não deve permanecer ativo depois da validação do gateway.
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

## Orçamento de tempo

Toda consulta de dados externos tem um prazo único. Tentativas, buscas de esquema e chamadas em lote compartilham esse prazo; nenhuma camada soma o seu próprio tempo.

| Camada | Limite | Origem |
|---|---|---|
| Navegador | 65 s | `CLIENT_REQUEST_TIMEOUT_MS` |
| Função Vercel | 60 s | `vercel.json` (`maxDuration`) |
| Prazo da requisição no backend | 50 s | `BACKEND_REQUEST_BUDGET_MS` |
| Chamada Vercel → gateway | 5 s a 50 s, limitada ao restante do prazo | `RENDER_DATA_GATEWAY_TIMEOUT_MS` |
| Tentativa individual para DEMAS/IBGE | 1 s a 15 s | `UPSTREAM_ATTEMPT_*` |
| Orçamento repassado ao gateway | restante do prazo menos 2 s | `totalBudgetMs` |

O navegador espera mais que a função Vercel para que nunca cancele uma resposta de erro que o backend ainda vai devolver. Os valores são definidos em `shared/timeouts.js`, e o teste `backend/timeoutBudget.test.js` verifica que `maxDuration` do `vercel.json` corresponde ao limite do backend.

## Novas tentativas

Cada salto tenta apenas na sua camada, para evitar multiplicação de tentativas:

- **Backend → gateway:** somente falhas de transporte (por exemplo, conexão recusada durante a reinicialização). Erros reportados pelo gateway não são repetidos.
- **Gateway → DEMAS/IBGE:** status transitórios (408, 425, 429, 500, 502, 503, 504) e falhas de rede, sempre dentro do prazo.
- Respostas inválidas, tamanho excedido, credencial inválida e recusas de caminho ou parâmetro nunca são repetidas.

## Limite de taxa e concorrência

- O limite de taxa é aplicado **depois** da autenticação e usa uma chave única para o backend confiável, não o endereço de origem. Como toda chamada vem da Vercel, o endereço seria o mesmo para todos os visitantes. Por isso o limite é um teto global, dimensionado para o fan-out limitado do backend.
- `DATA_GATEWAY_RATE_LIMIT` (padrão 600 por minuto, faixa 10 a 5000).
- `DATA_GATEWAY_MAX_CONCURRENCY` (padrão 6): número de requisições simultâneas ao DEMAS/IBGE. Requisições excedentes aguardam por até 2 s e depois recebem `GATEWAY_BUSY`.
- `DATA_GATEWAY_AUTH_FAILURE_LIMIT` (padrão 60 por minuto por endereço): limita tentativas com credencial inválida. Requisições autenticadas não contam.
- Nenhum cabeçalho enviado pelo cliente é usado como identidade.

## Política de parâmetros

- **Arboviroses (dengue, zika, chikungunya):** allowlist estrita. Aceita `nu_ano` (4 dígitos), `id_municip` (7 dígitos), `sg_uf`, `limit` (1 a 1000), `offset` e `pagina`. `campos` é recusado, como no backend.
- **Tipos de unidade e consulta por CNES:** nenhum parâmetro de consulta, conforme a documentação.
- **IBGE:** somente os valores enviados pelo backend (`intrarregiao` = `UF` ou `municipio`, `formato` = `application/vnd.geo+json`, `qualidade` = `minima`).
- **Demais operações do DEMAS:** os parâmetros são lidos do Swagger em tempo de execução e validados pelo backend contra esse Swagger. O gateway verifica apenas sintaxe (nome com letras, dígitos e sublinhado, até 80 caracteres; valor até 500 caracteres; até 40 parâmetros). Uma allowlist estática aqui seria uma cópia do Swagger e bloquearia parâmetros legítimos. Essa superfície residual está documentada e deve ser reavaliada quando o Swagger for capturado de forma autorizada.

## Códigos de erro

| Código | Significado | Origem |
|---|---|---|
| `GATEWAY_CONFIGURATION_ERROR` | Gateway não configurado ou configuração incompleta | Configuração |
| `GATEWAY_AUTHENTICATION_FAILED` | Credencial do serviço recusada | Configuração |
| `GATEWAY_REQUEST_REJECTED` | Caminho ou parâmetro recusado pelo gateway | Código da plataforma |
| `GATEWAY_RATE_LIMITED` / `GATEWAY_BUSY` | Gateway com muitas requisições ou ocupado | Capacidade |
| `GATEWAY_TIMEOUT` / `GATEWAY_UNAVAILABLE` | Gateway demorou (possível despertar) ou não respondeu | Disponibilidade |
| `UPSTREAM_INVALID_RESPONSE` | Fonte respondeu com formato inesperado; nada é gravado no cache como sucesso | Fonte |
| `UPSTREAM_RESTRICTED`, `UPSTREAM_RATE_LIMIT`, `UPSTREAM_TIMEOUT`, `UPSTREAM_UNAVAILABLE`, `UPSTREAM_CONNECTION_ERROR`, `UPSTREAM_RESPONSE_TOO_LARGE`, `UPSTREAM_INVALID_FILTER` | Situações da fonte oficial | Fonte |

Mensagens ao usuário nunca incluem tokens, endereços de serviço ou rastros de pilha.

## Verificação manual antes de produção

1. Chamar `/api/health` e confirmar `mode: render`.
2. Consultar `/api/sources/status` com o gateway ativo e confirmar que falhas de gateway aparecem como `apiLayer: gateway`.
3. Medir o primeiro acesso após inatividade no ambiente de Preview e confirmar que a resposta chega antes de 50 s.
4. Confirmar nos logs do Render que `LOG_UPSTREAM_REQUESTS` mostra apenas origem, caminho, status e tempo.
