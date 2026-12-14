# Relatório de entrega — acolheSUS

**Data:** 14/12/2026  
**Base:** `sus-api-main (2).zip`, com a integração prévia das melhorias de `sus-api-3d-imersivo.zip` e esta rodada de continuidade.  
**Escopo:** melhorias incrementais sem reconstruir a aplicação e sem alterar contratos de backend, API, banco ou autenticação.

## 1. Arquivos modificados nesta rodada

| Arquivo | Alteração |
|---|---|
| `frontend/src/App.jsx` | Inclui o painel de acessibilidade no cabeçalho e também nas telas de autenticação/carregamento. |
| `frontend/src/components/AccessibilityPanel.jsx` | Novo painel global com preferências persistidas em `localStorage`, controles semânticos, anúncio de mudanças e restauração do padrão. |
| `frontend/src/experience-overhaul.css` | Estilos para o painel; escala tipográfica; alto contraste; leitura simplificada; alvos ampliados; redução de movimento; tratamento responsivo. |
| `frontend/src/features/maps/BrazilGeospatialMap.jsx` | Nomes completos das UFs na camada de rótulos; navegação textual por UF e município; interrupção de órbita/tour quando movimento reduzido é ativado; fallback informativo quando o DEM falha; fonte e atribuição dos atrativos nos popups. |
| `frontend/src/features/maps/BrazilGeospatialMap.css` | Estilos da alternativa textual e do estado de fallback do relevo. |
| `frontend/src/features/maps/mapGeoData.test.js` | Teste para garantir os nomes completos das 27 UFs na coleção territorial. |
| `TEST_RESULTS.md` | Registro da validação desta entrega. |
| `CHANGED_FILES.md` | Registro dos arquivos da rodada de acessibilidade e mapa. |
| `IMPLEMENTATION_REPORT.md` | Referência ao relatório complementar desta entrega. |
| `INTEGRATION_NOTES.md` | Atualização do estado da integração e da validação. |

## 2. Funcionalidades implementadas ou melhoradas

### Acessibilidade global

- Painel acessível nas telas autenticadas e nas telas de entrada/autenticação.
- Preferências salvas localmente e reaplicadas entre sessões no mesmo navegador.
- Escala de texto com quatro níveis.
- Alto contraste com tokens próprios para temas claro e escuro.
- Leitura simplificada com maior espaçamento e redução de elementos decorativos.
- Opção de ampliar controles e alvos de toque para pelo menos 44 CSS px nos controles cobertos pelas regras da preferência.
- Redução de animações CSS e movimentos automáticos do mapa.
- Fechamento por Escape, foco inicial no botão de fechar e retorno de foco ao acionador.
- Mensagens de estado anunciadas a tecnologias assistivas.

### Mapa territorial

- Rótulos estaduais passaram de siglas para nomes completos, usando os nomes normalizados da tabela oficial de UFs.
- Incluída navegação alternativa por lista textual para selecionar uma UF e, depois, um município carregado pela API territorial existente.
- Popups dos atrativos passaram a exibir fonte, link externo validado para a referência OSM e atribuição ODbL.
- Falhas nas fontes raster DEM/hillshade agora desativam o relevo e exibem uma mensagem de fallback, sem derrubar as camadas territoriais.
- Se a preferência por movimento reduzido for ativada durante a sessão, órbita e tour automáticos ativos são interrompidos; o tour automático fica desabilitado enquanto a preferência estiver ativa.

## 3. Funcionalidades preservadas da base integrada

- React + Vite e rotas existentes.
- Backend, serviços, contratos de API e integrações oficiais já presentes.
- Autenticação e persistência Supabase existentes.
- Fontes territoriais e códigos oficiais IBGE.
- MapLibre, camadas territoriais, camadas de estabelecimentos, dados epidemiológicos agregados e modo 2D.
- Visualizações de densidade da rede e concentração territorial de registros sem converter contagens em incidência/risco.
- Modelos cartográficos procedurais dos atrativos cadastrados, incluindo Cristo Redentor e Elevador Lacerda.
- Assistente local determinístico Gotinha, com limites explícitos: não afirma ser LLM e não presta orientação clínica.
- Temas claro/escuro e estilos Liquid Glass da versão integrada.

## 4. Testes e verificações executados nesta rodada

| Verificação | Resultado |
|---|---|
| `npm run check` | Aprovado (código de saída 0). |
| Testes direcionados de mapa, relevo, camadas, atrações e Gotinha | 27/27 aprovados. |
| Suíte completa `node --test` | 202 aprovados; 4 não iniciaram por dependências ausentes. |
| Parser TypeScript para JSX/TSX | 26 arquivos analisados; 0 diagnósticos de sintaxe. |
| Parser PostCSS | Os dois arquivos CSS alterados foram analisados sem erro. |
| `npm run build` | Não concluído: a suíte para antes do Vite porque `express` e `zod` não estavam instalados. |
| Inspeção visual em navegador | Não executada neste ambiente. |

Os quatro testes bloqueados por dependências são `backend/app.query.test.js` (pacote `express`) e `backend/infographicScope.test.js`, `backend/ministry.pipeline.test.js` e `backend/ministry.test.js` (pacote `zod`). A tentativa de `npm ci` excedeu o limite desta sessão; a tentativa offline confirmou que o cache não continha todos os pacotes. Nenhuma falha funcional nesses quatro módulos foi inferida.

## 5. Fontes externas e atribuição

- Malhas e códigos territoriais: serviços e identificadores IBGE já utilizados pela aplicação.
- Base cartográfica vetorial: OpenFreeMap/OpenMapTiles e dados OpenStreetMap conforme configuração existente.
- Pontos turísticos: referências a objetos OpenStreetMap cadastradas em `frontend/src/features/maps/touristAttractions.js`, com atribuição aos colaboradores do OSM e menção à ODbL.
- Relevo: fonte Terrarium hospedada no AWS Open Data, conforme `frontend/src/features/maps/immersive.js`.
- Imagem de satélite: serviço Esri World Imagery, conforme configuração existente.

## 6. Limitações conhecidas e itens ainda não concluídos

1. **DEM Mapterhorn:** a aplicação continua usando Terrarium/AWS Open Data. Não troquei a fonte por Mapterhorn porque a substituição exige validar endpoint, esquema dos tiles, atribuição e disponibilidade em execução. O fallback agora cobre falhas do DEM atual.
2. **Modelos turísticos:** continuam sendo geometrias cartográficas procedurais/ilustrativas. Não são malhas arquitetônicas fotogramétricas nem modelos GLB/GLTF de alta fidelidade. Não foram importados modelos de terceiros sem licença verificada.
3. **IA generativa:** a Gotinha permanece assistente local determinístico. Não foi adicionada chamada a OpenAI/Gemini nem chave no frontend; integração real exigiria provedor, credenciais e autorização segura no servidor.
4. **Libras:** não foi incluído intérprete decorativo ou integração não validada. Um recurso real depende de conteúdo ou serviço compatível e validado.
5. **WCAG 2.2 AA:** as melhorias são uma base de engenharia, não uma certificação. Não foi executado teste automatizado de acessibilidade, auditoria de contraste de todos os componentes, nem teste com leitores de tela reais.
6. **Reflow 200%/400%, navegador e dispositivos reais:** não foram verificados visualmente por ausência de execução do frontend em navegador neste ambiente.
7. **Integrações ao vivo:** APIs externas, Supabase, dados DEMAS/IBGE em produção e disponibilidade dos tiles não foram testados nesta sessão.

## 7. Credenciais e infraestrutura necessárias

- Variáveis de ambiente públicas/privadas já documentadas nos arquivos `.env.example`, `DEPLOY-VERCEL.md` e documentos de integração.
- Projeto Supabase e provedores OAuth configurados para testar autenticação e preferências no ambiente real.
- Conectividade com IBGE/DEMAS, OpenFreeMap/OpenMapTiles, Terrarium e Esri para validar dados e mapa em execução.
- Um provedor de IA e credenciais server-side seriam necessários somente caso se decida evoluir a Gotinha para LLM.
- Um serviço/conteúdo Libras validado seria necessário somente caso se decida oferecer interpretação em Libras.

## 8. Instalação e execução

Em ambiente com acesso ao registro npm, usando Node compatível com o campo `engines` do `package.json`:

```bash
npm ci
npm run check
npm test
npm run build
npm run dev
```

Configure as variáveis de ambiente conforme `.env.example` e a documentação de implantação. O pacote de entrega não inclui `node_modules`, credenciais, tokens nem arquivos `.env` reais.

## 9. Conclusão

Esta rodada fecha as melhorias incrementais possíveis no código local sem inventar dados, mudar os contratos existentes ou afirmar integrações que não existem. O projeto está mais acessível e oferece alternativas de navegação territorial, mas a entrega ainda não deve ser considerada certificada ou pronta para produção até concluir `npm ci`, a suíte integral, o build, os testes visuais e as validações com serviços externos.
