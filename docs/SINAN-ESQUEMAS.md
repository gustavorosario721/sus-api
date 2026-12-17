# SINAN — inventário de recursos e limites de esquema

## Recursos oficiais localizados

As URLs abaixo foram confirmadas nas páginas de recursos do Portal de Dados Abertos do SUS. A listagem de anos no catálogo não prova, por si só, que todos os anos tenham recurso Parquet; somente os formatos e URLs explicitamente identificados estão marcados como confirmados.

| Doença | Ano/recurso confirmado | Arquivo | URL |
|---|---:|---|---|
| Dengue | 2025 | `DENGBR25.parquet.zip` | https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Dengue/parquet/DENGBR25.parquet.zip |
| Zika | 2026 | `ZIKABR26.parquet.zip` | https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR26.parquet.zip |
| Zika | 2024 | `ZIKABR24.parquet.zip` | https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Zikavirus/parquet/ZIKABR24.parquet.zip |
| Chikungunya | 2026 | `CHIKBR26.parquet.zip` | https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Chikungunya/parquet/CHIKBR26.parquet.zip |
| Chikungunya | 2025 | `CHIKBR25.parquet.zip` | https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/Chikungunya/parquet/CHIKBR25.parquet.zip |

Catálogos oficiais:
- Dengue: https://dadosabertos.saude.gov.br/dataset/arboviroses-dengue
- Zika: https://dadosabertos.saude.gov.br/dataset/arboviroses-zika-virus
- Chikungunya: https://dadosabertos.saude.gov.br/dataset/arboviroses-febre-de-chikungunya

## Dicionários e mudanças históricas

- Dengue: recurso oficial "Dicionário de dados - Dengue" localizado; o PDF descreve campos de notificação individual. O DATASUS separa explicitamente "Dengue até 2013" e "Dengue de 2014 em diante". A mudança de regime temporal/sistema é confirmada, mas o esquema físico dos Parquet antes/depois de 2014 ainda não foi medido.
- Zika: o catálogo lista "Dicionário de dados - Zika Vírus". A página informa que Zika é registrada no SINAN Net. O PDF e o esquema físico dos arquivos ainda precisam ser obtidos e inspecionados.
- Chikungunya: a página oficial informa uso do SINAN Online e ficha compartilhada com Dengue; o recurso Parquet está listado, mas o PDF específico e o esquema físico ainda precisam ser inspecionados.

## Matriz de esquema — evidência disponível

| Doença/período | Esquema físico | Mudança confirmada | Situação |
|---|---|---|---|
| Dengue 2000–2013 | Não inspecionado | DATASUS publica série histórica separada "até 2013" | Não inferir nomes/tipos |
| Dengue 2014+ | Não inspecionado | Série "de 2014 em diante"; catálogo registra SINAN Online e SINAN Net | Não inferir nomes/tipos |
| Zika 2015–2026 | Não inspecionado | SINAN Net; recursos anuais no catálogo | Sem mapeamento de colunas |
| Chikungunya 2014/2015–2026 | Não inspecionado | SINAN Online; ficha compartilhada com Dengue | Sem mapeamento de colunas |

## Semântica e cautelas epidemiológicas confirmadas

- As páginas oficiais recomendam usar local de residência para cálculo de incidência.
- As bases anuais congeladas podem divergir de painéis recentes da CGARB.
- Para Dengue, casos graves e óbitos exigem filtros específicos de classificação final, critério de confirmação e evolução; este projeto não os presume.
- Para Zika e Chikungunya, casos prováveis excluem notificações descartadas; não aplicar esse critério até validar os códigos e campos de cada versão do esquema.
- A partir de 2020, Espírito Santo utiliza e-SUS Vigilância em Saúde; as páginas do catálogo explicam quais bases SINAN foram consideradas para as arboviroses.

## Limitação operacional desta inspeção

O ambiente de trabalho conseguiu consultar os metadados HTML e os endereços oficiais, mas não conseguiu baixar os arquivos ZIP binários do S3. Portanto, nenhum Parquet foi aberto nesta execução e nenhum nome/tipo/valor de coluna é declarado como empiricamente observado. Não fabricar amostras ou fixtures como se fossem capturas reais.

Antes de habilitar ingestão, baixar os arquivos acima em ambiente de execução autorizado, inspecionar footer/schema e estatísticas por row group, registrar hash SHA-256 e gerar fixtures sintéticas sem PII a partir dos nomes/tipos efetivamente observados.
