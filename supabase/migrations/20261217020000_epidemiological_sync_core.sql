-- AcolheSUS — núcleo transacional de sincronização epidemiológica.
-- Armazena exclusivamente agregados por período/território; não aceita microdados.
-- Não altera roles de login, credenciais, variáveis, policies existentes ou dados legados.

create table private.epi_sync_runs (
  sync_id uuid primary key default pg_catalog.gen_random_uuid(),
  dataset_key text not null check (dataset_key in ('dengue', 'chikungunya', 'zika')),
  source_key text not null,
  source_reference text not null,
  source_updated_at timestamptz,
  idempotency_key text not null,
  status text not null default 'collecting'
    check (status in ('collecting', 'validated', 'published', 'failed')),
  expected_record_count integer check (expected_record_count is null or expected_record_count between 0 and 10000000),
  accepted_record_count integer not null default 0 check (accepted_record_count >= 0),
  batch_count integer not null default 0 check (batch_count >= 0),
  metadata jsonb not null default '{}'::jsonb check (pg_catalog.jsonb_typeof(metadata) = 'object'),
  validation_report jsonb,
  error_code text,
  error_message text,
  started_at timestamptz not null default pg_catalog.clock_timestamp(),
  finished_at timestamptz,
  constraint epi_sync_runs_idempotency_unique unique (dataset_key, idempotency_key)
);

create unique index epi_sync_runs_one_open_per_dataset
  on private.epi_sync_runs(dataset_key)
  where status in ('collecting', 'validated');

create table private.epi_dataset_versions (
  version_id uuid primary key default pg_catalog.gen_random_uuid(),
  dataset_key text not null check (dataset_key in ('dengue', 'chikungunya', 'zika')),
  version_number integer not null check (version_number > 0),
  sync_id uuid not null unique references private.epi_sync_runs(sync_id),
  status text not null default 'collecting'
    check (status in ('collecting', 'validated', 'published', 'failed')),
  record_count integer not null default 0 check (record_count >= 0),
  published_record_count integer not null default 0 check (published_record_count >= 0),
  content_hash text,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  validated_at timestamptz,
  published_at timestamptz,
  constraint epi_dataset_versions_number_unique unique (dataset_key, version_number),
  constraint epi_dataset_versions_sync_pair_unique unique (version_id, sync_id)
);

create table private.epi_sync_batches (
  batch_id uuid primary key default pg_catalog.gen_random_uuid(),
  sync_id uuid not null references private.epi_sync_runs(sync_id),
  batch_number integer not null check (batch_number > 0),
  payload_hash text not null check (payload_hash ~ '^[0-9a-f]{32}$'),
  record_count integer not null check (record_count between 1 and 500),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  constraint epi_sync_batches_number_unique unique (sync_id, batch_number),
  constraint epi_sync_batches_pair_unique unique (sync_id, batch_id)
);

create table private.epi_records (
  version_id uuid not null,
  sync_id uuid not null,
  batch_id uuid not null,
  record_key text not null check (record_key ~ '^[0-9a-f]{32}$'),
  reference_year integer not null check (reference_year between 1900 and 2200),
  reference_period text,
  territory_level text not null check (territory_level in ('country', 'state', 'municipality')),
  territory_code text not null,
  dimensions jsonb not null check (pg_catalog.jsonb_typeof(dimensions) = 'object'),
  measures jsonb not null check (pg_catalog.jsonb_typeof(measures) = 'object'),
  source_metadata jsonb not null default '{}'::jsonb check (pg_catalog.jsonb_typeof(source_metadata) = 'object'),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (version_id, record_key),
  constraint epi_records_version_sync_fk
    foreign key (version_id, sync_id)
    references private.epi_dataset_versions(version_id, sync_id),
  constraint epi_records_sync_batch_fk
    foreign key (sync_id, batch_id)
    references private.epi_sync_batches(sync_id, batch_id),
  constraint epi_records_territory_code_check check (
    (territory_level = 'country' and territory_code = 'BR')
    or (territory_level = 'state' and territory_code ~ '^[0-9]{2}$')
    or (territory_level = 'municipality' and territory_code ~ '^[0-9]{7}$')
  )
);

create index epi_records_version_year_idx
  on private.epi_records(version_id, reference_year, territory_level, territory_code);

create table private.epi_publications (
  dataset_key text primary key check (dataset_key in ('dengue', 'chikungunya', 'zika')),
  version_id uuid not null unique references private.epi_dataset_versions(version_id),
  version_number integer not null,
  published_at timestamptz not null,
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);

-- A tabela pública guarda snapshots imutáveis. Versões anteriores permanecem
-- armazenadas como is_current=false e são ocultadas pela política RLS.
create table public.epidemiological_public (
  dataset_key text not null check (dataset_key in ('dengue', 'chikungunya', 'zika')),
  version_id uuid not null,
  version_number integer not null,
  record_key text not null,
  reference_year integer not null,
  reference_period text,
  territory_level text not null,
  territory_code text not null,
  dimensions jsonb not null,
  measures jsonb not null,
  source_key text not null,
  source_reference text not null,
  source_updated_at timestamptz,
  published_at timestamptz not null,
  is_current boolean not null default true,
  primary key (version_id, record_key)
);

create unique index epidemiological_public_one_current_key
  on public.epidemiological_public(dataset_key, record_key)
  where is_current;

create index epidemiological_public_current_filter_idx
  on public.epidemiological_public(dataset_key, reference_year, territory_level, territory_code)
  where is_current;

-- Todas as tabelas internas ficam protegidas. A role efetiva das funções não
-- possui BYPASSRLS e acessa somente linhas autorizadas por estas policies.
alter table private.epi_sync_runs enable row level security;
alter table private.epi_dataset_versions enable row level security;
alter table private.epi_sync_batches enable row level security;
alter table private.epi_records enable row level security;
alter table private.epi_publications enable row level security;

create policy epi_sync_runs_writer_all on private.epi_sync_runs
  for all to acolhesus_writer using (true) with check (true);
create policy epi_dataset_versions_writer_all on private.epi_dataset_versions
  for all to acolhesus_writer using (true) with check (true);
create policy epi_sync_batches_writer_all on private.epi_sync_batches
  for all to acolhesus_writer using (true) with check (true);
create policy epi_records_writer_all on private.epi_records
  for all to acolhesus_writer using (true) with check (true);
create policy epi_publications_writer_all on private.epi_publications
  for all to acolhesus_writer using (true) with check (true);

grant select, insert, update on private.epi_sync_runs to acolhesus_writer;
grant select, insert, update on private.epi_dataset_versions to acolhesus_writer;
grant select, insert on private.epi_sync_batches to acolhesus_writer;
grant select, insert on private.epi_records to acolhesus_writer;
grant select, insert, update on private.epi_publications to acolhesus_writer;

alter table public.epidemiological_public enable row level security;
create policy epidemiological_public_read_current
  on public.epidemiological_public for select to anon, authenticated
  using (is_current);
create policy epidemiological_public_writer_all
  on public.epidemiological_public for all to acolhesus_writer
  using (true) with check (true);

-- Supabase passou a exigir exposição explícita de novas tabelas. Removemos
-- ACLs padrão herdadas do owner postgres e concedemos apenas leitura pública.
revoke all on public.epidemiological_public from public, anon, authenticated, service_role;
grant select on public.epidemiological_public to anon, authenticated;
grant select, insert, update on public.epidemiological_public to acolhesus_writer;

-- A role writer cria/possui as funções SECURITY DEFINER; CREATE é temporário.
grant create on schema private to acolhesus_writer;

-- O executor de migrations é postgres, membro administrativo da role com SET
-- desabilitado por padrão. Habilitamos SET somente durante a criação das
-- funções e restauramos a opção original ao final.
grant acolhesus_writer to postgres with admin option, set true;
set role acolhesus_writer;

create function private.has_disallowed_field(p_value jsonb, p_depth integer default 0)
returns boolean
language plpgsql
immutable
set search_path = ''
as $function$
declare
  v_item record;
  v_key text;
begin
  if p_depth > 12 then
    return true;
  end if;

  if pg_catalog.jsonb_typeof(p_value) = 'object' then
    for v_item in select key, value from pg_catalog.jsonb_each(p_value)
    loop
      v_key := pg_catalog.lower(v_item.key);
      if v_key ~ '(patient|paciente|person_id|personid|individual_id|cpf|cns|cartao_sus|cartao_nacional|nome_paciente|data_nascimento|dt_nascimento|birth_date|telefone|celular|email|logradouro|endereco|address|cep|id_notificacao|nu_notificacao|notification_id)'
         or v_key in ('nome', 'name', 'telefone', 'phone', 'dob') then
        return true;
      end if;
      if private.has_disallowed_field(v_item.value, p_depth + 1) then
        return true;
      end if;
    end loop;
  elsif pg_catalog.jsonb_typeof(p_value) = 'array' then
    for v_item in select value from pg_catalog.jsonb_array_elements(p_value)
    loop
      if private.has_disallowed_field(v_item.value, p_depth + 1) then
        return true;
      end if;
    end loop;
  end if;

  return false;
end;
$function$;

create function private.begin_sync(
  p_dataset_key text,
  p_source_key text,
  p_idempotency_key text,
  p_source_reference text,
  p_source_updated_at timestamptz default null,
  p_expected_record_count integer default null,
  p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_existing private.epi_sync_runs%rowtype;
  v_active private.epi_sync_runs%rowtype;
  v_sync_id uuid;
  v_version_id uuid;
  v_version_number integer;
begin
  if p_dataset_key not in ('dengue', 'chikungunya', 'zika') then
    raise exception using errcode = '22023', message = 'dataset_key não permitido';
  end if;
  if p_source_key is null or p_source_key !~ '^[a-z][a-z0-9_-]{1,79}$' then
    raise exception using errcode = '22023', message = 'source_key inválido';
  end if;
  if p_idempotency_key is null or pg_catalog.length(p_idempotency_key) not between 8 and 200 then
    raise exception using errcode = '22023', message = 'idempotency_key deve ter entre 8 e 200 caracteres';
  end if;
  if p_source_reference is null or pg_catalog.length(pg_catalog.btrim(p_source_reference)) not between 1 and 500 then
    raise exception using errcode = '22023', message = 'source_reference inválida';
  end if;
  if p_expected_record_count is not null and p_expected_record_count not between 0 and 10000000 then
    raise exception using errcode = '22023', message = 'expected_record_count inválido';
  end if;
  if p_metadata is null or pg_catalog.jsonb_typeof(p_metadata) <> 'object'
     or pg_catalog.octet_length(p_metadata::text) > 32768
     or private.has_disallowed_field(p_metadata, 0) then
    raise exception using errcode = '22023', message = 'metadata inválida ou contém campos pessoais';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('acolhesus:' || p_dataset_key, 0));

  select * into v_existing
  from private.epi_sync_runs
  where dataset_key = p_dataset_key and idempotency_key = p_idempotency_key
  for update;

  if found then
    if v_existing.source_key <> p_source_key
       or v_existing.source_reference <> p_source_reference
       or v_existing.source_updated_at is distinct from p_source_updated_at
       or v_existing.expected_record_count is distinct from p_expected_record_count
       or v_existing.metadata <> p_metadata then
      raise exception using errcode = '22023', message = 'idempotency_key reutilizada com parâmetros diferentes';
    end if;
    select version_id, version_number into v_version_id, v_version_number
    from private.epi_dataset_versions where sync_id = v_existing.sync_id;
    return pg_catalog.jsonb_build_object(
      'sync_id', v_existing.sync_id, 'version_id', v_version_id,
      'version_number', v_version_number, 'status', v_existing.status,
      'idempotent_replay', true
    );
  end if;

  select * into v_active
  from private.epi_sync_runs
  where dataset_key = p_dataset_key and status in ('collecting', 'validated')
  for update;

  if found then
    raise exception using errcode = '55000',
      message = 'Já existe uma sincronização aberta para este conjunto',
      detail = v_active.sync_id::text;
  end if;

  select coalesce(pg_catalog.max(version_number), 0) + 1
    into v_version_number
  from private.epi_dataset_versions
  where dataset_key = p_dataset_key;

  insert into private.epi_sync_runs (
    dataset_key, source_key, source_reference, source_updated_at,
    idempotency_key, expected_record_count, metadata
  ) values (
    p_dataset_key, p_source_key, p_source_reference, p_source_updated_at,
    p_idempotency_key, p_expected_record_count, p_metadata
  ) returning sync_id into v_sync_id;

  insert into private.epi_dataset_versions(dataset_key, version_number, sync_id)
  values (p_dataset_key, v_version_number, v_sync_id)
  returning version_id into v_version_id;

  return pg_catalog.jsonb_build_object(
    'sync_id', v_sync_id, 'version_id', v_version_id,
    'version_number', v_version_number, 'status', 'collecting',
    'idempotent_replay', false
  );
end;
$function$;

create function private.append_sync_batch(
  p_sync_id uuid,
  p_batch_number integer,
  p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_run private.epi_sync_runs%rowtype;
  v_version_id uuid;
  v_existing private.epi_sync_batches%rowtype;
  v_batch_id uuid;
  v_payload_hash text;
  v_next_batch integer;
  v_row jsonb;
  v_key text;
  v_value jsonb;
  v_year integer;
  v_level text;
  v_code text;
  v_period text;
  v_dimensions jsonb;
  v_measures jsonb;
  v_source_metadata jsonb;
  v_measure_key text;
  v_measure_value numeric;
  v_cases numeric;
  v_record_key text;
  v_count integer := 0;
begin
  if p_sync_id is null or p_batch_number is null or p_batch_number < 1 then
    raise exception using errcode = '22023', message = 'sync_id ou batch_number inválido';
  end if;
  if p_rows is null or pg_catalog.jsonb_typeof(p_rows) <> 'array'
     or pg_catalog.jsonb_array_length(p_rows) < 1
     or pg_catalog.jsonb_array_length(p_rows) > 500
     or pg_catalog.octet_length(p_rows::text) > 1048576 then
    raise exception using errcode = '22023', message = 'lote deve conter de 1 a 500 agregados e até 1 MiB';
  end if;

  select * into v_run from private.epi_sync_runs where sync_id = p_sync_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'sincronização não encontrada';
  end if;
  if v_run.status <> 'collecting' then
    raise exception using errcode = '55000', message = 'sincronização não está em coleta';
  end if;

  v_payload_hash := pg_catalog.md5(p_rows::text);
  select * into v_existing
  from private.epi_sync_batches
  where sync_id = p_sync_id and batch_number = p_batch_number;

  if found then
    if v_existing.payload_hash <> v_payload_hash then
      raise exception using errcode = '22023', message = 'checkpoint já existe com conteúdo diferente';
    end if;
    return pg_catalog.jsonb_build_object(
      'sync_id', p_sync_id, 'batch_number', p_batch_number,
      'batch_id', v_existing.batch_id, 'record_count', v_existing.record_count,
      'idempotent_replay', true
    );
  end if;

  select coalesce(pg_catalog.max(batch_number), 0) + 1
    into v_next_batch from private.epi_sync_batches where sync_id = p_sync_id;
  if p_batch_number <> v_next_batch then
    raise exception using errcode = '22023',
      message = 'checkpoint fora de sequência',
      detail = pg_catalog.format('próximo lote esperado: %s', v_next_batch);
  end if;

  select version_id into v_version_id
  from private.epi_dataset_versions where sync_id = p_sync_id;

  insert into private.epi_sync_batches(sync_id, batch_number, payload_hash, record_count)
  values (p_sync_id, p_batch_number, v_payload_hash, pg_catalog.jsonb_array_length(p_rows))
  returning batch_id into v_batch_id;

  for v_row in select value from pg_catalog.jsonb_array_elements(p_rows)
  loop
    if pg_catalog.jsonb_typeof(v_row) <> 'object' then
      raise exception using errcode = '22023', message = 'cada agregado deve ser um objeto JSON';
    end if;

    for v_key in select jsonb_object_keys(v_row)
    loop
      if v_key not in ('reference_year', 'reference_period', 'territory_level',
                       'territory_code', 'dimensions', 'measures', 'source_metadata') then
        raise exception using errcode = '22023', message = 'campo não permitido no agregado';
      end if;
    end loop;

    if private.has_disallowed_field(v_row, 0) then
      raise exception using errcode = '22023', message = 'campo pessoal/identificável não permitido';
    end if;

    if pg_catalog.jsonb_typeof(v_row->'reference_year') <> 'number'
       or (v_row->>'reference_year') !~ '^[0-9]{4}$' then
      raise exception using errcode = '22023', message = 'reference_year inválido';
    end if;
    v_year := (v_row->>'reference_year')::integer;
    if v_year < 1900 or v_year > extract(year from current_date)::integer + 1
       or (v_run.dataset_key = 'zika' and v_year < 2015)
       or (v_run.dataset_key = 'chikungunya' and v_year < 2014) then
      raise exception using errcode = '22023', message = 'reference_year fora da série permitida para o conjunto';
    end if;

    v_level := v_row->>'territory_level';
    v_code := v_row->>'territory_code';
    if v_level not in ('country', 'state', 'municipality') or v_code is null
       or not (
         (v_level = 'country' and v_code = 'BR')
         or (v_level = 'state' and v_code ~ '^[0-9]{2}$')
         or (v_level = 'municipality' and v_code ~ '^[0-9]{7}$')
       ) then
      raise exception using errcode = '22023', message = 'territory_level/territory_code inválidos';
    end if;

    v_period := nullif(v_row->>'reference_period', '');
    if v_period is not null and pg_catalog.length(v_period) > 40 then
      raise exception using errcode = '22023', message = 'reference_period excede 40 caracteres';
    end if;

    v_dimensions := v_row->'dimensions';
    v_measures := v_row->'measures';
    v_source_metadata := coalesce(v_row->'source_metadata', '{}'::jsonb);
    if pg_catalog.jsonb_typeof(v_dimensions) <> 'object'
       or pg_catalog.jsonb_typeof(v_measures) <> 'object'
       or pg_catalog.jsonb_typeof(v_source_metadata) <> 'object'
       or v_measures->'cases' is null
       or pg_catalog.jsonb_typeof(v_measures->'cases') <> 'number' then
      raise exception using errcode = '22023', message = 'dimensions/measures inválidos; measures.cases é obrigatório';
    end if;

    for v_value in select value from pg_catalog.jsonb_each(v_dimensions)
    loop
      if pg_catalog.jsonb_typeof(v_value) in ('object', 'array')
         or (pg_catalog.jsonb_typeof(v_value) = 'string' and pg_catalog.length(v_value#>>'{}') > 200) then
        raise exception using errcode = '22023', message = 'dimensões devem conter valores escalares de até 200 caracteres';
      end if;
    end loop;

    v_cases := (v_measures->>'cases')::numeric;
    if v_cases < 0 or v_cases > 1000000000000000 or v_cases <> pg_catalog.trunc(v_cases) then
      raise exception using errcode = '22023', message = 'measures.cases deve ser uma contagem inteira não negativa';
    end if;

    for v_measure_key, v_value in select key, value from pg_catalog.jsonb_each(v_measures)
    loop
      if pg_catalog.jsonb_typeof(v_value) <> 'number' then
        raise exception using errcode = '22023', message = 'todas as medidas devem ser numéricas';
      end if;
      v_measure_value := v_value::text::numeric;
      if v_measure_value < 0 or v_measure_value > 1000000000000000 then
        raise exception using errcode = '22023', message = 'medida fora do intervalo permitido';
      end if;
    end loop;

    v_record_key := pg_catalog.md5(
      v_run.dataset_key || '|' || v_year::text || '|' || coalesce(v_period, '') || '|' ||
      v_level || '|' || v_code || '|' || v_dimensions::text
    );

    insert into private.epi_records(
      version_id, sync_id, batch_id, record_key, reference_year,
      reference_period, territory_level, territory_code,
      dimensions, measures, source_metadata
    ) values (
      v_version_id, p_sync_id, v_batch_id, v_record_key, v_year,
      v_period, v_level, v_code, v_dimensions, v_measures, v_source_metadata
    );

    v_count := v_count + 1;
  end loop;

  update private.epi_sync_runs
  set accepted_record_count = accepted_record_count + v_count,
      batch_count = batch_count + 1
  where sync_id = p_sync_id;

  return pg_catalog.jsonb_build_object(
    'sync_id', p_sync_id, 'batch_number', p_batch_number,
    'batch_id', v_batch_id, 'record_count', v_count,
    'idempotent_replay', false
  );
end;
$function$;

create function private.validate_sync(p_sync_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_run private.epi_sync_runs%rowtype;
  v_version private.epi_dataset_versions%rowtype;
  v_batch_count integer;
  v_batch_records bigint;
  v_record_count bigint;
  v_min_batch integer;
  v_max_batch integer;
  v_content_hash text;
  v_report jsonb;
begin
  select * into v_run from private.epi_sync_runs where sync_id = p_sync_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'sincronização não encontrada';
  end if;
  if v_run.status in ('validated', 'published') then
    return coalesce(v_run.validation_report, pg_catalog.jsonb_build_object('status', v_run.status));
  end if;
  if v_run.status <> 'collecting' then
    raise exception using errcode = '55000', message = 'sincronização não pode ser validada neste estado';
  end if;

  select * into v_version from private.epi_dataset_versions where sync_id = p_sync_id for update;
  select count(*), coalesce(sum(record_count), 0), min(batch_number), max(batch_number)
    into v_batch_count, v_batch_records, v_min_batch, v_max_batch
  from private.epi_sync_batches where sync_id = p_sync_id;
  select count(*) into v_record_count
  from private.epi_records where version_id = v_version.version_id;

  if v_batch_count = 0 or v_record_count = 0 then
    raise exception using errcode = '22023', message = 'sincronização vazia não pode ser validada';
  end if;
  if v_min_batch <> 1 or v_max_batch <> v_batch_count or v_batch_records <> v_record_count then
    raise exception using errcode = '22023', message = 'lotes/checkpoints ou contagem de registros inconsistentes';
  end if;
  if v_run.expected_record_count is not null and v_run.expected_record_count <> v_record_count then
    raise exception using errcode = '22023',
      message = 'contagem recebida difere da contagem esperada',
      detail = pg_catalog.format('esperado=%s recebido=%s', v_run.expected_record_count, v_record_count);
  end if;
  if v_run.accepted_record_count <> v_record_count or v_run.batch_count <> v_batch_count then
    raise exception using errcode = '22023', message = 'contadores da execução divergem das tabelas de lote/registros';
  end if;

  select pg_catalog.md5(coalesce(pg_catalog.string_agg(payload_hash, '|' order by batch_number), ''))
    into v_content_hash
  from private.epi_sync_batches where sync_id = p_sync_id;

  v_report := pg_catalog.jsonb_build_object(
    'status', 'validated',
    'dataset_key', v_run.dataset_key,
    'record_count', v_record_count,
    'batch_count', v_batch_count,
    'content_hash', v_content_hash,
    'privacy_rule', 'publicação exclui grupos com 1 a 4 casos; agregados sem microdados',
    'validated_at', pg_catalog.clock_timestamp()
  );

  update private.epi_sync_runs
  set status = 'validated', validation_report = v_report
  where sync_id = p_sync_id;
  update private.epi_dataset_versions
  set status = 'validated', record_count = v_record_count,
      content_hash = v_content_hash, validated_at = pg_catalog.clock_timestamp()
  where version_id = v_version.version_id;

  return v_report;
end;
$function$;

create function private.publish_sync(p_sync_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_run private.epi_sync_runs%rowtype;
  v_version private.epi_dataset_versions%rowtype;
  v_published_count bigint;
  v_published_at timestamptz;
begin
  select * into v_run from private.epi_sync_runs where sync_id = p_sync_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'sincronização não encontrada';
  end if;

  -- Ordem global de bloqueio: advisory por conjunto, depois linha da execução.
  -- begin_sync usa a mesma ordem para evitar deadlocks entre início/publicação.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('acolhesus:' || v_run.dataset_key, 0));
  select * into v_run from private.epi_sync_runs where sync_id = p_sync_id for update;
  select * into v_version from private.epi_dataset_versions where sync_id = p_sync_id for update;

  if v_run.status = 'published' then
    return pg_catalog.jsonb_build_object(
      'sync_id', p_sync_id, 'dataset_key', v_run.dataset_key,
      'version_id', v_version.version_id, 'version_number', v_version.version_number,
      'published_record_count', v_version.published_record_count,
      'status', 'published', 'idempotent_replay', true
    );
  end if;
  if v_run.status <> 'validated' or v_version.status <> 'validated' then
    raise exception using errcode = '55000', message = 'somente uma versão validada pode ser publicada';
  end if;

  select count(*) into v_published_count
  from private.epi_records
  where version_id = v_version.version_id
    and ((measures->>'cases')::numeric = 0 or (measures->>'cases')::numeric >= 5);

  if v_published_count = 0 then
    raise exception using errcode = '22023',
      message = 'nenhum agregado atende ao limiar mínimo de privacidade; publicação anterior preservada';
  end if;

  v_published_at := pg_catalog.clock_timestamp();

  update public.epidemiological_public
  set is_current = false
  where dataset_key = v_run.dataset_key and is_current;

  insert into public.epidemiological_public (
    dataset_key, version_id, version_number, record_key,
    reference_year, reference_period, territory_level, territory_code,
    dimensions, measures, source_key, source_reference, source_updated_at,
    published_at, is_current
  )
  select
    v_run.dataset_key, v_version.version_id, v_version.version_number, r.record_key,
    r.reference_year, r.reference_period, r.territory_level, r.territory_code,
    r.dimensions, r.measures, v_run.source_key, v_run.source_reference,
    v_run.source_updated_at, v_published_at, true
  from private.epi_records r
  where r.version_id = v_version.version_id
    and ((r.measures->>'cases')::numeric = 0 or (r.measures->>'cases')::numeric >= 5);

  insert into private.epi_publications(dataset_key, version_id, version_number, published_at)
  values (v_run.dataset_key, v_version.version_id, v_version.version_number, v_published_at)
  on conflict (dataset_key) do update
    set version_id = excluded.version_id,
        version_number = excluded.version_number,
        published_at = excluded.published_at,
        updated_at = pg_catalog.clock_timestamp();

  update private.epi_dataset_versions
  set status = 'published', published_record_count = v_published_count,
      published_at = v_published_at
  where version_id = v_version.version_id;
  update private.epi_sync_runs
  set status = 'published', finished_at = v_published_at
  where sync_id = p_sync_id;

  return pg_catalog.jsonb_build_object(
    'sync_id', p_sync_id, 'dataset_key', v_run.dataset_key,
    'version_id', v_version.version_id, 'version_number', v_version.version_number,
    'published_record_count', v_published_count, 'status', 'published',
    'idempotent_replay', false, 'published_at', v_published_at
  );
end;
$function$;

create function private.record_sync_failure(
  p_sync_id uuid,
  p_error_code text,
  p_error_message text,
  p_details jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_run private.epi_sync_runs%rowtype;
  v_version_id uuid;
begin
  if p_error_code is null or p_error_code !~ '^[A-Z0-9_-]{2,80}$'
     or p_error_message is null or pg_catalog.length(pg_catalog.btrim(p_error_message)) not between 1 and 1000
     or p_details is null or pg_catalog.jsonb_typeof(p_details) <> 'object'
     or private.has_disallowed_field(p_details, 0) then
    raise exception using errcode = '22023', message = 'detalhes de falha inválidos';
  end if;

  select * into v_run from private.epi_sync_runs where sync_id = p_sync_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'sincronização não encontrada';
  end if;
  if v_run.status = 'published' then
    raise exception using errcode = '55000', message = 'uma versão publicada não pode ser marcada como falha';
  end if;
  if v_run.status = 'failed' then
    return pg_catalog.jsonb_build_object('sync_id', p_sync_id, 'status', 'failed', 'idempotent_replay', true);
  end if;

  update private.epi_sync_runs
  set status = 'failed', error_code = p_error_code,
      error_message = pg_catalog.left(p_error_message, 1000),
      metadata = metadata || pg_catalog.jsonb_build_object('failure_details', p_details),
      finished_at = pg_catalog.clock_timestamp()
  where sync_id = p_sync_id
  returning sync_id into v_version_id;

  update private.epi_dataset_versions
  set status = 'failed'
  where sync_id = p_sync_id;

  return pg_catalog.jsonb_build_object(
    'sync_id', p_sync_id, 'status', 'failed', 'idempotent_replay', false
  );
end;
$function$;

reset role;
revoke create on schema private from acolhesus_writer;
grant acolhesus_writer to postgres with admin option, set false;

-- Nenhuma função interna fica executável por PUBLIC. O coletor recebe somente
-- EXECUTE nas cinco operações de sincronização; não recebe DML em tabelas.
revoke all on function private.has_disallowed_field(jsonb, integer) from public, anon, authenticated, acolhesus_collector;
grant execute on function private.has_disallowed_field(jsonb, integer) to acolhesus_writer;

revoke all on function private.begin_sync(text, text, text, text, timestamptz, integer, jsonb) from public, anon, authenticated;
revoke all on function private.append_sync_batch(uuid, integer, jsonb) from public, anon, authenticated;
revoke all on function private.validate_sync(uuid) from public, anon, authenticated;
revoke all on function private.publish_sync(uuid) from public, anon, authenticated;
revoke all on function private.record_sync_failure(uuid, text, text, jsonb) from public, anon, authenticated;

grant execute on function private.begin_sync(text, text, text, text, timestamptz, integer, jsonb) to acolhesus_collector;
grant execute on function private.append_sync_batch(uuid, integer, jsonb) to acolhesus_collector;
grant execute on function private.validate_sync(uuid) to acolhesus_collector;
grant execute on function private.publish_sync(uuid) to acolhesus_collector;
grant execute on function private.record_sync_failure(uuid, text, text, jsonb) to acolhesus_collector;

comment on table private.epi_sync_runs is
  'Execuções idempotentes de ingestão epidemiológica; somente agregados, sem microdados individuais.';
comment on table private.epi_dataset_versions is
  'Versões imutáveis por conjunto epidemiológico; versões históricas são preservadas.';
comment on table private.epi_sync_batches is
  'Checkpoints idempotentes; sequência contínua de lotes e hash do payload.';
comment on table private.epi_records is
  'Agregados epidemiológicos internos por ano, período e território; nunca notificações individuais.';
comment on table public.epidemiological_public is
  'Snapshots agregados publicados; RLS expõe apenas a versão atual e preserva versões anteriores.';
