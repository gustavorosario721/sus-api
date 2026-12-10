# Marcadores turísticos 3D no mapa geográfico

## Integração

A camada é parte do `BrazilGeospatialMap` e reutiliza o cadastro `TOURIST_ATTRACTIONS` já existente. Não cria endpoints, não consulta a API do SUS e não altera dados epidemiológicos ou estabelecimentos de saúde.

- **Modo 2D:** os atrativos aparecem como marcadores circulares por categoria.
- **Modo 3D:** os círculos são substituídos por miniaturas extrudadas simbólicas, geradas em GeoJSON e renderizadas pelo MapLibre GL. A camada dos atrativos começa ativada para exibir a cobertura nacional sem configuração adicional.
- **Controle:** `Cristo Redentor · modelo 3D` aparece como destaque independente e começa ativado; `Atrativos turísticos 3D · 1 por UF` começa ativado; pode ser desligado separadamente do Cristo Redentor.
- **Cristo Redentor:** recebe uma geometria cartográfica própria com pedestal, túnica, cabeça e braços abertos, usando a referência OSM no Corcovado (Rio de Janeiro/RJ). No modo 2D, é representado por um marcador distinto.
- **Elevador Lacerda:** recebe uma geometria própria com duas torres em cotas diferentes, volumes superiores em estilo art déco, mirantes e passarela de ligação. Usa o objeto OSM `way/59224731`, em Salvador/BA.
- **Seleção:** clicar no modelo ou marcador abre o nome, município, UF, categoria e o link do objeto de origem.
- **Base:** 27 referências do OpenStreetMap, uma por UF (26 estados e Distrito Federal), com atribuição OSM/ODbL. A camada fica visível por padrão e pode ser desligada no painel.

## Precisão e limites

As miniaturas por categoria são ícones tridimensionais simbólicos. O Cristo Redentor e o Elevador Lacerda usam geometrias específicas reconhecíveis, mas continuam sendo representações cartográficas estilizadas, não réplicas escultóricas ou arquitetônicas de precisão. Nenhum desses modelos é dado oficial de saúde. A lista é um subconjunto ilustrativo de um atrativo por UF, não um inventário turístico completo.

A altura da miniatura acompanha a extrusão territorial visível (limite estadual ou municipal; ou concentração de registros quando essa camada está ativa). A geometria é recalculada ao final do zoom para manter dimensões legíveis na tela. Coordenadas inválidas são descartadas pelo gerador.

## Arquivos

- `frontend/src/features/maps/tourist3d.js`: conversão do cadastro em polígonos GeoJSON extrudados e geometrias especiais do Cristo Redentor e do Elevador Lacerda.
- `frontend/src/features/maps/tourist3d.test.js`: validação do cadastro, geometria, alturas e coordenadas inválidas.
- `frontend/src/features/maps/BrazilGeospatialMap.jsx`: fonte, layer, visibilidade 2D/3D, posicionamento da base, clique e hover.
