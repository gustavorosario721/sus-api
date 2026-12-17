# SINAN — inspeção empírica dos Parquet e esquemas suportados

## Resultado dos downloads oficiais

Os cinco recursos documentados foram baixados integralmente em runner temporário gratuito do GitHub Actions. Nenhum ZIP ou microdado foi adicionado ao Git. Para todos os cinco arquivos:

- DNS resolveu o host s3.sa-east-1.amazonaws.com.
- HTTPS/HEAD retornou HTTP 200.
- Não houve redirecionamento para outro host ou URL.
- Requisição parcial Range: bytes=0-4095 retornou HTTP 206 e Content-Range correto.
- Os primeiros quatro bytes foram 50 4b 03 04 (assinatura ZIP).
- zipfile.testzip() confirmou integridade do ZIP e o conteúdo Parquet foi aberto com PyArrow 26.0.1.
- Os arquivos continham exatamente um membro .parquet.

| Recurso | DNS observado | Bytes ZIP | Linhas Parquet | Colunas | Row groups | SHA-256 |
|---|---|---:|---:|---:|---:|---|
| Dengue 2025 | 3.5.234.139 | 42.045.711 | 1.643.215 | 121 | 4 | e3befc520605ba7ffaf0f98464cd0d9dc5344e077638662c64345606e37c3a6d |
| Zika 2024 | 3.5.232.100 | 528.648 | 34.006 | 38 | 1 | ea4da5c57dd87e62f0431ae1c5e19546c8ff8676200e675b244b28cd3c7c5c1e |
| Zika 2026 | 52.95.163.108 | 307.168 | 15.298 | 38 | 1 | e24a71d271aeded7c938945de78a7705ce57680acd78a4d6ca66dac468dd6e84 |
| Chikungunya 2025 | 3.5.233.40 | 6.165.467 | 253.753 | 122 | 1 | 2c498c24ccfd8cfd12ade13e2db6d41bb0cf5f7e261f593a38a65f19ea55c528 |
| Chikungunya 2026 | 3.5.232.198 | 3.720.875 | 152.678 | 122 | 1 | 79341a26fa1b961ffbf81cb421db265df05aac2dcca50f5ec7165b1b07e4f59b |

URLs efetivamente testadas:

- https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Dengue/parquet/DENGBR25.parquet.zip
- https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR24.parquet.zip
- https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR26.parquet.zip
- https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Chikungunya/parquet/CHIKBR25.parquet.zip
- https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Chikungunya/parquet/CHIKBR26.parquet.zip

**Causa do bloqueio anterior:** o container original falhava na resolução DNS antes de abrir a conexão HTTPS. O runner GitHub Actions resolveu os mesmos hosts e concluiu os downloads. Os recursos oficiais não estavam indisponíveis.

## Esquemas físicos identificados

| Doença/versão | Colunas | Compatibilidade observada |
|---|---:|---|
| Dengue 2025 | 121 | Primeiro esquema suportado para Dengue |
| Chikungunya 2025 | 122 | Igual a Chikungunya 2026 |
| Chikungunya 2026 | 122 | Igual a Chikungunya 2025 |
| Zika 2024 | 38 | Igual a Zika 2026 |
| Zika 2026 | 38 | Igual a Zika 2024 |

Os esquemas completos, nomes e tipos inspecionados estão declarados em backend/sinan/schemas.js. Os tipos físicos/Arrow observados são:

- Colunas textuais: string.
- NU_IDADE_N: int64.
- Datas: date32[day].

Datas Dengue/Chikungunya: DT_NOTIFIC, DT_SIN_PRI, DT_INVEST, DT_CHIK_S1, DT_CHIK_S2, DT_PRNT, DT_SORO, DT_NS1, DT_VIRAL, DT_PCR, DT_INTERNA, DT_OBITO, DT_ENCERRA, DT_ALRM, DT_GRAV, DT_DIGITA.

Datas Zika: DT_NOTIFIC, DT_SIN_PRI, DT_INVEST, DT_OBITO, DT_ENCERRA, DT_DIGITA.

As validações rejeitam colunas ausentes, extras, duplicadas, tipos diferentes e versões ainda não inspecionadas. Não há inferência automática de compatibilidade para anos não listados.

## Valores observados e semântica

Os perfis de valores foram calculados por coluna, sem exportar linhas individuais.

- NU_ANO e SEM_NOT são textuais. SEM_NOT aparece no formato de seis dígitos AAAASS (ano + semana epidemiológica).
- Os arquivos não representam necessariamente apenas o ano do nome. Dengue 2025 contém NU_ANO=2024 (2.282 registros), 2025 (1.633.875) e 2026 (7.058). Chikungunya 2025 contém 2024 (200), 2025 (251.358) e 2026 (2.195). Zika 2024 e 2026 contêm somente seus respectivos anos.
- ID_MN_RESI contém códigos municipais SINAN de seis dígitos; SG_UF contém códigos numéricos IBGE de UF. ID_MUNICIP é município de notificação e SG_UF_NOT é UF de notificação. A agregação usa residência (ID_MN_RESI e SG_UF), conforme recomendação oficial.
- Os códigos municipais SINAN de seis dígitos são convertidos para sete dígitos IBGE somente pelo crosswalk oficial versionado em `backend/sinan/data/ibge-municipality-crosswalk.json`; códigos não resolvidos não recebem associação presumida.
- ID_AGRAVO observado: Dengue A90; Chikungunya A92.0 e A920; Zika A92.8 e A928.
- TP_NOT observado: Dengue tem 1.643.213 registros tipo 2 e dois tipo 3; os dois conjuntos Zika e Chikungunya são tipo 2.
- CLASSI_FIN observado: Dengue 10, 11, 12, 8, 0 e vazio; Chikungunya 13, 5, 8, 0 e vazio; Zika 1, 2, 8, 0 e vazio.
- CRITERIO contém códigos 1, 2, 3, 0 e vazio. EVOLUCAO contém códigos 1, 2, 3, 4, 9, 0 e vazio. Os adaptadores não derivam óbitos desses campos nesta etapa.

A implementação não calcula a definição ampla de “caso provável”. Dengue/Chikungunya também exigem CRITERIO=1 (laboratorial) ou 2 (clínico-epidemiológico); CRITERIO=3 (em investigação) é rejeitado da contagem confirmada. Dengue usa as classificações finais 10/11/12 e Chikungunya usa 13, conforme o dicionário SINAN Online; portanto, o escopo emitido é classificação final confirmada, não o conjunto de todas as suspeitas não descartadas. Zika usa CLASSI_FIN=1 como confirmado e 2 como descartado, conforme a Ficha de Notificação/Conclusão vinculada à página oficial da doença. O código 8 não aparece na ficha nem possui entrada específica de Zika no Anexo I recuperado; permanece sem interpretação e fora da contagem.

NDUPLIC_N segue a semântica documentada pelo SINAN: 1 significa “não é duplicidade (não listar)” e permanece na contagem; 2 significa “duplicidade (não contar)” e é excluído. A regra foi aplicada aos três adaptadores. Os valores de CRITERIO e CLASSI_FIN rejeitados são contabilizados por código, sem persistir as linhas.

## Privacidade observada

Nenhum dos cinco Parquet contém campos de nome do paciente, nome da mãe, CNS, CPF ou telefone. Isso não torna as linhas anônimas: há campos individuais sensíveis, como idade, sexo, gestação, raça/cor, escolaridade, datas de notificação/sintomas/óbito, sinais clínicos e identificadores de unidade notificadora.

O leitor seleciona apenas dez colunas necessárias ao processamento (incluindo `DT_NOTIFIC` para validar o ano da notificação); não carrega os campos demográficos/clínicos individuais para a saída. O adaptador mantém em memória somente contadores por ano, semana e território. A saída contém apenas agregados com no mínimo cinco notificações por grupo. Nenhuma escrita ao Supabase foi integrada.

## Adaptadores implementados

- Dengue: ID_AGRAVO=A90, TP_NOT=2, CLASSI_FIN=10/11/12; NDUPLIC_N=2 excluído.
- Chikungunya: ID_AGRAVO=A92.0/A920, TP_NOT=2, CLASSI_FIN=13; NDUPLIC_N=2 excluído.
- Zika: ID_AGRAVO=A92.8/A928, TP_NOT=2, somente CLASSI_FIN=1; NDUPLIC_N=2 excluído e NDUPLIC_N=1 mantido.
- Ano epidemiológico vem do prefixo de SEM_NOT, nunca do nome do ZIP. NU_ANO deve coincidir com o ano civil de DT_NOTIFIC; SEM_NOT é validado contra o calendário oficial SINAN (domingo–sábado) e a data deve cair no intervalo daquela semana. Ver `docs/CALENDARIO-EPIDEMIOLOGICO-SINAN.md`.
- Território vem do município/UF de residência; a saída mantém o código SINAN de seis dígitos.
- Agregação semanal municipal e estadual, com supressão mínima de cinco.
- Leitura Parquet incremental por row group/colunas selecionadas, sem materializar o conjunto completo de registros.

## Resultado da execução dos adaptadores nos cinco recursos oficiais

A validação funcional executou o leitor Node/Hyparquet nos cinco ZIPs oficiais, em runner temporário, sem enviar microdados ao repositório ou ao Supabase.

| Recurso | Linhas lidas | Linhas aceitas após filtros | Grupos agregados publicados |
|---|---:|---:|---:|
| Dengue 2025 | 1.643.215 | 1.478.837 | 29.183 |
| Chikungunya 2025 | 253.753 | 110.291 | 4.158 |
| Chikungunya 2026 | 152.678 | 62.528 | 2.194 |
| Zika 2024 | 34.006 | 1.897 | 176 |
| Zika 2026 | 15.298 | 736 | 52 |

As linhas aceitas passaram pela classificação documentada, tipo de notificação, ano/semana e validação territorial. Grupos abaixo de cinco foram suprimidos. Os números são contagens de notificações qualificadas e grupos agregados, não incidência nem prova de equivalência com o DEMAS. O resultado não foi publicado no Supabase.

## Dicionários oficiais consultados

- Catálogo Dengue: https://dadosabertos.saude.gov.br/dataset/arboviroses-dengue
- Catálogo Zika: https://dadosabertos.saude.gov.br/dataset/arboviroses-zika-virus
- Catálogo Chikungunya: https://dadosabertos.saude.gov.br/dataset/arboviroses-febre-de-chikungunya
- Dicionário SINAN Online Dengue/Chikungunya: https://portalsinan.saude.gov.br/images/documentos/Agravos/Dengue/DIC_DADOS_ONLINE.pdf
- Dicionário geral SINAN Net: https://portalsinan.saude.gov.br/images/documentos/Agravos/NINDIV/DIC_DADOS_NET_Not_Individual_rev.pdf

## Limitações ainda reais

1. Dengue só tem esquema 2025 inspecionado; esquemas históricos e anos posteriores não são aceitos pelo validador.
2. Chikungunya só suporta os esquemas 2025 e 2026 inspecionados.
3. Zika só suporta 2024 e 2026; a classificação 8 permanece fora da contagem até documentação específica.
4. O snapshot oficial IBGE cobre 5.571 códigos municipais atuais; códigos desconhecidos, ausentes, ambíguos ou com UF divergente não recebem conversão presumida e ficam em fallback estadual quando possível.
5. Não existe coletor Render, credencial de escrita, sincronização real ou publicação Supabase nesta etapa.


## Qualidade epidemiológica e contrato do coletor

A revisão complementar está registrada em `docs/QUALIDADE-EPIDEMIOLOGICA-COLETOR.md`. `DT_NOTIFIC` é validada e seu ano deve coincidir com `NU_ANO`; `SEM_NOT` é validada quanto ao formato e ano. `DT_SIN_PRI` e `DT_ENCERRA` não são usados como período de referência. O código municipal SINAN de seis dígitos só será emitido como território municipal após correspondência exata com código IBGE de sete dígitos. Sem crosswalk, o adaptador mantém apenas o nível estadual e contabiliza a pendência. Dengue/Chikungunya exigem `CRITERIO=1/2`; `CRITERIO=3` (em investigação) é excluído. Zika conta `CLASSI_FIN=1` como confirmado, mas a classificação 8 permanece sem interpretação. A camada de integração traduz o agregado ao contrato SQL e deixa de enviar a chave SHA-256 interna, pois o banco calcula sua própria chave MD5 de 32 caracteres.
