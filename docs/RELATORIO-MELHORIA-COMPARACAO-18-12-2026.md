# AcolheSUS — melhoria da comparação epidemiológica

Data: 18/12/2026

## Objetivo

Reformular a apresentação dos resultados comparativos para melhorar legibilidade, hierarquia visual e interpretação dos indicadores, além de reforçar a validação dos dados que alimentam os gráficos.

## Alterações implementadas

- Nova folha de estilos `frontend/src/features/epidemiology/annual-comparison.css`, com tipografia ampliada, cartões de série, legendas legíveis, controles maiores, tabela com melhor contraste e adaptação para telas menores.
- `AnnualComparisonPanel.jsx` passou a apresentar cartões numéricos por série, legenda explícita e consistente por série, gráfico horizontal com rótulos maiores, tooltip contextual e tabela detalhada.
- A paleta do gráfico diferencia cada série individualmente, inclusive quando duas séries representam a mesma doença em anos ou territórios distintos.
- Alertas de cautela para 2026 parcial, comparações entre doenças e escalas territoriais diferentes.
- A tabela diferencia ausência de registros, campos de casos ausentes e denominadores populacionais indisponíveis.
- `annualComparison.js` filtra explicitamente doença e ano antes de agregar, impedindo que registros fora da combinação solicitada contaminem o resultado.
- Casos prováveis deixam de ser totalizados quando qualquer território do recorte não possui esse campo publicado.
- População nula ou igual a zero é considerada denominador inválido; incidência permanece indisponível nesses casos.
- Valores zero publicados continuam sendo preservados.

## Arquivos modificados

- `frontend/src/features/epidemiology/AnnualComparisonPanel.jsx`
- `frontend/src/features/epidemiology/annual-comparison.css` (novo)
- `frontend/src/features/epidemiology/annualComparison.js`
- `frontend/src/features/epidemiology/annualComparison.test.js`

## Testes

Executado com sucesso:

```sh
node --test frontend/src/features/epidemiology/annualComparison.test.js \
  frontend/src/features/epidemiology/annualChartData.test.js \
  frontend/src/features/epidemiology/annualPagination.test.js
```

Resultado: 26 testes aprovados.

Executado com sucesso:

```sh
node scripts/check-source.mjs
```

Resultado: sintaxe Node.js validada em 102 arquivos `.js`/`.mjs`/`.cjs`.

A suíte completa `npm test` foi iniciada: 248 testes passaram e 7 falharam por dependências ausentes (`express` e `zod`), pois `node_modules` não está disponível neste ambiente. O build Vite não foi executado pela mesma limitação de dependências. A sintaxe JSX e a renderização visual em navegador também não puderam ser verificadas com bundler/browser neste ambiente.

## Integridade dos dados

- A comparação continua consumindo o endpoint anual existente e percorre todas as páginas por `fetchCompleteAnnualPages`.
- Brasil continua sendo agregado a partir das UFs retornadas.
- Incidência continua sendo calculada por soma dos casos dividida pela soma da população válida do mesmo recorte, multiplicada por 100 mil.
- Não há preenchimento artificial de ausências com zero nem interpolação populacional.

## Limitações

A validação de build e inspeção visual real dependem da instalação das dependências do projeto e de execução em navegador. Nenhum deploy, alteração no banco, migration ou publicação externa foi realizado.
