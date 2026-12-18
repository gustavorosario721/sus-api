# Mapa epidemiológico 2D

A rota /mapa apresenta os agregados anuais do SINAN em malhas oficiais do IBGE. A tela permite consultar dengue, chikungunya ou Zika por ano, UF ou município, buscar territórios por nome, sigla ou código IBGE, inspecionar valores e exportar a tabela.

As geometrias municipais são carregadas sob demanda. A consulta pode abranger todos os municípios do Brasil ou uma UF. O cliente percorre as páginas da API antes de calcular totais, preparar os valores de mapa e apresentar a tabela localmente paginada.

## Camadas e valores

- Preenchimentos usam apenas casos prováveis publicados; notificações não os substituem.
- Casos confirmados, descartados e notificações permanecem separados.
- Estado, região e município sem valor recebem estilo de ausência e a legenda identifica isso. Ausência não significa zero.
- O mapa não usa pontos individuais de pacientes.
- A cor representa contagem publicada. Incidência exige população compatível e permanece indisponível sem esse denominador.

## Busca e comparação

A busca territorial usa o proxy GET /api/geo/busca para consultar nomes e códigos no IBGE. A seleção não depende de escolher primeiro uma região. Comparações territoriais oferecem mapas 2D lado a lado em grade; a seleção é livre e a galeria pagina os mapas para manter o desempenho.

O projeto removeu da navegação do usuário os módulos geográficos tridimensionais e turísticos. O mapa epidemiológico e os mapas comparativos são 2D.

## Aperfeiçoamentos de legibilidade e navegação territorial

- A busca apresenta sugestões enquanto o usuário digita e identifica cada resultado como município ou UF, exibindo também estado, sigla, região e código IBGE.
- A navegação por teclado permite percorrer as sugestões com as setas e selecionar com Enter; a busca aceita nomes sem acentuação e códigos IBGE.
- O mapa combina malhas oficiais do IBGE com uma base cartográfica de contexto OpenStreetMap/CARTO, cuja atribuição permanece visível no mapa.
- O enquadramento aproxima automaticamente o território escolhido, com ações para reenquadrar a seleção ou retornar à visão nacional.
- O hover realça limites e apresenta nome, UF e região; o clique mantém o detalhamento do indicador.
- A legenda usa o máximo do recorte atual, inclusive quando a visualização está em nível municipal.
- A malha exata do município é exigida na seleção; o mapa não substitui silenciosamente o território escolhido por outra feição.
