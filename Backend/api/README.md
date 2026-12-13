# CareLink AI — API (NestJS + MongoDB + Socket.IO)

This is the backend for the CareLink frontend (`../../Frontend`). It exposes the same contract as the frontend's `Backend` interface (`Frontend/src/lib/backend/types.ts`). The UI therefore works unchanged in three modes: demo (localStorage), Supabase, or this API.

The sign language model is **not** reimplemented here. The API forwards those requests to the existing Python service (`../ai-service`).

## Run

```bash
cp .env.example .env        # then fill in the secrets (see below); .env is git-ignored
npm install
npm run build
npm run seed                # optional: fictional demo data, only if DEMO_MODE=true
npm start                   # http://localhost:3001/api  — Swagger: /api/docs (non-production)
```

For the frontend, set these in `Frontend/.env`:

```
VITE_API_URL=http://localhost:3001/api
VITE_SOCKET_URL=http://localhost:3001
VITE_DEMO_ACCOUNTS=true   # show demo login shortcuts (only for a seeded demo database)
```

Leave `VITE_API_URL` empty to go back to the self-contained demo mode.

Start the AI service separately (`../ai-service`, port 8000).

### Environment

| Variable | Notes |
|---|---|
| `MONGODB_URI`, `MONGODB_DATABASE` | Never logged; only the database name is printed. |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `STORAGE_SIGNING_SECRET` | ≥ 32 random characters each. Generate with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`. |
| `JWT_ACCESS_EXPIRATION` / `JWT_REFRESH_EXPIRATION` | Default `15m` / `7d`. |
| `FRONTEND_URL` | The only allowed CORS origin. |
| `AI_SERVICE_URL`, `AI_TIMEOUT_MS`, `AI_DEMO_MODE`, `SIGN_LANGUAGE_CONFIDENCE_THRESHOLD` | Settings for the AI proxy. |
| `UPLOAD_MAX_SIZE_MB`, `STORAGE_PROVIDER=local` | Files are written to `./storage` (git-ignored). |
| `PAYMENT_MODE=simulation` | No real payment provider is connected. |
| `DEMO_MODE`, `DEMO_PASSWORD` | The seed refuses to run unless `DEMO_MODE=true` and `NODE_ENV` is not production. |

The app validates its configuration at startup. If something is wrong, it fails and lists the invalid variable **names**, never their values.

## Architecture

| Path | Role |
|---|---|
| `POST /api/auth/register \| login \| refresh \| logout \| change-password \| forgot-password \| reset-password`, `GET /api/auth/me` | Accounts and sessions. |
| `POST /api/data/:table/query`, `GET/PATCH/DELETE /api/data/:table/:id`, `POST/PUT /api/data/:table` | Generic data access, used by `select/get/insert/update/upsert/remove`. |
| `POST /api/rpc/:fn` | Business operations (same names as the SQL functions and `local.ts`). |
| `POST /api/uploads/:bucket`, `GET /api/uploads/:bucket/:owner/:file` | File storage. |
| `GET /api/sign-language/health \| model-info \| vocabulary`, `POST /api/sign-language/predict \| translate`, `POST /api/speech/transcribe` | Proxy to the Python AI service. |
| `GET /api/health`, `GET /api/health/ready` | Liveness, and readiness with a database ping. |
| Socket.IO (same port) | Event `change` = `{table, type, row}`, sent only to users allowed to read the row. Event `broadcast` = typing indicator, sent only between the two conversation participants. |

Errors always have the shape `{ success: false, error: { code, message } }`. Internal errors are never sent to the client.

### Security

- **Authentication.** Passwords are hashed with bcrypt (cost 12).
  - Access tokens are short JWTs.
  - Refresh tokens are random and stored only as a SHA-256 hash. Each one works once (rotation). Reusing an old one revokes all sessions of that user.
- **Roles.** Public registration accepts only `patient` and `nurse`. Admin accounts are created only by provisioning (database or seed).
  - The role and account status are read from the database on every request, never from the token or the client.
  - Suspended accounts are rejected and their sessions revoked.
- **Read rules.** `src/data/access.ts` ports the Supabase RLS policies. Every query is ANDed with a per-user filter. Examples:
  - messages are visible to participants only;
  - patient ratings are private;
  - live location is visible only during `on_the_way`/`arrived`, and only with the patient's consent.
- **Writes.** Direct writes are limited to an allow-list of tables and fields:
  - a nurse cannot verify herself or change her rating;
  - a nurse document is always created as `pending`.
  - Everything else goes through `/rpc`.
- **Input checks.**
  - Filters accept only primitive values.
  - Any key starting with `$` or containing `.` is rejected (NoSQL injection guard).
  - DTOs are checked with a whitelist ValidationPipe.
  - helmet, a CORS allow-list, rate limiting (stricter on login, register and password routes) and a 1 MB JSON limit are applied.
- **Uploads.**
  - Each bucket has a MIME allow-list, plus a magic-number check for images and PDFs.
  - A size limit applies.
  - The server chooses the file name (UUID); the client path is never used.
  - Private buckets are served only through HMAC-signed URLs that expire after 7 days.
  - Chat attachments require being a participant of the conversation.
- **Money.** Amounts are stored as integer millimes (1 TND = 1000) and exposed in TND. The commission is computed in millimes. Payments are simulated (`simulated: true`).

### Consistency without transactions

The local MongoDB may be a standalone server, which has no multi-document transactions. Consistency therefore relies on three things.

**Conditional updates.** A state transition applies only if the row is still in the expected state. Otherwise the API answers `409 STATE_CHANGED`.

**Unique indexes:**
- one `active` offer per booking;
- one `paid` payment per booking;
- one review per side per booking;
- one booking per nurse per 30-minute slot (`nurse_reservations`), so the database itself prevents double booking.

**Compensation.** If a later step fails, the earlier steps are undone. For example, when accepting an offer the API claims the offer, then reserves the slot, then confirms the booking.

Stale requests are expired by a background job every minute. The job uses conditional updates, so it is safe when several instances run it.

### AI

- The API forwards the request to the Python service with a timeout. A circuit breaker opens for 30 s after 3 failures.
- When the model is unavailable, the API answers `503 AI_SERVICE_UNAVAILABLE`, and the frontend switches to its demo mode, which is clearly labelled.
- Videos and audio stay in memory only. They are never stored or logged.
- Predictions come back with `low_confidence` and `requires_confirmation: true`. An AI result is **never** sent as a message automatically: the sender must confirm it.
- **Model limits.** The model recognises isolated static hand signs: TunSL, 57 classes, about 19 % accuracy on a recording session it has not seen (see `TunSL_detection-main/README.md`). It is **not** a full Tunisian Sign Language translation model.

## Tests

```bash
npm test            # unit tests
npm run test:e2e    # end-to-end: uses the separate database "carelink_ai_test" (dropped first) and a stub AI service
npm run lint
```

The end-to-end tests cover:
- registration roles;
- self-verification blocked;
- refresh-token reuse;
- anonymous access;
- the 30 → 35 → 33 negotiation;
- superseded offers;
- concurrent accepts;
- double booking;
- mission flow;
- duplicate payment and duplicate review;
- realtime audience;
- AI low confidence, AI unavailable, and non-media uploads.

## Not implemented / limitations

- **Email.** No email provider is configured. Outside production, `forgot-password` returns the reset token in the response (`dev_reset_token`).
- **Storage and payments.** Files are stored locally only (no S3), and payments are simulated only.
- **Admin and analytics.** There are no dedicated endpoints. The admin pages use the generic data API (admin read rules) and the admin RPCs. No analytics value is generated by the server.
- **Speech-to-text.** The Python service has no speech model, so the frontend uses the browser's speech recognition.
- **Seed.** The seed never deletes anything. Rows that already exist are skipped (deterministic ids).
