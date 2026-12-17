# Calendário epidemiológico SINAN

## Fontes oficiais consultadas

- [Calendário Epidemiológico SINAN 2024](https://portalsinan.saude.gov.br/images/documentos/Calendario/2024.pdf)
- [Calendário Epidemiológico SINAN 2025](https://portalsinan.saude.gov.br/sinan/43-institucional/175-calendario-epidemiologico-2025)
- [Calendário Epidemiológico SINAN 2026](https://portalsinan.saude.gov.br/calendario-epidemiologico)

Os documentos oficiais definem semanas de domingo a sábado. A primeira semana do ano é a que contém a maioria dos dias de janeiro; a última é a que contém a maioria dos dias de dezembro. Exemplos observados nas tabelas oficiais:

| Ano epidemiológico | Semana 1 começa | Última semana | Término |
|---|---|---:|---|
| 2024 | 31/12/2023 | 52 | 28/12/2024 |
| 2025 | 29/12/2024 | 53 | 03/01/2026 |
| 2026 | 04/01/2026 | 52 | 02/01/2027 |

## Interpretação dos campos

- `DT_NOTIFIC`: data de notificação. Seu ano civil não precisa ser igual ao ano epidemiológico.
- `NU_ANO`: ano epidemiológico da notificação, que deve corresponder ao ano codificado em `SEM_NOT`.
- `SEM_NOT`: código de seis dígitos `AAAASS`, ano epidemiológico e semana.

O dicionário SINAN Net descreve `SEM_NOT` como semana epidemiológica preenchida automaticamente a partir de `DT_NOTIFIC` e `NU_ANO` como ano da notificação preenchido pelo sistema. A validação compara a data de notificação com o intervalo oficial domingo–sábado da semana indicada por `SEM_NOT`. Não presume datas ausentes, não transforma ano civil em ano epidemiológico e não aceita semana 53 em anos cujo calendário oficial não a contém.

## Implementação

`backend/sinan/epidemiologicalCalendar.js` implementa a convenção publicada e valida:
- transições entre ano civil e ano epidemiológico;
- semanas 52 e 53 conforme o calendário daquele ano;
- data inválida, ano inválido e semana inexistente;
- divergência entre a data e a semana informada;
- valores Parquet `date32[day]` e datas ISO.

O período publicado permanece o ano de `NU_ANO`/`SEM_NOT`. O ano civil de `DT_NOTIFIC` é usado apenas para localizar a semana epidemiológica. A regra cobre os anos de 2024 a 2026 necessários aos cinco arquivos suportados e calcula limites adjacentes para validar transições. Novas séries devem ter o calendário oficial correspondente verificado antes de ampliar o conjunto de dados.

Validação automatizada desta etapa: `npm run build` e `npm run dry-run:sinan` em runner GitHub Actions; o fluxo de simulação não acessa RPC nem credenciais Supabase.
