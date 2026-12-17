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

-- O schema private não é exposto pela Data API. USAGE não concede acesso
-- a tabelas nem execução de funções sem um GRANT EXECUTE explícito.
grant usage on schema private to acolhesus_writer;
grant usage on schema private to acolhesus_collector;

comment on role acolhesus_writer is
  'AcolheSUS: role interna sem login; proprietária efetiva de funções controladas de sincronização.';
comment on role acolhesus_collector is
  'AcolheSUS: role sem login nesta etapa; futura identidade restrita do coletor, sem acesso direto a tabelas.';

-- IMPORTANTE: cada função futura deverá revogar EXECUTE de PUBLIC e conceder
-- EXECUTE apenas ao acolhesus_collector, após validação individual.
