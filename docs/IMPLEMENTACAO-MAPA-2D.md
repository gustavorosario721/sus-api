# AcolheSUS — melhorias do mapa epidemiológico 2D

## Escopo

Esta atualização concentra-se no mapa epidemiológico da página **Epidemiologia anual**. A visualização utiliza React Leaflet e geometrias vetoriais GeoJSON do IBGE. Não foi introduzida uma nova biblioteca de mapas nem uma camada 3D nesta experiência.

A infraestrutura existente foi preservada: React, Node.js, Supabase e serviços oficiais do IBGE. Os arquivos de outras funcionalidades não relacionados ao mapa foram mantidos.

## Melhorias aplicadas

- A seleção de região, UF e município atualiza o recorte territorial exibido nos indicadores, tabelas, comparativos e infográficos da página.
- Ao selecionar um município, os demais polígonos municipais da UF continuam visíveis; o município escolhido recebe destaque e enquadramento.
- O enquadramento do mapa evita executar `fitBounds` repetidamente durante re-renderizações sem mudança de território.
- A busca territorial oferece correspondências de região, estado, sigla, nome municipal e código IBGE.
- A busca por código municipal legado de seis dígitos é resolvida por prefixo do identificador oficial de sete dígitos retornado pelo IBGE. Nenhum dígito verificador é inventado.
- As geometrias municipais carregadas por UF são mantidas em cache na sessão do componente.
- Respostas de buscas e carregamentos antigos são descartadas quando uma seleção mais recente é feita.
- A limpeza da seleção sincroniza o mapa e o recorte da página.
- Totais regionais somam os valores publicados disponíveis e informam quantas UFs contribuíram para o total; valores parciais não são apresentados como cobertura completa.
- A camada de mapa desta página não utiliza tiles externos: os territórios são desenhados diretamente a partir do GeoJSON.
- A ausência de um valor continua sendo representada como ausência de dado, não como zero.

## Arquivos principais

- `frontend/src/features/maps/EpidemiologicalMap2D.jsx`
- `frontend/src/features/maps/territorySearch.js`
- `frontend/src/features/maps/territorySearch.test.js`
- `frontend/src/features/maps/territoryScope.js`
- `frontend/src/features/maps/territoryScope.test.js`
- `frontend/src/features/epidemiology/AnnualEpidemiologyPage.jsx`
- `frontend/src/experience-overhaul.css`
- `backend/app.js`
- `backend/geoMunicipal.js`
- `backend/geoMunicipal.test.js`

## Verificações realizadas

- `npm run check`: aprovado; sintaxe Node.js verificada em 99 arquivos.
- Testes direcionados: 17 aprovados, 0 falhas, cobrindo busca territorial, seleção/região, agregação parcial e códigos municipais de seis e sete dígitos.
- Sintaxe JSX verificada nos dois componentes React modificados.

## Limitação desta validação

A instalação das dependências não foi concluída neste ambiente por indisponibilidade de acesso ao registry do npm. Por isso, o build Vite e a interação visual em navegador não foram executados aqui. Após instalar as dependências no ambiente local, execute `npm ci` e `npm run build` para completar a validação de produção.
