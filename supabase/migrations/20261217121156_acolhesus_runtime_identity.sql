do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_roles where rolname = 'acolhesus_runtime'
  ) then
    create role acolhesus_runtime
      login inherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
  end if;
end
$$;

-- The runtime inherits only the collector's five EXECUTE grants.
-- SET ROLE and ADMIN OPTION are disabled; no writer membership or table DML.
grant acolhesus_collector to acolhesus_runtime
  with inherit true, set false, admin false;

revoke acolhesus_writer from acolhesus_runtime;

comment on role acolhesus_runtime is
  'AcolheSUS operational login. Inherits only acolhesus_collector function EXECUTE privileges; password must be provisioned through an approved secret manager before use.';
