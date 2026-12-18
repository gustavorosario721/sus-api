# AcolheSUS — mapa epidemiológico e modos de análise

Data: 18/12/2026

## Objetivo

Unificar a entrada da página em dois modos explícitos — consulta de doença/ano e comparação entre Unidades da Federação — e corrigir o vínculo entre o recorte epidemiológico e o mapa.

## Alterações

### 1. Modos de análise unificados

- Foi adicionado um seletor único entre **Consultar doença e ano** e **Comparar estados**.
- No modo de consulta, permanece o formulário principal existente (doença, ano, abrangência e UF quando aplicável).
- No modo de comparação, o formulário principal é substituído pelo comparador de séries. Doença e ano são filtros comuns; cada série seleciona apenas uma UF. O comparador não oferece Brasil/município porque este fluxo é dedicado à comparação entre estados.
- O mapa permanece na página e recebe o mesmo recorte epidemiológico comum às séries. Na comparação, ele apresenta a distribuição estadual completa da doença e do ano selecionados, enquanto os cartões/gráficos comparam as UFs escolhidas.

### 2. Correção da seleção territorial persistente

A página preservava `mapTerritory`, `nivel` e `uf` ao alterar doença ou ano. Assim, se São Paulo estivesse selecionado, a tela podia continuar enquadrada no território paulista mesmo depois de mudar os filtros. Isso explica um cenário em que o mapa parecia exibir somente São Paulo, independentemente da nova consulta.

Agora, ao alterar doença ou ano, a seleção territorial anterior é limpa e a abrangência retorna para Unidades da Federação, sem manter uma UF residual. A chave de reset também é atualizada para que o componente cartográfico volte à visão nacional.

### 3. Legenda proporcional aos dados

- A legenda deixou de usar percentuais lineares do maior valor, que podiam deixar quase todas as UFs na mesma faixa quando uma delas tinha valor muito alto.
- As quatro faixas de cor agora usam quantis calculados a partir dos valores válidos do recorte. Os limites numéricos exibidos na legenda são recalculados para cada consulta.
- A legenda informa quantas UFs têm valor publicado. Ausência de dado continua visualmente distinta de zero.
- População não determina a cor do mapa de casos prováveis. A população permanece como denominador do indicador de incidência, quando aplicável.

### 4. Integridade dos agregados territoriais

- Os dados do mapa são associados por código IBGE da UF ou pela sigla da UF.
- Quando faltam linhas estaduais, o sistema pode usar soma municipal apenas se a consulta contiver registro para todos os municípios daquela UF e nenhum caso estiver ausente. Uma soma municipal parcial não é apresentada como total estadual.
- O comparador filtra explicitamente doença, ano, nível estadual e UF, evitando misturar registros de outra doença/ano que compartilhem a mesma sigla.

## Testes

- 33 testes focados de epidemiologia, paginação, comparação, agregação do mapa e faixas da legenda: aprovados.
- `node scripts/check-source.mjs`: aprovado.
- Sintaxe JSX dos componentes de epidemiologia e mapa: validada por transpilation TypeScript.
- `npm test`: 255 testes passaram e 7 não puderam iniciar por dependências ausentes no ambiente (`express` e `zod`). Não houve falhas de assertions nesses sete; são erros `ERR_MODULE_NOT_FOUND`.
- O build Vite e a validação visual em navegador não foram executados porque o projeto está sem `node_modules` neste ambiente.

## Escopo operacional

Nenhum deploy, publicação, commit, alteração de banco ou migration foi executado. As mudanças são restritas ao código da aplicação e a este relatório.
