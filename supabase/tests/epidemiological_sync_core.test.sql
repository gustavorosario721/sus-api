-- AcolheSUS — testes transacionais do núcleo de sincronização.
-- Executar em ambiente Supabase com a migration aplicada. Tudo é revertido ao final.

begin;

-- Trigger de falha temporário para provar rollback depois da desativação do snapshot anterior.
create function private.test_publish_atomic_failure()
returns trigger
language plpgsql
set search_path = ''
as $atomic$
begin
  if new.source_reference like '%atomic-fail%' then
    raise exception using errcode = 'P0001', message = 'test_publish_atomic_failure';
  end if;
  return new;
end;
$atomic$;
revoke all on function private.test_publish_atomic_failure() from public;
create trigger test_publish_atomic_failure
before insert on public.epidemiological_public
for each row execute function private.test_publish_atomic_failure();

-- Permite ao executor postgres assumir temporariamente a role NOLOGIN no teste.
grant acolhesus_collector to postgres with set true;
set local role acolhesus_collector;

do $test$
declare
  v_begin jsonb;
  v_replay jsonb;
  v_batch jsonb;
  v_batch_replay jsonb;
  v_validated jsonb;
  v_published jsonb;
  v_sync_id uuid;
  v_failure_id uuid;
  v_invalid_id uuid;
  v_rows jsonb := '[
    {
      "reference_year": 2025,
      "reference_period": "annual",
      "territory_level": "municipality",
      "territory_code": "2927408",
      "dimensions": {"age_group": "0-9"},
      "measures": {"cases": 7},
      "source_metadata": {"dataset": "aggregate-test"}
    },
    {
      "reference_year": 2025,
      "reference_period": "annual",
      "territory_level": "municipality",
      "territory_code": "2927408",
      "dimensions": {"age_group": "10-19"},
      "measures": {"cases": 3},
      "source_metadata": {"dataset": "aggregate-test"}
    }
  ]'::jsonb;
begin
  v_begin := private.begin_sync(
    'dengue', 'demas', 'test-idempotency-key-0001',
    'https://example.invalid/dengue/test', null, 2,
    '{"test_case":"epidemiological_sync_core_test"}'::jsonb
  );
  v_sync_id := (v_begin->>'sync_id')::uuid;

  v_replay := private.begin_sync(
    'dengue', 'demas', 'test-idempotency-key-0001',
    'https://example.invalid/dengue/test', null, 2,
    '{"test_case":"epidemiological_sync_core_test"}'::jsonb
  );
  if (v_replay->>'sync_id')::uuid <> v_sync_id or (v_replay->>'idempotent_replay')::boolean is not true then
    raise exception 'FAIL: begin_sync não foi idempotente';
  end if;

  v_batch := private.append_sync_batch(v_sync_id, 1, v_rows);
  v_batch_replay := private.append_sync_batch(v_sync_id, 1, v_rows);
  if (v_batch_replay->>'idempotent_replay')::boolean is not true then
    raise exception 'FAIL: append_sync_batch não reconheceu replay idêntico';
  end if;

  begin
    perform private.append_sync_batch(v_sync_id, 3, v_rows);
    raise exception 'FAIL: checkpoint fora de sequência foi aceito';
  exception when sqlstate '22023' then
    null;
  end;

  begin
    perform private.append_sync_batch(
      v_sync_id, 1,
      '[{"reference_year":2025,"territory_level":"country","territory_code":"BR","dimensions":{"age_group":"all"},"measures":{"cases":9}}]'::jsonb
    );
    raise exception 'FAIL: reutilização de checkpoint com payload diferente foi aceita';
  exception when sqlstate '22023' then
    null;
  end;

  v_validated := private.validate_sync(v_sync_id);
  if v_validated->>'status' <> 'validated' or (v_validated->>'record_count')::integer <> 2 then
    raise exception 'FAIL: validação não confirmou a contagem esperada';
  end if;
  perform private.validate_sync(v_sync_id);

  v_published := private.publish_sync(v_sync_id);
  if v_published->>'status' <> 'published' or (v_published->>'published_record_count')::integer <> 1 then
    raise exception 'FAIL: publicação não aplicou supressão de grupos pequenos';
  end if;
  if (private.publish_sync(v_sync_id)->>'idempotent_replay')::boolean is not true then
    raise exception 'FAIL: publish_sync não foi idempotente';
  end if;

  -- A role coletora não pode ler diretamente as tabelas internas.
  begin
    perform count(*) from private.epi_sync_runs;
    raise exception 'FAIL: coletor leu tabela interna diretamente';
  exception when insufficient_privilege then
    null;
  end;

  -- Uma falha posterior não pode alterar a versão publicada.
  v_begin := private.begin_sync(
    'dengue', 'demas', 'test-failure-key-0002',
    'https://example.invalid/dengue/test-2', null, 1,
    '{"test_case":"epidemiological_sync_core_test"}'::jsonb
  );
  v_failure_id := (v_begin->>'sync_id')::uuid;
  perform private.append_sync_batch(
    v_failure_id, 1,
    '[{"reference_year":2025,"territory_level":"municipality","territory_code":"2927408","dimensions":{"age_group":"20-29"},"measures":{"cases":6}}]'::jsonb
  );
  perform private.validate_sync(v_failure_id);
  perform private.record_sync_failure(v_failure_id, 'SOURCE_TIMEOUT', 'Falha simulada de fonte', '{"test_case":"epidemiological_sync_core_test"}'::jsonb);

  -- Uma segunda versão válida é publicada sem apagar o snapshot anterior.
  v_begin := private.begin_sync(
    'dengue', 'demas', 'test-publish-key-0005',
    'https://example.invalid/dengue/test-3', null, 1,
    '{"test_case":"epidemiological_sync_core_test"}'::jsonb
  );
  v_failure_id := (v_begin->>'sync_id')::uuid;
  perform private.append_sync_batch(
    v_failure_id, 1,
    '[{"reference_year":2026,"territory_level":"state","territory_code":"29","dimensions":{"age_group":"all"},"measures":{"cases":9}}]'::jsonb
  );
  perform private.validate_sync(v_failure_id);
  perform private.publish_sync(v_failure_id);

  -- Uma versão sem agregados publicáveis não pode substituir a anterior.
  v_begin := private.begin_sync(
    'dengue', 'demas', 'test-small-key-0006',
    'https://example.invalid/dengue/test-4', null, 1,
    '{"test_case":"epidemiological_sync_core_test"}'::jsonb
  );
  v_failure_id := (v_begin->>'sync_id')::uuid;
  perform private.append_sync_batch(
    v_failure_id, 1,
    '[{"reference_year":2026,"territory_level":"state","territory_code":"29","dimensions":{"age_group":"under-five"},"measures":{"cases":2}}]'::jsonb
  );
  perform private.validate_sync(v_failure_id);
  begin
    perform private.publish_sync(v_failure_id);
    raise exception 'FAIL: publicação abaixo do limiar foi aceita';
  exception when sqlstate '22023' then
    null;
  end;
  perform private.record_sync_failure(v_failure_id, 'PRIVACY_THRESHOLD', 'Nenhum agregado publicável', '{"test_case":"epidemiological_sync_core_test"}'::jsonb);

  -- Falha forçada durante INSERT da nova publicação: UPDATE do snapshot antigo também deve reverter.
  v_begin := private.begin_sync(
    'dengue', 'demas', 'test-atomic-publish-key-0007',
    'https://example.invalid/dengue/atomic-fail', null, 1,
    '{"test_case":"epidemiological_sync_core_test"}'::jsonb
  );
  v_failure_id := (v_begin->>'sync_id')::uuid;
  perform private.append_sync_batch(
    v_failure_id, 1,
    '[{"reference_year":2026,"territory_level":"state","territory_code":"29","dimensions":{"age_group":"30-39"},"measures":{"cases":8}}]'::jsonb
  );
  perform private.validate_sync(v_failure_id);
  begin
    perform private.publish_sync(v_failure_id);
    raise exception 'FAIL: publicação com falha de INSERT foi aceita';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'test_publish_atomic_failure' then
      raise;
    end if;
  end;
  perform private.record_sync_failure(v_failure_id, 'ATOMIC_TEST_FAILURE', 'Falha simulada durante publicação', '{"test_case":"epidemiological_sync_core_test"}'::jsonb);

  -- Lote inválido (campo identificável) deve falhar atomicamente.
  v_begin := private.begin_sync(
    'zika', 'sinan_annual', 'test-atomic-key-0003',
    'https://example.invalid/zika/test', null, null,
    '{"test_case":"epidemiological_sync_core_test"}'::jsonb
  );
  v_invalid_id := (v_begin->>'sync_id')::uuid;
  begin
    perform private.append_sync_batch(
      v_invalid_id, 1,
      '[
        {"reference_year":2025,"territory_level":"state","territory_code":"29","dimensions":{"age_group":"all"},"measures":{"cases":8}},
        {"reference_year":2025,"territory_level":"state","territory_code":"29","dimensions":{"age_group":"all"},"measures":{"cases":8},"source_metadata":{"cpf":"00000000000"}}
      ]'::jsonb
    );
    raise exception 'FAIL: campo identificável foi aceito';
  exception when sqlstate '22023' then
    null;
  end;
  perform private.record_sync_failure(v_invalid_id, 'INVALID_PAYLOAD', 'Lote de teste inválido', '{"test_case":"epidemiological_sync_core_test"}'::jsonb);

  -- Regra temporal de Zika: anos anteriores a 2015 são rejeitados.
  v_begin := private.begin_sync(
    'zika', 'sinan_annual', 'test-zika-year-key-0004',
    'https://example.invalid/zika/test-year', null, null,
    '{"test_case":"epidemiological_sync_core_test"}'::jsonb
  );
  begin
    perform private.append_sync_batch(
      (v_begin->>'sync_id')::uuid, 1,
      '[{"reference_year":2014,"territory_level":"state","territory_code":"29","dimensions":{"age_group":"all"},"measures":{"cases":8}}]'::jsonb
    );
    raise exception 'FAIL: Zika 2014 foi aceito';
  exception when sqlstate '22023' then
    null;
  end;
  perform private.record_sync_failure((v_begin->>'sync_id')::uuid, 'INVALID_YEAR', 'Ano anterior à série', '{"test_case":"epidemiological_sync_core_test"}'::jsonb);
end;
$test$;

reset role;

-- A leitura anônima enxerga somente a versão corrente; tabelas internas e escrita permanecem fechadas.
set local role anon;
do $public_access$
declare
  v_visible integer;
begin
  select count(*) into v_visible
  from public.epidemiological_public
  where dataset_key = 'dengue';
  if v_visible <> 1 then
    raise exception 'FAIL: anon deveria enxergar apenas um agregado atual, encontrou=%', v_visible;
  end if;

  begin
    perform count(*) from private.epi_sync_runs;
    raise exception 'FAIL: anon leu tabela interna';
  exception when insufficient_privilege then
    null;
  end;

  if has_table_privilege('anon', 'public.epidemiological_public', 'UPDATE') then
    raise exception 'FAIL: anon recebeu privilégio UPDATE na tabela pública';
  end if;
end;
$public_access$;
reset role;

do $assertions$
declare
  v_version_count integer;
  v_public_current integer;
  v_public_historical integer;
  v_published_version uuid;
  v_failure_status text;
  v_invalid_batches integer;
  v_invalid_records integer;
begin
  select count(*) into v_version_count
  from private.epi_dataset_versions v
  join private.epi_sync_runs r using (sync_id)
  where r.metadata->>'test_case' = 'epidemiological_sync_core_test'
    and v.dataset_key = 'dengue';

  if v_version_count <> 5 then
    raise exception 'FAIL: versões dengue esperadas=2, encontradas=%', v_version_count;
  end if;

  select version_id into v_published_version
  from private.epi_publications where dataset_key = 'dengue';

  if not exists (
    select 1 from private.epi_dataset_versions
    where version_id = v_published_version and status = 'published'
  ) then
    raise exception 'FAIL: ponteiro de publicação não referencia versão publicada';
  end if;

  select count(*) into v_public_current
  from public.epidemiological_public
  where dataset_key = 'dengue' and is_current;

  select count(*) into v_public_historical
  from public.epidemiological_public
  where dataset_key = 'dengue' and not is_current;

  if v_public_current <> 1 or v_public_historical <> 1 then
    raise exception 'FAIL: publicação atual/histórica inesperada (% / %)', v_public_current, v_public_historical;
  end if;

  select status into v_failure_status
  from private.epi_sync_runs
  where idempotency_key = 'test-failure-key-0002';

  if v_failure_status <> 'failed' then
    raise exception 'FAIL: falha simulada não foi registrada';
  end if;

  select count(*) into v_invalid_batches
  from private.epi_sync_batches b join private.epi_sync_runs r using (sync_id)
  where r.idempotency_key = 'test-atomic-key-0003';

  select count(*) into v_invalid_records
  from private.epi_records e join private.epi_sync_runs r using (sync_id)
  where r.idempotency_key = 'test-atomic-key-0003';

  if v_invalid_batches <> 0 or v_invalid_records <> 0 then
    raise exception 'FAIL: lote inválido deixou gravações parciais';
  end if;

  if (select rolcanlogin or rolsuper or rolbypassrls from pg_roles where rolname = 'acolhesus_collector') then
    raise exception 'FAIL: role collector possui login/superuser/bypassrls';
  end if;

  if has_table_privilege('acolhesus_collector', 'private.epi_sync_runs', 'SELECT')
     or has_table_privilege('acolhesus_collector', 'private.epi_records', 'INSERT')
     or has_table_privilege('acolhesus_collector', 'public.epidemiological_public', 'SELECT') then
    raise exception 'FAIL: coletor recebeu privilégio direto em tabelas';
  end if;
end;
$assertions$;

rollback;
