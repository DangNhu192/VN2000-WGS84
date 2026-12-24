# Project: VN2000-WGS84 AI Landing, Auth, Analytics & Admin Dashboard (v2.9.0)

## Architecture
- **Hosting & Runtime**: Vercel Serverless (`api/*.js`, zero-dependency CommonJS) + local Node compatibility server (`server.js`) + offline-capable PWA (`sw.js`, `safeStorage`, `IndexedDB`). Zero npm dependencies, no build step.
- **Dual-Mode Zero-Fake-Data Architecture**:
  - **Offline / Local Mode (out-of-the-box, no env vars required)**: Web Crypto PBKDF2 local accounts (`safeStorage['vn2k_auth_users']`), `BroadcastChannel` + `localStorage` active-tab presence, `Intl.DateTimeFormat().resolvedOptions().timeZone` region estimate (`Asia/Ho_Chi_Minh` / `Asia/Saigon` → `VN`, else `other`). Metrics are explicitly labeled as local/device/estimated (`Trên thiết bị`). **No fake/random numbers; no spoofable client-side admin login.**
  - **Global / Verified Mode (Vercel env vars configured)**: `GOOGLE_CLIENT_ID`, `ADMIN_EMAIL` (default `dnpn.ttqt@gmail.com`), `AUTH_SESSION_SECRET`, and optional `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`. Real Google Identity Services → server-verified ID token (`email_verified === true && email === 'dnpn.ttqt@gmail.com'`) → HMAC-signed HttpOnly session cookie. Real visitor counts & TTL active users using built-in Vercel `x-vercel-ip-country` header.
- **UI Isolation (`AGENTS.md §2`)**:
  - Every subsystem stays strictly isolated.
  - Auth modal, Visitor Stats bar, and Admin Dashboard are rendered in dedicated containers outside the 9 main `<section id="screen-*">` elements so `tests/ai_file_intake.test.js` (0 OS emojis & 0 inline colors on 9/9 screens) and `tests/feature_index.test.js` (exact 25 items in `drawerFolder1..5`) remain 100% GREEN.
  - `#screen-menu`, `#btnHeaderAssistant`, `AppState.currentScreen = 'menu'`, and `appNav.goToMenu()` are preserved intact.
  - Full `body.field-mode` (high-contrast black/yellow) parity on every new UI component.

## Feature Inventory
Every requirement from `ORIGINAL_REQUEST.md` is assigned to a milestone (none unassigned):
| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | F-AUTH-API | Serverless `/api/auth` (`GET` readiness/session, `POST` google token verification, logout, me) + local `server.js` mount | M1 | ORIGINAL_REQUEST |
| 2 | F-ANALYTICS-API | Serverless `/api/analytics` reading `x-vercel-ip-country`, real total visits, active TTL users, VN vs international counts (Upstash Redis REST or honest local/memory mode) | M1 | ORIGINAL_REQUEST |
| 3 | F-ADMIN-API | Serverless `/api/admin` strictly enforcing verified Google admin `dnpn.ttqt@gmail.com` for overview stats, feature flags, announcements, integration health | M1 | ORIGINAL_REQUEST |
| 4 | F-SW-BYPASS | `sw.js` early network-only `return;` bypass for `/api/*` and dynamic auth/analytics/geo hosts | M1 | Survey 2 |
| 5 | F-AUTH-CLIENT | `src/core/auth_service.js` (`window.appAuth`): Google Sign-In (GIS), Web Crypto PBKDF2 local account creation/login/logout, session state, `canUse(featureKey)` guest gating policy, strict `isAdmin()` | M2 | ORIGINAL_REQUEST |
| 6 | F-ANALYTICS-CLIENT | `src/core/analytics_service.js` (`window.appAnalytics`): dual-mode real visitor counter, active presence heartbeat, VN vs other region detection (global `x-vercel-ip-country` or local `Intl` timezone) | M2 | ORIGINAL_REQUEST |
| 7 | F-AUTH-UI | `src/ui/auth_admin_ui.js` + `src/ui/auth_admin.css`: Login/Register/Google Sign-In modal, guest-gate upgrade prompt, compact `#visitorStatsBar` (total visits, active users, region), header auth/admin trigger | M2 | ORIGINAL_REQUEST |
| 8 | F-AI-LANDING | Immediate fullscreen AI chat landing mode (`.ai-panel.is-landing`, `body.ai-landing`) in `assistant.js` & `ui-assistant.css`, auto-opening on boot when no `?screen=` deep link is set | M3 | ORIGINAL_REQUEST |
| 9 | F-AI-GUEST-GATING | Auth-aware welcome screen/quick chips in AI chat (single-point conversion + login/register for guests; full tools for signed-in users; admin shortcut for verified admin) + gating of non-single-point AI tools/fileIntake | M3 | ORIGINAL_REQUEST |
| 10 | F-APP-GATING | Central guest gating in `app.js` (`appNav.showScreen`, `appNav.navigateTo`, `appTransform.switchTransformSubTab`), adjacent buttons inside `#panelTransSingle` (batch/rezone/livemap/map/save/export/AI-extract/CSV), and `app-shell.js` | M4 | ORIGINAL_REQUEST |
| 11 | F-WIRING-VERSION | Wire new JS/CSS assets into `index.html` (`?v=2.9.0`), `sw.js` (`ASSETS_TO_CACHE`, `CACHE_NAME = 'vn2000-pro-v2.9.0'`), `package.json`, `feature_list.json`, and sync version assertions | M4 | Survey 2 & 3 |
| 12 | F-ADMIN-DASHBOARD | `src/ui/admin_dashboard.js` + `src/ui/admin_dashboard.css`: Dedicated professional isolated Admin Statistics & Management dashboard for `dnpn.ttqt@gmail.com` (KPIs, SVG trend/region charts, feature flags, announcement banner, integration status, account list, JSON report export) | M5 | ORIGINAL_REQUEST |
| 13 | F-E2E-SUITE | Opaque-box E2E test suite (Tiers 1–4) validating all requirements + `TEST_INFRA.md` + `TEST_READY.md` | E2E | Project Pattern |
| 14 | F-FINAL-HARDENING | Pass 100% E2E Tiers 1–4 + Tier 5 adversarial hardening + update `progress.md` & `session-handoff.md` | Final | AGENTS.md §3 |

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M1 | Backend Serverless APIs & SW Bypass | `api/auth.js`, `api/analytics.js`, `api/admin.js`, `server.js`, `sw.js` (bypass), `tests/auth_analytics_api.test.js` | none | PLANNED |
| M2 | Auth & Analytics Core Services + UI | `src/core/auth_service.js`, `src/core/analytics_service.js`, `src/ui/auth_admin.css`, `src/ui/auth_admin_ui.js`, `tests/auth_service_gating.test.js` | M1 | PLANNED |
| M3 | Immediate AI Chat Landing & AI Gating | `assistant.js`, `ui-assistant.css`, `tests/ai_landing_mode.test.js` | M2 | PLANNED |
| M4 | Central Guest Gating & Version Wiring | `index.html`, `app.js`, `app-shell.js`, `sw.js` (precache + version), `package.json`, `feature_list.json`, `tests/full_app_audit_v2867.test.js` (if needed), `tests/guest_gating_unit.test.js` | M1, M2, M3 | PLANNED |
| M5 | Admin Statistics & Management Dashboard | `src/ui/admin_dashboard.js`, `src/ui/admin_dashboard.css`, `tests/admin_dashboard.test.js` | M1, M2 | PLANNED |
| E2E | E2E Testing Track (Tiers 1–4) | `TEST_INFRA.md`, `TEST_READY.md`, `tests/e2e_v290_*.test.js` | none (parallel) | PLANNED |
| Final | E2E Pass + Tier 5 Hardening + Docs | Fix any E2E/Tier 5 gaps, update `progress.md`, `session-handoff.md` | M1–M5, E2E | PLANNED |

## Code Layout
Existing repo layout (no build step, vanilla JS/CSS):
- `api/` — Zero-dependency CommonJS Vercel Serverless Functions (`ai.js`, `tile-proxy.js`, new: `auth.js`, `analytics.js`, `admin.js`).
- `server.js` — Local Node dev server mirroring `/api/*` routes.
- `src/core/` — Core client modules (new: `auth_service.js`, `analytics_service.js`).
- `src/ui/` — Modular UI styles & scripts (new: `auth_admin.css`, `auth_admin_ui.js`, `admin_dashboard.css`, `admin_dashboard.js`).
- `assistant.js`, `ui-assistant.css`, `src/ai/vn2000_mini_ai.js` — AI Assistant engine & UI.
- `app.js`, `app-shell.js`, `index.html`, `sw.js` — Main app, routing, menu, Service Worker.
- `tests/` — Node built-in `node --test tests/*.test.js` (baseline: 803/803 PASS at `v2.8.79` commit `5836023`).

## Interface Contracts

### 1. Backend API Contracts (`api/auth.js`, `api/analytics.js`, `api/admin.js`)
- CommonJS handler: `module.exports = async (req, res) => { ... }` (mirroring `api/ai.js`).
- Response format: JSON with `Content-Type: application/json; charset=utf-8`, `Cache-Control: no-store`.
- **`/api/auth`**:
  - `GET`: `{ ok: true, googleConfigured: boolean, googleClientId: string|null, adminEmail: string, persistenceMode: 'redis'|'local', authenticated: boolean, user: UserDTO|null }`
  - `POST { action: 'google', credential: string }`: verifies Google ID token JWT (via `https://oauth2.googleapis.com/tokeninfo?id_token=...`), checks `aud === GOOGLE_CLIENT_ID` and `email_verified === true/'true'`. Sets `HttpOnly; SameSite=Lax; Path=/` HMAC-signed cookie `vn2k_session` (add `Secure` in production/HTTPS). Returns `{ ok: true, user: UserDTO }`. On missing `GOOGLE_CLIENT_ID`: `503 { ok: false, error: 'google_not_configured' }`. On invalid token: `401`.
  - `POST { action: 'logout' }`: clears `vn2k_session` cookie, returns `{ ok: true }`.
  - `UserDTO`: `{ id: string, email: string, name: string, picture: string|null, provider: 'google'|'local', role: 'admin'|'user', verified: boolean }`.
  - Admin grant rule: `role = (verified && email.toLowerCase() === adminEmail.toLowerCase()) ? 'admin' : 'user'`, where `adminEmail = process.env.ADMIN_EMAIL || 'dnpn.ttqt@gmail.com'`.
- **`/api/analytics`**:
  - Reads `req.headers['x-vercel-ip-country']` (uppercase 2-letter ISO code, e.g. `'VN'`; missing locally → `'UNKNOWN'`).
  - `POST { sessionId: string, event: 'visit'|'heartbeat'|'leave', regionHint?: 'VN'|'OTHER' }`: records visit/active session. Returns `{ ok: true, totalVisits: number, activeUsers: number, region: 'VN'|'OTHER'|'UNKNOWN', countryCode: string, regions: { VN: number, other: number, countries: Record<string, number> }, scope: 'global'|'server-memory' }`.
  - `GET`: returns the same summary object without incrementing `totalVisits`.
  - When `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` are set: persists in Redis (TTL 90s for active sessions). Otherwise uses process memory and sets `scope: 'server-memory'` (honest labeling, zero fake numbers).
- **`/api/admin`**:
  - Requires valid HMAC-signed `vn2k_session` cookie with `role === 'admin' && verified === true && email.toLowerCase() === adminEmail.toLowerCase()`. Otherwise returns `401` (unauthenticated) or `403` (not admin).
  - `GET ?action=overview`: `{ ok: true, stats, dailyTrend, config: { version, adminEmail, googleConfigured, redisConfigured, aiConfigured }, flags, announcement, scope }`.
  - `POST { action: 'update_settings', flags?, announcement? }`: updates feature flags / banner announcement, returns updated config.

### 2. Client `window.appAuth` (`src/core/auth_service.js`)
- `ADMIN_EMAIL`: `'dnpn.ttqt@gmail.com'`
- `init()`: loads local session from `safeStorage`, probes `GET /api/auth` safely (never throws offline), notifies listeners.
- `getUser()`: returns `UserDTO | null`.
- `isAuthenticated()`: returns `boolean`.
- `isAdmin()`: returns `true` **strictly** when `user && user.provider === 'google' && user.verified === true && user.role === 'admin' && user.email.toLowerCase() === ADMIN_EMAIL`.
- `getServerConfig()`: returns `{ googleConfigured, googleClientId, persistenceMode, onlineChecked }`.
- `registerLocal({ email, name, password })`: validates email & password (>= 6 chars), hashes password with Web Crypto `PBKDF2` (SHA-256, 100,000 iterations, random 16-byte salt), stores in `safeStorage['vn2k_auth_users']`, signs in. Returns `{ ok, user?, error? }`.
- `loginLocal({ email, password })`: verifies PBKDF2 hash, signs in. Returns `{ ok, user?, error? }`.
- `signInWithGoogle(credential?)`: sends Google ID token to `POST /api/auth`, updates session. If `GOOGLE_CLIENT_ID` not configured, returns `{ ok: false, error: 'google_not_configured' }` cleanly (never fakes Google login).
- `logout()`: clears local session + calls `POST /api/auth { action: 'logout' }` if online, notifies listeners.
- `listLocalAccountsSafe()`: returns array of `{ id, email, name, provider, role, createdAt, lastLoginAt }` (NO password hashes or salts!).
- `canUse(featureKey)`:
  - Authenticated users (and admin): `true` for all keys except `'admin_dashboard'` (which requires `isAdmin()`).
  - Guests: `true` ONLY for allowlist: `['ai_chat_entry', 'transform_single', 'settings_ktt', 'user_guide', 'about', 'donate', 'theme', 'help', 'identity', 'time', 'date', 'stop']`. `false` for everything else (`transform_multi`, `rezone`, `transform_map`, `map`, `stakeout`, `camera`, `gps`, `settings_rtk`, `routing`, `datamgmt`, `export_modal`, `settings_storage`, `geodesy`, `settings_resection`, `profile_volume`, `cad_tool`, `map_layout`, `settings_general`, `datetime`, `ai_file_intake`, `ai_advanced_tool`, `single_save`, `single_export`, `single_pick_map`, `single_ai_extract`, `single_to_multi`, `admin_dashboard`).
- `onChange(listener)`: subscribes to auth state changes, returns unsubscribe function.
- `getFeatureFlags()` / `setFeatureFlags(flags)`: reads/saves app management flags (`maintenanceMode`, `guestSingleOnly`, `allowAiFileIntake`, `allowProjectMap`, `allowMiniCad`).
- `getAnnouncement()` / `setAnnouncement(text)`: reads/saves announcement banner string.

### 3. Client `window.appAnalytics` (`src/core/analytics_service.js`)
- `init()`: generates/reuses tab session ID, detects region (`Intl.DateTimeFormat().resolvedOptions().timeZone`: `Asia/Ho_Chi_Minh` / `Asia/Saigon` → `'VN'`, else `'OTHER'`), records visit, starts `BroadcastChannel` + `localStorage` heartbeat + optional `POST /api/analytics` heartbeat every 30s.
- `getStats()`: returns `{ totalVisits, activeUsers, region, regionLabel, countryCode, regions: { VN, other, countries }, dailyTrend, scope: 'global'|'server-memory'|'local', estimated: boolean }`.
- `onChange(listener)`: subscribes to stats updates.
- `detectLocalRegion()`: returns `{ region: 'VN'|'OTHER', timezone: string, label: string }`.

### 4. Client UI Bridges (`src/ui/auth_admin_ui.js`, `src/ui/admin_dashboard.js`)
- `window.appAuthUi`: `init()`, `openModal(mode?: 'login'|'register'|'google'|'account')`, `closeModal()`, `promptUpgrade(featureLabel?)`, `renderStatsBar()`, `syncHeaderControls()`.
- `window.appAdmin`: `open()`, `close()`, `isOpen()`, `refresh()`, `exportReportJson()`.
- `window.appAssistant` additions (preserving all existing exports): `openLanding()`, `closeLanding()`, `setLandingMode(on)`, `isLanding()`.

## Guest Access Policy Summary
- **ALLOWED for Guests**:
  - Immediate AI Chat landing screen (single-point coordinate conversion commands, KTT lookup, help, time/date, theme).
  - `#panelTransSingle` core single-point conversion (province/KTT/múi selector, WGS-84 & VN-2000 inputs, convert buttons, result box, copy chips, open Google Maps link).
  - `settings_ktt` (needed for single-point conversion), `user_guide`, `about`, `donate`, `theme`.
- **GATED for Guests (requires Sign In / Create Account)**:
  - Subtabs `#tabTransMulti`, `#tabTransRezone`, `#tabTransLiveMap`, right-side `#boxTransformLiveMapWrap`.
  - Inside `#panelTransSingle`: `openPickOnMap()`, `#btnSingleAiExtractToggle`, `saveConvertedToProject()`, `viewConvertedOnMap()`, `openExportSingleModal()`, `sendSingleToMulti()`, `savePointToCsv()`.
  - All other screens/tools in `drawerFolder1..4`, `settings_general`, `settings_rtk`, `settings_storage`, `datetime`.
  - AI file intake, project/CAD/stakeout/export/rezone/batch/route tools.
- **Admin-Only (`dnpn.ttqt@gmail.com` via verified Google login)**:
  - `#screen-admin` / `window.appAdmin.open()` / `/api/admin`.

## Version Sync Targets
When bumping to `2.9.0`, keep synchronized across:
1. `package.json` (`"version": "2.9.0"`)
2. `feature_list.json` (`"version": "2.9.0"`)
3. `sw.js` (`CACHE_NAME = 'vn2000-pro-v2.9.0'`)
4. `index.html` (`?v=2.9.0` on all local CSS/JS + `#screen-about` version label)
5. `tests/full_app_audit_v2867.test.js` (if it hardcodes `2.8.79` or reads dynamically — verify during M4)
