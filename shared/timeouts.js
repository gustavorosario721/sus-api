// Single source of truth for the request timeout hierarchy.
// Relationships (checked by backend/timeoutBudget.test.js):
//   MIN_ATTEMPT_MS < GATEWAY_CALL_MAX_MS <= BACKEND_REQUEST_BUDGET_MS < VERCEL_FUNCTION_MAX_MS < CLIENT_REQUEST_TIMEOUT_MS

// Must equal functions.maxDuration in vercel.json for api/**/*.js.
export const VERCEL_FUNCTION_MAX_MS = 60000;

// Total deadline for one backend request to external data (schema + attempts + retries).
// Leaves ~10 s for response assembly before Vercel terminates the function.
export const BACKEND_REQUEST_BUDGET_MS = 50000;

// Browser must wait longer than the longest possible Vercel response, so the
// browser never aborts a request that the backend would answer with a clean error.
export const CLIENT_REQUEST_TIMEOUT_MS = 65000;

// One upstream HTTP attempt (DEMAS/IBGE), bounded per attempt.
// The longer ceiling is reserved for the expensive annual Dengue filter.
export const UPSTREAM_ATTEMPT_DEFAULT_MS = 12000;
export const UPSTREAM_ATTEMPT_MIN_MS = 1000;
export const UPSTREAM_ATTEMPT_MAX_MS = 40000;
// Single-attempt budget for the slow DEMAS Dengue annual filter.
export const DENGUE_YEAR_QUERY_TIMEOUT_MS = 40000;

// Vercel -> Render call. Default leaves room for a Render Free cold start.
// RENDER_DATA_GATEWAY_TIMEOUT_MS is clamped to [MIN, MAX]; the request deadline
// still bounds the call even when the env value is larger.
export const GATEWAY_CALL_DEFAULT_MS = 45000;
export const GATEWAY_CALL_MIN_MS = 5000;
export const GATEWAY_CALL_MAX_MS = 50000;

// Budget the gateway receives is the caller's remaining time minus this margin,
// so the gateway gives up before the caller's own timer fires.
export const GATEWAY_BUDGET_MARGIN_MS = 2000;
export const GATEWAY_BUDGET_MAX_MS = 50000;

// Smallest slice of time in which another attempt is worth starting.
export const MIN_ATTEMPT_MS = 1500;
