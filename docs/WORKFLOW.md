# Project workflow checkpoint

This file records the current project state and next steps so another session/agent can continue without guessing.

1. PROJECT
- Project name: Reliability Sentinel
- What the application does: Continuously monitors registered APIs, measures reliability (uptime, error rate, response time, P95/P99), detects anomalies, creates incidents, sends alerts, and provides AI-assisted incident investigation.
- Current overall goal: Build an MVP web application (React frontend + Node/Express backend + MongoDB) that implements reliable monitoring, alerting, incident management, and an AI investigation assistant in staged increments.

2. CURRENT PROJECT STRUCTURE
Root folders and notable files (workdir: project root)
- `backend/` — Node.js/Express backend with Mongoose connection and MVC authentication files under `src/config/`, `src/controllers/`, `src/middlewares/`, `src/model/`, and `src/services/`; includes `test/auth.test.js`, `.env.example`, package manifests, and the existing local `.env`.
- `frontend/` — Vite + React frontend project. Key paths:
  - `frontend/src/` — source code
  - `frontend/src/App.jsx` — app routing entry (routes defined)
  - `frontend/src/main.jsx` — app bootstrap (imports styles)
  - `frontend/src/styles/` — design tokens and global CSS
  - `frontend/src/layouts/` — `MainLayout.jsx`, `AuthLayout.jsx`
  - `frontend/src/components/` — `Sidebar.jsx`, `Topbar.jsx`
  - `frontend/src/pages/` — Stage 3 Overview dashboard, Stage 4 API inventory, Stage 5 API create/edit flows, Stage 6 API detail dashboard, Stage 7 incident list/detail, Stage 8 live Alerts, Stage 9 Reports, Stage 10 Settings, plus placeholder pages (Login, Register)
  - `frontend/src/mock/` — legacy dashboard, API-management, API-detail, and incident mock data; Alerts and Reports use authenticated backend APIs
  - `frontend/src/components/` — shared shell, dashboard, inventory, form, and toast-related components (`Button`, `DataTable`, `SearchInput`, `FormField`, `ApiForm`, `StatusBadge`, `KpiCard`, `TrendChart`)
  - `frontend/src/services/` — `apiClient.js`, `mock/apis.js` (local API repository)
  - `frontend/src/context/` — `AuthContext.jsx`, `ToastContext.jsx`, context modules
  - `frontend/src/hooks/` — `useAuth.js`, `useToast.js`
  - `frontend/src/utils/` — `constants.js`
- `docs/` — documentation files (see next section)
- `docs/screenshots/` — UI reference images (`overview.png`, `apis.png`, `incidents.png`, `reports.png`)

3. DOCUMENTATION
Available documents and purpose:
- `docs/ARCHITECTURE.md` — system architecture, domain boundaries, backend & frontend responsibilities, monitoring worker design, and high-level product goals.
- `docs/DESIGN.md` — visual design system: colors, typography, spacing, components, and layout rules (True Dark theme and tokens to follow).
- `docs/INSTRUCTIONS.md` — product requirements, feature-level specifications, testing requirements, monitoring rules, anomaly/incident behavior, and implementation phases.
- `docs/screenshots/` — reference UI screenshots used as the visual source of truth for implementing the frontend.

4. REFERENCE UI
- The images in `docs/screenshots/` are the visual source of truth for the frontend UI. Major screens represented:
  - Overview / Dashboard (`overview.png`)
  - APIs inventory / list (`apis.png`)
  - Incidents / incident detail (`incidents.png`)
  - Reports (`reports.png`)

5. FRONTEND FOUNDATION CHECKPOINT (HISTORICAL)
- Project: Vite + React project already present.
- At the initial foundation checkpoint:
  - Installed minimal runtime dependencies for the foundation: `react-router-dom`, `axios`, `recharts`, `lucide-react`.
  - Created a scalable `src/` folder skeleton: `components/`, `layouts/`, `pages/`, `services/`, `hooks/`, `context/`, `utils/`, `styles/`, `assets/`.
  - Implemented routing and placeholder pages for the routes listed in the workflow.
  - Added `MainLayout` and `AuthLayout` and minimal `Sidebar` and `Topbar` components.
  - Added global CSS and design tokens (`src/styles/tokens.css`, `src/styles/global.css`) implementing the True Dark theme base, fonts (`Inter`, `JetBrains Mono`), spacing, border radius, and semantic colors per `DESIGN.md`.
  - Added a minimal `apiClient` (Axios) and `AuthContext` stub.
  - Verified production build succeeded (`npm run build`).
  - Started Vite dev server and confirmed each SPA route returns HTTP 200 (served `index.html`).

- At that checkpoint, subsequent work had not yet implemented:
  - API inventory, API forms, API details, incident UI, alerts, reports, and settings remain placeholders.
  - No backend integration or API contracts implemented beyond a basic `apiClient` instance.
  - No authentication flow (tokens, refresh), real-time transport, or AI investigation integration.

6. AGREED FRONTEND IMPLEMENTATION STRATEGY
We implement the frontend incrementally, one stage at a time.

Stage 1 — Frontend foundation (completed)
- Objectives:
  - Add required dependencies for routing, HTTP client, and charting (already installed for foundation).
  - Create a simple, maintainable folder structure under `frontend/src/`.
  - Implement application routing for core pages.
  - Add `MainLayout` (sidebar, topbar, content outlet) and `AuthLayout`.
  - Add global CSS/design tokens reflecting `DESIGN.md` (True Dark tokens, fonts, spacing, radii, semantic colors).

Stage 3 — Overview / Dashboard (completed)
- Implemented the Overview page with mock data only.
- Added reusable KPI cards, status badges, and a Recharts reliability trend.
- Added monitoring status and refresh controls, time-range controls, API status table, and recent incidents panel.
- Added responsive dashboard styles matching the dark observability reference UI.

Stage 4 — API Inventory and Management (completed)
- Implemented `/apis` with mock API inventory data, search, status/environment filters, tag-aware search, pagination, status badges, metrics, and Create API navigation.
- Implemented `/apis/new` and `/apis/:id/edit` with a reusable API form, realistic mock edit data, client-side validation, request configuration, monitoring settings, and enabled/paused state.
- Added reusable `Button`, `SearchInput`, `DataTable`, `FormField`, and `ApiForm` components.
- Kept all data local to the frontend; no backend integration or fake real-time behavior was added.
- Validation: `npm run build` succeeded; `npm run lint` succeeded; `/apis`, `/apis/new`, and `/apis/api-1/edit` each returned HTTP 200 from Vite.
- Known non-blocking issue: Vite reports a Recharts bundle-size warning for a chunk over 500 kB; there are no build or lint errors.

Stage 5 — API Create / Edit (completed)
- Made `/apis/new` and `/apis/:id/edit` functional using the shared `ApiForm`.
- Added isolated localStorage-backed mock repository at `src/services/mock/apis.js` with seeded API fallback, generated IDs, create/update operations, duplicate-name detection, malformed-data handling, and storage errors.
- Added complete client-side validation for required values, HTTP/HTTPS URL, HTTP method, status codes, timeout, interval, JSON request body, and header format.
- Added inline errors, invalid-field state, save-disabled/loading state, duplicate-submit protection, unsaved-change browser warning, cancel confirmation, success toast, and missing-ID state.
- Preserved all API configuration fields across create/edit and browser refresh.
- Validation: `npm run lint` passed; `npm run build` passed; `/apis`, `/apis/new`, `/apis/api-1/edit`, and missing-ID route loaded; browser checks passed for invalid submission, create persistence, edit persistence, refresh restoration, and missing API handling.
- Known non-blocking issue: Vite reports a Recharts bundle-size warning for a chunk over 500 kB; there are no lint or build errors.

Stage 6 — API Details (completed)
- Implemented `/apis/:id` as a focused API health investigation dashboard using mock data only.
- Added API identity and health state, monitoring metadata, edit/back navigation, health summary metrics, rule-based investigation summary, possible cause, incident callout, telemetry charts, time-range controls, recent checks, status-code breakdown, anomalies, incident history, and mock Run Test behavior.
- Added API-specific mock telemetry in `src/mock/apiDetails.js`, including the Payment Gateway 504/timeout incident narrative and healthy fallbacks.
- Updated Overview and API inventory API-name links so they navigate to the detail route.
- Validation: `npm run lint` passed; `npm run build` passed; `/`, `/apis`, and `/apis/api-1` returned HTTP 200; browser checks passed for detail sections, Overview navigation, inventory navigation, and mock Run Test loading/result behavior.
- Known non-blocking issue: Vite reports a Recharts bundle-size warning for a chunk over 500 kB; there are no lint or build errors.

Stage 7 — Incidents (completed)
- Implemented `/incidents` with incident search, status/severity filters, dense incident table, affected API, severity, duration, detected time, and detail navigation.
- Implemented `/incidents/:id` with incident header, local acknowledge/resolve actions, severity/status, affected service, duration, confidence, rule-based investigation summary, possible causes, immediate actions, telemetry charts, and incident timeline.
- Added realistic mock incident evidence for Payment Gateway `INC-4092` and safe generic fallbacks for other seeded incidents.
- Validation: `npm run lint` passed; `npm run build` passed; `/incidents`, `/incidents/INC-4092`, and `/` returned HTTP 200; browser checks passed for list rendering, detail sections, filtering controls, and acknowledge/resolve interactions.
- Known non-blocking issue: Vite reports a Recharts bundle-size warning for a chunk over 500 kB; there are no lint or build errors.

Stage 8 — Persistent Alerting (implemented; backend and frontend integrated)
- Replaced the Alerts page and global live-alert mock source with authenticated owner-scoped API data backed by MongoDB.
- Added rule, alert, event-history, and notification-attempt persistence; rule evaluation after monitoring result/incident processing; active-alert and notification deduplication; cooldown; and recovery/resolution lifecycle handling.
- Implemented authenticated rule CRUD/status, active-alert, history, notification, statistics/dashboard, resolution, and development-only simulation APIs. Email is opt-in and disabled by default.
- Implemented API-backed Alerts dashboard polling, rule creation/edit/toggle/delete, active-alert resolution, event history, delivery state, statistics, and development-only test-check controls.
- Automated and live API/MongoDB validation details and exact current results are recorded in Section 9 below.

Stage 9 — Reports & Historical Analytics (implemented and validated)
- Replaced the mock-only Reports page with authenticated, owner-scoped report APIs backed by MongoDB. Added immutable snapshots for API Performance Summary, Incident Post-Mortem, and SLO Compliance; SLO reports require an explicit availability target because no account-level SLO is configured.
- Added bounded custom analytics for checks, incidents, and alerts; allowed filters and pagination are validated server-side, with no arbitrary MongoDB query operators. CSV and PDF exports are generated from saved snapshots, and each successful export records the authenticated exporter and format in MongoDB.
- The frontend displays snapshot metrics, charts, API performance, incident evidence/timeline/investigation, SLO status, recent reports with search/type/status filters, paginated analytics, export history, and explicit loading/error/empty states. Missing monitoring samples remain unknown/null rather than being counted as healthy uptime.
- Automated and live validation on 2026-12-07: backend `npm test` passed all 60 tests; the live `npm run test-api:stage9` run passed against the running backend and MongoDB. It independently matched stored check metrics, exercised percentile availability, no-data uptime, snapshot immutability and source-data independence, explicit-target/no-data SLO behavior, post-mortem evidence, analytics pagination/filter rejection, real CSV/PDF generation and export audit identity, authentication/ownership, deletion, and cleanup.
- Redesigned PDF/CSV rendering around readable report sections and labeled tables. Exports include the immutable saved report's original investigator, creation time and report ID, plus the authenticated exporter's actual name, export time and format. The same saved snapshot feeds both formats; the PDF author metadata uses the saved investigator name. Missing values are explicit, percentile thresholds are explained, empty trend buckets are omitted, and no-data SLO compliance is left unknown rather than treated as success.
- Final live export validation on 2026-12-07: `npm run test-api:stage9` passed all scenarios against the running backend and MongoDB and confirmed temporary accounts, reports, exports, alerts, incidents, monitors, and checks were removed. Inspected all six actual downloaded PDFs (populated/no-data/low-sample performance; populated/no-data SLO; incident post-mortem) with `pypdf`: A4 landscape pages, correct `Page N of M` footers, investigator/exporter identity fields, original investigator PDF metadata, and no raw snapshot paths or empty trend rows. The reports spanned 2–13 pages; the post-mortem included its recorded timeline and evidence, and correctly stated that no confirmed root cause was recorded. The 12-sample report labeled P95/P99 insufficient (20/100 samples required); no-data reports did not imply availability or SLO compliance.
- Final commands on 2026-12-07: backend `npm test` passed (60/60); frontend `npm run lint` passed; `npm run build` passed with the existing non-blocking 779.21 kB minified JavaScript chunk-size warning.
- Browser verification on the actual Vite UI passed for report generation and viewing, metric/chart display, SLO and post-mortem views, empty-period handling, paginated custom analytics, CSV/PDF downloads, export history, and report-type filtering (four reports narrowed to one SLO report). The temporary browser account and its owned data were deleted and verified absent.
- The tested 578 px browser viewport also exposed horizontal overflow in the existing shared app shell; it was not changed as unrelated to report functionality.
- `npm audit --omit=dev` reports two moderate `minimatch` advisories and one high Mongoose advisory; these were not changed as part of this feature.

Stage 10 — Settings & Account (implemented; validation status below)
- Rechecked Profile first: the existing authenticated `GET/PATCH /api/users/me` integration already reads and persists the actual user's editable name, job title, organization, and timezone, while keeping email read-only and protecting identity fields. That profile flow was retained; the Settings UI uses it and now shows the actual email-verification state.
- Replaced the mock preference source with user-scoped `GET/PATCH /api/settings`. Validated preferences are embedded in the existing `User` document; no separate settings collection or schema migration was introduced. Partial section updates preserve other preferences and are protected by authentication and a field allow-list.
- General shows authenticated account details. Notifications persist the master switch, in-app/email/browser channels, every existing event type, and severity preferences. Incident and alert events are filtered server-side before delivery; in-app and browser attempts are persisted in the new indexed `ReliabilityNotification` collection. Browser permission uses the browser's real permission API; SMTP delivery reports configured/disabled/failed states and does not claim delivery on failure.
- Monitoring preferences cover interval, timeout, dashboard range, environment, and default incident severity. Changing the interval updates every monitor owned by that user and reschedules active monitors without a restart; unchanged intervals do not rewrite schedules. New monitors inherit saved interval, timeout, and environment; existing per-monitor timeouts are preserved. Telemetry queries use the selected time range and the Incidents page applies the saved severity filter.
- Appearance preferences persist theme, density, and refresh mode. Theme and density are applied via document-level theme/density tokens; manual-only mode still loads the initial dashboard data and disables recurring monitor/alert polling, leaving refresh actions available.
- Added live integration validator `backend npm run test-api:stage10`. Against the running API and MongoDB it checked authentication, profile changes, all preference categories, two-user isolation, existing-monitor interval propagation, preservation of timeouts and foreign monitors, inherited defaults, real telemetry range queries, new-login persistence, actual incident simulation/notification filtering, incident severity filters, and cleanup.
- Validation run: backend `npm test` passed 67/67; `npm run test-api:stage10` passed and confirmed all temporary accounts and related monitors, results, incidents, alerts, and notifications were removed. Frontend lint passed with no errors or warnings; production build passed with Vite's existing large JavaScript chunk warning. The unauthenticated `/settings` browser route redirected to `/login` without a SettingsProvider runtime error.
- Final functional audit (2026-12-12): a temporary verified account was used in the live Vite UI and real API/MongoDB. General and Profile loaded; profile save/reload, notification and monitoring preference saves, failed-save/retry, invalid interval rejection, unsaved-change confirmation, refresh/re-login persistence, theme and density token/layout changes, Auto (30s), Auto (60s), and Manual-only refresh behavior were checked. Three inactive monitors were observed changing 60→30→45 seconds without becoming active or changing their per-monitor timeout/environment; a new inactive monitor inherited the saved defaults. Direct MongoDB inspection matched the settings API, and all test account data was deleted. Browser polling visibly refreshed Overview at both automatic cadences; alert/notification polling was observed in Auto mode and absent in Manual-only mode. The final follow-up aligned API Detail history polling with the selected cadence and Manual-only behavior, and compact density now also reduces API Inventory table padding; both were verified in the browser. Backend `npm test` passed 67/67; live Stage 7 (Groq request skipped; deterministic provider test double used), Stage 8, Stage 9, and Stage 10 validators passed; frontend lint and production build passed.
- Remaining verification limits: active scheduler execution timestamps and live rescheduling against a controlled endpoint were not exercised; monitors in the browser interval test remained inactive to avoid contacting an uncontrolled external target. Scheduler replacement, duplicate prevention, no-overlap, and inactive behavior pass backend tests. The browser reported notification permission `denied`; an actual browser notification could not be displayed. SMTP delivery was disabled by server configuration and was not attempted; status/failure handling remains covered by automated tests. No Stage 8 or 9 behavior was intentionally redesigned.

Backend Stage 2 — Authentication & OTP (completed)
- Extended the existing Express/Mongoose MVC structure; retained the existing server entry point and MongoDB connection function.
- Added a timestamped User model with normalized unique email, bcrypt password hash, verification state, and hashed/expiring OTP challenge fields.
- Implemented registration, login, email verification, verification resend, logout, and protected current-user endpoints under `/api/auth`.
- Added five-minute, six-digit cryptographically generated OTPs, HMAC-protected storage, five verification attempts, a one-minute resend cooldown, and a five-resend hourly cap. Registration and OTP routes are rate-limited by client IP.
- Added Nodemailer HTML/plain-text verification emails, JWT signing/verification, HTTP-only cookie authentication, exact-origin credentialed CORS, Helmet headers, and sanitized API error responses. Login only issues a JWT after email verification.
- Added `backend/.env.example`; the existing `backend/.env` was not read or modified. Required configuration names: `MONGODB_URI`, `FRONTEND_ORIGIN`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `JWT_COOKIE_NAME`, `JWT_COOKIE_SECURE`, `JWT_COOKIE_SAME_SITE`, `JWT_COOKIE_MAX_AGE_MS`, `BCRYPT_SALT_ROUNDS`, `OTP_RESEND_COOLDOWN_SECONDS`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM`. `PORT` is optional.
- Added automated service and HTTP-route tests with mocked email delivery, covering password/duplicate validation, OTP success/failure/expiry/attempt and resend limits, SMTP failure, JWT cookie creation, protected `/me`, invalid/expired tokens, logout, and endpoint rate limiting.
- Validation: backend `npm test` passed (8 tests); backend JavaScript syntax checks passed; `npm ls --depth=0` confirmed installed dependencies; frontend `npm run lint` passed; `npm start` connected to MongoDB and served the API; an unauthenticated `/api/auth/me` request returned HTTP 401 as expected.
- No backend lint script is defined. Live SMTP delivery was not tested; automated tests mock the transport. Frontend authentication screens remain placeholders and are not integrated in this backend stage.
- Known dependency issue: `npm audit --omit=dev` reports two moderate `minimatch` advisories through the existing `nodemon` dependency; automatic `npm audit fix --force` would make a breaking change and was not applied.

Backend Stage 3 — User Profile Management (completed)
- Added protected `GET /api/users/me` and `PATCH /api/users/me` routes, reusing the existing verified JWT authentication middleware.
- Added profile fields to the User model for job title, organization, and timezone; existing `name` maps to the frontend's `fullName` field.
- Profile responses contain only the safe profile shape and derive up to two avatar initials from the authenticated user's name.
- Updates allow only `fullName`, `jobTitle`, `organization`, and the frontend's supported timezone values. Email is returned read-only because changing the login email requires an email-verification flow; this stage does not alter authentication, OTP, or JWT behavior. Role, email verification, password hash, OTP fields, IDs, and unknown fields are rejected.
- Added profile validation and sanitization, consistent `{ message, profile }` responses, and sanitized profile validation errors through the existing error middleware.
- Tests cover retrieval, initials, updates, unauthorized access, invalid data, protected-field attempts, spoofed IDs, and mixed valid/protected payloads.
- Validation: backend `npm test` passed (13 tests including Stage 2 auth); JavaScript syntax checks passed for backend source, tests, and `server.js`.

Earlier Stage 3 checkpoint (superseded by Stages 6–8 below):
- Monitoring metrics, anomaly/incident intelligence, and alerting were not implemented at that checkpoint. Their later implementations are documented in the corresponding stage sections.

Frontend Stage 4 — Authentication & Profile Integration (completed)
- Configured the Axios client with `VITE_API_BASE_URL` (default `http://localhost:3000/api`) and `withCredentials: true`; added `frontend/.env.example`. No JWT is persisted in browser storage.
- Added auth API calls for registration, OTP verification/resend, login/logout, current session, and profile retrieval/update using the existing backend routes.
- Implemented the existing Login/Register placeholders with request validation, pending states, API errors, OTP verification, and resend countdown.
- Added AuthProvider session bootstrap through `GET /api/auth/me`, expired-session handling, login/logout state, protected route redirects, and public-route redirects for authenticated users.
- Integrated Settings Profile with `GET/PATCH /api/users/me`, editable name/title/organization/timezone, read-only verified email, server-derived initials, loading/error/retry/save states, and no profile mock data. The Overview greeting now uses the authenticated user's name.
- Added a profile navigation link and sign-out action to the existing topbar without changing the dashboard page layouts or styles.
- Validation: frontend `npm run lint` passed; `npm run build` passed; backend `npm test` passed (14 tests); backend syntax checks passed. Browser checks against mocked API responses passed for unauthenticated route redirect, registration, OTP verification/resend, login, profile update and refresh persistence, logout, and protected route redirect.
- Remaining validation note: Browser auth flow was tested against mocked HTTP responses rather than a live SMTP-backed account. Vite reports the existing Recharts bundle-size warning (>500 kB); build and lint otherwise pass.

Stage 5 — End-to-End Testing & Integration Review (completed)
- Started the existing backend against the configured local MongoDB and verified its actual Express API; started the React frontend against that backend. Configuration was loaded through dotenv without printing or changing `.env` values.
- Ran a live registration and duplicate-registration check against MongoDB. Gmail SMTP accepted the verification messages; a temporary test account was verified, used for login and profile tests, and removed after validation. The verification code was held only in test-process memory after the real SMTP send; it was never logged or returned in test output. Recipient inbox placement was not independently confirmed.
- Exercised real API behavior for invalid OTP rejection, resend cooldown and resend success, incorrect and correct-but-unverified login, verified login, JWT cookie creation, protected `/me` and profile routes, profile updates and database persistence, protected-field rejection, invalid JWT, and logout cookie clearing. Browser testing covered registration and error feedback, post-login dashboard protection, session restoration after refresh, profile read/update and save feedback, logout, and unauthenticated route redirect.
- Security review confirmed password/OTP hashes at rest, five-minute OTP expiry and attempt limits, one-time OTP use, cookie `HttpOnly`/`SameSite`/path attributes, production `Secure` behavior, JWT omission from JSON, exact-origin credentialed CORS without wildcard origins, and profile update allow-listing. Unauthorized origins were rejected. No JWT storage was found in local/session storage; existing mock API data may use local storage.
- Fixed a cross-layer password-policy gap discovered during review: backend registration now also requires an uppercase letter and a number, matching frontend validation. Added regression assertions.
- Validation: backend `npm test` passed (14 tests); backend JavaScript syntax checks passed; frontend `npm run lint` and `npm run build` passed; live MongoDB/SMTP/API checks and browser flows passed. Automated service tests use fake users and mocked email; live checks used real MongoDB, real SMTP sends, and HTTP requests to the running application/routes. No frontend test script is defined; browser checks were run directly.
- Remaining limitations: actual inbox placement was not independently verified; OTP expiry was covered by automated clock-controlled tests rather than waiting five minutes in the live environment. `npm audit --omit=dev` reports two moderate advisories involving the existing `minimatch`/`nodemon` dependency chain. Vite continues to warn that the Recharts bundle exceeds 500 kB. Monitoring widgets remain outside this authentication/profile integration review.

Authentication hardening follow-up (implemented)
- Login now requires a fresh email OTP after a valid password; `/api/auth/login` issues no cookie or JWT. `/api/auth/verify-login` atomically consumes the hashed, five-minute OTP before issuing the JWT. OTP challenge purpose is stored separately so registration verification and login verification cannot be interchanged.
- Login, OTP verification, and resend use persistent MongoDB account-and-IP rate-limit buckets with TTL cleanup. Limits apply only to authentication routes. Existing resend cooldown/hourly caps are retained; resend responses do not disclose whether an account or pending challenge exists.
- Login failure responses do not distinguish unknown accounts, incorrect passwords, or unverified accounts. Duplicate registration returns the same generic response as a new registration. Missing, invalid, expired, and reused login OTPs share a generic failure response.
- JWTs now include a per-user token version and an expiration. Middleware checks signature, expiration, verified user, and token version on each protected request. Logout increments the version, invalidating all JWTs issued for that account; protected resource identity remains derived from `req.user`, and existing resource services scope queries by its owner ID.
- The Login UI now supports the password → email OTP flow and server-configured resend cooldown. No authenticated context is set until OTP verification succeeds.
- Automated auth regression coverage checks challenge gating, valid/incorrect/expired/reused codes, account/IP throttles, generic credential errors, secure cookies, invalid/tampered/expired/no-expiration JWTs, and logout revocation. Route/controller inspection confirmed monitor, incident/investigation, report, and settings ownership uses the verified user ID; existing ownership tests remain part of the backend suite.
- Validation: backend `npm test` passed 71/71; frontend `npm run lint` passed; `npm run build` passed with the existing >500 kB chunk warning. A browser interaction check with mocked auth responses confirmed the login page stays on the OTP challenge until verification, then navigates to the protected view. The mocked dashboard payload was incomplete, so that navigation is not evidence of live dashboard API behavior.
- Live SMTP delivery and a live MongoDB-backed auth session were not exercised in this follow-up; tests mock the email service and use a fake rate-limit model. Report those as unverified rather than treating API status as delivery or persistence proof.

Password reset (implemented)
- Added separate User fields for reset OTP hash/expiry/attempts/resend limits and a separate hashed reset grant; reset requests cannot use or overwrite the login OTP fields.
- Added generic reset request/resend responses and a dedicated Nodemailer password-reset email template using the existing OTP sender. OTP verification atomically consumes the code and creates a short-lived reset-only grant; the final password endpoint checks password confirmation, bcrypt-hashes the new password, consumes the grant once, clears pending auth challenges, and increments `authTokenVersion`.
- Added account-and-IP throttles for reset request, OTP verification, resend, and completion routes. Reset completion returns no cookie or JWT; the user must sign in again and pass the existing mandatory login OTP flow.
- Reset endpoints: `POST /api/auth/forgot-password`, `/api/auth/verify-password-reset-otp`, `/api/auth/resend-password-reset-otp`, and `/api/auth/reset-password`.
- Added the `/forgot-password` UI route linked from Login. The UI collects email, reset OTP, then new/confirmed password; the reset grant remains in component memory and is cleared on success. Completion links back to Login rather than authenticating the user.
- Validation: backend `npm test` passed 78/78. ESLint passed on the changed frontend files; full-project `npm run lint` exhausted the available Node.js memory. The production frontend build passed with the existing large-chunk warning. Reset mail was mocked and the reset/session tests used fake users and rate-limit storage; no live MongoDB or SMTP reset was run.

Backend Stage 6 — API Monitoring Engine (completed)
- Added authenticated `/api/monitors` CRUD and `/api/monitors/:id/status` enable/disable operations, all scoped to `req.user._id`; unauthenticated callers receive 401 and foreign monitor IDs return 404. Monitor deletion removes its history and unschedules/aborts in-flight work.
- Added Mongoose `Monitor` and `MonitoringResult` models. Monitor config includes name, URL, method, interval, timeout, expected status codes, active state, owner, timestamps, plus encrypted optional request headers/body. Results store owner/monitor IDs, check timestamp, elapsed milliseconds, status, success and sanitized error only. Compound and field indexes support owner/monitor/time queries.
- Added `GET /api/monitors/:id/results` with bounded pagination (default 25, max 100), optional success/date filters, newest-first ordering, and owner-scoped queries.
- Added a standalone HTTP checker and in-process scheduler. Active schedules start immediately after creation or server startup, repeat at the configured interval without overlapping checks, and are refreshed on updates. Disable/delete/shutdown clears timers and aborts in-flight work. Startup restores schedules from MongoDB. This scheduler is single-process; multiple backend replicas would each schedule the same monitors and require a shared lease/queue before horizontal scaling.
- SSRF protections allow only HTTP(S), reject URL credentials and local/internal hostnames, and require every DNS answer to be a public unicast address. The checker resolves addresses before each request and pins the socket lookup to the validated address; redirects are not followed. DNS resolution is time-bounded, HTTP checks have an absolute timeout, request headers/body are limited to 16 KB, and responses are capped at 256 KB. `ipaddr.js` classifies IPv4, IPv6, mapped, private, reserved, link-local, and transition ranges.
- Custom request headers and JSON bodies are AES-256-GCM encrypted at rest and omitted from API responses/history. Set `MONITOR_HEADERS_ENCRYPTION_KEY` to a separate random value of at least 32 characters when configuring headers or a body. Losing/changing that key makes existing encrypted monitor configuration unreadable; back it up and coordinate rotation.
- API endpoints: `POST/GET /api/monitors`; `GET/PATCH/DELETE /api/monitors/:id`; `PATCH /api/monitors/:id/status` with `{ "active": boolean }`; `GET /api/monitors/:id/results?page=&limit=&success=&from=&to=`.
- Validation: backend `npm test` passed (30 tests), including auth/profile regression coverage; backend source/test/server syntax checks passed; dependency tree verified. MongoDB-backed persistence was exercised with a temporary test user/monitor and an injected check result; all test records were removed. The actual server connected to MongoDB, restored schedules, and returned 401 for unauthenticated monitor access.
- Mocked versus real checks: DNS/HTTP success, failure, timeout, response timing, and scheduler behavior use injected DNS/HTTP/timer fakes; no external endpoint was contacted. MongoDB model writes/queries were real, but the check result in that integration probe was mocked. A local HTTP server was not used because the production SSRF policy correctly rejects loopback; a public controlled endpoint was unavailable.
- Frontend scope: the existing API inventory and create/edit pages still use their local mock/localStorage repository and are not integrated with these endpoints. Backend engine is implemented and validated; frontend monitor CRUD integration remains future work. No frontend files were changed.
- Known limitations: in-process schedules are not coordinated across multiple server instances; DNS pinning protects against rebinding between validation and connection, but cannot provide network-level egress isolation or protect against changes in the host routing environment. Existing two moderate `minimatch`/`nodemon` audit findings remain.

Stage 6.6 — Live Monitoring Updates & Rolling Monitoring History (completed)
- Added a reusable `useMonitorPolling` hook for real backend monitor endpoints. The shared monitor list polls every 45 seconds; Overview latest-check results poll every 60 seconds; API Detail history polls every 10 seconds to stay within the backend's shared 120-request/15-minute monitor-route limit. The Overview's maximum normal polling load is about 95 requests per 15 minutes (including five latest-result endpoints); a single API Detail page uses about 110 (history plus shared list).
- The Overview dashboard and API detail monitoring history now refresh automatically without a manual browser reload. The live indicator shows `Live updates enabled` and updates `Last updated` after each successful fetch; failed polls keep the indicator in a stale/error state instead of claiming the UI is fresh.
- The monitor list now lives in a `MonitorDataProvider` mounted once in the authenticated main layout. Overview, API Inventory, API Detail, API Edit, and API forms reuse that monitor list; page navigation does not create another list-polling interval.
- Polling uses sequential timeouts rather than a resetting interval, aborts in-flight requests and clears timers on cleanup, coalesces overlapping refreshes, pauses when the browser tab is hidden, and resumes when visible. The fetcher is held in a ref so render-time callback identity changes do not restart the polling effect; the scheduled initial request is also cleaned up under React StrictMode.
- HTTP 429 responses preserve the last valid data, display a delayed/stale error, and schedule no immediate retry. Polling honors `Retry-After` when supplied and readable; otherwise it applies capped exponential backoff. Express CORS now exposes only the `Retry-After` response header needed by the browser. The existing monitor rate limit and authentication middleware remain unchanged.
- Monitoring history is limited to the newest 13 records by default with a configurable `VITE_MONITOR_HISTORY_LIMIT` env setting; the UI keeps the newest record at the top and removes the oldest visible row when a new result appears.
- The history fetch deduplicates records by stable result identity (`_id` / fallback key) before rendering, preventing duplicate rows when the same API payload is returned by a subsequent poll cycle.
- Frontend monitor data is still fetched from the existing backend APIs and MongoDB remains the source of truth; no monitor jobs, scheduler intervals, or historical records were deleted.
- Root cause of the 429 regression: API Detail passed a new inline fetcher on every render. The polling effect depended on a callback tied to that fetcher, so data updates tore down/restarted the effect and its uncancelled immediate timer caused repeated fetch attempts. React StrictMode could also leave the first immediate timeout behind. Previously, Overview and Inventory fetched `/api/monitors` independently; polling every five seconds would itself exceed the backend route quota.
- Validation: frontend `npm run lint`, frontend `npm run build`, and backend `npm test` (30 tests) passed. The build retains the existing >500 kB Recharts chunk warning. The backend and frontend were started and the browser opened the app, but the browser had no authenticated session; the protected dashboard/monitor requests and one-minute Network-tab frequency check could not be completed. No successful live monitoring run is claimed.
- Remaining limitations: authenticated browser verification is still required to confirm observed request frequency and live result updates with the user's account. The frontend does not contain a test script; current validation is lint/build plus backend regression tests.

Stage 6.6 follow-up — Independent Monitoring History Refresh (implemented; browser verification blocked)
- Verified that API Detail already uses `useMonitorPolling` against the route-selected monitor's `/results` endpoint and updates its table from returned React state; no backend results API or scheduler change is needed.
- The history poll was configured for 60 seconds, so it could lag scheduler writes by nearly a minute and was inconsistent with the requested near-live refresh. It now polls every 10 seconds, with a stable selected monitor ID and the existing poller's cleanup, request coalescing, abort, stale-response protection, and 429 backoff.
- The interval is 10 seconds rather than five because the protected monitor router limits all monitor API requests to 120 per 15 minutes; the shared monitor-list poll consumes about 20 requests and a 10-second history poll about 90, staying below the cap with modest headroom. A five-second poll would exceed the route quota.
- The existing 13-record page size, pagination, descending order, deduplication, and MongoDB history are unchanged.
- Browser verification limitation: the authenticated Overview showed two monitors, both disabled, and zero checks; the selected `Stage 6.5 integration check` detail also had no results. After navigation/reload the browser rendered a blank view; the Network panel showed no `/api/monitors/:id/results` request to measure. No monitor was enabled, created, or otherwise changed for this test. An already-active monitor with stored results is required to complete the live-update and cadence verification.

7. IMPORTANT RULES (PROJECT CONSTRAINTS)
- Do not modify the backend unless explicitly instructed.
- Do not build the entire application in one step; complete work in stages.
- Follow `ARCHITECTURE.md`, `DESIGN.md`, and `INSTRUCTIONS.md` as authoritative.
- Follow the screenshots in `docs/screenshots/` as the visual source of truth.
- Do not invent backend APIs; require API contract or OpenAPI before integration.
- After each stage, verify the application (build + dev server + route sanity) before proceeding.

8. STAGE 7 — INCIDENT INTELLIGENCE & VALIDATION (implemented; Groq integration verified)
- Existing authenticated incident APIs support incident list/filter/pagination, detail, timeline, telemetry evidence, acknowledgement, resolution, and AI investigation/caching. Backend telemetry aggregates persisted MongoDB checks and incident data for 1h, 24h, 7d, and 30d ranges; it reports uptime as unavailable when no checks exist and gates P95/P99 on sample counts.
- Added an isolated development test API in `backend/test-api/`. It binds only to loopback, is not mounted in the production backend, and refuses production mode. See `backend/test-api/README.md`.
- Added `npm run test-api:stage7` for live authenticated API + MongoDB integration checks using isolated test accounts, real simulator HTTP responses, and the production monitor persistence/incident/telemetry services. The test checker is injected because the production SSRF policy correctly refuses loopback targets; this harness does not weaken or claim to exercise the production loopback network policy.
- Added exact-tag cleanup with `STAGE7_TEST_TAG=<printed stage7 UUID tag> npm run test-api:stage7:cleanup`; it removes only verified test accounts and their owned monitors, results, and incidents, then asserts no tagged records remain.
- Live integration validation (2026-12-07): authenticated requests reached the running backend and MongoDB. Healthy checks created no incident; four HTTP 400 failures created one SEV-1 consecutive-failure incident and further failures updated it; four HTTP 500 failures created one SEV-1 and one SEV-2 incident, both deduplicated; timeout and connection reset generated sanitized failed records/incidents; recovery added a recovery timeline event; API list/filter/detail/timeline/telemetry, ownership isolation, acknowledge/resolve, monitor edit/delete, history pagination/newest-first, and cleanup were exercised.
- Metrics comparison from the real persisted test records: 24h response returned 120 checks (102 successful, 18 failed; 85% uptime and 15% error rate), 7 incidents (5 SEV-1, 2 SEV-2), and P95/P99 with 100+ samples. Independent calculations from MongoDB matched the API summary, status/severity counts, and confirmed downtime. The 1h range returned 119 checks versus 120 for 24h. Empty-account telemetry returned 0 checks, null uptime/error rate, unavailable percentiles, and empty chart states.
- Browser verification used the actual Vite UI and an isolated temporary test account: incident list search/status/severity filters, detail/timeline/telemetry evidence, acknowledge/resolve actions, AI error rendering, persisted telemetry and charts, 1h/24h range refresh, P95/P99, and empty states were observed. Overview intentionally summarizes current monitor counts and latest results; detailed time-range reliability metrics, incident breakdowns, and charts belong to Telemetry. Its summary now links to Telemetry instead of describing those metrics as unavailable.
- Scheduled monitoring regression was directly exercised with the real MongoDB models, existing scheduler, monitor service, and an isolated loopback simulator: one active monitor ran automatically, its HTTP 500 result persisted, and incident evaluation created a consecutive-failure incident; an inactive monitor received no check. The test-specific checker was injected because the production SSRF policy correctly rejects loopback; scheduler architecture and production network policy were unchanged. Existing startup restoration, repeat scheduling, disable/delete cancellation, and duplicate registration tests also pass.
- Migrated the server-side AI integration to the official `groq-sdk` 1.6.0. Configuration is `AI_PROVIDER=groq`, `AI_MODEL=openai/gpt-oss-20b`, and `GROQ_API_KEY` in the backend environment; the API key is not used by frontend code. The backend calls Groq Chat Completions with the unchanged incident-evidence prompt, JSON-object response mode, a 30-second client timeout, and retries disabled. The model supports JSON output; generated text is still parsed and validated against the existing investigation shape before persistence. No incident schema or route changes were needed.
- Preserved MongoDB cache reuse, explicit regeneration, the process/database generation locks, and prior-cache retention on failure. The live API + MongoDB integration run made a real request to `openai/gpt-oss-20b`, validated and persisted the response, read the cached result without regeneration, and successfully generated a fresh result through the regeneration route. Concurrent live requests did not create conflicting investigations. A separate live MongoDB run with a deterministic Groq test double verified simulated failed-regeneration preservation and the other AI cache/locking paths. Provider 401/403, 404, 429, 5xx, network, timeout, empty, malformed, and incomplete-response handling is covered by mocked automated tests; no real provider failure was induced.
- Automated regression: backend `npm test` passed all 39 tests after the provider migration, including AI generation/cache/regeneration/concurrency/error/ownership cases, auth, profile, monitor CRUD/history, SSRF checker, and scheduler tests. The live MongoDB harness passed with `STAGE7_SKIP_GROQ=1`; its separate provider-enabled run successfully generated/cached/regenerated a real investigation, then exposed an outdated OpenRouter-shaped test double later in the harness. That test double was migrated to Groq and the final harness run passed. A percentile comparison in the harness allows a bounded tolerance because the production MongoDB aggregation explicitly uses approximate percentiles; total samples, availability thresholds, and the other telemetry aggregates remain independently checked. Frontend `npm run lint` passed; `npm run build` passed with the existing 768.74 kB minified JavaScript chunk-size warning. Backend `node --check` passed for the service, AI tests, and live harness, and importing the AI service with the installed Groq SDK succeeded.
- Bugs fixed during validation: test monitor-service fixtures now inject a no-op incident detector so monitor persistence tests do not query unconnected production MongoDB; the scheduler accepts an injectable clock so its repeat-delay test is deterministic. Removed unused incident-page imports and addressed React synchronous-effect lint errors while preserving loading/retry states.
- Remaining Stage 7 limitations: The configured Groq credentials and model worked during the live integration run. Authentication, rate-limit, server, network, timeout, and malformed-response failure cases used deterministic mocked errors rather than deliberately provoking provider failures. The frontend monitoring simulator cannot be registered as a normal loopback monitor due to the intentional SSRF protection; the integration harness injects only the HTTP checker. Live scheduled checks against an externally controlled public test endpoint and email delivery were not validated. The scheduler active/inactive/persistence/incident path and automated regression tests pass.

NEXT ACTION:
Stage 9 Reports & Historical Analytics is implemented and validated. Do not begin a later stage without explicit authorization.

9. STAGE 8 — PERSISTENT ALERTING (implemented; authenticated API + MongoDB integration verified)
- Replaced the Alerts page's mock state with the owner-scoped `/api/alerts` service. The dashboard is polled every 20 seconds and displays server statistics, rules, active alerts, recent event history, and notification delivery records.
- Backend models persist alert rules, active/resolved alerts, event history, and notification attempts. Authenticated endpoints cover dashboard/statistics, rule create/edit/enable/disable/delete, active alerts, history, notifications, development simulation, and user resolution. Existing monitor result persistence now invokes the alert evaluator after incident evaluation.
- Alert rules support P95 latency, error rate, and availability conditions; checks-based consecutive evaluation and rolling time windows; 1–1440 minute cooldowns; and SEV-1/2/3 severity. P95 requires at least 20 samples. An active-alert unique index and notification deduplication key prevent duplicates; recovery, user resolution, rule disable/delete, and monitor pause/delete write lifecycle history.
- Email is disabled by default (`ALERT_EMAIL_ENABLED=false`) and uses the existing backend SMTP settings only when explicitly enabled. The development simulation endpoint is absent in production and records controlled checks through normal monitoring-result, incident, and alert evaluation; the UI simulation controls are also development-only.
- Added `npm run test-api:stage8`. The live harness uses two random verified test accounts, a disabled test monitor (activated directly in MongoDB so the production scheduler does not contact a test URL), the running authenticated backend, and real MongoDB models. It verifies authentication, empty backend data, ownership boundaries, stored failure checks, incident detection, alert/history/notification persistence, active-alert deduplication, recovery, rule CRUD/status actions, user resolution, statistics/notification rows, monitor lifecycle, and cleanup. The email flag is checked before running; the harness refuses to run when delivery is enabled.
- Latest live verification: all Stage 8 harness checks passed against the running backend and MongoDB. Notifications were correctly recorded as failed with the safe "Email delivery is disabled." reason; no email was sent. The harness asserts that both temporary user accounts and all owned test records are removed after the run.
- Automated verification: backend `npm test` passed 49/49; frontend `npm run lint` passed; `npm run build` passed with the existing 771.92 kB minified JavaScript chunk-size warning.
- Browser verification: signed in with an isolated, verified test account against the running frontend, backend, and MongoDB. Confirmed the real empty dashboard; created and edited a rule; simulated an outage; observed the persisted active alert, history, disabled-email delivery status, and updated statistics; resolved the alert; and disabled/re-enabled the rule. Signed out and verified removal of the temporary account and all owned test records. No email was sent.
- Bugs fixed: the new user-scoped dashboard context attempted to dereference a missing initial record before authentication; browser validation exposed and fixed the null guard. Rule edits that disabled a rule or changed its evaluation condition could leave stale active alerts; those alerts now close with lifecycle history, covered by a focused backend regression test.
- Remaining limitations: SMTP delivery is intentionally disabled and not live-tested. Email notifications are persisted as failed attempts with a sanitized disabled reason. The live test URL is never contacted: simulation creates stored monitoring results directly through the development-only normal evaluation pipeline. Existing Stage 6 scheduler behavior remains covered by the automated regression suite.

10. AGENT INSTRUCTIONS (for next session)
- At the beginning of the next session, run these steps in order before making changes:
  1. Read `docs/WORKFLOW.md` first.
  2. Read `docs/ARCHITECTURE.md`, then `docs/DESIGN.md`, then `docs/INSTRUCTIONS.md`.
  3. Inspect `frontend/src/` and confirm what files are present and which pages are placeholders.
  4. Inspect `docs/screenshots/` when implementing UI to match visuals.
  5. Determine which stage is listed in `NEXT STAGE` and continue only from that stage after explicit authorization.
  6. Never assume unfinished work is complete; verify by opening the project and running the dev server.

---
File created by the active agent session as a progress checkpoint.
