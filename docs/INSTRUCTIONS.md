# API Reliability & Incident Intelligence Platform — Agent Instructions

## 1. Project Goal

Build a production-oriented SaaS web application that continuously monitors APIs and helps developers understand reliability problems.

The platform must do more than simple uptime checking. It should:

- Monitor registered APIs in near real time.
- Track availability, error rate, response time, latency, P95/P99 latency, and uptime.
- Detect abnormal behavior/anomalies.
- Create and manage incidents.
- Send alerts when reliability thresholds are breached.
- Detect recovery.
- Prevent duplicate incidents for the same ongoing failure.
- Provide a developer dashboard with historical and near-real-time performance.
- Provide an AI-powered incident investigation feature based on collected evidence.
- Keep the architecture modular so Redis, queues, Docker, and AWS can be introduced later.

IMPORTANT: Build the core application and testing first. Do NOT introduce Redis, Kafka, Docker, Kubernetes, AWS-specific infrastructure, or other production infrastructure until the core functionality and tests are complete.

---

## 2. Target Users

Primary user: software developers / engineering teams.

A developer should be able to:

1. Create an account and authenticate.
2. Register APIs to monitor.
3. Configure monitoring settings.
4. See current API health.
5. Inspect historical performance.
6. Receive alerts.
7. Investigate incidents.
8. Understand why an API is considered unhealthy.
9. See whether an incident has recovered.

---

## 3. Tech Stack

### Frontend
- React
- JavaScript or TypeScript (prefer TypeScript if practical)
- React Router
- Tailwind CSS
- Recharts or another React-compatible charting library
- Axios/fetch
- WebSocket or Server-Sent Events for near-real-time dashboard updates if appropriate

### Backend
- Node.js
- Express.js
- REST API
- JWT authentication
- bcrypt/argon2 for password hashing
- Axios/fetch for outbound API monitoring

### Database
- MongoDB
- Mongoose

### Monitoring
- Node.js background monitoring worker/scheduler
- Start with a simple reliable scheduling mechanism.
- Keep monitoring logic isolated behind a service/interface so it can later be moved to Redis/BullMQ or another queue.

### AI
- LLM API for incident investigation.
- The AI must reason over structured evidence collected by the application.
- Never allow the AI to invent monitoring metrics, incidents, logs, deployments, or other evidence.

### Testing
- Jest
- Supertest
- React Testing Library
- MongoDB test database / MongoDB Memory Server where appropriate

### Future production stack — NOT for initial implementation
- Redis
- BullMQ or another job queue
- Docker
- AWS
- CI/CD
- Cloud monitoring/logging
- Horizontal worker scaling

---

## 4. High-Level Architecture

Initial architecture:

React
  ↓
Express REST API
  ↓
Service Layer
  ↓
MongoDB

Monitoring Scheduler/Worker
  ↓
HTTP request to monitored API
  ↓
Store monitoring result
  ↓
Metrics calculation
  ↓
Anomaly detection
  ↓
Incident engine
  ↓
Alert service
  ↓
Dashboard / AI investigation

Keep these concerns modular:

- auth
- monitored APIs
- monitoring
- metrics
- anomalies
- incidents
- alerts
- AI investigation
- dashboard/analytics

Do not tightly couple monitoring execution to Express request handling.

---

## 5. Core Features

### A. Authentication

Implement:

- registration
- login
- logout/token invalidation strategy as appropriate
- JWT authentication
- protected routes
- password hashing
- authorization so users can only access their own monitored APIs and incidents

Require a fresh, expiring, single-use email OTP after password verification and before issuing an authenticated JWT. Apply persistent account-and-IP rate limits to login and OTP operations. Verify JWT signature and expiry on every request, and invalidate tokens on logout. Derive resource ownership only from the verified token identity.

Provide a generic forgot-password request, a separately stored expiring reset OTP, OTP verification before password entry, and a short-lived reset-only grant. Hash the new password with the existing bcrypt configuration, invalidate all existing sessions after reset, and require a normal password-plus-OTP login; do not automatically authenticate the user.

Never store plaintext passwords.

---

### B. API Registration

A user can register an API with:

- name
- URL
- HTTP method
- headers if needed
- request body if needed
- expected status code(s)
- timeout
- monitoring interval
- active/inactive status
- optional description
- optional tags/environment

Validate URLs, methods, intervals, and timeout values.

Never allow arbitrary internal-network access without considering SSRF protection. Treat monitored URLs as untrusted input and design validation/security boundaries accordingly.

---

### C. API Monitoring

For each active monitored API:

1. Send the configured HTTP request.
2. Record start timestamp.
3. Measure response time.
4. Record completion timestamp.
5. Record status code.
6. Determine success/failure.
7. Record timeout/network errors.
8. Store the monitoring result.
9. Update derived metrics.
10. Run anomaly detection.
11. Run incident evaluation.
12. Trigger alerts when required.

Each monitoring result should have a timestamp so historical performance can be calculated accurately.

Track at minimum:

- response time
- status code
- success/failure
- error type
- timestamp
- timeout
- request duration

Do not store sensitive response bodies by default.

---

## 6. Reliability Metrics

The dashboard must display:

### Availability / Uptime

Successful checks / total checks × 100

Support selectable periods such as:

- last hour
- last 6 hours
- last 24 hours
- last 7 days
- last 30 days

### Error Rate

Failed checks / total checks × 100

### Response Time

Show:

- current/latest response time
- average response time
- minimum
- maximum
- P95
- P99

### Latency Trend

Provide a time-series chart showing how latency changes over time.

### Status Distribution

Show counts/percentages of:

- 2xx
- 3xx
- 4xx
- 5xx
- timeout
- network failure

---

## 7. Confidence Score

Every anomaly/incident assessment should have a confidence score.

Example:

- 0–39: Low confidence
- 40–69: Medium confidence
- 70–89: High confidence
- 90–100: Very high confidence

Confidence should be based on measurable evidence such as:

- number of failed checks
- deviation from baseline
- persistence of anomaly
- sample size
- historical consistency
- severity of deviation

Do NOT present confidence as mathematical certainty.

The UI should clearly distinguish:

- measured metrics
- rule-based conclusions
- AI-generated interpretations

---

## 8. Real-Time Monitoring

The dashboard should update without requiring a full page refresh.

Show:

- current API status
- latest response time
- current error rate
- latest check timestamp
- active incident state
- anomaly state

Use WebSocket or Server-Sent Events if practical.

If real-time transport is implemented later, keep polling as a simple fallback.

Display a clear "last updated" timestamp.

Time handling:

- Store timestamps in UTC.
- Display timestamps in the user's local timezone.
- Show both relative time and exact time where useful, e.g. "23 seconds ago" and "17:31:04".

---

## 9. Anomaly Detection

Start with explainable statistical/rule-based detection.

Do NOT start with machine learning.

Examples:

### Latency anomaly
Current response time is significantly above the historical baseline.

### Error-rate anomaly
Current error rate exceeds a configured threshold or historical baseline.

### Availability anomaly
Availability drops below the configured threshold.

### Sudden spike
Response time or error rate suddenly increases compared with recent observations.

### Gradual degradation
Latency increases progressively over multiple checks.

Every anomaly should include:

- metric
- current value
- baseline
- percentage deviation
- detection time
- severity
- confidence
- explanation

Example:

"Latency increased from a 7-day baseline of 180 ms to 1,420 ms (+688%)."

Avoid black-box anomaly detection initially.

---

## 10. Incident Management

Create an incident when a reliability condition is serious and persistent enough to cross configured thresholds.

Incident states:

- detected
- investigating
- acknowledged
- resolved

An incident should contain:

- title
- API
- severity
- status
- startedAt
- detectedAt
- resolvedAt
- trigger condition
- evidence
- confidence
- affected metrics
- alert status

Severity:

- LOW
- MEDIUM
- HIGH
- CRITICAL

### Duplicate prevention

If an API is already experiencing the same ongoing incident, do not create a new incident on every failed check.

Group related failures into one incident.

---

## 11. Recovery Detection

When a failing API returns to healthy behavior:

- detect recovery
- resolve the incident
- record resolvedAt
- calculate incident duration
- send recovery notification if configured

Example:

"Payment API recovered after 18 minutes."

The dashboard should show incident duration.

---

## 12. Alerting

Implement email alerts first.

Alert conditions can include:

- API down
- repeated 5xx failures
- timeout threshold exceeded
- error rate threshold exceeded
- latency threshold exceeded
- anomaly detected
- incident created
- incident resolved

Avoid alert spam.

Implement:

- cooldown/deduplication
- one alert per incident state transition
- recovery alert
- alert history

Later, support Slack/Discord/PagerDuty-style integrations.

Current implementation uses MongoDB-backed owner-scoped alert rules, alerts, history, and notification-attempt records under `/api/alerts`. Conditions are P95 latency, error rate, and availability, evaluated over consecutive persisted checks or a time window; P95 rules require at least 20 samples. Alert and notification deduplication, cooldown, recovery, user resolution, and monitor/rule lifecycle transitions must remain intact. Email delivery is disabled by default and must only be enabled explicitly with `ALERT_EMAIL_ENABLED=true`.

The development simulation endpoint must remain unavailable in production. It should persist a controlled monitoring result and pass through the same incident/alert evaluation as a normal check; do not generate alerts directly from frontend mock data.

---

## 13. Dashboard

Create a professional developer-focused dashboard.

### Main overview

Show:

- total monitored APIs
- healthy APIs
- degraded APIs
- down APIs
- active incidents
- overall uptime
- average latency
- overall error rate

### API cards/table

Each API should show:

- API name
- current status
- uptime
- error rate
- latest response time
- average latency
- P95 latency
- P99 latency
- confidence
- last checked
- active incident indicator

### API detail page

Include:

- current status
- uptime percentage
- error rate
- response-time chart
- latency/P95/P99 charts
- status-code distribution
- anomaly timeline
- incident history
- alert history
- recent monitoring checks

Allow time range filtering.

### Incident page

Show:

- incident summary
- severity
- status
- timeline
- affected API
- metrics before/during/after incident
- anomaly evidence
- confidence
- alert history
- AI investigation
- recommended next steps

Use clear visual hierarchy and avoid unnecessary decorative UI.

---

## 14. AI Incident Investigation

Provide an "Investigate Incident" action.

The backend should collect structured evidence such as:

- incident metadata
- recent monitoring results
- latency baseline
- error-rate baseline
- anomaly information
- recent incident history
- recovery history
- relevant configuration changes if available

Send only the relevant evidence to the LLM.

Expected output:

1. Incident summary
2. Observed evidence
3. Possible causes
4. Evidence supporting each possible cause
5. Recommended investigation steps
6. Recommended immediate action, when justified
7. Confidence
8. Explicit uncertainty

The AI must not claim a root cause unless there is sufficient evidence.

Use language such as:

"Most likely cause" or "Possible cause" rather than pretending certainty.

Keep AI output auditable by storing the evidence/context used for an investigation.

---

## 15. Testing APIs / Simulation Environment

Create a small internal test/simulation API service or test endpoints so the monitoring system can be tested without depending on external services.

Provide test scenarios such as:

- healthy API
- slow API
- 500 error API
- timeout API
- intermittent failures
- random latency
- gradual latency degradation
- recovery after failure

Example test endpoints:

GET /test/healthy
GET /test/slow
GET /test/error
GET /test/timeout
GET /test/intermittent
GET /test/degrading

These are for development/testing only.

---

## 16. Testing Requirements

Testing is mandatory before moving to production infrastructure.

### Unit tests

Test:

- metric calculations
- uptime calculation
- error-rate calculation
- P95/P99 calculation
- anomaly detection
- confidence calculation
- severity calculation
- incident deduplication
- recovery detection
- alert cooldown logic

### Backend integration tests

Test:

- registration
- authentication
- protected APIs
- API creation/update/delete
- monitoring result storage
- incident creation
- incident resolution
- alert creation

Use Supertest.

### Monitoring tests

Simulate:

1. healthy API
2. slow API
3. 500 errors
4. timeout
5. intermittent failure
6. gradual degradation
7. recovery

Verify that the expected status/incident/anomaly is produced.

### Frontend tests

Test:

- login
- dashboard rendering
- API list
- API detail page
- charts
- incident page
- loading states
- error states
- empty states

Use React Testing Library.

### End-to-end critical flows

At minimum:

"Register → Login → Add API → Monitor → Detect failure → Create incident → Alert → Recover → Resolve incident"

Do not consider the core project complete until this flow works.

---

## 17. Error Handling

Implement consistent API error responses.

Handle:

- invalid input
- unauthorized access
- API timeout
- DNS/network failure
- malformed URL
- third-party API errors
- database failures
- AI provider failures

The application must remain usable if AI is temporarily unavailable.

AI investigation is an enhancement, not a dependency for basic monitoring.

---

## 18. Security Requirements

Implement from the beginning:

- password hashing
- JWT authentication
- authorization checks
- input validation
- rate limiting where appropriate
- secure HTTP headers
- CORS configuration
- environment variables for secrets
- no hardcoded API keys
- sanitized error responses
- SSRF protections for user-supplied monitored URLs
- careful handling of custom headers
- no sensitive response-body storage by default

Do not log secrets or authorization headers.

---

## 19. Code Quality Rules

The agent must:

- use clean modular architecture
- avoid giant files
- use reusable services
- separate controllers, services, models, routes, and utilities
- use meaningful names
- validate inputs
- handle errors explicitly
- avoid duplicated logic
- write comments only where they explain non-obvious decisions
- avoid unnecessary dependencies
- keep configuration environment-based
- update documentation when architecture changes

Do not rewrite working code unnecessarily.

Before adding a dependency, determine whether it is actually needed.

---

## 20. Development Order

Implement in this order:

### Phase 1
Project setup and architecture.

### Phase 2
Authentication.

### Phase 3
API registration/configuration.

### Phase 4
Monitoring worker and monitoring-result persistence.

### Phase 5
Metrics and dashboard.

### Phase 6
Incident engine and recovery.

### Phase 7
Alerts.

### Phase 8
Anomaly detection.

### Phase 9
Real-time dashboard updates.

### Phase 10
AI incident investigation.

### Phase 11
Complete unit/integration/frontend/E2E tests.

### Phase 12
Fix bugs, improve security, improve performance, and document the system.

ONLY AFTER PHASE 12 IS COMPLETE:

### Production infrastructure phase

Introduce:

- Redis
- BullMQ/job queues
- Docker
- worker scaling
- AWS
- CI/CD
- production database configuration
- centralized logging
- metrics/observability
- production secrets management
- backups
- deployment strategy

---

## 21. Production Migration Goal

The initial monitoring worker should have a clean abstraction such as:

MonitoringScheduler
MonitoringService
MonitoringJobExecutor

The implementation can initially run locally/in-process.

Later:

MonitoringScheduler
  ↓
Redis/BullMQ
  ↓
Monitoring Workers

The business logic should not need to be rewritten when the execution mechanism changes.

Similarly, keep storage, notification, and AI providers behind services/interfaces where practical.

---

## 22. Agent Behavior

You are the coding agent responsible for implementing this project.

Rules:

1. First inspect the repository before making changes.
2. Understand existing code before modifying it.
3. Do not blindly generate the entire project in one pass.
4. Implement incrementally by phase.
5. After each major feature, run relevant tests.
6. Fix failures before moving to the next phase.
7. Do not skip tests to make progress.
8. Do not add Redis/Docker/AWS prematurely.
9. Do not add technologies just to make the project look impressive.
10. Prefer simple, reliable solutions for the core MVP.
11. Keep the architecture ready for future scaling.
12. Update README/documentation as important features are completed.
13. Never hardcode secrets.
14. Never claim a feature is complete without testing it.
15. When a test cannot be executed because of an environment limitation, clearly document the limitation.
16. Preserve working functionality when adding new features.
17. Use realistic loading, empty, error, and recovery states in the frontend.
18. Ensure timestamps and metrics are handled consistently.
19. Prioritize correctness and observability over visual complexity.

---

## 23. Definition of Done — Core Version

The core version is complete only when:

- [ ] Authentication works.
- [ ] Users can register APIs.
- [ ] APIs are monitored automatically.
- [ ] Monitoring results are stored.
- [ ] Uptime is calculated.
- [ ] Error rate is calculated.
- [ ] Response time is tracked.
- [ ] P95/P99 latency is available.
- [ ] Dashboard displays API performance.
- [ ] Dashboard shows last-checked time.
- [ ] Dashboard provides near-real-time status updates.
- [ ] Anomalies are detected.
- [ ] Incidents are created.
- [ ] Duplicate incidents are prevented.
- [ ] Incidents recover/resolve correctly.
- [ ] Alerts are sent.
- [ ] Alert spam is prevented.
- [ ] AI investigation works with real collected evidence.
- [ ] Test APIs simulate failure scenarios.
- [ ] Unit tests pass.
- [ ] Integration tests pass.
- [ ] Frontend tests pass.
- [ ] Critical E2E flow passes.
- [ ] Security basics are implemented.
- [ ] README explains setup, architecture, testing, and usage.

Only after all of these are complete should the project move to Redis/queues, Docker, AWS, and production deployment.

## 24. Product Principle

The project should answer one important engineering question:

> "Is my API healthy, what changed, and what should I investigate?"

Build the product around that question.

Do not turn it into a generic CRUD dashboard.

The core value is:

MONITOR → DETECT → ALERT → INVESTIGATE → RECOVER → LEARN

## 25. Reports & Historical Analytics

- Use the authenticated Reports API and MongoDB as the only source for saved reports and production analytics.
- Persist a report snapshot at generation time. Snapshot and creator metadata are immutable; exporting a report must use the stored snapshot, not recompute its metrics from current monitoring records.
- Keep report access owner-scoped. Export history records the authenticated exporter; never trust a creator identity supplied by the browser.
- Limit custom analytics to explicit entities, validated filters, bounded date ranges, and bounded pagination. Do not accept client-supplied MongoDB filters.
- A missing monitoring sample is unknown, not successful uptime. Require an explicit SLO availability target instead of assuming a default.
- Validate the reporting workflow against real MongoDB data, compare metrics independently, and test CSV/PDF output, audit records, ownership boundaries, and cleanup. Do not add mock production data.

## 26. Settings & Account Integration

The Settings UI must use authenticated, per-user MongoDB-backed preferences and the existing profile API. The current implementation stores notification, monitoring, and appearance preferences in the `User` document and keeps profile email read-only. Do not introduce a duplicate settings collection or accept arbitrary fields from settings/profile requests.

Settings categories:

- General: show actual authenticated account details.
- Profile: persist only the existing editable profile fields through `/api/users/me`.
- Notifications: persist master/channel/event/severity preferences; apply them to real incident and alert events. Browser permission must come from the browser's Notification API. Email delivery must use the existing SMTP sender and report failure honestly.
- Monitoring: persist interval, timeout, dashboard range, preferred environment, and incident severity. A changed interval updates all of the user's existing monitors and dynamically replaces active schedules; do not overwrite existing per-monitor timeouts. New monitors inherit saved defaults.
- Appearance: persist and apply theme, density, and refresh mode. Manual-only mode performs an initial data load, then stops recurring dashboard polling while preserving explicit refresh actions.

Validation should include user isolation, authenticated profile/settings persistence across a new login, monitor defaults and global interval propagation, actual scheduler rescheduling without overlap, notification event/channel suppression, telemetry range queries, incident severity filtering, browser permission outcomes, theme/density application, refresh timer cleanup, and removal of all temporary data. Report which checks used a real browser, MongoDB, SMTP, and/or mocks; do not claim unexecuted UI or delivery tests.
