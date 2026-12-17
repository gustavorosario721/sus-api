# Núcleo de sincronização epidemiológica — AcolheSUS

## Estado e limites

O núcleo PostgreSQL está implementado e aplicado no Supabase acolhesus. Ele prepara ingestão versionada e publicação de agregados de Dengue, Chikungunya e Zika.

**Ainda não existe um coletor Render ligado a estas funções nem escrita Supabase habilitada.** Foram inspecionados cinco arquivos Parquet oficiais e implementados leitores/adaptadores locais independentes de Dengue, Chikungunya e Zika em `backend/sinan`. O gateway Render existente continua separado e não recebeu acesso ao Supabase. A API Vercel possui leitura opt-in e somente leitura de `public.epidemiological_public` por `fonte=sinan`; o DEMAS permanece como padrão e fallback. Ver `docs/SINAN-ESQUEMAS.md`.

O banco não recebe notificações individuais. A entrada aceita somente agregados por ano/período/território e dimensões não identificáveis.

## Migrations

- 20261217015309_acolhesus_collector_roles.sql: cria as roles NOLOGIN.
- 20261217020027_epidemiological_sync_core.sql: tabelas, RLS, funções e grants mínimos.
- 20261217020111_restore_writer_membership.sql: remove a associação transitória do executor de migrations, preservando a associação administrativa preexistente.

As migrations estão registradas no histórico remoto do Supabase.

## Modelo de dados

Objetos internos no schema private:

- epi_sync_runs: execução, origem, chave de idempotência, estado, contadores e relatório.
- epi_dataset_versions: versão imutável por conjunto epidemiológico.
- epi_sync_batches: sequência de lotes e hash do payload para retomada.
- epi_records: agregados internos vinculados à versão e ao lote.
- epi_publications: ponteiro para a versão publicada de cada conjunto.

Objeto exposto no schema public:

- epidemiological_public: snapshots publicados. A versão anterior permanece armazenada com is_current=false; RLS permite leitura apenas de is_current=true.

Conjuntos permitidos: dengue, chikungunya, zika.

## Contrato das funções

Todas as funções de sincronização ficam em private, são SECURITY DEFINER, pertencem a acolhesus_writer, usam search_path vazio e são executáveis somente por acolhesus_collector. A role coletora não recebe SELECT/INSERT/UPDATE/DELETE direto nas tabelas.

### 1. begin_sync

~~~sql
private.begin_sync(
  p_dataset_key text,
  p_source_key text,
  p_idempotency_key text,
  p_source_reference text,
  p_source_updated_at timestamptz default null,
  p_expected_record_count integer default null,
  p_metadata jsonb default '{}'
) returns jsonb
~~~

Inicia ou recupera uma execução. A chave de idempotência é única por conjunto. Há no máximo uma execução collecting ou validated aberta por conjunto. Uma execução interrompida deve ser retomada usando a mesma chave de idempotência.

### 2. append_sync_batch

~~~sql
private.append_sync_batch(
  p_sync_id uuid,
  p_batch_number integer,
  p_rows jsonb
) returns jsonb
~~~

- Lotes de 1 a 500 agregados, com payload máximo de 1 MiB.
- Numeração começa em 1 e não admite lacunas.
- Reenvio do mesmo lote com o mesmo conteúdo é idempotente.
- Reutilização do número com conteúdo diferente é rejeitada.
- Toda a inserção do lote ocorre em uma transação; uma linha inválida reverte o lote inteiro.

Formato de cada agregado:

~~~json
{
  "reference_year": 2025,
  "reference_period": "annual",
  "territory_level": "municipality",
  "territory_code": "2927408",
  "dimensions": {
    "age_group": "0-9"
  },
  "measures": {
    "cases": 12
  },
  "source_metadata": {
    "dataset": "SINAN"
  }
}
~~~

Regras:
- reference_year é obrigatório; Zika aceita a partir de 2015 e Chikungunya a partir de 2014.
- territory_level: country, state ou municipality.
- territory_code: BR, código de UF com dois dígitos ou código IBGE municipal com sete dígitos, respectivamente.
- dimensions e measures são objetos JSON; valores das dimensões são escalares.
- measures.cases é obrigatório e deve ser contagem inteira não negativa. As demais medidas devem ser numéricas e não negativas.
- A chave do agregado é calculada internamente a partir do conjunto, ano, período, território e dimensões. O coletor não envia ID de notificação nem chave individual.
- Campos identificáveis (CPF, CNS, nome individual, nascimento, telefone, e-mail, endereço, identificador de notificação etc.) são recusados recursivamente.

### 3. validate_sync

~~~sql
private.validate_sync(p_sync_id uuid) returns jsonb
~~~

Confere existência de lotes, sequência contínua, contagens, contagem esperada (quando informada) e consistência dos contadores. Uma versão vazia ou inconsistente não pode ser validada. O relatório e o hash dos lotes ficam registrados na versão.

A validação estrutural não substitui a validação de cobertura do arquivo/fonte. O futuro adaptador deve informar a contagem esperada quando a fonte fornecer essa informação e incluir proveniência suficiente em source_reference, source_updated_at e metadata.

### 4. publish_sync

~~~sql
private.publish_sync(p_sync_id uuid) returns jsonb
~~~

Aceita somente versão validada. Em uma única transação:
1. marca o snapshot corrente anterior como histórico;
2. copia os agregados publicáveis para public.epidemiological_public;
3. atualiza o ponteiro de publicação;
4. marca a execução e a versão como publicadas.

Se qualquer etapa falhar, a transação reverte e a versão pública anterior continua ativa. Uma versão com zero agregados publicáveis não substitui a anterior.

O limiar de privacidade atual suprime linhas com 1 a 4 casos; linhas com zero casos ou pelo menos cinco podem ser publicadas. A regra é uma salvaguarda técnica, não uma certificação de anonimização ou conformidade LGPD.

### 5. record_sync_failure

~~~sql
private.record_sync_failure(
  p_sync_id uuid,
  p_error_code text,
  p_error_message text,
  p_details jsonb default '{}'
) returns jsonb
~~~

Registra falha de coleta/validação e encerra a execução. Não altera o ponteiro nem remove snapshots publicados. Não permite marcar uma execução já publicada como falha.

## Segurança

- acolhesus_writer: NOLOGIN, NOINHERIT, sem SUPERUSER, CREATEDB, CREATEROLE ou BYPASSRLS. É owner das funções; recebe DML mínimo nas tabelas internas via grants e policies RLS específicas.
- acolhesus_collector: NOLOGIN, NOINHERIT, sem SUPERUSER, CREATEDB, CREATEROLE ou BYPASSRLS. Tem somente USAGE em private e EXECUTE nas cinco funções.
- A função auxiliar de inspeção de campos pessoais não é executável pelo coletor.
- anon e authenticated têm somente SELECT na tabela pública, com RLS limitando a versão corrente.
- service_role não recebeu grant na nova tabela.
- Nenhuma senha, credencial, variável de ambiente ou chave Supabase foi criada ou alterada.

A ativação de LOGIN e a autenticação de uma identidade de execução dedicada continuam pendentes de autorização separada. Sem essa etapa, não há cliente externo capaz de chamar as funções como coletor.

## Testes

Arquivo: supabase/tests/epidemiological_sync_core.test.sql.

Executado no projeto remoto dentro de transação com ROLLBACK. Coberturas:
- idempotência de início e lote;
- rejeição de replay divergente e checkpoint fora de ordem;
- validação e publicação idempotentes;
- supressão de grupos pequenos;
- rejeição de campos pessoais;
- rejeição de Zika anterior a 2015;
- rollback integral de lote inválido;
- isolamento: coletor sem acesso direto às tabelas;
- leitura anônima somente dos agregados correntes;
- publicação nova preserva snapshot anterior;
- falha forçada durante o INSERT da nova versão reverte também a desativação do snapshot anterior;
- falha/versão sem dados publicáveis não substitui a versão ativa.

A execução de testes não deixou registros de teste no banco.

## Integrações pendentes

1. Implementar o adaptador de fonte oficial no futuro coletor Render, sem reutilizar o gateway de consulta atual como identidade privilegiada.
2. Definir normalização e agregação dos arquivos SINAN, inspecionando cada esquema/ano antes da ingestão. Nunca persistir microdados individuais.
3. Autorizar separadamente a criação de credencial e mecanismo de conexão para a role coletora. Não usar SUPABASE_SECRET_KEY nem service_role como identidade do coletor.
4. Validar equivalência epidemiológica entre os agregados SINAN e DEMAS antes de considerar qualquer mudança no comportamento padrão da API.


## Adaptadores SINAN Parquet — etapa local

Os adaptadores processam ZIPs oficiais em diretório temporário e leem apenas as nove colunas necessárias. A leitura Parquet percorre blocos/row groups; registros individuais não são enviados ao Supabase nem incluídos em logs ou retornos. O acumulador mantém contagens por semana epidemiológica e território e suprime grupos com menos de cinco notificações.

- Dengue: esquema 2025, CID A90, notificação individual e classificações finais 10/11/12.
- Chikungunya: esquemas 2025/2026, CID A92.0, classificação final 13.
- Zika: esquemas 2024/2026, CID A92.8, somente classificação final 1 documentada e não descartada; duplicidades marcadas por NDUPLIC_N 1/2 são excluídas.
- Ano e semana são extraídos de NU_ANO e SEM_NOT, não do nome do arquivo.
- Município de residência permanece no código SINAN de seis dígitos. A conversão para IBGE de sete dígitos ainda depende de crosswalk validado.

Os esquemas são estritos: versão não inspecionada, coluna extra/ausente ou tipo divergente causa rejeição. Fixtures Parquet sintéticas pequenas são geradas a partir dos esquemas efetivamente inspecionados.

**Limite desta etapa:** os adaptadores produzem agregados em memória/retorno local. Não há coletor, credencial, chamada de escrita, migração ou publicação Supabase. A leitura DEMAS da aplicação permanece inalterada.
