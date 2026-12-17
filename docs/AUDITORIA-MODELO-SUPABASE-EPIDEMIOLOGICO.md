# Auditoria do modelo de persistência epidemiológica Supabase

## Escopo e segurança

Auditoria somente de leitura realizada no projeto `acolhesus`. Nenhuma migration foi aplicada remotamente, nenhuma tabela foi alterada e nenhuma credencial foi criada ou consultada.

## Estruturas existentes

| Estrutura | Campos relevantes | Papel no fluxo |
|---|---|---|
| `private.epi_sync_runs` | `sync_id`, `dataset_key`, `source_key`, `source_reference`, `source_updated_at`, `idempotency_key`, `status`, `expected_record_count`, `accepted_record_count`, `batch_count`, `metadata`, `validation_report`, `error_code`, `error_message`, `started_at`, `finished_at` | Execução, proveniência, idempotência, validação e falha |
| `private.epi_sync_batches` | `batch_id`, `sync_id`, `batch_number`, `payload_hash`, `record_count`, `created_at` | Lotes e integridade do payload |
| `private.epi_records` | `version_id`, `sync_id`, `batch_id`, `record_key`, `reference_year`, `reference_period`, `territory_level`, `territory_code`, `dimensions`, `measures`, `source_metadata`, `created_at` | Agregados detalhados por período e território |
| `private.epi_dataset_versions` | `version_id`, `dataset_key`, `version_number`, `sync_id`, `status`, `record_count`, `published_record_count`, `content_hash`, `created_at`, `validated_at`, `published_at` | Versionamento e ligação à sincronização |
| `private.epi_publications` | `dataset_key`, `version_id`, `version_number`, `published_at`, `updated_at` | Ponteiro da versão publicada |
| `public.epidemiological_public` | `dataset_key`, `version_id`, `version_number`, `record_key`, `reference_year`, `reference_period`, `territory_level`, `territory_code`, `dimensions`, `measures`, `source_key`, `source_reference`, `source_updated_at`, `published_at`, `is_current` | Leitura pública somente dos agregados da versão atual |

## Cobertura dos requisitos

- Doença: `dataset_key`.
- Ano epidemiológico: `reference_year`.
- Semana epidemiológica: `reference_period`, por exemplo `2025-W53`.
- Município e UF: `territory_level` e `territory_code`, com sistema de código registrado nas dimensões.
- Indicadores e classificações: `dimensions` e `measures` em JSONB; `dimensions` também preserva `source_sem_not` e os anos civis `notification_civil_years` observados na semana.
- Versão da fonte: `version_number`, `source_reference` e `source_updated_at`.
- Data e identificação da sincronização: `sync_id` nas estruturas privadas, `version_id` na tabela pública e `published_at` para a data de publicação.

O modelo existente atende ao armazenamento e à consulta dos agregados exigidos. A identificação explícita do `sync_id` é privada; o consumidor público consegue rastrear a versão por `version_id`/`version_number`, sem receber o identificador interno da execução. Não é necessária tabela duplicada nem alteração aditiva nesta etapa.

## Contratos PostgreSQL existentes

O coletor está preparado para as cinco RPCs:
1. `private.begin_sync`
2. `private.append_sync_batch`
3. `private.validate_sync`
4. `private.publish_sync`
5. `private.record_sync_failure`

O plano cliente mantém lotes de até 500 registros e 900 KiB, metadados de até 28 KiB e chave SHA-256 idempotente. A publicação só é solicitada após a validação. O banco calcula sua própria integridade dos lotes e mantém unicidade por sincronização/lote e por idempotência.

## Auditoria de permissões observadas

- `acolhesus_writer` e `acolhesus_collector` são roles sem LOGIN; não foram criadas nem alteradas.
- As RPCs SECURITY DEFINER têm `search_path` vazio e EXECUTE concedido às roles específicas de coletor/escrita, sem concessão a PUBLIC, anon ou authenticated.
- As tabelas privadas não concedem leitura direta a anon/authenticated.
- A tabela pública tem SELECT para anon/authenticated com RLS restrita a `is_current`; escrita é reservada à role de escrita.
- Não foi identificado grant adicional de `service_role` nas tabelas auditadas.
- Nenhuma role, senha, grant, policy ou RLS foi alterada nesta etapa.

## Limitações e pré-requisitos para a primeira escrita real

1. O dry-run comprova o contrato e a idempotência simulada, mas não substitui um teste de integração autenticado com uma identidade de coletor aprovada.
2. O coletor ainda não possui identidade operacional LOGIN; qualquer credencial/identidade de execução e permissão de conexão precisa de autorização separada.
3. A auditoria não confirmou a exposição da schema `private` pelo PostgREST (`pgrst.db_schemas` não estava configurada na sessão consultada). Portanto, não presumir que `supabase.rpc()` possa chamar essas funções. A primeira integração deverá escolher conexão PostgreSQL direta com role dedicada de menor privilégio, ou solicitar separadamente a exposição controlada da schema e as permissões necessárias.
4. Antes da primeira escrita real, executar teste controlado em dataset de validação, confirmar rollback/estado de falha, verificar limites reais de payload e conferir leitura pública por anon.
5. Manter o caminho de leitura Supabase opcional até uma publicação real validada. DEMAS continua como padrão e fallback.

Nenhuma escrita real foi executada.
