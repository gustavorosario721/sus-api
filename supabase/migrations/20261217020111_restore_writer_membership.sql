-- AcolheSUS — remove a associação transitória criada pelo executor postgres.
-- Preserva a associação administrativa preexistente concedida por supabase_admin.
revoke acolhesus_writer from postgres;
