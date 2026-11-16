# Booking Service

Booking Service listens on port 3001. It owns booking and passenger records,
simulated payment state, expiry processing, and the notification outbox. It
calls Flight Service for flight lookup and seat reservation/release, and
publishes confirmed booking events through RabbitMQ. The root
[README](../README.md) covers Windows setup and the full local demo.

## Local setup

Create this service's `.env` from [.env.example](.env.example), configure its
MySQL database and the matching `GATEWAY_BOOKING_SECRET` and
`BOOKING_FLIGHT_SECRET` values, then run from the repository root:

```powershell
Set-Location .\Flight-Booking-Service
npm ci
npx sequelize-cli db:migrate:status --config src/config/config.js --migrations-path src/migrations --env development
npx sequelize-cli db:migrate --config src/config/config.js --migrations-path src/migrations --env development
npm test
npm run dev
```

Review migration status and back up existing data before migrating. Booking
migrations are additive and their down migrations refuse to remove populated
new tables/fields. Do not use database reset or undo-all commands. The Booking
Service loads its own `.env`.

## Booking behavior

- `POST /api/v1/bookings` requires `flightId`, positive `noofSeats`, and one
  `{ "fullName": "..." }` passenger per seat. The owner is derived from the
  Gateway's signed, short-lived internal assertion. An optional legacy
  `userId` field must match that owner.
- `GET /api/v1/bookings` lists only the authenticated user's bookings and
  supports `page` and `limit` (maximum 50).
- `GET /api/v1/bookings/:id` returns only a booking owned by the caller.
- `POST /api/v1/bookings/:id/cancel` cancels unpaid bookings and requests an
  idempotent inventory release. Paid bookings cannot be cancelled here.
- `POST /api/v1/bookings/payments` requires `x-idempotency-key`, verifies
  ownership, state, expiry, and persisted amount, and simulates success. It is
  not a real payment-provider integration.

Success responses for these routes use `{ success, message, data, error }`;
errors use `{ success: false, error: { code, message } }`. Booking create
returns 201. Payment and reads return 200. See the [OpenAPI contract](../docs/openapi.yaml)
for request and response shapes.

## Reservation and notification reliability

Booking first commits a `reservation_pending` record with its passenger rows,
then asks Flight Service to reserve seats. Flight performs a conditional
inventory update and records a unique reservation ledger entry in the same
Flight database transaction. Booking marks the row initiated after success;
failed downstream steps use compensation and the expiry worker retries
unresolved unpaid bookings. This is a cross-service saga, not a distributed
transaction. Inspect the [remediation notes](../docs/backend-remediation-contract.md)
for states and recovery limits.

Successful simulated payment writes a durable notification outbox row in the
same transaction as the booking status change. A background dispatcher sends
pending rows to RabbitMQ queue `noti-queue`. Broker confirmation means the
event was queued, not that SMTP delivered an email. Without Gmail credentials,
Notification Service logs the event locally and acknowledges it.
