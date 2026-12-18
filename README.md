# AcolheSUS

Plataforma acadêmica de inteligência epidemiológica e exploração de dados públicos de saúde. A interface usa React + Vite; a API usa Node.js 22 + Express. **O Supabase permanece como banco de dados, autenticação e persistência pessoal do AcolheSUS.** Não há banco local alternativo nem substituição por arquivos JSON.

## Navegação

- **Início** (`/`): apresentação institucional, escopo e estado das fontes.
- **Mapa epidemiológico** (`/mapa`): busca territorial e mapas 2D do Brasil a partir das malhas oficiais do IBGE.
- **Inteligência e infográficos** (`/inteligencia`): atlas, calendário, qualidade e tendências dos dados disponíveis.
- **Comparações territoriais** (`/comparacoes`): comparação entre estados e municípios.
- **Rede de saúde** (`/rede`) e **Vacinação** (`/vacinacao`).
- **Fontes e metodologia** (`/fontes`), **Sobre** (`/sobre`), **Doenças** (`/doencas`) e **Consultas salvas** (`/salvos`).

## Arquitetura de dados

- DEMAS e IBGE são consultados pelo backend Node/Express; a interface não acessa diretamente as APIs oficiais.
- O Supabase é mantido como fonte persistente. A tabela/view `public.epidemiological_annual` fornece os agregados SINAN; a API consulta essa view usando a chave secreta exclusivamente no servidor.
- Login, cadastro, recuperação de senha e OAuth Google usam Supabase Auth. A chave pública do Supabase pode estar no frontend; a chave secreta/service role e a URL de conexão do banco nunca podem ser expostas ao navegador.
- Favoritos, filtros, histórico de pesquisa, visualizações do mapa e preferência de tema sincronizada são guardados nas tabelas Supabase com RLS por usuário.
- O importador anual foi refeito em **Node.js puro** e não requer runtime, pacote ou etapa de instalação adicional. Por padrão ele executa apenas dry-run. A gravação no Supabase exige o comando explícito `npm run data:sinan:publish` e a credencial do coletor.
- A importação processa CSVs oficiais de dengue, chikungunya e Zika (2019–2026), cruza códigos municipais com o IBGE e conserva apenas agregados territoriais. Grupos municipais com menos de cinco notificações são suprimidos. O importador não grava microdados.
- O ano de 2026 é parcial. População e incidência ficam indisponíveis quando não há denominador oficial compatível; ausência de valor não é apresentada como zero.
- Não são exibidos pontos de pacientes. Camadas de calor usam apenas coordenadas efetivamente publicadas de estabelecimentos e não representam incidência de doenças.

## Preparar e executar

Requer Node.js 22.x e npm.

```bash
npm ci
npm run check
npm test
npm run build
npm run dev
```

Configure as variáveis de ambiente listadas em `.env.example`. Para login e dados pessoais, informe `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` no ambiente de build do frontend. Para consultar agregados anuais e operações server-side, informe `SUPABASE_URL` e `SUPABASE_SECRET_KEY` no backend. **Nunca coloque `SUPABASE_SECRET_KEY`, service role ou `ACOLHESUS_DATABASE_URL` em variáveis `VITE_` ou em código frontend.**

Aplique as migrações SQL da pasta `supabase/migrations` no projeto Supabase antes de usar autenticação, persistência ou a view epidemiológica.

### Importador SINAN em Node.js

Dry-run (não escreve no banco):

```bash
npm run data:sinan
```

Publicação explícita dos agregados no Supabase:

```bash
npm run data:sinan:publish
```

A publicação exige `ACOLHESUS_DATABASE_URL` apontando para a conexão Supabase do coletor autorizado, com acesso às funções versionadas `private.begin_sync`, `private.append_sync_batch`, `private.validate_sync` e `private.publish_sync`. Opcionalmente, configure `ACOLHESUS_DB_CA_CERT`. O cliente `psql` precisa estar instalado no ambiente que executa a publicação. A publicação é atômica por conjunto e só é iniciada com `--publish`.

Para testar um CSV local sem consultar as fontes externas:

```bash
node scripts/sinan-annual/import-annual.mjs --only dengue --year 2024 --file dengue:2024=./arquivo.csv --skip-crosswalk
```

O modo local acima é diagnóstico; não publica no Supabase e não valida a cobertura municipal completa.

## API principal

- `GET /api/health`
- `GET /api/sources` e `GET /api/sources/status`
- `GET /api/data/:resource`
- `GET /api/infografico/:resource`
- `GET /api/geo/estados`
- `GET /api/geo/estados/:uf/municipios`
- `GET /api/geo/municipios?codigos=...`
- `GET /api/geo/busca?q=...`
- `GET /api/epidemiologia/anual?doencas=dengue,zika&anos=2024,2025&nivel=state`
- `GET /api/epidemiologia/dengue` (compatibilidade legada)

Consulte [o contrato da API anual](docs/CONTRATO-API-EPIDEMIOLOGIA.md), [integrações DEMAS/IBGE](docs/INTEGRACOES-DEMAS-IBGE.md) e [publicação](DEPLOY-VERCEL.md).

## Acessibilidade

Tema claro/escuro, preferências de acessibilidade, perfis de percepção de cores, controles de leitura, foco por teclado e o widget VLibras permanecem disponíveis pela interface. Os perfis de cor são alternativas de apresentação, não simulações clínicas.

## Fontes oficiais

- [Portal de Dados Abertos do SUS — Dengue](https://dadosabertos.saude.gov.br/dataset/arboviroses-dengue)
- [Portal de Dados Abertos do SUS — Chikungunya](https://dadosabertos.saude.gov.br/dataset/arboviroses-febre-de-chikungunya)
- [Portal de Dados Abertos do SUS — Zika](https://dadosabertos.saude.gov.br/dataset/arboviroses-zika-virus)
- [IBGE Localidades](https://servicodados.ibge.gov.br/api/docs/localidades)
- [Documentação do widget VLibras](https://www.vlibras.gov.br/doc/widget/installation/webpageintegration.html)
