// A shared deadline lets retries, fan-out and schema lookups consume one budget
// instead of each adding its own timeout.
export function createDeadline(totalMs, now = () => Date.now()) {
  const budget = Math.max(0, Number(totalMs) || 0);
  const expiresAt = now() + budget;
  return {
    expiresAt,
    remaining: () => Math.max(0, expiresAt - now()),
    expired: () => now() >= expiresAt
  };
}

export function deadlineExceededError(message = 'Prazo da consulta esgotado antes de concluir a requisição.') {
  return Object.assign(new Error(message), { code: 'ETIMEDOUT', deadlineExceeded: true, timeout: true });
}
