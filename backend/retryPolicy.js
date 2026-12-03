import { classifyUpstreamError, isTooLargeError } from './upstreamErrors.js';
import { MIN_ATTEMPT_MS } from '../shared/timeouts.js';
import { deadlineExceededError } from './deadline.js';

// Retry rules, applied in exactly one layer per hop to avoid multiplying attempts:
// - Backend -> gateway: the gateway already retries upstream failures, so the backend
//   only retries transport failures to the gateway (e.g. connection refused while the
//   service restarts). Gateway-reported errors are not retried.
// - Gateway -> DEMAS/IBGE: retries transient HTTP statuses and transport errors,
//   bounded by the request deadline.
const RETRYABLE_UPSTREAM_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const RETRYABLE_DIRECT_KINDS = new Set(['timeout', 'connection', 'unavailable', 'rate_limit']);

export function isRetryableFailure(error) {
  if (!error || error.deadlineExceeded) return false;
  if (typeof error.code === 'string' && error.code.startsWith('DATA_GATEWAY_')) return false;
  const { kind } = classifyUpstreamError(error);
  if (error.gateway) return kind === 'gateway_unavailable';
  return RETRYABLE_DIRECT_KINDS.has(kind);
}

export function isRetryableUpstreamFailure(error) {
  if (!error || error.deadlineExceeded) return false;
  if (isTooLargeError(error)) return false;
  if (error.response) return RETRYABLE_UPSTREAM_STATUS.has(error.response.status);
  return true;
}

function retryAfterMs(error, maxMs) {
  const header = error?.response?.headers?.['retry-after'];
  const seconds = Number(header);
  if (header === undefined || !Number.isFinite(seconds) || seconds < 0) return null;
  return Math.min(seconds * 1000, maxMs);
}

// Runs `operation` at most `attempts` times. Every attempt and every backoff sleep is
// checked against the shared deadline, so retries never extend the total budget.
export async function runWithRetry(operation, options = {}) {
  const {
    attempts = 2,
    deadline,
    isRetryable = isRetryableFailure,
    baseDelayMs = 300,
    maxDelayMs = 1500,
    maxRetryAfterMs = 5000,
    sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
  } = options;
  if (!Number.isInteger(attempts) || attempts < 1) throw new RangeError('attempts must be a positive integer');

  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const remaining = deadline ? deadline.remaining() : Infinity;
    if (remaining < MIN_ATTEMPT_MS) break;
    try {
      return await operation({ attempt, remaining });
    } catch (error) {
      lastError = error;
      if (attempt === attempts - 1 || !isRetryable(error)) break;
      const wait = retryAfterMs(error, maxRetryAfterMs) ?? Math.min(baseDelayMs * 2 ** attempt, maxDelayMs);
      const left = deadline ? deadline.remaining() : Infinity;
      if (left - wait < MIN_ATTEMPT_MS) break;
      await sleep(wait);
    }
  }
  throw lastError ?? deadlineExceededError();
}
