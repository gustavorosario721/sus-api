# Mapa territorial 3D — notas técnicas

## Onde aparece
Página **Epidemiologia** (`/epidemiologia`), na seção de distribuição territorial. Usa a mesma consulta, os mesmos filtros e as mesmas linhas da tabela; não há consulta adicional à fonte.

## Níveis de navegação
1. **Brasil**: 27 Unidades da Federação (malha `paises/BR?intrarregiao=UF`, com fallback por UF, já existente no backend).
2. **UF**: municípios da UF escolhida (`/api/geo/estados/:uf/municipios`). Carregados sob demanda e cacheados no navegador durante a sessão.

Voltar ao Brasil: botão **Brasil**, tecla **Escape** ou botão de retorno no painel.

## Interações
| Ação | Mouse / toque | Teclado |
|---|---|---|
| Girar | arrastar | ← → (yaw), ↑ ↓ (inclinação) |
| Mover | Shift + arrastar, ou botão direito | — |
| Zoom | roda do mouse, pinça | + / − |
| Redefinir vista | botão | 0 |
| Selecionar | clicar / tocar | — |
| Abrir municípios | duplo clique ou botão do painel | Enter |
| Voltar | botão Brasil | Escape |

## Indicadores e regras de dados
- **Contagem**: `registros_na_pagina` (arboviroses) ou `doses_aplicadas` (vacinação), somados por UF ou município (código IBGE de 7 dígitos).
- **Participação**: contagem do território ÷ total mapeado da própria consulta. Não é incidência.
- Territórios são classificados em: com registros; sem registro exibido (não equivale a zero, pode ser grupo suprimido por privacidade ou ausência na página); não consultado; malha não carregada.
- Registros sem UF identificável são informados à parte e não aparecem no mapa.
- O mínimo de cinco registros por grupo, aplicado no backend, continua valendo.

## Desempenho
- Projeção e escala calculadas uma vez por conjunto de malhas.
- Desenho sob demanda, agrupado por `requestAnimationFrame`; nenhum loop contínuo de animação.
- Polígonos decimados a no máximo 180 vértices por anel.
- Paredes desenhadas apenas quando voltadas ao observador.
- Blur de vidro reduzido em telas pequenas.

## Fallbacks
- Falha de renderização (exceção no desenho ou ausência de Canvas 2D): o componente cai para a visão 2D Leaflet existente, com aviso.
- Falha ao carregar malhas municipais: mensagem com "Tentar novamente" e "Voltar ao Brasil"; o mapa nacional continua disponível.
- Tabela de territórios textual sempre disponível, como alternativa acessível.

## Limitações conhecidas
- Não validado em navegador real nesta revisão: o ambiente não tinha rede para instalar dependências nem executar `vite build`.
- Não validado contra a API do IBGE em tempo real; o endpoint municipal usa a operação documentada `estados/{UF}?intrarregiao=municipio`, a confirmar no primeiro deploy.
- A seleção não é compartilhada com outras partes da página (tabela e gráficos continuam independentes).
- `/mapa` permanece como mapa de estabelecimentos, sem alterações.
