import test from 'node:test';
import assert from 'node:assert/strict';
import { validateReadOnlyConnectionConfig } from './check-supabase-connection.mjs';

const ca = '-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----';
const validUrl = 'postgresql://acolhesus_runtime.aujivolkrxcqddzjcbiw:example@aws-0-sa-east-1.pooler.supabase.com:5432/postgres?sslmode=verify-full';

test('accepts only the expected Supavisor session identity, port and TLS mode', () => {
  const parsed = validateReadOnlyConnectionConfig(validUrl, ca);
  assert.equal(parsed.port, '5432');
  assert.equal(decodeURIComponent(parsed.username), 'acolhesus_runtime.aujivolkrxcqddzjcbiw');
});

test('rejects a different database identity', () => {
  assert.throws(
    () => validateReadOnlyConnectionConfig(validUrl.replace('acolhesus_runtime', 'postgres'), ca),
    /identidade acolhesus_runtime/
  );
});

test('rejects a port other than 5432', () => {
  assert.throws(
    () => validateReadOnlyConnectionConfig(validUrl.replace(':5432/', ':6543/'), ca),
    /porta 5432/
  );
});

test('rejects TLS modes weaker than verify-full', () => {
  assert.throws(
    () => validateReadOnlyConnectionConfig(validUrl.replace('verify-full', 'require'), ca),
    /sslmode=verify-full/
  );
});

test('requires a CA certificate', () => {
  assert.throws(() => validateReadOnlyConnectionConfig(validUrl, ''), /CA_CERT ausente ou inválido/);
});
