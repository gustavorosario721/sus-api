# Integração do módulo de mapas 3D

## Diagnóstico dos arquivos recebidos

A comparação entre `sus-api-mapas-3d` e `sus-api-cmpct` encontrou apenas três diferenças no código da aplicação: a inclusão de `tourist3d.js`, seu teste e uma alteração em `BrazilGeospatialMap.jsx`. O projeto compacto já possuía MapLibre, os limites territoriais 3D, a camada de epidemiologia e o cadastro estático de atrativos turísticos.

Portanto, o módulo do Claude foi integrado como extensão da camada turística existente — não como um segundo mapa ou uma nova infraestrutura.

## O que foi integrado

- Fonte GeoJSON `tourism-models` para as geometrias extrudadas.
- Camada `fill-extrusion` no MapLibre, habilitada apenas no modo 3D.
- Marcadores circulares existentes preservados no modo 2D.
- Alternância pelo controle `Atrativos turísticos 3D · 1 por UF`, ativado por padrão; o Cristo Redentor tem controle próprio e começa ativado.
- Base vertical das miniaturas sincronizada com extrusões territoriais ou epidemiológicas ativas.
- Clique e hover nos modelos 3D, com popup que preserva os metadados e o link de origem OSM.
- Cristo Redentor em destaque independente, com geometria 3D própria (pedestal, túnica, cabeça e braços abertos), marcador 2D alternativo e controle próprio no painel de camadas.
- Elevador Lacerda com modelo 3D próprio em Salvador/BA: duas torres em cotas diferentes, mirantes, volumes art déco e passarela superior.
- Camada turística dos 26 estados + DF ativada por padrão; o usuário ainda pode ocultá-la no painel de camadas.
- Normalização de nomes de municípios para tolerar diferenças de acentuação.
- Descarte de coordenadas inválidas e proteção contra zoom/altura não numéricos.

## O que não foi alterado

Nenhuma rota de API, consulta DEMAS/IBGE, tabela Supabase, autenticação, política RLS, variável de ambiente, dependência ou configuração de implantação foi modificada para esse recurso. Os atrativos continuam sendo referências cartográficas do OpenStreetMap, separados dos dados oficiais de saúde.

## Verificações executadas

- `node --test frontend/src/features/maps/tourist3d.test.js`: 4 testes aprovados.
- `npm run check`: aprovado, incluindo `tourist3d.js`.
- O parser JSX/build Vite ainda não foi executado nesta atualização: a instalação via `npm ci` ultrapassou o limite de execução disponível.
- `npm test`: a suíte completa deverá ser reexecutada com as dependências instaladas; no pacote anterior, 180 testes passaram e 4 ficaram bloqueados por dependências ausentes (`express` e `zod`).
- Build Vite e teste visual em navegador dependem da instalação das dependências e ainda precisam ser confirmados nesta versão atualizada.

## Limites do recurso

As miniaturas são símbolos 3D genéricos definidos por categoria; não são réplicas arquitetônicas dos locais. O cadastro contém um atrativo por UF e não representa um inventário completo. A validação local verifica estrutura, coordenadas e formato dos links, mas não confirma em tempo real que cada objeto OSM continua disponível.
