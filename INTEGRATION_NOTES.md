# Notas da integração

Esta pasta usa como base o ZIP `sus-api-main (2).zip` e incorpora as melhorias do ZIP `sus-api-3d-imersivo.zip`.

## Arquivos incorporados/substituídos

- `frontend/src/features/maps/BrazilGeospatialMap.jsx` — experiência imersiva do MapLibre, controles de câmera, qualidade adaptativa e camadas de mapa.
- `frontend/src/features/maps/BrazilGeospatialMap.css` — estilos correspondentes à experiência imersiva.
- `frontend/src/features/maps/tourist3d.js` — geometria turística otimizada e propriedades de modelo enxutas.
- `frontend/src/features/maps/immersive.js` — novo núcleo de configuração, câmera, relevo e qualidade adaptativa.
- `frontend/src/features/maps/immersive.test.js` — testes do núcleo imersivo.
- `package.json` — script `check` atualizado para validar `immersive.js`; dependências e demais scripts da versão-base foram preservados.

## Preservado da versão-base

Os demais arquivos do ZIP `sus-api-main (2).zip` foram mantidos, incluindo backend, integrações, Supabase, migrações, documentação e `TEST_RESULTS.md`.

## Observação sobre validação

A integração de arquivos foi concluída. A validação de sintaxe e os testes disponíveis devem ser executados no ambiente com as dependências instaladas; a inspeção visual no navegador ainda precisa ser realizada.

## Continuidade — 14/12/2026

A integração inicial foi continuada com painel global de acessibilidade, navegação textual do mapa por UF/município, nomes completos das UFs, atribuição OSM nos popups, fallback do DEM e respeito à preferência de movimento reduzido. Veja `docs/RELATORIO-ENTREGA-14-12-2026.md` para escopo e limitações.

Validação nesta rodada: `npm run check` aprovado; 27 testes direcionados aprovados; 202/206 testes da suíte completa aprovados, com quatro testes impossibilitados de iniciar devido à instalação incompleta de `express` e `zod`. `npm run build` não alcançou o Vite e a inspeção visual em navegador continua pendente.
