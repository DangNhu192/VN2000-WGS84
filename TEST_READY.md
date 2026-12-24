# TEST_READY — VN2000-WGS84 v2.9.0 Dual-Track E2E Suite

## 1. Exact Test Runner Command
```bash
node --test tests/e2e_v290_auth_ai_admin.test.js
```
Syntax verification command:
```bash
node --check tests/e2e_v290_auth_ai_admin.test.js
```
Full repository regression command (run after M1–M5 land):
```bash
node --test tests/*.test.js
```

## 2. Suite Status
- **File**: `tests/e2e_v290_auth_ai_admin.test.js`
- **Dependencies**: Zero npm packages (Node.js built-ins `node:test`, `node:assert/strict`, `node:fs`, `node:path`, `node:vm`, `node:crypto` only)
- **Syntax check**: PASS (`node --check` exit code 0)
- **Execution note**: Authored in parallel with M1–M5 strictly against `PROJECT.md § Interface Contracts`. Full execution should be performed once M1–M5 complete.

## 3. Full Coverage Table (Tiers 1–4 — 30 Tests)

### Tier 1 — Feature Coverage (12 tests)
| ID | Feature | Test Description |
|----|---------|-----------------|
| T1.1 | `F-AUTH-API` | `GET /api/auth` reports Google readiness, `adminEmail`, `persistenceMode`, `authenticated: false`, `no-store` |
| T1.2 | `F-AUTH-API` | `POST /api/auth` Google ID token flow mints `HttpOnly; SameSite=Lax` `vn2k_session` cookie & logout clears it |
| T1.3 | `F-AUTH-CLIENT` | Local account register/login/logout via Web Crypto PBKDF2; `listLocalAccountsSafe()` leaks no password/hash/salt |
| T1.4 | `F-AUTH-CLIENT` | Guest `canUse(featureKey)` allows single-point allowlist (12 keys) and blocks gated keys (27 keys) |
| T1.5 | `F-ANALYTICS-API` | `POST`/`GET /api/analytics` tracks real visits, active users, `VN` vs `OTHER` via `x-vercel-ip-country`; `GET` does not increment |
| T1.6 | `F-ANALYTICS-CLIENT` | `window.appAnalytics` detects `Asia/Ho_Chi_Minh`/`Asia/Saigon` → `VN`, `Asia/Tokyo` → `OTHER`, sets `scope: 'local'`, `estimated: true` |
| T1.7 | `F-ADMIN-API` | Verified Google admin `dnpn.ttqt@gmail.com` accesses `GET ?action=overview` & `POST update_settings` |
| T1.8 | `F-AI-LANDING` | Immediate fullscreen AI chat landing exports (`openLanding`, `closeLanding`, `setLandingMode`, `isLanding`) & CSS + `body.field-mode` |
| T1.9 | `F-AUTH-UI` / `F-ADMIN-DASHBOARD` | Dedicated auth/stats/admin UI bridges, `#visitorStatsBar`, SVG charts, `body.field-mode` parity |
| T1.10 | `F-SW-BYPASS` | `sw.js` bypasses `/api/*` and Google Auth hosts early with `return;` |
| T1.11 | `F-WIRING-VERSION` | Version `2.9.0` synced across `package.json`, `feature_list.json`, `sw.js`, `index.html`, new assets precached, `server.js` mounts APIs |
| T1.12 | UI Isolation (`AGENTS.md §2`) | `#visitorStatsBar`, `#authModal`, `#screen-admin` stay outside the 9 main `<section id="screen-*">`; `#screen-menu` & `#btnHeaderAssistant` preserved |

### Tier 2 — Boundary & Corner Cases (9 tests)
| ID | Category | Test Description |
|----|----------|-----------------|
| T2.1 | Auth Validation | Empty email, invalid email, short password (< 6 chars), case-insensitive duplicate email, wrong password rejected |
| T2.2 | Security | Tampered HMAC `vn2k_session` cookie rejected (unauthenticated on `GET /api/auth`, `401` on `/api/admin`) |
| T2.3 | Security | Unverified Google email claiming `dnpn.ttqt@gmail.com` never gets admin; wrong `aud` returns `401` |
| T2.4 | Security | Non-admin verified Google user gets `403` on `/api/admin` |
| T2.5 | Security | Spoofed local account with `dnpn.ttqt@gmail.com` MUST return `isAdmin() === false` and cannot use `admin_dashboard` |
| T2.6 | Config | Missing `GOOGLE_CLIENT_ID` returns `503 { ok: false, error: 'google_not_configured' }` cleanly |
| T2.7 | Analytics Boundary | Missing Redis uses `scope: 'server-memory'`; missing country header yields `UNKNOWN`; zero fake baseline visits |
| T2.8 | XSS Safety | Script/HTML payloads in display name & announcement escaped in UI modules and returned strictly as JSON |
| T2.9 | Deep-Link Gating | Direct `?screen=map`, `?screen=cad_tool`, `?screen=admin` gated via `appAuth.canUse()` |

### Tier 3 — Cross-Feature Combinations (4 tests)
| ID | Combination | Test Description |
|----|-------------|-----------------|
| T3.1 | AI + Auth | Guest AI allows `ai_chat_entry` & `transform_single`, gates `ai_file_intake` & `ai_advanced_tool` |
| T3.2 | Auth Lifecycle | Login unlocks multi-point/CAD/project (keeps `admin_dashboard` locked for non-admin); logout re-locks gated tools |
| T3.3 | Admin → Client | Admin feature flags & announcement updates persist across backend overview and client helpers |
| T3.4 | Analytics Presence | `visit → heartbeat → leave` increments visits once, preserves active count on heartbeat, decrements on leave |

### Tier 4 — Real-World Application Scenarios (5 tests)
| ID | Scenario | Test Description |
|----|----------|-----------------|
| T4.1 | Guest Journey | First-time guest opens app → AI chat entry → converts single point via `geodesy.js` → blocked on batch/CAD/map/save/export |
| T4.2 | Surveyor Journey | Surveyor registers local account → unlocks full tools → analytics counts once per visit & shows `VN` |
| T4.3 | Admin Journey | Verified Google admin `dnpn.ttqt@gmail.com` → views KPIs/regions → updates flags & banner → exports JSON report |
| T4.4 | Attacker Journey | Unauthenticated `POST`, tampered cookie, non-admin Google `POST`, spoofed local admin email → all rejected (`401`/`403` or `isAdmin() === false`) |
| T4.5 | Offline PWA Journey | `sw.js` bypasses `/api/*`, offline client init never throws, Google sign-in fails cleanly, analytics stays truthfully `local`/`estimated` |
