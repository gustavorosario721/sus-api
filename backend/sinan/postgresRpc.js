import { Client } from 'pg';

const PROJECT_REF = 'aujivolkrxcqddzjcbiw';
const RPC_QUERIES = Object.freeze({
  begin_sync: {
    sql: 'select private.begin_sync($1::text, $2::text, $3::text, $4::text, $5::timestamptz, $6::integer, $7::jsonb) as data',
    values: args => [
      args.p_dataset_key, args.p_source_key, args.p_idempotency_key,
      args.p_source_reference, args.p_source_updated_at ?? null,
      args.p_expected_record_count ?? null, JSON.stringify(args.p_metadata || {})
    ]
  },
  append_sync_batch: {
    sql: 'select private.append_sync_batch($1::uuid, $2::integer, $3::jsonb) as data',
    values: args => [args.p_sync_id, args.p_batch_number, JSON.stringify(args.p_rows)]
  },
  validate_sync: {
    sql: 'select private.validate_sync($1::uuid) as data',
    values: args => [args.p_sync_id]
  },
  publish_sync: {
    sql: 'select private.publish_sync($1::uuid) as data',
    values: args => [args.p_sync_id]
  },
  record_sync_failure: {
    sql: 'select private.record_sync_failure($1::uuid, $2::text, $3::text, $4::jsonb) as data',
    values: args => [
      args.p_sync_id, args.p_error_code, args.p_error_message,
      JSON.stringify(args.p_details || {})
    ]
  }
});

export function validateSupavisorConnectionString(connectionString) {
  let parsed;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error('ACOLHESUS_DATABASE_URL ausente ou inválida.');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('A conexão do coletor deve usar PostgreSQL.');
  }
  if (!parsed.hostname.endsWith('.pooler.supabase.com')
    || !parsed.hostname.includes('sa-east-1')) {
    throw new Error('A conexão deve usar o Supavisor do projeto na região sa-east-1.');
  }
  if (Number(parsed.port || 5432) !== 5432) {
    throw new Error('O coletor exige Supavisor em modo sessão, porta 5432.');
  }
  const expectedUser = `acolhesus_runtime.${PROJECT_REF}`;
  if (decodeURIComponent(parsed.username) !== expectedUser) {
    throw new Error('A conexão deve autenticar exclusivamente como acolhesus_runtime.');
  }
  if (parsed.searchParams.get('sslmode') !== 'verify-full') {
    throw new Error('A conexão exige TLS com validação integral do certificado (sslmode=verify-full).');
  }
  if (!parsed.password) throw new Error('A credencial operacional não foi configurada.');
  return parsed;
}

export async function createSupabasePostgresRpc({
  databaseUrl = process.env.ACOLHESUS_DATABASE_URL,
  ClientClass = Client,
  caCertificate = process.env.ACOLHESUS_DB_CA_CERT
} = {}) {
  validateSupavisorConnectionString(databaseUrl);
  if (typeof caCertificate !== 'string' || !caCertificate.includes('-----BEGIN CERTIFICATE-----')) {
    throw new Error('Certificado raiz do Supabase ausente; configure ACOLHESUS_DB_CA_CERT.');
  }
  const client = new ClientClass({
    connectionString: databaseUrl,
    ssl: { ca: caCertificate, rejectUnauthorized: true },
    connectionTimeoutMillis: 15000,
    statement_timeout: 120000,
    query_timeout: 120000,
    keepAlive: true,
    application_name: 'acolhesus-runtime-collector'
  });
  await client.connect();

  return {
    async rpc(name, args) {
      const definition = RPC_QUERIES[name];
      if (!definition) throw new Error('RPC não permitida pelo contrato operacional.');
      const result = await client.query(definition.sql, definition.values(args));
      return { data: result.rows?.[0]?.data ?? null };
    },
    async close() {
      await client.end();
    }
  };
}
