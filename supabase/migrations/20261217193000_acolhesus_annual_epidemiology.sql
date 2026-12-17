-- AcolheSUS: consulta anual por UF e município, sem criar nova tabela de fatos.
-- A tabela epidemiological_public e o pipeline versionado existentes são reutilizados.

alter table public.epidemiological_sources
  drop constraint if exists epidemiological_sources_data_frequency_check;

alter table public.epidemiological_sources
  add constraint epidemiological_sources_data_frequency_check
  check (data_frequency in ('daily', 'weekly', 'monthly', 'annual', 'irregular'));

create index if not exists epidemiological_public_annual_filter_idx
  on public.epidemiological_public (dataset_key, reference_year, territory_level, territory_code)
  where is_current = true and reference_period = 'annual';

create or replace view public.epidemiological_annual with (security_invoker = true) as
select
  p.dataset_key as disease,
  p.reference_year,
  p.territory_level,
  p.territory_code,
  case when p.territory_level = 'municipality' then p.territory_code else null end as ibge_municipality_code,
  m.municipality_name,
  coalesce(nullif(p.dimensions ->> 'state_uf', ''), m.state_uf) as state_uf,
  nullif(p.measures ->> 'notification_count', '')::bigint as notification_count,
  coalesce(nullif(p.measures ->> 'probable_cases', '')::bigint, nullif(p.measures ->> 'cases', '')::bigint) as probable_cases,
  nullif(p.measures ->> 'confirmed_cases', '')::bigint as confirmed_cases,
  nullif(p.measures ->> 'discarded_cases', '')::bigint as discarded_cases,
  pop.population,
  case
    when pop.population > 0 then round(
      coalesce(nullif(p.measures ->> 'probable_cases', '')::numeric, nullif(p.measures ->> 'cases', '')::numeric)
      * 100000::numeric / pop.population::numeric, 2
    )
    else null::numeric
  end as incidence_rate_per_100k,
  p.source_key,
  p.source_reference,
  p.source_updated_at,
  p.published_at,
  p.version_id,
  p.version_number
from public.epidemiological_public p
left join public.municipalities m
  on p.territory_level = 'municipality' and m.ibge_code = p.territory_code
left join public.territory_population pop
  on pop.territory_level = p.territory_level
 and pop.territory_code = p.territory_code
 and pop.reference_year = p.reference_year
where p.is_current = true
  and p.reference_period = 'annual'
  and p.reference_year between 2019 and 2026;

-- A identidade operacional pertence à role acolhesus_collector, não à role
-- service_role. Esta função oferece somente upsert dos metadados de referência
-- permitidos; não concede escrita genérica nas tabelas públicas.
create or replace function private.upsert_annual_reference_data(
  p_sources jsonb,
  p_municipalities jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_source_count integer;
  v_municipality_count integer;
begin
  if p_sources is null or pg_catalog.jsonb_typeof(p_sources) <> 'array'
     or pg_catalog.jsonb_array_length(p_sources) < 1
     or pg_catalog.jsonb_array_length(p_sources) > 3
     or pg_catalog.octet_length(p_sources::text) > 32768 then
    raise exception using errcode = '22023', message = 'Lista de fontes anuais inválida.';
  end if;
  if p_municipalities is null or pg_catalog.jsonb_typeof(p_municipalities) <> 'array'
     or pg_catalog.jsonb_array_length(p_municipalities) < 5000
     or pg_catalog.jsonb_array_length(p_municipalities) > 6000
     or pg_catalog.octet_length(p_municipalities::text) > 4194304 then
    raise exception using errcode = '22023', message = 'Dimensão municipal do IBGE inválida.';
  end if;

  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_sources) as src(item)
    where pg_catalog.jsonb_typeof(src.item) <> 'object'
       or exists (
         select 1 from pg_catalog.jsonb_object_keys(src.item) as keys(key)
         where keys.key not in ('source_key','dataset_key','publisher','dataset_title','dataset_url','documentation_url','case_definition','is_active')
       )
       or not (
         (src.item->>'source_key' = 'sinan_dengue' and src.item->>'dataset_key' = 'dengue')
         or (src.item->>'source_key' = 'sinan_chikungunya' and src.item->>'dataset_key' = 'chikungunya')
         or (src.item->>'source_key' = 'sinan_zika' and src.item->>'dataset_key' = 'zika')
       )
       or coalesce(src.item->>'publisher','') <> 'Ministério da Saúde'
       or coalesce(src.item->>'dataset_title','') = ''
       or coalesce(src.item->>'dataset_url','') not like 'https://dadosabertos.saude.gov.br/dataset/%'
       or coalesce(src.item->>'documentation_url','') not like 'https://dadosabertos.saude.gov.br/dataset/%'
  ) then
    raise exception using errcode = '22023', message = 'Metadado de fonte fora da lista permitida.';
  end if;

  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_municipalities) as src(item)
    where pg_catalog.jsonb_typeof(src.item) <> 'object'
       or exists (
         select 1 from pg_catalog.jsonb_object_keys(src.item) as keys(key)
         where keys.key not in ('ibge_code','municipality_name','state_uf','state_ibge_code','region','source_key','source_reference')
       )
       or coalesce(src.item->>'ibge_code','') !~ '^[0-9]{7}$'
       or coalesce(src.item->>'state_ibge_code','') <> coalesce(pg_catalog.left(src.item->>'ibge_code', 2),'')
       or coalesce(src.item->>'state_uf','') !~ '^[A-Z]{2}$'
       or coalesce(src.item->>'region','') not in ('N','NE','CO','SE','S')
       or coalesce(src.item->>'source_key','') <> 'ibge_localidades'
       or coalesce(src.item->>'source_reference','') <> 'https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome'
       or pg_catalog.length(pg_catalog.btrim(coalesce(src.item->>'municipality_name',''))) not between 1 and 120
  ) then
    raise exception using errcode = '22023', message = 'Dimensão municipal contém dados inválidos.';
  end if;

  insert into public.epidemiological_sources (
    source_key, dataset_key, publisher, dataset_title, dataset_url,
    documentation_url, data_frequency, case_definition, is_active
  )
  select x.source_key, x.dataset_key, x.publisher, x.dataset_title, x.dataset_url,
         x.documentation_url, 'annual', x.case_definition, coalesce(x.is_active, true)
  from pg_catalog.jsonb_to_recordset(p_sources) as x(
    source_key text, dataset_key text, publisher text, dataset_title text,
    dataset_url text, documentation_url text, case_definition text, is_active boolean
  )
  on conflict (source_key) do update set
    dataset_key = excluded.dataset_key,
    publisher = excluded.publisher,
    dataset_title = excluded.dataset_title,
    dataset_url = excluded.dataset_url,
    documentation_url = excluded.documentation_url,
    data_frequency = 'annual',
    case_definition = excluded.case_definition,
    is_active = excluded.is_active,
    updated_at = pg_catalog.now();
  get diagnostics v_source_count = row_count;

  insert into public.municipalities (
    ibge_code, municipality_name, state_uf, state_ibge_code, region,
    source_key, source_reference, updated_at
  )
  select x.ibge_code, x.municipality_name, x.state_uf, x.state_ibge_code,
         x.region, 'ibge_localidades', x.source_reference, pg_catalog.now()
  from pg_catalog.jsonb_to_recordset(p_municipalities) as x(
    ibge_code text, municipality_name text, state_uf char(2), state_ibge_code text,
    region text, source_key text, source_reference text
  )
  on conflict (ibge_code) do update set
    municipality_name = excluded.municipality_name,
    state_uf = excluded.state_uf,
    state_ibge_code = excluded.state_ibge_code,
    region = excluded.region,
    source_key = excluded.source_key,
    source_reference = excluded.source_reference,
    updated_at = pg_catalog.now();
  get diagnostics v_municipality_count = row_count;

  return pg_catalog.jsonb_build_object(
    'status', 'ok', 'source_rows_upserted', v_source_count,
    'municipality_rows_upserted', v_municipality_count
  );
end;
$function$;

revoke all on function private.upsert_annual_reference_data(jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function private.upsert_annual_reference_data(jsonb, jsonb) to acolhesus_collector;

comment on function private.upsert_annual_reference_data(jsonb, jsonb) is
  'Upsert restrito de fontes SINAN anuais e dimensão municipal oficial IBGE; sem permissão de escrita genérica.';

comment on view public.epidemiological_annual is
  'Agregados anuais oficiais do SINAN por município de residência e UF (2019-2026); sem notificações individuais.';

grant select on public.epidemiological_annual to anon, authenticated;
