# Matriz de funcionalidades — AcolheSUS

Estado desta cópia revisada em 18/12/2026.

| Área | Estado nesta cópia | Dependência/limite |
|---|---|---|
| Navegação e interface | Mantida a versão mais recente, com navegação superior e rotas de mapa, inteligência, comparação, rede e vacinação | Revisão visual final requer executar a aplicação no navegador. |
| Mapa do Brasil 2D | Mantida a experiência vetorial 2D e a busca por UF/município usando dados territoriais oficiais | Geometrias e busca dependem do IBGE. |
| Infográficos | Mantidos os módulos e tipos implementados pela versão do mapa melhorado | Valores e indicadores dependem da cobertura e das variáveis da fonte. |
| Comparações | Rota `/comparacoes` preservada e ligada à aba Benchmark | Validar visualmente com dados reais carregados. |
| Supabase Auth | Cliente, sessão, login, cadastro, redefinição e OAuth reintegrados | Requer variáveis públicas no frontend e provedores/URLs autorizados no painel Supabase. |
| Persistência pessoal | Favoritos, filtros, histórico, mapas salvos e preferências sincronizam pelo Supabase | Requer migrações aplicadas e sessão autenticada; RLS isola os registros. |
| Série epidemiológica anual | API lê `public.epidemiological_annual` do Supabase | Requer segredo server-side e agregados publicados na view. |
| Importador anual | Refeito em Node.js 22, CSV incremental, dry-run por padrão e publicação explícita | A importação completa precisa de rede, fontes acessíveis, IBGE e credencial do coletor para publicar. |
| Runtime de processamento | Importador SINAN executado em Node.js 22, sem runtime auxiliar | A importação depende das fontes oficiais e do serviço IBGE. |
| Privacidade | Agregados territoriais, limiar de supressão e RLS para dados pessoais | O limiar não constitui anonimização completa; observar LGPD. |

## Verificações locais executadas

- `npm run check`: aprovado; 95 arquivos Node.js passaram pela checagem de sintaxe.
- Testes do novo importador: 4/4 aprovados.
- Suíte `npm test`: 217/224 passaram; 7 testes não iniciaram por ausência de `express`/`zod` após falha da instalação das dependências.
- Teste de fumaça com CSV e ZIP de teste: leitura e agregação concluídas em dry-run, sem gravações no Supabase.
- `node --check` do importador: aprovado.

## Verificações ainda pendentes

- Concluir `npm ci` no ambiente Node.js 22; depois reexecutar os 7 testes bloqueados por dependências ausentes e executar `npm run build` (a instalação npm expirou neste ambiente).
- Teste de login, OAuth, recuperação de senha e RLS no projeto Supabase remoto.
- Dry-run completo das 24 combinações de agravo/ano nas fontes oficiais.
- Publicação controlada no Supabase e confirmação dos agregados na view.
