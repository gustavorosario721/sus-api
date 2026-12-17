import { Client } from 'pg';
import { pathToFileURL } from 'node:url';

const PROJECT_REF = 'aujivolkrxcqddzjcbiw';
const EXPECTED_POOLER_HOST_SUFFIX = '.pooler.supabase.com';

export function validateReadOnlyConnectionConfig(databaseUrl, caCertificate) {
  let parsed;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('ACOLHESUS_DATABASE_URL ausente ou inválida.');
  }

  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('A URL precisa usar PostgreSQL.');
  }
  if (!parsed.hostname.endsWith(EXPECTED_POOLER_HOST_SUFFIX)
    || !parsed.hostname.includes('sa-east-1')) {
    throw new Error('A conexão precisa usar o Supavisor do projeto na região sa-east-1.');
  }
  if (Number(parsed.port || 5432) !== 5432) {
    throw new Error('A conexão exige Supavisor em modo sessão, porta 5432.');
  }
  if (decodeURIComponent(parsed.username) !== `acolhesus_runtime.${PROJECT_REF}`) {
    throw new Error('A conexão precisa usar a identidade acolhesus_runtime do projeto.');
  }
  if (parsed.searchParams.get('sslmode') !== 'verify-full') {
    throw new Error('A URL precisa exigir sslmode=verify-full.');
  }
  if (!parsed.password) {
    throw new Error('A credencial operacional não está configurada.');
  }
  if (typeof caCertificate !== 'string'
    || !caCertificate.includes('-----BEGIN CERTIFICATE-----')
    || !caCertificate.includes('-----END CERTIFICATE-----')) {
    throw new Error('ACOLHESUS_DB_CA_CERT ausente ou inválido.');
  }
  return parsed;
}

export async function checkSupabasePostgresConnection({
  databaseUrl = process.env.ACOLHESUS_DATABASE_URL,
  caCertificate = process.env.ACOLHESUS_DB_CA_CERT,
  ClientClass = Client
} = {}) {
  validateReadOnlyConnectionConfig(databaseUrl, caCertificate);

  const client = new ClientClass({
    connectionString: databaseUrl,
    ssl: { ca: caCertificate, rejectUnauthorized: true },
    connectionTimeoutMillis: 15000,
    query_timeout: 15000,
    statement_timeout: 15000,
    application_name: 'acolhesus-readonly-connection-check'
  });

  let connected = false;
  try {
    await client.connect();
    connected = true;

    const identity = await client.query('SELECT current_user AS current_user');
    const database = await client.query('SELECT current_database() AS current_database');
    const server = await client.query('SELECT version() AS version');

    const currentUser = identity.rows?.[0]?.current_user;
    if (currentUser !== 'acolhesus_runtime') {
      throw new Error('A identidade PostgreSQL autenticada não corresponde a acolhesus_runtime.');
    }

    const tlsSocket = client.connection?.stream;
    if (!tlsSocket?.encrypted || tlsSocket.authorized !== true || tlsSocket.authorizationError) {
      throw new Error('A sessão não comprovou TLS com certificado validado.');
    }

    let sslStats = null;
    let sslStatsAvailable = true;
    try {
      const result = await client.query(
        'SELECT ssl, version, cipher FROM pg_stat_ssl WHERE pid = pg_backend_pid()'
      );
      sslStats = result.rows?.[0] ?? null;
      if (sslStats && sslStats.ssl !== true) {
        throw new Error('pg_stat_ssl informou que a sessão não está protegida por SSL.');
      }
    } catch (error) {
      if (error.message.includes('não está protegida')) throw error;
      sslStatsAvailable = false;
    }

    return {
      connected: true,
      currentUser,
      currentDatabase: database.rows?.[0]?.current_database ?? null,
      serverVersion: server.rows?.[0]?.version ?? null,
      tls: {
        encrypted: tlsSocket.encrypted === true,
        certificateAuthorized: tlsSocket.authorized === true,
        pgStatSslAvailable: sslStatsAvailable,
        pgStatSsl: sslStats
      },
      writesPerformed: false
    };
  } finally {
    if (connected) await client.end();
  }
}

async function main() {
  try {
    const result = await checkSupabasePostgresConnection();
    console.log('CONEXAO_POSTGRESQL=OK');
    console.log(`USUARIO_AUTENTICADO=${result.currentUser}`);
    console.log(`BANCO=${result.currentDatabase}`);
    console.log(`TLS_VALIDADO=${result.tls.encrypted && result.tls.certificateAuthorized ? 'SIM' : 'NAO'}`);
    console.log(`PG_STAT_SSL_DISPONIVEL=${result.tls.pgStatSslAvailable ? 'SIM' : 'NAO (socket TLS validado)'}`);
    console.log('OPERACOES_DE_ESCRITA=0');
    console.log('PUBLICACAO=NAO_EXECUTADA');
  } catch (error) {
    console.error(`FALHA_CONEXAO_POSTGRESQL: ${error.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
