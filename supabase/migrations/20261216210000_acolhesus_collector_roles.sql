-- AcolheSUS — roles internas para futura sincronização epidemiológica.
-- Etapa preparatória: nenhuma credencial de login é criada ou configurada.
-- O coletor permanece NOLOGIN até uma autorização separada para credenciais.

do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'acolhesus_writer') then
    create role acolhesus_writer
      nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
  end if;

  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'acolhesus_collector') then
    create role acolhesus_collector
      nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
  end if;
end
$$;

-- O schema não é exposto pela Data API. USAGE não concede acesso a tabelas
-- nem EXECUTE em funções cujo privilégio tenha sido explicitamente revogado.
grant usage on schema private to acolhesus_writer;
grant usage on schema private to acolhesus_collector;

-- Funções futuras criadas por postgres no schema privado não serão executáveis
-- implicitamente por PUBLIC. Cada função aprovada deverá receber GRANT EXECUTE
-- explícito para acolhesus_collector após sua criação e validação.
alter default privileges for role postgres in schema private
  revoke execute on functions from public;

comment on role acolhesus_writer is
  'AcolheSUS: role interna sem login; proprietária efetiva de funções controladas de sincronização.';
comment on role acolhesus_collector is
  'AcolheSUS: role sem login nesta etapa; futura identidade restrita do coletor, sem acesso direto a tabelas.';
