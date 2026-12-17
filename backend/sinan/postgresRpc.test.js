import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabasePostgresRpc, validateSupavisorConnectionString } from './postgresRpc.js';

const validUrl = 'postgresql://acolhesus_runtime.aujivolkrxcqddzjcbiw:secret@aws-0-sa-east-1.pooler.supabase.com:5432/postgres?sslmode=verify-full';

class FakeClient {
  constructor(options) {
    this.options = options;
    this.calls = [];
    FakeClient.last = this;
  }
  async connect() { this.connected = true; }
  async query(sql, values) {
    this.calls.push({ sql, values });
    return { rows: [{ data: { status: 'ok' } }] };
  }
  async end() { this.closed = true; }
}

test('valida modo sessão, porta 5432, identidade runtime e TLS verify-full', () => {
  const parsed = validateSupavisorConnectionString(validUrl);
  assert.equal(parsed.port, '5432');
  assert.equal(parsed.searchParams.get('sslmode'), 'verify-full');
  assert.throws(() => validateSupavisorConnectionString(validUrl.replace(':5432/', ':6543/')), /modo sessão/);
  assert.throws(() => validateSupavisorConnectionString(validUrl.replace('acolhesus_runtime.', 'postgres.')), /acolhesus_runtime/);
  assert.throws(() => validateSupavisorConnectionString(validUrl.replace('sslmode=verify-full', 'sslmode=require')), /validação integral/);
  assert.throws(() => validateSupavisorConnectionString(validUrl.replace('pooler.supabase.com', 'db.supabase.co')), /Supavisor/);
});

test('configura TLS verificado e chama somente as cinco RPCs permitidas', async () => {
  const transport = await createSupabasePostgresRpc({ databaseUrl: validUrl, ClientClass: FakeClient, caCertificate: '-----BEGIN CERTIFICATE-----\\nTEST\\n-----END CERTIFICATE-----' });
  const client = FakeClient.last;
  assert.equal(client.connected, true);
  assert.equal(client.options.ssl.rejectUnauthorized, true);
  assert.match(client.options.ssl.ca, /BEGIN CERTIFICATE/);
  assert.equal(client.options.application_name, 'acolhesus-runtime-collector');

  const begin = await transport.rpc('begin_sync', {
    p_dataset_key: 'dengue',
    p_source_key: 'sinan',
    p_idempotency_key: 'a'.repeat(64),
    p_source_reference: 'https://dadosabertos.saude.gov.br/dataset/arboviroses-dengue',
    p_source_updated_at: null,
    p_expected_record_count: 1,
    p_metadata: { aggregate_count: 1 }
  });
  assert.deepEqual(begin.data, { status: 'ok' });
  assert.match(client.calls[0].sql, /private\.begin_sync/);
  assert.equal(JSON.parse(client.calls[0].values[6]).aggregate_count, 1);

  await transport.rpc('append_sync_batch', { p_sync_id: '00000000-0000-0000-0000-000000000001', p_batch_number: 1, p_rows: [{ measures: { cases: 5 } }] });
  assert.match(client.calls[1].sql, /private\.append_sync_batch/);
  assert.deepEqual(JSON.parse(client.calls[1].values[2]), [{ measures: { cases: 5 } }]);

  await transport.rpc('validate_sync', { p_sync_id: '00000000-0000-0000-0000-000000000001' });
  await transport.rpc('publish_sync', { p_sync_id: '00000000-0000-0000-0000-000000000001' });
  await transport.rpc('record_sync_failure', {
    p_sync_id: '00000000-0000-0000-0000-000000000001',
    p_error_code: 'COLLECTOR_SYNC_FAILED',
    p_error_message: 'Falha definitiva.',
    p_details: { phase: 'validate_sync' }
  });
  assert.equal(client.calls.length, 5);
  await transport.close();
  assert.equal(client.closed, true);
});

test('bloqueia RPC não prevista no contrato', async () => {
  const transport = await createSupabasePostgresRpc({ databaseUrl: validUrl, ClientClass: FakeClient, caCertificate: '-----BEGIN CERTIFICATE-----\\nTEST\\n-----END CERTIFICATE-----' });
  await assert.rejects(transport.rpc('drop_table', {}), /não permitida/);
  await transport.close();
});

test('recusa conexão sem certificado raiz confiável', async () => {
  await assert.rejects(
    createSupabasePostgresRpc({ databaseUrl: validUrl, ClientClass: FakeClient, caCertificate: '' }),
    /ACOLHESUS_DB_CA_CERT/
  );
});
