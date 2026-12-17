# Auditoria do crosswalk municipal histórico SINAN–IBGE

## Situação do snapshot atual

O snapshot versionado em `backend/sinan/data/ibge-municipality-crosswalk.json` contém a lista atual de municípios obtida da API oficial de Localidades do IBGE. A execução de validação registrou 5.571 códigos municipais atuais, sem chave ambígua no recorte consultado.

Fonte atual: [API de Localidades do IBGE](https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome).

## Evidência histórica consultada

O IBGE publica a [Evolução da Divisão Territorial do Brasil 1872–2010 e notas técnicas](https://geoftp.ibge.gov.br/organizacao_do_territorio/estrutura_territorial/evolucao_da_divisao_territorial_do_brasil/evolucao_da_divisao_territorial_do_brasil_1872_2010/notas_tecnicas.pdf). As notas explicam que:
- o código municipal IBGE atual tem sete dígitos, com UF nos dois primeiros e dígito verificador no último;
- o sistema atual de codificação foi implantado entre 1970 e 1980;
- códigos de municípios extintos não são atribuídos a outros municípios;
- municípios que mudaram de UF receberam novos códigos;
- para municípios extintos antes da implantação do sistema, foram criados códigos históricos específicos;
- a genealogia territorial pode envolver anexação, desmembramento ou mais de um município de origem.

A documentação é evidência de que códigos antigos podem ser históricos, mas não autoriza converter todo código desconhecido para um município atual. Um município extinto pode ter sido incorporado por um ou vários municípios; uma correspondência baseada apenas em nome seria insegura.

## Decisão desta etapa

Nenhuma correspondência histórica foi adicionada automaticamente. Não há tabela oficial versionada e validada, no repositório, que prove uma equivalência unívoca entre cada código SINAN não resolvido e um município atual.

Os códigos de seis dígitos originais permanecem preservados nos metadados privados dos agregados quando há código informado; quando o campo está ausente, o estado de fallback registra explicitamente `status: missing` e `source_code: (missing)`. Os casos não resolvidos continuam identificados como `unknown`, `uf_mismatch`, `missing` ou outro status técnico; não recebem município por semelhança de nome.

## Pendências encontradas na última evidência oficial reprocessada

Os números abaixo são apenas a linha de base histórica do artefato `e7480eb`, anterior à correção do calendário epidemiológico desta entrega. Eles não representam a nova contagem após a validação correta de `NU_ANO` civil e `SEM_NOT` epidemiológico; use o artefato `dry-run` da execução final desta etapa para os totais atualizados.

| Arquivo | Município resolvido | UF divergente | Código desconhecido | Código ausente | Sem UF e sem município (rejeitado) |
|---|---:|---:|---:|---:|---:|
| Dengue 2025 | 1.469.522 | 16 | 3 | 5 | 0 |
| Chikungunya 2025 | 108.787 | 0 | 0 | 1 | 0 |
| Chikungunya 2026 | 61.780 | 0 | 0 | 0 | 0 |
| Zika 2024 | 1.868 | 0 | 1 | 1 | 1 |
| Zika 2026 | 717 | 0 | 0 | 0 | 0 |

Os registros sem município mas com UF válida foram agregados apenas no nível estadual e identificados como fallback estadual, sem inventar código municipal. O único registro Zika 2024 sem município e sem UF foi rejeitado por ausência de território. As agregações estadual e municipal são níveis distintos de publicação e não devem ser somadas como conjuntos disjuntos.

## Próximo passo histórico

Para resolver os casos restantes, é necessário obter e versionar a tabela oficial completa de genealogia/códigos históricos, relacionar o código original e o período de validade, e provar que a relação é unívoca. Casos com anexação múltipla, mudança de UF ou origem territorial composta devem permanecer sem associação municipal. Até essa prova, o snapshot atual permanece intacto.
