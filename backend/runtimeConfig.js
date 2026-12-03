// Configuração de runtime lida do ambiente. Valores inválidos ou ausentes usam o
// padrão seguro, nunca NaN: um NaN no limitador de taxa desligaria a proteção em silêncio.

export function boundedConfigInteger(value, fallback, min, max) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(number)));
}

export function rateLimitSettings(env = process.env) {
  return {
    windowMs: boundedConfigInteger(env.RATE_LIMIT_WINDOW_MS, 60000, 1000, 3600000),
    limit: boundedConfigInteger(env.RATE_LIMIT_MAX, 90, 1, 10000)
  };
}

// Mensagens internas de erro só são expostas em desenvolvimento local, explicitamente.
// Ambiente sem NODE_ENV definido não recebe detalhes (fail-closed).
export function exposesErrorDetail(env = process.env) {
  return env.NODE_ENV === 'development';
}
