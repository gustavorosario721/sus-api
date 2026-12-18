-- Denominadores populacionais oficiais do IBGE/SIDRA para a incidência anual.
-- A tabela territory_population já existe; esta migration acrescenta apenas
-- uma função restrita de carga e metadados de proveniência à view anual.

create or replace function private.upsert_territory_population(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_rows integer;
begin
  if p_rows is null
     or pg_catalog.jsonb_typeof(p_rows) <> 'array'
     or pg_catalog.jsonb_array_length(p_rows) < 1
     or pg_catalog.jsonb_array_length(p_rows) > 500
     or pg_catalog.octet_length(p_rows::text) > 1048576 then
    raise exception using errcode = '22023', message = 'Lote populacional inválido.';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(p_rows) as source(item)
    where pg_catalog.jsonb_typeof(source.item) <> 'object'
       or exists (
         select 1
         from pg_catalog.jsonb_object_keys(source.item) as keys(key)
         where keys.key not in (
           'territory_level', 'territory_code', 'reference_year',
           'population', 'source_key', 'source_reference', 'source_updated_at'
         )
       )
       or coalesce(source.item->>'territory_level', '') not in ('country', 'state', 'municipality')
       or coalesce(source.item->>'territory_code', '') !~ '^[0-9]+$'
       or coalesce(source.item->>'source_key', '') <> 'ibge_sidra_6579'
       or coalesce(source.item->>'source_reference', '') !~ '^https://servicodados\.ibge\.gov\.br/api/v3/agregados/6579/periodos/(2019|2020|2021|2024|2025|2026)/variaveis/9324\?localidades=N(3|6)%5Ball%5D
       or coalesce(source.item->>'reference_year', '') !~ '^(2019|2020|2021|2024|2025|2026)$'
       or coalesce(source.item->>'population', '') !~ '^[1-9][0-9]*$'
       or (source.item->>'territory_level' = 'country' and source.item->>'territory_code' <> '1')
       or (source.item->>'territory_level' = 'state' and (
         source.item->>'territory_code' not in (
           '11','12','13','14','15','16','17','21','22','23','24','25','26',
           '27','28','29','31','32','33','35','41','42','43','50','51','52','53'
         )
       ))
       or (source.item->>'territory_level' = 'municipality' and source.item->>'territory_code' !~ '^[0-9]{7}$')
       or coalesce(source.item->>'population', '0')::numeric > 1000000000
  ) then
    raise exception using errcode = '22023', message = 'Lote populacional contém registros fora do contrato IBGE/SIDRA.';
  end if;

  insert into public.territory_population (
    territory_level, territory_code, reference_year, population,
    source_key, source_reference, source_updated_at, loaded_at
  )
  select
    x.territory_level, x.territory_code, x.reference_year,
    x.population, x.source_key, x.source_reference,
    x.source_updated_at, pg_catalog.now()
  from pg_catalog.jsonb_to_recordset(p_rows) as x(
    territory_level text, territory_code text, reference_year smallint,
    population bigint, source_key text, source_reference text,
    source_updated_at timestamptz
  )
  on conflict (territory_level, territory_code, reference_year) do update set
    population = excluded.population,
    source_key = excluded.source_key,
    source_reference = excluded.source_reference,
    source_updated_at = excluded.source_updated_at,
    loaded_at = pg_catalog.now();

  get diagnostics v_rows = row_count;
  return pg_catalog.jsonb_build_object('status', 'ok', 'rows_upserted', v_rows);
end;
$function$;

revoke all on function private.upsert_territory_population(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function private.upsert_territory_population(jsonb)
  to acolhesus_collector;

comment on function private.upsert_territory_population(jsonb) is
  'Upsert em lotes de estimativas oficiais de população do IBGE/SIDRA (tabela 6579, variável 9324); somente role acolhesus_collector.';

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
  pop.source_key as population_source_key,
  pop.source_reference as population_source_reference,
  pop.source_updated_at as population_source_updated_at,
  pop.loaded_at as population_loaded_at,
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

comment on view public.epidemiological_annual is
  'Agregados anuais SINAN com população oficial IBGE/SIDRA e incidência por 100 mil habitantes; sem notificações individuais.';

       or coalesce(source.item->>'reference_year', '') !~ '^(2019|2020|2021|2024|2025|2026)$'
       or coalesce(source.item->>'population', '') !~ '^[1-9][0-9]*$'
       or (source.item->>'territory_level' = 'country' and source.item->>'territory_code' <> '1')
       or (source.item->>'territory_level' = 'state' and (
         source.item->>'territory_code' not in (
           '11','12','13','14','15','16','17','21','22','23','24','25','26',
           '27','28','29','31','32','33','35','41','42','43','50','51','52','53'
         )
       ))
       or (source.item->>'territory_level' = 'municipality' and source.item->>'territory_code' !~ '^[0-9]{7}$')
       or coalesce(source.item->>'population', '0')::numeric > 1000000000
  ) then
    raise exception using errcode = '22023', message = 'Lote populacional contém registros fora do contrato IBGE/SIDRA.';
  end if;

  insert into public.territory_population (
    territory_level, territory_code, reference_year, population,
    source_key, source_reference, source_updated_at, loaded_at
  )
  select
    x.territory_level, x.territory_code, x.reference_year,
    x.population, x.source_key, x.source_reference,
    x.source_updated_at, pg_catalog.now()
  from pg_catalog.jsonb_to_recordset(p_rows) as x(
    territory_level text, territory_code text, reference_year smallint,
    population bigint, source_key text, source_reference text,
    source_updated_at timestamptz
  )
  on conflict (territory_level, territory_code, reference_year) do update set
    population = excluded.population,
    source_key = excluded.source_key,
    source_reference = excluded.source_reference,
    source_updated_at = excluded.source_updated_at,
    loaded_at = pg_catalog.now();

  get diagnostics v_rows = row_count;
  return pg_catalog.jsonb_build_object('status', 'ok', 'rows_upserted', v_rows);
end;
$function$;

revoke all on function private.upsert_territory_population(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function private.upsert_territory_population(jsonb)
  to acolhesus_collector;

comment on function private.upsert_territory_population(jsonb) is
  'Upsert em lotes de estimativas oficiais de população do IBGE/SIDRA (tabela 6579, variável 9324); somente role acolhesus_collector.';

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
  pop.source_key as population_source_key,
  pop.source_reference as population_source_reference,
  pop.source_updated_at as population_source_updated_at,
  pop.loaded_at as population_loaded_at,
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

comment on view public.epidemiological_annual is
  'Agregados anuais SINAN com população oficial IBGE/SIDRA e incidência por 100 mil habitantes; sem notificações individuais.';
