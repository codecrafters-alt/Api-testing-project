# API Reliability & Incident Intelligence Platform
# System Architecture Reference

## 1. Purpose

This document defines the architecture for the API Reliability & Incident Intelligence Platform.

The platform continuously monitors APIs, measures reliability and performance, detects anomalies, creates incidents, sends alerts, and provides AI-assisted incident investigation.

The architecture is intentionally divided into two stages:

1. Core/MVP architecture — simple MERN-based implementation.
2. Production architecture — introduced only after the core product and tests are complete.

The MVP must remain simple enough to develop and test locally.

---

# 2. Product Goal

The platform should answer:

> "Is my API healthy, what changed, and what should I investigate?"

Core workflow:

MONITOR
    ↓
MEASURE
    ↓
DETECT
    ↓
ALERT
    ↓
INVESTIGATE
    ↓
RECOVER
    ↓
LEARN

The platform is not intended to be a simple uptime checker.

It should provide engineering intelligence around:

- uptime
- availability
- error rate
- response time
- latency
- P95/P99 latency
- anomalies
- incidents
- alerts
- recovery
- AI investigation
- historical trends

---

# 3. Architecture Principles

## Principle 1 — Simple First

Do not introduce distributed infrastructure before it is necessary.

MVP uses:

- React
- Node.js
- Express
- MongoDB
- Node.js monitoring worker/scheduler
- LLM API

Later introduce:

- Redis
- job queues
- Docker
- AWS
- horizontal workers
- centralized observability

## Principle 2 — Modular Design

Even though the MVP is a relatively simple application, modules must be separated.

Major domains:

- Authentication
- Users
- Monitored APIs
- Monitoring
- Metrics
- Anomaly Detection
- Incidents
- Alerts
- AI Investigation
- Dashboard/Analytics

## Principle 3 — Business Logic Must Be Independent

Monitoring logic should not depend directly on Express controllers.

Example:

Bad:

Controller → performs monitoring → calculates metrics → creates incident

Better:

Controller
    ↓
Monitoring Service
    ↓
Monitoring Executor
    ↓
Metrics Service
    ↓
Anomaly Engine
    ↓
Incident Engine

This makes future migration to Redis/queues much easier.

## Principle 4 — AI Does Not Own the Truth

The application collects real monitoring data.

The AI only interprets structured evidence.

AI must never invent:

- metrics
- incidents
- timestamps
- deployments
- logs
- root causes

---

# 4. MVP High-Level Architecture

                    ┌───────────────────┐
                    │      Browser      │
                    │      React        │
                    └─────────┬─────────┘
                              │
                       HTTP / REST
                              │
                              ▼
                    ┌───────────────────┐
                    │  Node.js/Express  │
                    │      API          │
                    └─────────┬─────────┘
                              │
              ┌───────────────┼────────────────┐
              │               │                │
              ▼               ▼                ▼
        Auth Service     API Service       Incident Service
              │               │                │
              └───────────────┼────────────────┘
                              │
                              ▼
                         MongoDB
                              ▲
                              │
                    ┌─────────┴─────────┐
                    │ Monitoring Worker │
                    └─────────┬─────────┘
                              │
                         HTTP Request
                              │
                              ▼
                       Monitored APIs
                              │
                              ▼
                    Monitoring Results
                              │
                              ▼
                       Metrics Engine
                              │
                              ▼
                      Anomaly Detection
                              │
                              ▼
                       Incident Engine
                              │
                 ┌────────────┴────────────┐
                 ▼                         ▼
           Alert Service             AI Investigation
                 │                         │
                 ▼                         ▼
               Email                  LLM Provider

---

# 5. Frontend Architecture

Technology:

- React
- React Router
- Tailwind CSS
- Recharts
- Axios/fetch
- WebSocket or SSE later

Recommended structure:

frontend/
├── src/
│   ├── components/
│   ├── pages/
│   ├── layouts/
│   ├── hooks/
│   ├── services/
│   ├── api/
│   ├── context/
│   ├── utils/
│   ├── types/
│   └── App.*

Pages:

- Login
- Register
- Dashboard
- APIs
- API Details
- Create API
- Edit API
- Incidents
- Incident Details
- Alerts
- Settings

---

# 6. Dashboard Architecture

The dashboard is the primary developer interface.

## Global overview

Display:

- total APIs
- healthy APIs
- degraded APIs
- down APIs
- active incidents
- overall uptime
- overall error rate
- average response time

## API performance table

Each monitored API displays:

- name
- status
- uptime
- error rate
- latest response time
- average response time
- P95 latency
- P99 latency
- confidence
- last checked
- active incident

## Charts

Use time-series charts for:

- latency
- response time
- error rate
- uptime
- request status distribution

Time filters:

- 1 hour
- 6 hours
- 24 hours
- 7 days
- 30 days

## Real-time state

The UI should update:

- API status
- latest check
- latest response time
- active incidents
- anomaly state

without requiring a full page reload.

MVP may start with polling.

Later use:

- WebSocket
- Server-Sent Events

---

# 7. Backend Architecture

Recommended structure:

backend/
├── src/
│   ├── db/db.js
│   ├── controllers/
│   ├── routes/
│   ├── models/
│   ├── services/
│   ├── workers/
│   ├── middleware/
│   ├── validators/
│   ├── utils/
│   ├── integrations/
│   └── app.js
│   server.js
Domain services:

AuthService
MonitoredApiService
MonitoringService
MetricsService
AnomalyDetectionService
IncidentService
AlertService
AiInvestigationService

The controller layer should remain thin.

Example:

Request
  ↓
Controller
  ↓
Service
  ↓
Repository/Model
  ↓
Response

---

# 8. Monitoring Architecture

The monitoring system is the core of the platform.

## MVP

A simple Node.js scheduler/worker periodically obtains active monitored APIs.

Example:

Every minute:

1. Find APIs that are due for checking.
2. Execute HTTP request.
3. Measure response time.
4. Capture status.
5. Detect timeout/network error.
6. Store result.
7. Calculate metrics.
8. Run anomaly detection.
9. Evaluate incident rules.
10. Trigger alerts when necessary.

Flow:

Scheduler
   ↓
Monitoring Service
   ↓
HTTP Executor
   ↓
Monitoring Result
   ↓
MongoDB
   ↓
Metrics
   ↓
Anomaly Engine
   ↓
Incident Engine
   ↓
Alert Engine

The scheduler must not block HTTP API requests.

---

# 9. Monitoring Result Model

Each monitoring check should contain information similar to:

MonitoringResult

- _id
- monitoredApiId
- timestamp
- responseTimeMs
- statusCode
- success
- errorType
- timeout
- errorMessage
- createdAt

Do not store full response bodies by default.

Avoid storing sensitive headers or credentials.

Timestamps must be stored in UTC.

---

# 10. Monitored API Model

MonitoredApi

- _id
- userId
- name
- url
- method
- headers
- requestBody
- expectedStatusCodes
- timeoutMs
- intervalSeconds
- active
- environment
- tags
- createdAt
- updatedAt

Sensitive configuration such as authentication tokens must not be stored as plaintext where avoidable.

---

# 11. Metrics Architecture

Metrics should be derived from monitoring results.

Required metrics:

## Availability

successful checks / total checks × 100

## Error Rate

failed checks / total checks × 100

## Response Time

Track:

- latest
- average
- minimum
- maximum
- P95
- P99

## Status Distribution

Track:

- 2xx
- 3xx
- 4xx
- 5xx
- timeout
- network error

Metrics should support time windows.

Examples:

- 1 hour
- 6 hours
- 24 hours
- 7 days
- 30 days

---

# 12. Anomaly Detection Architecture

Start with explainable rules and statistics.

Do not start with machine learning.

Example:

Historical baseline:

Latency = 180ms

Current:

Latency = 1,420ms

Deviation:

+688%

Result:

Latency anomaly detected.

Anomaly record:

- monitoredApiId
- metric
- currentValue
- baselineValue
- deviationPercentage
- detectedAt
- severity
- confidence
- explanation

Anomaly detection should consider:

- baseline deviation
- sample size
- persistence
- historical behavior
- threshold configuration

---

# 13. Confidence Model

Confidence is not the same as probability of correctness.

Use confidence to represent how strongly the collected evidence supports an anomaly or incident assessment.

Possible factors:

- number of abnormal observations
- magnitude of deviation
- duration
- baseline quality
- historical consistency

Example:

LOW:
0–39

MEDIUM:
40–69

HIGH:
70–89

VERY HIGH:
90–100

The UI should explain why confidence is high or low.

---

# 14. Incident Architecture

Incident lifecycle:

DETECTED
    ↓
INVESTIGATING
    ↓
ACKNOWLEDGED
    ↓
RESOLVED

Incident fields:

- _id
- monitoredApiId
- title
- severity
- status
- triggerType
- startedAt
- detectedAt
- resolvedAt
- duration
- confidence
- evidence
- affectedMetrics
- alertState
- createdAt
- updatedAt

Severity:

LOW
MEDIUM
HIGH
CRITICAL

---

# 15. Incident Deduplication

The monitoring worker may detect 50 failed requests during one outage.

It must NOT create 50 incidents.

Instead:

First failure threshold crossed:
Create Incident #1001

Further failures:
Update Incident #1001

API recovers:
Resolve Incident #1001

This creates a clean incident lifecycle.

---

# 16. Recovery Architecture

Healthy behavior resumes.

Flow:

Monitoring Check
    ↓
Healthy
    ↓
Check Active Incident
    ↓
Recovery Conditions Met?
    ↓
YES
    ↓
Resolve Incident
    ↓
Calculate Duration
    ↓
Send Recovery Alert

Example:

Incident started:
14:32

Recovered:
14:50

Duration:
18 minutes

---

# 17. Alert Architecture

The MVP stores alert state in MongoDB using separate rule, alert, history, and notification collections. The authenticated REST boundary is mounted at `/api/alerts`; owners can create and edit rules, enable or disable them, list active alerts/history/notifications, and resolve alerts. The dashboard endpoint aggregates the same persisted records for the React Alerts page.

Rule conditions are P95 latency, error rate, and availability. Rules evaluate either the latest configured consecutive checks or a bounded time window; P95 requires at least 20 valid samples. Active alert keys and notification event keys are unique to prevent duplicates. Monitor checks are evaluated after persistence and incident evaluation. Recovery, explicit resolution, rule disable/delete, and monitor pause/delete are recorded as alert history.

MVP notification channel:

Email

Email delivery is opt-in through `ALERT_EMAIL_ENABLED=true` and uses the existing SMTP configuration. It is off by default. Development-only check simulation uses the normal monitoring result and evaluation pipeline and is not exposed in production.

Alert triggers:

- API down
- high error rate
- high latency
- timeout
- anomaly
- incident created
- incident resolved

Prevent alert fatigue.

Use:

- deduplication
- cooldown
- state transitions

Example:

Bad:

500 error
500 error
500 error
500 error

Four emails.

Good:

Incident created → one alert

More failures → no repeated alert

Incident resolved → one recovery alert

---

# 18. AI Investigation Architecture

AI should be downstream of incident detection.

Flow:

Incident
   ↓
Evidence Collector
   ↓
Structured Investigation Context
   ↓
LLM
   ↓
Investigation Report

Evidence can include:

- incident metadata
- recent monitoring results
- baseline metrics
- anomaly records
- previous incidents
- recovery history
- available application/deployment metadata

AI response:

1. Summary
2. Observed evidence
3. Possible causes
4. Evidence for each cause
5. Recommended investigation steps
6. Recommended immediate action
7. Confidence
8. Uncertainty

The application should save:

- investigation timestamp
- evidence snapshot/reference
- model/provider
- generated report

This makes AI output auditable.

---

# 19. Test API Architecture

Build a small test/simulation service.

Endpoints:

GET /test/healthy
GET /test/slow
GET /test/error
GET /test/timeout
GET /test/intermittent
GET /test/degrading
GET /test/recovering

Behavior:

Healthy:
200 + low latency

Slow:
200 + intentional delay

Error:
500

Timeout:
No response before timeout

Intermittent:
Random success/failure

Degrading:
Increasing latency

Recovering:
Failure for a period, then healthy

This allows deterministic testing without relying on third-party APIs.

---

# 20. Data Flow — Normal Request

User:

"Show me Payment API performance."

Flow:

React
  ↓
GET /api/monitored-apis/:id/metrics
  ↓
Express
  ↓
MetricsService
  ↓
MongoDB
  ↓
Aggregated metrics
  ↓
React charts

---

# 21. Data Flow — Failure

Monitored API fails.

Flow:

Scheduler
  ↓
MonitoringService
  ↓
HTTP request
  ↓
500 / timeout
  ↓
MonitoringResult
  ↓
MongoDB
  ↓
MetricsService
  ↓
AnomalyDetectionService
  ↓
IncidentService
  ↓
AlertService
  ↓
Email

Dashboard receives updated state.

---

# 22. Data Flow — AI Investigation

Developer clicks:

"Investigate Incident"

Flow:

React
  ↓
POST /incidents/:id/investigate
  ↓
IncidentController
  ↓
AiInvestigationService
  ↓
Evidence Collector
  ↓
MongoDB
  ↓
Structured context
  ↓
LLM Provider
  ↓
Investigation result
  ↓
Store investigation
  ↓
React

---

# 23. Security Architecture

Security must exist in the MVP.

Required:

- JWT authentication
- password hashing
- authorization
- request validation
- rate limiting where appropriate
- secure HTTP headers
- CORS configuration
- environment variables
- secret management
- sanitized errors
- SSRF protection
- safe URL validation

Every login must complete the existing email-verification step and a fresh, single-use email OTP challenge before a JWT cookie is issued. Password reset uses separate, keyed-hash OTP fields and a short-lived reset-only grant; it must never issue an authenticated session. Store OTPs and reset grants as keyed hashes with a short expiry; scope authentication throttles by both normalized account and source IP in MongoDB, isolated from monitoring endpoints. JWT middleware verifies the signature, expiration, verified subject, and the user's current token version on every protected request. Logout and successful password reset increment that version and invalidate all outstanding JWTs for that account. Controllers derive ownership exclusively from the verified `req.user`; resource queries must include the authenticated owner ID.

SSRF is particularly important because users can register arbitrary URLs for monitoring.

Do not blindly allow requests to:

- localhost
- private IP ranges
- cloud metadata endpoints
- internal network addresses

Design a proper URL/IP validation policy before allowing monitoring.

Never log:

- passwords
- JWT secrets
- API keys
- authorization headers

---

# 24. Testing Architecture

Testing must be implemented before production infrastructure.

## Unit tests

Metrics:
- uptime
- error rate
- P95
- P99

Anomaly:
- normal
- spike
- degradation

Incident:
- creation
- deduplication
- recovery

Alerts:
- trigger
- cooldown
- recovery

## Integration tests

Test:

Auth
API registration
Monitoring result persistence
Metrics endpoints
Incident lifecycle
Alerts

## Frontend tests

Test:

Login
Dashboard
API table
API detail
Charts
Incidents
AI investigation
Loading/error/empty states

## End-to-End

Critical flow:

Register
  ↓
Login
  ↓
Add Test API
  ↓
Monitor
  ↓
Simulate failure
  ↓
Detect anomaly
  ↓
Create incident
  ↓
Send alert
  ↓
Recover API
  ↓
Resolve incident
  ↓
Investigate with AI

---

# 25. Initial Database Collections

Suggested MongoDB collections:

users
monitoredApis
monitoringResults
anomalies
incidents
alerts
aiInvestigations

Potential future collections:

teams
projects
notificationChannels
auditLogs
deployments
serviceDependencies

Do not over-design the database before the core requirements need these entities.

---

# 26. MVP Deployment Architecture

Before AWS:

Developer Machine / Simple Hosting

                React
                  ↓
             Node/Express
                  ↓
               MongoDB
                  ↑
           Monitoring Worker

The application can initially run as a small number of processes.

Focus on correctness.

---

# 27. API Boundary Examples

Authentication:

POST /api/auth/register
POST /api/auth/login
GET /api/auth/me

Monitored APIs:

GET /api/monitored-apis
POST /api/monitored-apis
GET /api/monitored-apis/:id
PATCH /api/monitored-apis/:id
DELETE /api/monitored-apis/:id

Metrics:

GET /api/monitored-apis/:id/metrics
GET /api/monitored-apis/:id/history

Incidents:

GET /api/incidents
GET /api/incidents/:id
POST /api/incidents/:id/acknowledge
POST /api/incidents/:id/investigate

Alerts:

GET /api/alerts
POST /api/alerts/:id/acknowledge

Dashboard:

GET /api/dashboard/overview

These are starting points, not strict contracts. Adjust them as implementation details become clearer.

---

# 28. Definition of Architecture Completion

The MVP architecture is considered ready when:

- frontend/backend boundaries are clear
- domain modules are separated
- monitoring is independent from HTTP controllers
- monitoring results have timestamps
- metrics are reproducible from stored data
- anomaly detection is explainable
- incident lifecycle is defined
- duplicate incidents are prevented
- alerts are deduplicated
- AI receives structured evidence
- tests cover critical workflows
- production migration points are clearly isolated

---

# 29. Final Architectural Direction

For the current project, use:

React
+
Node.js
+
Express
+
MongoDB
+
Monitoring Worker
+
LLM

The current goal is to build a clean, reliable, well-tested core product.

Do not add infrastructure complexity just for the sake of the technology stack.

Core principle:

KEEP THE MVP SIMPLE.
KEEP THE BOUNDARIES CLEAN.
TEST THE CORE.

# 31. User Settings & Notification Preferences

Settings are user-owned application state, not browser-only preferences. The authenticated `/api/settings` service validates a partial-update allow-list and stores notification, monitoring, and appearance preferences as an embedded subdocument on `User`; it does not create a duplicate settings collection. Profile data continues to use the existing owner-scoped `/api/users/me` service.

When a user's monitoring interval actually changes, the settings service updates all of that user's monitor intervals and replaces schedules for active monitors through the existing in-process scheduler. Saving unrelated preferences or an unchanged interval does not rewrite monitor schedules. Newly created monitors inherit the saved interval, timeout, and environment; existing individual timeouts are left intact. Dashboard telemetry range and incident severity defaults are consumed by their authenticated API-backed pages.

Alert and incident events pass through a shared preference gate for master toggle, event type, severity, and enabled channels. In-app and browser notification attempts are stored in the indexed `ReliabilityNotification` collection and exposed through authenticated, owner-scoped `/api/notifications` routes. Browser display is attempted only when the browser reports permission as granted; server-side settings never grant that permission. Email uses the existing SMTP sender and records honest delivery failure states. Alert-rule email destinations remain governed by the existing alert notification path.

The React Settings context loads preferences for the authenticated user, keeps edits isolated by user identity, and persists partial updates. Theme and density use document-level design tokens. Automatic refresh modes control recurring monitor/alert polling; manual-only mode still performs initial loads and retains user-triggered refresh actions. The provider migration, monitor scheduler, incident lifecycle, telemetry, AI investigation, and report snapshots remain separate concerns.

Live integration validation uses a temporary verified test account and the real local API/MongoDB, simulates incidents through the development-only normal monitoring pipeline, and verifies cleanup. Backend unit tests cover scheduler replacement and notification suppression/delivery states. A signed-in browser workflow and real SMTP delivery require separate validation when those services and test credentials are available.
BUILD THE PRODUCT CORRECTLY.

# 30. Reports & Historical Analytics

Reports are an authenticated, owner-scoped domain separate from the monitoring scheduler and incident detection pipeline.

- `Report` documents store immutable report metadata, creator identity, and a point-in-time snapshot. Source monitoring data can change without altering a saved report.
- `ReportExport` documents record the owner, report, format, result, and exporter identity for each export attempt. CSV and PDF files are generated server-side from the saved snapshot; PDF rendering uses PDFKit.
- The report service builds API Performance Summary, Incident Post-Mortem, and SLO Compliance snapshots from owner-scoped MongoDB records and the existing telemetry calculations. SLO availability targets are explicit report inputs; the system does not assume a default target.
- The authenticated `/api/reports` routes expose report options, create/list/detail/delete, bounded analytics, export history, and CSV/PDF export. All reads and writes are scoped to the authenticated user. Analytics accepts a fixed entity/filter schema and bounded pagination rather than arbitrary database query input.
- Custom date ranges are validated and bounded. Empty monitoring periods remain null/unknown, not healthy. Incident post-mortems include persisted incident timeline, investigation, and bounded monitoring evidence.
- The Reports UI uses the backend API and presents saved snapshots, charts, recent-report filtering, paginated analytics, export history, and explicit loading/error/empty states. It does not generate production reports from mock data.

Validation status (2026-12-07): all 55 backend tests passed; the live Stage 9 harness passed against the running API and MongoDB, including independent metric comparisons, immutability, ownership, analytics validation, CSV/PDF output and export auditing, and cleanup. Actual browser checks covered report generation/viewing, SLO and post-mortem content, analytics pagination, empty data, filtering, and downloads. Frontend lint and build passed; Vite emitted a non-blocking large-chunk warning.
