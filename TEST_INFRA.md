# E2E Test Infrastructure — VN2000-WGS84 v2.9.0

## 1. Philosophy & Test Runner
- **Zero-Dependency Standard Runner**: Uses Node.js built-in `node:test` and `node:assert/strict` (Node v22.x in this workspace) alongside `node:fs`, `node:path`, `node:vm`, `node:crypto`, and `node:events`. No Playwright, Jest, Mocha, or npm packages required.
- **Opaque-Box Contract Testing**: Every E2E test derives its inputs and expected outputs strictly from `PROJECT.md § Interface Contracts`, `ORIGINAL_REQUEST.md`, and `AGENTS.md §2` (UI Isolation Principle). Internal implementation variables or private helper functions are never assumed.
- **Dual-Mode Truthfulness (Zero Fake Data)**: Tests explicitly assert both modes:
  - **Local / Offline Mode** (no env vars): Web Crypto PBKDF2 local accounts, `BroadcastChannel` + `localStorage` presence, `Intl` timezone region estimate (`VN` vs `OTHER`), honest `scope: 'local'` / `'server-memory'` labeling, zero fake/random numbers.
  - **Global / Verified Mode** (env vars set): Google ID token verification via `tokeninfo`, HMAC-signed `HttpOnly` `vn2k_session` cookie, strict `dnpn.ttqt@gmail.com` admin grant rule, `x-vercel-ip-country` header region tracking.

## 2. Test Harnesses & Helpers (in `tests/e2e_v290_auth_ai_admin.test.js`)
| Helper | Purpose |
|--------|---------|
| `makeReq({ method, url, headers, body })` | Builds a minimal Vercel/Node serverless `IncomingMessage`-like request object with parsed/lowercased headers and JSON body. |
| `makeRes()` | Captures `statusCode`, headers (`setHeader`/`getHeader`/`writeHead`), `Set-Cookie` headers, raw body, and parsed `.json()` / `.cookieHeader()`. |
| `withEnv(overrides, fn)` | Deterministically overrides `process.env` keys for the duration of a test and restores originals in `finally`. |
| `withMockFetch(mockFn, fn)` | Intercepts `global.fetch` (and passes `mockFn` as optional 3rd handler arg, mirroring `api/ai.js`) for Google `tokeninfo` and Upstash Redis REST simulation without real network calls. |
| `loadModuleFresh(relPath)` | Clears `require.cache` entry and loads a CommonJS module (`api/auth.js`, `api/analytics.js`, `api/admin.js`, etc.) with clean module-level state. |
| `mintSessionCookie({ email, verified, name, picture, aud, clientId, secret })` | Obtains a **real** signed `vn2k_session` cookie through `api/auth.js` (`POST { action: 'google', credential }`) using a mocked `tokeninfo` response, so cookie tampering and admin tests stay 100% opaque-box. |
| `createBrowserSandbox({ storage, search, timeZone, fetchImpl })` | Executes client modules (`src/core/auth_service.js`, `src/core/analytics_service.js`) inside an isolated `node:vm` context with native `crypto.subtle` (real PBKDF2 SHA-256), `safeStorage` / `localStorage`, `Intl.DateTimeFormat`, `BroadcastChannel` stub, and mocked `fetch`. |
| `extractBalancedSection(html, id)` | Extracts a balanced `<section id="...">...</section>` block to verify UI isolation (`AGENTS.md §2`) and confirm new containers live outside the 9 main app screens. |
| `readText(relPath)` / `fileExists(relPath)` | Safe UTF-8 file readers for contract verification across `index.html`, `sw.js`, `server.js`, `assistant.js`, `ui-assistant.css`, `app.js`, `app-shell.js`, `src/ui/*`, `package.json`, and `feature_list.json`. |

## 3. Four-Tier Coverage Architecture
1. **Tier 1 — Feature Coverage (Isolated Happy Paths)**: One or more focused tests per feature in `PROJECT.md § Feature Inventory` (F-AUTH-API, F-ANALYTICS-API, F-ADMIN-API, F-SW-BYPASS, F-AUTH-CLIENT, F-ANALYTICS-CLIENT, F-AUTH-UI, F-AI-LANDING, F-AI-GUEST-GATING, F-APP-GATING, F-WIRING-VERSION, F-ADMIN-DASHBOARD).
2. **Tier 2 — Boundary & Corner Cases**: Invalid/empty inputs, short passwords, duplicate emails, tampered HMAC cookies, unverified Google emails, non-admin Google emails, spoofed local account with `dnpn.ttqt@gmail.com`, missing `GOOGLE_CLIENT_ID` (`503`), missing Redis (`scope: 'server-memory'`), unknown country header (`UNKNOWN`), XSS payloads in announcement/name, and direct `?screen=map` / `?screen=cad_tool` / `?screen=admin` deep-link gating.
3. **Tier 3 — Cross-Feature Combinations**: Guest AI single-point conversion vs blocked AI file intake; login unlocks multi-point/CAD/project; logout re-locks gated features; admin updates feature flag/announcement reflected in client; analytics `visit → heartbeat → leave` decrements active users accurately.
4. **Tier 4 — Real-World Application Scenarios**: Five realistic end-to-end user journeys covering first-time guest, surveyor local registration & analytics, admin verified Google session & report export, attacker privilege-escalation suite, and offline PWA mode with truthful local metrics.

## 4. Isolation & Non-Interference
- All tests are fully self-contained and order-independent.
- No test modifies repository files, writes to `/tmp`, or calls external hosts.
- Existing 803 baseline tests (`tests/*.test.js`) remain untouched.
