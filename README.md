# acolheSUS — Inteligência em Saúde Pública

Aplicação full-stack do AcolheSUS. A interface React/Vite é hospedada na Vercel; o backend central Node.js/Express é hospedado no Render. O Render consulta os agregados publicados no Supabase e preserva o Data Gateway autenticado para chamadas controladas ao DEMAS e ao IBGE. O navegador consome os endpoints Render por HTTP/JSON e não acessa diretamente as tabelas epidemiológicas.

> **Integridade dos dados:** nenhum indicador demonstrativo é preenchido como dado real. As linhas são filtradas por allowlists; a tabela de arboviroses é agregada por ano e código de município informado pela API e suprime grupos com menos de cinco registros. Importante: no DEMAS, id_municip identifica o município da unidade notificadora, não o município de residência do paciente. Portanto, essa dimensão não pode ser usada como município de residência nem como base para cálculo de incidência. As visualizações territorial e temporal são agregadas separadamente, com limiar mínimo de cinco registros por grupo publicado. A contagem recebida não é apresentada como total nacional nem como incidência. Fontes com microdados e/ou autorização pendente permanecem bloqueadas para consulta pública.



## Atualização de experiência visual e mapa 3D — 10/12/2026

Esta versão inclui um refinamento de interface e navegação sobre a aplicação existente:

- **Gotinha guia:** assistente local com ajuda contextual por módulo, perguntas sugeridas, respostas copiáveis e atalhos de navegação reais para Mapa, Rede, Vacinação, Epidemiologia, Fontes, Infográfico, Consultas salvas e Perfil. Não envia a conversa para um provedor de IA externo e não fornece diagnóstico, tratamento ou indicação individual de vacina.
- **Mapa 3D:** câmera com inclinação aprimorada, redimensionamento por `ResizeObserver`, controles de camada com visibilidade sincronizada e geometrias turísticas específicas para os 27 pontos cadastrados (26 estados + DF), incluindo Cristo Redentor e Elevador Lacerda. As geometrias são representações cartográficas ilustrativas baseadas em extrusões MapLibre, não modelos GLB/escultóricos nem inventário turístico completo.
- **Liquid Glass:** superfícies translúcidas com bordas especulares, blur/saturação, fundos em camadas, adaptação ao tema e redução do blur em telas pequenas. O tema é aplicado antes da renderização para reduzir o flash inicial e continua sincronizado com a preferência local/conta.
- **Responsividade e acessibilidade:** ajustes para celular/tablet, área segura, tipografia maior na ajuda e no módulo de vacinação, estados de foco visíveis, respeito a movimento reduzido e menor custo de antialias/backdrop blur em telas móveis.

A atualização não altera contratos da API do SUS, rotas do backend, tabelas do Supabase ou dependências declaradas. Antes de produção, instale as dependências com `npm ci` e execute `npm run build`; este pacote de trabalho não contém `node_modules`.

## Continuidade de acessibilidade e navegação territorial — 14/12/2026

- **Painel global de acessibilidade:** escala de texto, alto contraste, leitura simplificada, alvos maiores e redução de movimento, com preferências persistidas no navegador e painel disponível também nas telas de autenticação.
- **Mapa acessível:** navegação textual por Unidade da Federação e município, rótulos com os nomes completos das 27 UFs, atribuição OpenStreetMap nos cartões turísticos e aviso de fallback quando os tiles de elevação falham. A preferência por movimento reduzido interrompe órbitas e tours automáticos.
- **Limites conhecidos:** a fonte de relevo continua sendo Terrarium/AWS (não Mapterhorn); os atrativos usam modelos procedurais simbólicos; Gotinha continua determinística; não foi adicionada integração Libras sem solução validada. Acessibilidade WCAG, 200%/400% de zoom e funcionamento visual precisam de auditoria e testes em navegador antes de declarar conformidade.
- **Relatório da rodada:** `docs/RELATORIO-ENTREGA-14-12-2026.md`.

## Correção do endpoint CNES no Swagger 1.8.32

O Swagger atual não declara `host` nem `basePath` e lista o diretório como `/cnes/estabelecimentos`. Portanto, não acrescente `/v1` à URL-base. A operação CNES atual utiliza `codigo_municipio`, e não `co_ibge`; a resposta traz campos como `codigo_cnes`, `nome_fantasia`, `codigo_municipio`, `latitude_estabelecimento_decimo_grau` e `longitude_estabelecimento_decimo_grau`. O catálogo, a allowlist e o conversor de pontos foram alinhados a esses nomes. O limite documentado desta operação é 20 registros por página.

Exemplo de teste direto (Salvador):

```bash
curl -i "https://apidadosabertos.saude.gov.br/cnes/estabelecimentos?codigo_municipio=292740&limit=20&offset=0"
```

Use o teste acima antes de testar a rota local correspondente. O código municipal de seis dígitos deve ser conferido com o campo `codigo_municipio` da própria fonte; não reutilize automaticamente o código IBGE de sete dígitos.

## Módulos existentes

- Visão geral com status do Swagger, API DEMAS e API interna, consulta real e paginação por endpoint.
- Mapa de estabelecimentos com Leaflet e OpenStreetMap, marcadores avançados, clusterização e concentração de unidades por círculos translúcidos. Tela cheia, geolocalização mediante permissão e salvamento de posição/camadas no Supabase.
- Rede de Saúde com endpoints CNES/UBS/hospitais/leitos/equipamentos preservados.
- Epidemiologia com dengue, Zika e chikungunya agregadas no backend, mapa coroplético por UF e mapa municipal limitado aos 25 municípios com maior contagem da página atual.
- Vacinação PNI 2025/2026 com allowlist e agregação; não calcula cobertura sem denominador apropriado.
- Infográficos com distribuições por UF, série temporal e composição, usando agregações independentes por dimensão e limiar mínimo de privacidade; em bases de leitos/equipamentos/doses, somam-se medidas explícitas somente quando reconhecidas em todos os registros do recorte.
- Fontes e metodologia com catálogo de operações liberadas e bloqueadas para revisão.
- Consultas salvas com favoritos, filtros, histórico e visualizações do mapa.

## Arquitetura central Vercel + Render + Supabase

- **Vercel:** frontend React/Vite; o navegador consome a API Render por meio de `VITE_API_BASE_URL`.
- **Render:** API Express em `/api` e Data Gateway autenticado em `/v1/proxy`, no mesmo serviço.
- **Supabase:** PostgreSQL; a API lê os agregados da view `public.epidemiological_annual` com chave secret exclusivamente server-side.
- **Browser:** não consulta tabelas epidemiológicas nem recebe credenciais privilegiadas.

O contrato dos filtros anuais, seleção múltipla de agravos/anos, município IBGE, paginação, proveniência e comparabilidade está em [docs/CONTRATO-API-EPIDEMIOLOGIA.md](docs/CONTRATO-API-EPIDEMIOLOGIA.md).

## Arquitetura e contratos internos

O backend consulta e valida o Swagger oficial antes de aceitar parâmetros. Rotas internas incluem:

- `GET /api/health`
- `GET /api/sources`
- `GET /api/sources/status`
- `GET /api/sources/:resource/schema`
- `GET /api/data/:resource`
- `GET /api/overview`
- `GET /api/estabelecimentos`
- `GET /api/estabelecimentos/:cnes`
- `GET /api/map/points`
- `GET /api/indicadores/dengue`
- `GET /api/indicadores/epidemiologia`
- `GET /api/indicadores/vacinacao`
- `GET /api/geo/estados`
- `GET /api/geo/municipios?codigos=...` (máximo 25 códigos IBGE de sete dígitos)

Essas rotas são contratos internos do acolheSUS, não rotas inventadas do Ministério da Saúde.

O `limit` máximo é obtido por operação no Swagger. No Swagger 1.8.32, o diretório CNES usa `/cnes/estabelecimentos` e limita a página a 20 registros; operações de assistência à saúde e arboviroses podem ter limites diferentes, inclusive até 1.000. O parâmetro `offset` é o índice da página iniciado em zero, conforme a documentação.

Detalhes estão em `docs/INTEGRACOES-DEMAS-IBGE.md` e a matriz de aceitação em `docs/MATRIZ-CONFORMIDADE.md`.

## Fontes de dados

### Arquivos anuais SINAN — pipeline de agregação 2019–2026

O repositório contém o pipeline de descoberta, validação e agregação dos arquivos anuais oficiais para Dengue, Chikungunya e Zika, além da migration que disponibiliza a view `public.epidemiological_annual`. A API Render lê essa view e entrega somente agregados por ano e território.

**Estado operacional:** a existência do pipeline e da migration no Git não comprova, por si só, que a migration foi aplicada e que todos os agregados foram publicados no Supabase remoto. A disponibilidade da consulta depende da view, dos dados carregados e da variável `SUPABASE_SECRET_KEY` configurada no Render. A janela suportada pela API é fixa em 2019–2026; não são solicitados anos futuros.

Antes de uma ingestão:
- Descobrir recursos por metadados CKAN, sem presumir URLs fixas ou que todos os anos tenham os mesmos formatos.
- Inspecionar o ZIP, o esquema Parquet, row groups, tamanho e metadados de atualização antes de definir lote, checkpoint ou estimativa de memória.
- Separar arquivos originais privados dos agregados publicados. Dicionários SINAN incluem campos pessoais e clínicos; nenhum microdado identificável pode ser disponibilizado em APIs públicas.
- Usar município de residência (campo SINAN ID_MN_RESI) somente para análises residenciais compatíveis com a metodologia oficial; não reutilizar id_municip do DEMAS como substituto.
- Armazenar proveniência, versão do pacote, data de atualização/importação e estado de completude em cada agregado.

Fontes oficiais: [Dengue](https://dadosabertos.saude.gov.br/dataset/arboviroses-dengue), [Chikungunya](https://dadosabertos.saude.gov.br/dataset/arboviroses-febre-de-chikungunya) e [Zika](https://dadosabertos.saude.gov.br/dataset/arboviroses-zika-virus).
### Liberadas no catálogo público (consultadas sob demanda)

- CNES: `/cnes/estabelecimentos`, `/cnes/estabelecimentos/{codigo_cnes}`, `/cnes/tipounidades`, além das operações de UBS, hospitais/leitos, CNES leitos e equipamentos. O diretório CNES utiliza `codigo_municipio` (código municipal de seis dígitos no formato retornado pela base) e `codigo_tipo_unidade`; não utiliza `co_ibge` nesta operação.
- Arboviroses: dengue, Zika e chikungunya; campos reduzidos e agregação obrigatória.
- PNI: doses aplicadas 2025 e 2026; cobertura vacinal somente quando houver denominador compatível (não calculada nesta revisão).

### Identificadas, mas bloqueadas para liberação pública

- Febre amarela e ESAVI.
- SIM, SINASC, notificações de síndrome gripal, SRAG e bases SINAN listadas no catálogo.
- e-SUS Notifica: não integrado. O manual DATASUS de 2022 descreve autenticação Basic Auth, chamadas REST/Elasticsearch e campos pessoais/clínicos. É necessário confirmar habilitação e autorização atuais, finalidade, responsabilidades e controles institucionais antes de qualquer uso.

A existência de uma operação no Swagger não significa autorização para expor microdados no produto.

## Mapa e cartografia

- Base cartográfica: OpenStreetMap com Leaflet; os mapas territoriais usam malhas oficiais do IBGE.
- Alternativa sem chave: OpenStreetMap/Leaflet, com os créditos cartográficos correspondentes.
- Malhas de estados e municípios: API de Malhas do IBGE em GeoJSON; os polígonos epidemiológicos continuam sendo dados territoriais oficiais, não dados individuais de pacientes.
- Não há dependência de chave de mapas ou serviço cartográfico proprietário. A autenticação Google é feita exclusivamente pelo Supabase Auth.
- Marcadores de estabelecimento só são colocados com coordenadas válidas presentes na resposta da fonte. Não há geocodificação automática; ausência de coordenadas não é substituída por endereço aproximado.
- O heatmap de estabelecimentos mostra concentração de unidades, não casos epidemiológicos.
- O mapa epidemiológico usa agregados territoriais; o coroplético municipal mostra somente até 25 municípios com códigos disponíveis na página atual. Não representa localização de pacientes.
- Mapa territorial 3D (visão padrão em **Epidemiologia**, alternável para 2D): Brasil → UF → municípios, com malhas oficiais do IBGE. Detalhes em `docs/MAPA-3D-TERRITORIAL.md`. A cobertura cartográfica nacional por todos os municípios de uma só vez não é carregada, por desempenho; os municípios são carregados por UF sob demanda.
- Atrativos turísticos cartográficos 3D em todas as 27 unidades federativas (um por UF), com a camada ativada por padrão. Cristo Redentor (RJ) e Elevador Lacerda (Salvador/BA) recebem geometrias próprias estilizadas; os demais atrativos usam miniaturas por categoria. Os modelos são símbolos cartográficos, não réplicas arquitetônicas de alta precisão; consulte `docs/MARCADORES-TURISTICOS-3D.md`.

## Segurança e LGPD

- CORS por lista explícita `CORS_ORIGINS`.
- Rate limiting, validação Zod, timeout e retry para falhas transitórias.
- Chave Supabase secreta apenas no backend; nunca utilize `VITE_` para chave secreta/service role.
- Tabelas expostas usam RLS por `auth.uid()`. Cache e logs operacionais são fechados para `anon`/`authenticated` e acessados com chave de backend.
- Allowlist de campos por perfil de fonte, supressão de grupos pequenos e CSV somente com conteúdo sanitizado.
- O limiar mínimo de cinco é uma salvaguarda técnica inicial, não declaração de conformidade legal; exige avaliação institucional e análise de risco de reidentificação.

## Instalação local

Requisitos: Node.js `>=20.19.0`. **Não é necessário ter um arquivo `.env` para instalar, abrir o sistema ou fazer consultas públicas.** O projeto usa por padrão a API oficial do Ministério da Saúde e a rota relativa `/api`. O arquivo `.env.example` é apenas um modelo opcional para personalizações.

```bash
npm install
npm run check
npm test
npm run build
npm run dev
```

A interface usa `http://localhost:5173`; API em `http://localhost:4000/api/health`.

No PowerShell, se `npm.ps1` estiver bloqueado, use `npm.cmd`. O backend carrega `dotenv` automaticamente quando um `.env` opcional existir; quando o arquivo não existe, segue com os padrões seguros do projeto.

## Variáveis de ambiente

Todas as variáveis abaixo são opcionais para consultas públicas. Só crie um `.env` local ou configure variáveis no painel da Vercel quando realmente precisar personalizar a integração:

- `HEALTH_API_BASE_URL` deve ser `https://apidadosabertos.saude.gov.br` (raiz do domínio, sem `/v1`). Os caminhos publicados no Swagger são concatenados diretamente nessa raiz. `HEALTH_API_SWAGGER_URL` aponta para a documentação oficial.
- `HEALTH_API_TIMEOUT_MS`, `HEALTH_API_CACHE_TTL_SECONDS` e `HEALTH_MIN_AGGREGATE_COUNT`.
- `CORS_ORIGINS`: origens locais e domínios exatos da implantação.
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` e `SUPABASE_SECRET_KEY`: somente backend.
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`: cliente público.

Não compartilhe nem comite `.env`.

## Autenticação Google

O login Google é integrado exclusivamente pelo Supabase Auth. A aplicação usa OAuth 2.0 por `signInWithOAuth`; o Client Secret permanece configurado no provedor Google do Supabase. Consulte `docs/GOOGLE-OAUTH-SUPABASE.md` para configurar origens, callback e URLs de redirecionamento.

## Supabase

**Sem Supabase configurado, o sistema continua abrindo e as consultas públicas continuam disponíveis.** Nesse modo, autenticação, favoritos, filtros salvos, histórico entre sessões e cache/logs persistentes ficam indisponíveis; o cache em memória continua sendo usado temporariamente. A interface informa que a conta não está conectada, em vez de interromper as consultas públicas.

1. Crie/selecione um projeto dedicado ao acolheSUS; não reutilize o projeto SalaON.
2. Execute `supabase/migrations/202611240001_healthdata_schema.sql` no SQL Editor ou por migration controlada.
3. Configure Auth e variáveis públicas/privadas conforme `.env.example`.
4. Execute os testes em `supabase/tests/healthdata_rls.test.sql` em ambiente Supabase local com pgTAP, incluindo o cenário com duas contas.
5. Teste login, logout, favoritos, filtros, histórico e visualizações com duas contas antes de liberar.

**A migration não foi aplicada a um projeto remoto nesta revisão.** Não há projeto Supabase dedicado ao acolheSUS conectado neste momento.

## Vercel

O projeto pode ser publicado em um único domínio: frontend Vite em `frontend/dist` e rotas de API como Vercel Functions em `api/`. O navegador usa `/api` relativo, sem depender de `localhost` nem de um servidor Express permanente.

A raiz do projeto na Vercel deve conter `package.json`, `vercel.json`, `frontend/`, `backend/` e `api/`. Use `DEPLOY-VERCEL.md` para o passo a passo de configuração, variáveis de ambiente e verificações pós-deploy.

`backend/server.js` é usado somente no desenvolvimento local. Na Vercel, as rotas em `api/` importam o Express app de `backend/app.js` como funções serverless. A região padrão foi definida como São Paulo (`gru1`).

O cache em memória é temporário entre instâncias. Para cache e logs persistentes, configure o Supabase e aplique a migration indicada na seção Supabase. A autenticação e a persistência das consultas também dependem das variáveis públicas do Supabase.

Nenhum deploy foi realizado automaticamente nesta revisão.

## Testes e limitações

```bash
npm run check
npm test
npm run build
```

Nesta sessão, `npm run check` foi executado com sucesso e `npm test` passou com 17/17 testes. A sintaxe JSX foi verificada por transpilação sintática com TypeScript global. As consultas anteriores são canceladas por `AbortController`, mas o code splitting/lazy loading de módulos e debounce de campos de pesquisa ainda precisam ser implementados. A instalação de dependências nesta cópia de trabalho expirou por falha de DNS. A tentativa posterior de `npm run build` retornou `vite: not found`; portanto, build Vite e testes de navegador permanecem não validados. Como esta revisão acrescentou dependências de mapa (`leaflet.heat` e `leaflet.markercluster`) ao `package.json`, execute `npm install` novamente na cópia atualizada antes de rodar o build.

O acesso direto às APIs de dados e às malhas do IBGE não pôde ser validado em tempo real a partir do ambiente de edição por falha de resolução DNS. O Swagger foi consultado e seus parâmetros/limites foram incorporados dinamicamente; o runtime ainda deve confirmar as respostas reais.

## Referências

- DEMAS: <https://apidadosabertos.saude.gov.br/v1/>
- Swagger: <https://apidadosabertos.saude.gov.br/static/swagger.json>
- Manual e-SUS Notifica: <https://datasus.saude.gov.br/wp-content/uploads/2022/02/Manual-de-Utilizacao-da-API-e-Sus-Notifica.pdf>
- IBGE — Malhas: <https://servicodados.ibge.gov.br/api/docs/malhas?versao=3>
- OpenStreetMap: <https://www.openstreetmap.org/copyright>


## Correção das malhas do IBGE

A consulta de estados não usa mais a rota inválida `/api/v3/malhas/estados` sem identificador. O backend tenta a malha nacional `paises/BR?intrarregiao=UF` e possui fallback para as rotas por código das 27 UFs. Nas consultas de arboviroses, o código municipal passou a ser filtro avançado; quando grupos são ocultados pela regra mínima de privacidade, a interface informa a causa e permite refazer a consulta sem o município.


## Mapa imersivo e infográfico

A página **Mapa interativo** oferece busca nos estabelecimentos retornados pela consulta atual, métricas de georreferenciamento e visualização Leaflet/OpenStreetMap. A rota **Infográfico** transforma a resposta real da fonte em indicadores, gráficos por território/período/composição, tabela, CSV e impressão em PDF. Visualizações sem campos suficientes são identificadas como indisponíveis; nenhum dado é inventado. Veja `docs/EXPERIENCIA-MAPA-INFOGRAFICO.md`.



## Mapa territorial 3D e redesign visual (revisão atual)

- Visão 3D integrada à página **Epidemiologia**, usando as mesmas linhas e filtros da consulta. O 2D continua disponível e é usado automaticamente se a renderização 3D falhar.
- Renderização própria em Canvas 2D (extrusão de polígonos do IBGE, projeção com rotação, inclinação e zoom). **Não há dependência nova**: Three.js não foi adicionado porque não pôde ser instalado e travado no `package-lock.json` nesta revisão; a troca por Three.js continua possível.
- Endpoint novo: `GET /api/geo/estados/:uf/municipios` (malhas municipais de uma UF, com nomes oficiais do IBGE; cache de 24 horas).
- Indicadores: somente contagem de registros da página e participação percentual dentro da própria consulta. Incidência, mortalidade e letalidade **não** são calculadas, porque as bases públicas liberadas não trazem óbitos, casos confirmados nem população de referência.
- Ausência de registro nunca é exibida como zero; a legenda e o painel explicam essa diferença.
- Redesign: a camada glass existente foi estendida (controles, tooltip, legenda, painel de detalhes), com foco visível, alvos de toque de 44 px em telas pequenas e blur reduzido em celulares.
