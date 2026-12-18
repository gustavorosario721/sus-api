// Shared request timeout hierarchy for the Render API and browser client.
// Relationships: MIN_ATTEMPT_MS < GATEWAY_CALL_MAX_MS <= BACKEND_REQUEST_BUDGET_MS < CLIENT_REQUEST_TIMEOUT_MS.

// Total deadline for one backend request to external data (schema + attempts + retries).
// Render runs the API as a persistent Node.js web service, not a Vercel Function.
export const BACKEND_REQUEST_BUDGET_MS = 50000;

// Browser waits longer than the backend request budget so the API can return a clean error.
export const CLIENT_REQUEST_TIMEOUT_MS = 65000;

// One upstream HTTP attempt (DEMAS/IBGE), bounded per attempt.
// The longer ceiling is reserved for the expensive annual Dengue filter.
export const UPSTREAM_ATTEMPT_DEFAULT_MS = 12000;
export const UPSTREAM_ATTEMPT_MIN_MS = 1000;
export const UPSTREAM_ATTEMPT_MAX_MS = 40000;
// Single-attempt budget for the slow DEMAS Dengue annual filter.
export const DENGUE_YEAR_QUERY_TIMEOUT_MS = 40000;

// Render API -> Render Data Gateway call.
// RENDER_DATA_GATEWAY_TIMEOUT_MS is clamped to [MIN, MAX]; the request deadline
// still bounds the call even when the env value is larger.
export const GATEWAY_CALL_DEFAULT_MS = 45000;
export const GATEWAY_CALL_MIN_MS = 5000;
export const GATEWAY_CALL_MAX_MS = 50000;

// The gateway receives a smaller budget so it fails before its caller's deadline.
export const GATEWAY_BUDGET_MARGIN_MS = 2000;
export const GATEWAY_BUDGET_MAX_MS = 50000;

// Smallest slice of time in which another attempt is worth starting.
export const MIN_ATTEMPT_MS = 1500;