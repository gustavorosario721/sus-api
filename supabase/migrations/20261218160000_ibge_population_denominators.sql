-- AcolheSUS: carga restrita dos denominadores populacionais oficiais IBGE/SIDRA.
-- A tabela public.territory_population e a view public.epidemiological_annual
-- já existem. Esta migration adiciona somente a função segura de upsert.

create or replace function private.upsert_territory_population(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_rows integer;
begin
  if p_rows is null or pg_catalog.jsonb_typeof(p_rows) <> 'array' then
    raise exception using errcode = '22023', message = 'Lote populacional deve ser um array JSON.';
  end if;

  if pg_catalog.jsonb_array_length(p_rows) < 1
     or pg_catalog.jsonb_array_length(p_rows) > 500
     or pg_catalog.octet_length(p_rows::text) > 1048576 then
    raise exception using errcode = '22023', message = 'Lote populacional inválido.';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(p_rows) as src(item)
    where pg_catalog.jsonb_typeof(src.item) <> 'object'
       or exists (
         select 1
         from pg_catalog.jsonb_object_keys(src.item) as keys(key)
         where keys.key not in (
           'territory_level', 'territory_code', 'reference_year',
           'population', 'source_key', 'source_reference', 'source_updated_at'
         )
       )
       or coalesce(src.item->>'territory_level', '') not in ('country', 'state', 'municipality')
       or coalesce(src.item->>'territory_code', '') !~ '^[0-9]+$'
       or coalesce(src.item->>'source_key', '') <> 'ibge_sidra_6579'
       or coalesce(src.item->>'source_reference', '') !~ '^https://apisidra\.ibge\.gov\.br/values/t/6579/n(1|3|6)/all/v/9324/p/(2019|2020|2021|2024|2025|2026)$'
       or right(coalesce(src.item->>'source_reference', ''), 4) <> coalesce(src.item->>'reference_year', '')
       or coalesce(src.item->>'reference_year', '') !~ '^(2019|2020|2021|2024|2025|2026)$'
       or coalesce(src.item->>'population', '') !~ '^[1-9][0-9]*$'
       or (src.item->>'territory_level' = 'country' and (
         src.item->>'territory_code' <> '1'
         or src.item->>'source_reference' !~ '/n1/'
       ))
       or (src.item->>'territory_level' = 'state' and (
         src.item->>'territory_code' not in (
           '11','12','13','14','15','16','17','21','22','23','24','25','26',
           '27','28','29','31','32','33','35','41','42','43','50','51','52','53'
         )
         or src.item->>'source_reference' !~ '/n3/'
       ))
       or (src.item->>'territory_level' = 'municipality' and (
         src.item->>'territory_code' !~ '^[0-9]{7}$'
         or pg_catalog.left(src.item->>'territory_code', 2) not in (
           '11','12','13','14','15','16','17','21','22','23','24','25','26',
           '27','28','29','31','32','33','35','41','42','43','50','51','52','53'
         )
         or src.item->>'source_reference' !~ '/n6/'
       ))
       or coalesce(src.item->>'population', '0')::numeric > 1000000000
  ) then
    raise exception using errcode = '22023', message = 'Lote contém denominadores fora do contrato oficial IBGE/SIDRA.';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(p_rows) as src(item)
    group by src.item->>'territory_level',
             src.item->>'territory_code',
             src.item->>'reference_year'
    having pg_catalog.count(*) > 1
  ) then
    raise exception using errcode = '22023', message = 'Lote contém chaves territoriais duplicadas.';
  end if;

  insert into public.territory_population (
    territory_level, territory_code, reference_year, population,
    source_key, source_reference, source_updated_at
  )
  select
    x.territory_level, x.territory_code, x.reference_year::smallint,
    x.population::bigint, x.source_key, x.source_reference,
    x.source_updated_at
  from pg_catalog.jsonb_to_recordset(p_rows) as x(
    territory_level text, territory_code text, reference_year text,
    population text, source_key text, source_reference text,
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
  'Upsert idempotente dos denominadores oficiais IBGE/SIDRA, tabela 6579 e variável 9324; somente role acolhesus_collector. Não altera fatos epidemiológicos.';
