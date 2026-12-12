# Stage 7 local test API

This optional simulator is a separate Node process. It is not mounted in the
production Express app, binds only to `127.0.0.1`, and refuses to start when
`NODE_ENV=production`.

From `backend/`:

```powershell
npm run test-api
```

By default it listens on `http://127.0.0.1:3101`. Set `TEST_API_PORT` to choose
another port. The slow response delay can be customized when using the exported
`startTestApiServer` helper (100–10000 ms).

| Endpoint | Behavior |
| --- | --- |
| `GET /api/test/healthy` | HTTP 200 |
| `GET /api/test/bad-request` | HTTP 400 |
| `GET /api/test/server-error` | HTTP 500 |
| `GET /api/test/slow` | Waits before HTTP 200 |
| `GET /api/test/connection-reset` | Closes the connection without a response |
| `GET /api/test/recovery` | Starts in failure mode (503) |
| `POST /api/test/recovery/state` | Set `{"mode":"failure"}` or `{"mode":"success"}` |

Use the existing monitor creation API to register the simulator URL, for example
`http://127.0.0.1:3101/api/test/healthy`. The production monitor service's SSRF
policy intentionally rejects loopback addresses, so do not weaken that policy
or expose the simulator publicly to make it monitorable. The Stage 7 live
integration harness uses the production monitor persistence, incident, and
telemetry services with an injected checker that calls this loopback-only
simulator. It still exercises the running authenticated API and real MongoDB;
it does not claim that the SSRF-protected production network checker can
monitor loopback.

Run the end-to-end harness while the normal backend and MongoDB are running:

```powershell
npm run test-api:stage7
```

By default, the harness attempts a real Groq generation when the backend has
`AI_PROVIDER=groq`, `GROQ_API_KEY`, and `AI_MODEL` configured. Set
`STAGE7_SKIP_GROQ=1` to skip the external call while still testing persistence,
cache, regeneration, failure preservation, and concurrent locking with a
provider test double. The application uses the configured model and never
prints the API key.

It creates random, verified test accounts and only removes data owned by those
accounts. By default it cleans up even if a check fails. For authenticated UI
verification, set `STAGE7_KEEP_TEST_DATA=1` for the run, use the temporary
credentials printed by the harness, and then remove only that run's test
accounts and records. Never use real user IDs for this test.

To clean up a retained run, set `STAGE7_TEST_TAG` to its exact `stage7-<UUID>`
tag printed by the validator and run `npm run test-api:stage7:cleanup`.

## Stage 8 persistent alert validation

Start the normal development backend with MongoDB available and
`ALERT_EMAIL_ENABLED=false`, then run:

```powershell
npm run test-api:stage8
```

The harness calls the authenticated `/api/alerts` and `/api/monitors` routes,
uses real MongoDB models, and covers empty state, ownership, rule CRUD/status,
stored simulated checks, alert deduplication/recovery/resolution, notification
records, statistics, and monitor lifecycle. It creates random verified test
accounts and always removes those users and all owned test records; it asserts
that cleanup succeeded. It activates its test monitor directly in MongoDB so
the running scheduler never sends a request to the placeholder `.invalid`
domain. Simulation requests still persist checks and invoke the existing
incident and alert evaluators. The harness refuses to run in production or
when alert email is enabled, and it never sends email.

The authenticated Alerts page can also be inspected by signing into the
running frontend with a temporary verified test account. The page itself
polls `/api/alerts/dashboard`; its development simulation uses
`POST /api/alerts/simulate`. The simulation endpoint is hidden in production.
