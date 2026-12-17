# Inteligência epidemiológica — acolheSUS

Este documento descreve os módulos adicionados à página **Análises / Infográficos**. Eles reaproveitam a consulta e o resultado oficiais já carregados pelo explorador; não criam uma segunda API ou uma base paralela.

## Módulos disponíveis

### 1. Atlas Epidemiológico

- Reaproveita o mapa territorial já existente e as malhas administrativas servidas pela integração IBGE.
- Exibe camadas a partir dos registros agregados entregues pela consulta ativa.
- Permite selecionar uma UF e, quando a malha municipal é carregada, selecionar um município.
- Mostra nome, código territorial e contagem que consta na resposta consultada.
- Permite promover a seleção do mapa para o Benchmark.
- A legenda e a nota metodológica deixam explícito que contagem na página não equivale a incidência, risco ou taxa populacional.

### 2. Calendário Epidemiológico

- Usa `NU_SEMANA` ou campos equivalentes apenas quando a base os entrega e a semana está no intervalo 1–53.
- No perfil público de arboviroses, a semana passa pelo mesmo limiar de privacidade mínimo de cinco registros.
- Mostra matriz anual por semana epidemiológica quando disponível.
- Se a fonte não entrega semana, pode mostrar matriz mensal apenas quando ano e mês estão nos dados reconhecidos. A interface identifica essa alternativa como mensal, não como calendário semanal.
- A seleção de uma célula exibe valor, participação no total divulgado do ano e proveniência. Células ausentes/suprimidas não viram zero.

### 3. Benchmark Territorial

- Compara até seis territórios encontrados nos registros recebidos: regiões, UFs ou municípios.
- Oferece valores absolutos, participação dentro do grupo selecionado, ranking, tabela analítica e série anual comparativa quando há período reconhecido.
- Permite promover uma UF ou município selecionado no Atlas.
- Não calcula taxa por 100 mil habitantes sem um denominador populacional oficial compatível com território e ano. A interface informa essa limitação em vez de usar um denominador arbitrário.

### 4. Observatório da Qualidade

- Exibe status da integração, escopo de páginas lidas, data da consulta, competência da fonte, cache e nota de cobertura.
- Para a agregação pública de arboviroses, apresenta completude de campos calculada antes da agregação, sem expor linhas individuais.
- Contagens positivas inferiores ao limiar de privacidade são suprimidas; seus percentuais não são estimados.
- Dimensões não disponíveis são identificadas como indisponíveis, não como completude zero.

### 5. Radar de Tendências

- Usa a série anual efetivamente calculada pelo backend para o recorte consultado.
- Apresenta diferença absoluta e percentual entre os dois últimos anos disponíveis, média móvel descritiva de três observações, inclinação linear e tabela interanual.
- Sinaliza consulta parcial e alerta que o ano mais recente pode não estar completo.
- Não confirma surtos, epidemias ou causalidade, não emite alerta oficial e não produz previsão.

## Dados, privacidade e limitações conhecidas

- Os módulos usam o mesmo recurso, filtros e resultado carregado na página de Análises. Trocar a aba preserva a consulta ativa.
- As séries representam o conjunto efetivamente recebido e analisado, não necessariamente o total nacional. A cobertura de páginas e a competência continuam visíveis.
- A consulta pública de arboviroses neste projeto possui agregação por ano/município e só expõe dimensões permitidas pelo perfil de privacidade. A semana epidemiológica só aparece quando o próprio endpoint a fornece.
- SRAG segue bloqueada no catálogo público do projeto enquanto a revisão de privacidade não autorizar sua exposição. O módulo não contorna essa restrição.
- Ainda não existe denominador populacional IBGE sincronizado no mesmo pipeline para todas as doenças, anos e municípios; portanto, taxas populacionais não são calculadas nesta entrega.
- As contagens por qualidade de campo também obedecem ao limiar mínimo de privacidade configurado (nunca inferior a cinco).
- A análise estatística é descritiva. Não substitui avaliação epidemiológica, validação de séries ou comunicação oficial das autoridades sanitárias.

## Validação

Foram adicionados testes para semanas epidemiológicas válidas/inválidas, agregação semanal e supressão abaixo do limiar mínimo. A validação integral de frontend/build depende da instalação completa das dependências definidas no `package-lock.json`.

## Fronteira desta entrega

Esta é uma primeira implementação integrada, não a conclusão de todo o escopo do documento de requisitos. Permanecem pendentes, antes de chamar o acolheSUS de plataforma epidemiológica completa:

- Seleção de macrorregião diretamente no mapa e aplicação automática do território selecionado como filtro global de todas as séries.
- Camadas independentes por doença/indicador e modos cartográficos de percentual e taxa, além da contagem já apresentada.
- Busca/seleção de qualquer conjunto arbitrário de municípios com consulta própria ao backend; o Benchmark atual limita-se aos territórios que aparecem no resultado carregado.
- Denominadores oficiais do IBGE sincronizados por município e ano para taxas por 100 mil habitantes.
- Painel de qualidade campo a campo para todas as fontes, mapa de cobertura territorial e datas oficiais de atualização do provedor quando publicadas.
- Radar com detecção formal de pontos de mudança, z-score/intervalos, ocorrências territoriais e investigação entre municípios vizinhos. A entrega atual é uma leitura descritiva anual, sem inferência.
- Teste de interface em navegador e build de produção. O ambiente desta execução recebeu `node_modules` incompleto; `npm ci` excedeu o limite de execução, e o comando de build parou nos testes que importam `express`. A sintaxe JSX/CSS foi verificada separadamente, mas isso não substitui o build Vite.

Esses itens não são simulados na interface. Quando faltam dados, denominadores ou suporte da fonte, o módulo informa a indisponibilidade e preserva a distinção entre zero, ausência e supressão.
