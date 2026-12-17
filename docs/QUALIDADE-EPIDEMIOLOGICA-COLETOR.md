# AcolheSUS — Qualidade epidemiológica e preparação do coletor

## Estado da revisão

- Repositório: `gustavorosario721/sus-api`, branch `main`.
- Commit-base desta etapa: `7005db8c343c05e5d3aea9d8b82114b8aacbbdc3`.
- A revisão não ativa chamadas reais ao Supabase e não lê variáveis de ambiente.
- DEMAS continua como fonte padrão e fallback; `backend/app.js`, interface e gateway não fazem parte desta mudança.
- A camada de integração mantém o contrato RPC injetável; nenhum RPC real foi executado. O comando `npm run dry-run:sinan` simula a publicação completa sem credenciais ou escritas.

## Campos SINAN e semântica epidemiológica

| Uso | Campo | Regra |
|---|---|---|
| Tipo de notificação | `TP_NOT` | Somente `2` (individual). |
| Agravo | `ID_AGRAVO` | Dengue `A90`; Chikungunya `A92.0/A920`; Zika `A92.8/A928`. |
| Classificação final | `CLASSI_FIN` | Dengue `10/11/12`; Chikungunya `13`; Zika `1` (confirmado na ficha SINAN Net). |
| Critério | `CRITERIO` | Dengue/Chikungunya: `1` laboratório e `2` clínico-epidemiológico; `3` em investigação e não entra na contagem confirmada. Zika: a ficha de conclusão define `1/2`; outros valores ficam fora. |
| Duplicidade | `NDUPLIC_N` | `2` é duplicidade e não conta; `1` não é duplicidade e permanece. |
| Data de notificação | `DT_NOTIFIC` | Deve ser uma data válida; é a referência para conferir o ano civil e a semana epidemiológica. |
| Ano de notificação | `NU_ANO` | Ano civil derivado pelo SINAN de `DT_NOTIFIC`. |
| Semana de notificação | `SEM_NOT` | Ano e semana epidemiológicos, formato `AAAASS`; deve corresponder ao calendário oficial de `DT_NOTIFIC` e pode ter ano diferente de `NU_ANO`. |
| UF de residência | `SG_UF` | Código IBGE de UF; não usar UF de notificação. |
| Município de residência | `ID_MN_RESI` | Código SINAN de seis dígitos; exige crosswalk exato antes de gerar território municipal. |

O dicionário SINAN Online de Dengue descreve `DT_NOTIFIC` como data de preenchimento da ficha, `SEM_NOT` como semana epidemiológica da notificação preenchida a partir dessa data e `NU_ANO` como ano da notificação. O mesmo dicionário distingue `DT_SIN_PRI` (início dos sintomas) e `DT_ENCERRA` (encerramento). O adaptador lê `DT_NOTIFIC`, rejeita datas ausentes/inválidas e valida se a data pertence ao intervalo oficial domingo–sábado codificado em `SEM_NOT`. `NU_ANO` deve coincidir com o ano civil de `DT_NOTIFIC`; o prefixo de `SEM_NOT` é o ano epidemiológico e pode ser diferente. A regra oficial e os limites de 2024–2026 estão em `docs/CALENDARIO-EPIDEMIOLOGICO-SINAN.md`. O número da semana é conferido contra a convenção do calendário oficial SINAN; não é presumido quando a data ou o ano/semana estiver ausente. `DT_SIN_PRI` e `DT_ENCERRA` não são lidos nem usados como período de referência.

A implementação não calcula a definição ampla de “caso provável”. Dengue e Chikungunya usam classificações finais 10/11/12 e 13, com `CRITERIO=1/2`; `CRITERIO=3` significa “em investigação” e é rejeitado. Zika usa `CLASSI_FIN=1` como confirmado, conforme a Ficha de Notificação/Conclusão vinculada à página oficial de Zika; o código 2 é descartado.

## Código municipal e crosswalk

### Evidência oficial

1. O dicionário SINAN Online de Dengue descreve `ID_MN_RESI` como `char(6)`, tabela de códigos e nomes padronizados pelo IBGE, município de residência do caso. A UF de residência é outro campo (`SG_UF`).
2. A nota técnica do IBGE informa que o código municipal oficial tem sete dígitos: dois da UF, quatro de identificação do município e um dígito verificador. Também informa que códigos de municípios extintos não são atribuídos novamente.
3. A fonte operacional para a tabela corrente é a API oficial IBGE Localidades: `https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome`. O snapshot versionado em `backend/sinan/data/ibge-municipality-crosswalk.json` foi recuperado em `2026-12-17T02:46:31.056Z`: 5.571 linhas oficiais válidas, zero linhas inválidas e zero chaves ambíguas.

### Regra implementada

- A chave SINAN de seis dígitos é comparada exatamente com os seis primeiros dígitos do código IBGE de sete dígitos; o último é o dígito verificador.
- Não há busca aproximada por nome, fuzzy matching ou associação por geografia presumida.
- O crosswalk valida formato, UF codificada e unicidade. Uma chave ambígua é recusada.
- UF de residência divergente do prefixo IBGE é recusada.
- Códigos ausentes, inválidos, desconhecidos, ambíguos, com UF inválida/divergente e crosswalk indisponível têm estados distintos.
- Códigos antigos/descontinuados que não estejam na tabela corrente permanecem não resolvidos; sem uma tabela histórica oficial explícita, não são classificados como município atual nem associados a sucessores.
- Quando o município não é resolvido, a linha não é descartada se a UF de residência for válida: contribui somente para o agregado estadual. A situação e a quantidade são contabilizadas por estado e por código de origem. Os códigos não resolvidos são preservados em metadados privados dos agregados estaduais quando o grupo passa pela supressão; a lista completa não é enviada a `begin_sync`, cujo limite de metadados é 32 KiB. Se não houver município resolvido nem UF válida, a linha é rejeitada por território.
- Quando há associação, os códigos SINAN originais são preservados em `source_metadata.source_municipality_codes` no agregado municipal. Os códigos não resolvidos são apresentados no relatório local do adaptador e, quando aplicável, em `source_metadata` privado dos agregados estaduais. `begin_sync` recebe somente contagens por situação, respeitando o limite SQL de 32 KiB; a lista de códigos não é enviada em seus metadados.
- O snapshot oficial é versionado no repositório. Atualizações podem ser tentadas com `npm run build:ibge-crosswalk`; se a API estiver indisponível ou rate-limited, o script preserva o snapshot existente em vez de sobrescrevê-lo. A rotina de verificação usa o snapshot versionado e registra a versão/data de recuperação.

## Classificação 8 de Zika

A página oficial de Zika vincula o dicionário geral SINAN Net e a Ficha de Notificação/Conclusão. A ficha lista `1 - Confirmado` e `2 - Descartado`, além dos critérios `1 - Laboratorial` e `2 - Clínico-Epidemiológico`. O dicionário geral informa que `CLASSI_FIN` segue o Anexo I e que agravos com investigação devem seguir seu dicionário específico; não há uma entrada de Zika no Anexo I recuperado que defina `8`. Portanto:
- `CLASSI_FIN=1` é contado como confirmado;
- `CLASSI_FIN=2` é descartado;
- `CLASSI_FIN=8` permanece sem interpretação e não é contado;
- valores desconhecidos também são rejeitados e contabilizados por código, sem guardar a linha individual.

## Auditoria dos agregados e leitura incremental

- Cada notificação elegível incrementa `acceptedRecordCount` uma única vez.
- A mesma contagem pode compor um agregado municipal e outro estadual quando o crosswalk resolve o município. O código estadual é o código IBGE numérico de dois dígitos exigido pelo SQL, não a sigla da UF. Esses níveis são rollups sobrepostos e não devem ser somados entre si.
- `sourceRecordCount`, aceitos, rejeitados por motivo, valores de classificação/critério rejeitados, resolução municipal, fallback estadual e grupos suprimidos são reportados separadamente. O adaptador reconcilia, por nível territorial, linhas atribuídas = casos agregados publicados + casos suprimidos.
- Grupos de 1 a 4 são suprimidos antes da saída; somente grupos com pelo menos cinco casos são emitidos. Não são criados zeros para ausência de dados.
- Os agregados representam contagem de notificações com classificação final configurada, não incidência, taxa ou total de casos prováveis. `CRITERIO=3` e códigos de critério desconhecidos são rejeitados e suas quantidades ficam em `rejectedCriterionValues`; classificações rejeitadas (inclusive Zika `8`) ficam em `rejectedClassificationValues`.
- A saída não carrega nomes, CNS, CPF, telefones, datas de nascimento, endereço ou dados demográficos individuais.
- A leitura Parquet seleciona apenas colunas explicitamente aprovadas, incluindo `DT_NOTIFIC` para validação temporal. O montador aguarda todos os blocos de colunas da mesma faixa, rejeita coluna duplicada, faixa incompleta, faixa sobreposta e lacuna; compara o total de linhas às metainformações quando disponível.
- O acumulador é único por arquivo e recebe os blocos sequencialmente; os grupos são atualizados no mesmo mapa, evitando reinicialização/duplicação de contagem entre callbacks.
- ZIP inválido, CRC incorreto, Parquet incompleto e esquema ausente/extra/tipo incompatível falham sem registrar conteúdo da linha.

## Contrato com o núcleo Supabase

A camada `backend/sinan/collectorContract.js` traduz o resultado do adaptador para os argumentos de:

1. `begin_sync`: conjunto, origem, referência, timestamp opcional, chave idempotente SHA-256, contagem esperada e metadados sem PII.
2. `append_sync_batch`: somente os campos aceitos pelo SQL (`reference_year`, `reference_period`, `territory_level`, `territory_code`, `dimensions`, `measures`, `source_metadata`); lotes limitados a 500 linhas e 1 MiB.
3. `validate_sync`: chamado somente após envio de lotes, ou como replay de estado validado.
4. `publish_sync`: chamado somente após validação confirmada.
5. `record_sync_failure`: mensagem fixa, código controlado e apenas a fase da falha; mensagem do provedor não é propagada.

O `source_key` é normalizado para `sinan`, pois o SQL exige identificador minúsculo. O `record_key` SHA-256 de 64 caracteres do adaptador não é enviado ao SQL. O núcleo calcula sua própria chave MD5 de 32 caracteres com base em conjunto, ano, período, território e dimensões. `dataset_key`, `source_key` e `source_reference` são parâmetros da execução, não campos de cada linha. O tradutor também exige município IBGE de sete dígitos, contagem inteira mínima de cinco e valores escalares nas dimensões.

A função `executeSupabaseSyncPlan` recebe um transporte RPC injetado. Os testes usam mocks que reproduzem os nomes, argumentos e sequência dos contratos; não há cliente Supabase, credencial, variável de ambiente ou chamada de rede nesta etapa. Nenhum teste faz escrita real.

## Limitações ainda abertas

- O crosswalk corrente precisa ser gerado a partir da API IBGE no ambiente de validação e revisado; códigos históricos/descontinuados sem tabela oficial histórica permanecem sem correspondência.
- Não foi encontrada documentação oficial específica suficiente para classificar `CLASSI_FIN=8` de Zika.
- Zika continua limitado a `CLASSI_FIN=1`; sua interpretação final precisa de confirmação documental específica.
- `DT_NOTIFIC` é validada e seu ano é comparado com `NU_ANO`; a semana `SEM_NOT` é validada sintaticamente e pelo ano, mas seu número não é recalculado a partir da data. `DT_SIN_PRI` e `DT_ENCERRA` não são lidas.
- Os dados agregados não devem ser apresentados como incidência nem como série de casos prováveis.
- A integração com Supabase continua desativada: nenhuma escrita, credencial ou permissão foi alterada.


## Coletor em modo dry-run

O módulo `backend/sinan/dryRunCollector.js` executa a extração dos cinco ZIPs oficiais (ou arquivos sintéticos locais nos testes), leitura Parquet, adaptadores, agregação, validação temporal, supressão, criação do plano de lotes e simulação de begin/append/validate/publish. A simulação usa um ledger em memória para provar replay idempotente e incremento de versão por dataset; replay de uma sincronização antiga não regride a versão atual. O ledger não é armazenamento persistente.

Comando: `npm run dry-run:sinan`.

A saída contém contagens e motivos de rejeição, reconciliação e estado simulado, sem linhas individuais ou PII. O resultado declara `supabaseWritesEnabled=false` e `realRpcInvocations=0`. Nenhuma variável de ambiente ou credencial Supabase é lida. A integração RPC real permanece separada e não é chamada pelo dry-run.


## Classificações e completude de campos

A saída agora distingue:
- `classificationBreakdown.excluded`: códigos de descarte documentados (Dengue/Chikungunya: `CLASSI_FIN=5`; Zika: `CLASSI_FIN=2`);
- `classificationBreakdown.uninterpreted`: códigos não documentados para o agravo/período, incluindo `CLASSI_FIN=8`;
- `classificationBreakdown.missingOrZero`: classificação ausente ou código zero;
- `criterionBreakdown.underInvestigation`: `CRITERIO=3`, mantido fora dos agregados confirmados;
- `criterionBreakdown.missingOrZero` e `unknown`: critério ausente/zero ou não documentado;
- `missingFieldCounts`: contagem de campos vazios observados em todas as linhas, antes do primeiro motivo de rejeição.

Esses diagnósticos não ampliam os conjuntos de classificações aceitas. A classificação 8 de Zika continua não interpretada: a página específica do agravo direciona ao dicionário geral SINAN Net, mas não apresenta uma regra específica de Zika que atribua significado ao código 8. O dicionário geral enumera códigos 8 como inconclusivos para outros agravos e descreve a atribuição após prazo de investigação; isso não prova que a mesma regra seja válida para Zika. Portanto, o adaptador Zika aceita somente classificação final 1 e não contabiliza 8 como caso confirmado.

Referências oficiais:
- [Dengue/Chikungunya — Dicionário de dados SINAN Online](https://portalsinan.saude.gov.br/images/documentos/Agravos/Dengue/DIC_DADOS_ONLINE.pdf)
- [Zika — página oficial e instrumentos de registro](https://portalsinan.saude.gov.br/zika)
- [SINAN Net — Dicionário de dados, versão 5.0](https://portalsinan.saude.gov.br/images/documentos/Agravos/NINDIV/DIC_DADOS_NET_Not_Individual_rev.pdf)
- [Ficha de Notificação/Conclusão SINAN](https://portalsinan.saude.gov.br/images/documentos/Agravos/NINDIV/Ficha_conclusao_v5.pdf)

## Limite da evidência dos arquivos oficiais

As contagens por arquivo devem ser produzidas novamente pelo comando `npm run verify:sinan` ou `npm run dry-run:sinan` depois de cada alteração do adaptador. A tabela do relatório da etapa anterior é evidência da execução `e7480eb`, não substitui a nova execução com o calendário corrigido.
