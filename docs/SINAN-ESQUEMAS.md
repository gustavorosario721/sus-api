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
- Os códigos municipais de seis dígitos não são convertidos para sete dígitos IBGE. A conversão exige um crosswalk validado, ainda não integrado.
- ID_AGRAVO observado: Dengue A90; Chikungunya A92.0 e A920; Zika A92.8 e A928.
- TP_NOT observado: Dengue tem 1.643.213 registros tipo 2 e dois tipo 3; os dois conjuntos Zika e Chikungunya são tipo 2.
- CLASSI_FIN observado: Dengue 10, 11, 12, 8, 0 e vazio; Chikungunya 13, 5, 8, 0 e vazio; Zika 1, 2, 8, 0 e vazio.
- CRITERIO contém códigos 1, 2, 3, 0 e vazio. EVOLUCAO contém códigos 1, 2, 3, 4, 9, 0 e vazio. Os adaptadores não derivam óbitos desses campos nesta etapa.

As páginas oficiais definem casos prováveis de Dengue e Chikungunya como notificações suspeitas exceto descartadas. O dicionário Dengue/Chikungunya documenta CLASSI_FIN=5 como descartado, 10/11/12 para Dengue e 13 para Chikungunya. Para Zika, o dicionário geral do SINAN Net não forneceu, na inspeção realizada, uma tabela específica suficiente para atribuir com segurança todos os códigos observados; por isso o adaptador Zika só conta CLASSI_FIN=1 (confirmado) e não interpreta 8 ou outros valores como prováveis. Isso é deliberadamente conservador.

No Zika, NDUPLIC_N é usado conforme o dicionário SINAN Net: valores 1 e 2 são excluídos da contagem.

## Privacidade observada

Nenhum dos cinco Parquet contém campos de nome do paciente, nome da mãe, CNS, CPF ou telefone. Isso não torna as linhas anônimas: há campos individuais sensíveis, como idade, sexo, gestação, raça/cor, escolaridade, datas de notificação/sintomas/óbito, sinais clínicos e identificadores de unidade notificadora.

O leitor seleciona apenas nove colunas necessárias ao processamento; não carrega os campos demográficos/clínicos individuais para a saída. O adaptador mantém em memória somente contadores por ano, semana e território. A saída contém apenas agregados com no mínimo cinco notificações por grupo. Nenhuma escrita ao Supabase foi integrada.

## Adaptadores implementados

- Dengue: ID_AGRAVO=A90, TP_NOT=2, CLASSI_FIN=10/11/12.
- Chikungunya: ID_AGRAVO=A92.0/A920, TP_NOT=2, CLASSI_FIN=13.
- Zika: ID_AGRAVO=A92.8/A928, TP_NOT=2, CLASSI_FIN=1; duplicidades SINAN Net NDUPLIC_N=1/2 excluídas.
- Ano vem de NU_ANO, nunca do nome do ZIP. Semana vem de SEM_NOT; ano/semana inconsistentes são rejeitados.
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
4. Códigos municipais SINAN de seis dígitos ainda não são convertidos para o código IBGE de sete dígitos.
5. Não existe coletor Render, credencial de escrita, sincronização real ou publicação Supabase nesta etapa.
