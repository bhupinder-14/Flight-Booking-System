# Phase 1 Backend Remediation Notes

This note records the code-level changes in Phase 1. It is not evidence that
the migrations or service processes have been run against a local database.
The gateway-facing request and response schemas are in [openapi.yaml](./openapi.yaml).

## Trust between services

The Gateway verifies the public JWT and issues a short-lived HMAC-SHA256
assertion for the target service. Booking verifies the assertion before routing
and derives the owner from its subject. Booking uses a separate
Booking-to-Flight secret for internal flight lookups and inventory operations.
Flight accepts public identity assertions for reads, Gateway admin assertions
for mutations, and Booking assertions for inventory operations. The Gateway
proxy replaces the internal assertion header so an arbitrary client header is
not forwarded as trusted identity.

Configure independent random secrets in the paired service `.env` files:

| Secret name | Must match between |
| --- | --- |
| `GATEWAY_BOOKING_SECRET` | API Gateway and Booking Service |
| `GATEWAY_FLIGHT_SECRET` | API Gateway and Flight Service |
| `BOOKING_FLIGHT_SECRET` | Booking Service and Flight Service |

These HMAC assertions expire after 60 seconds and are audience-bound. This is
service-boundary protection for the local architecture, not mutual TLS or a
defense against compromise of a service or its host. Keep ports 3000 and 3001
on trusted local/network interfaces; callers that bypass the Gateway cannot
perform protected operations without a valid pairwise assertion.

Signup now returns only `id`, `email`, and timestamps. The user id is taken
from the verified Gateway assertion for booking creation and payment. A
legacy `userId` request field is optional for compatibility but a mismatch is
rejected with 403.

## Booking lifecycle and reservation consistency

Booking states present in the model after the additive migration are:

| State | Meaning | Allowed next state in this implementation |
| --- | --- | --- |
| `reservation_pending` | Booking row committed; Flight reservation or compensation is unresolved | `initiated` after reservation; `cancelled` after release |
| `initiated` | Seat reservation succeeded and payment is available | `booked` after simulated payment; `cancelled` on cancellation/expiry |
| `pending` | Legacy unpaid state also eligible for payment/expiry | `booked` or `cancelled` |
| `booked` | Simulated payment succeeded | No cancellation transition exposed |
| `cancelled` | Terminal unpaid booking state; release has been requested/recorded | No reopening |

The Flight Service conditionally decrements `totalSeats` in a SQL update whose
predicate requires enough inventory, and writes a unique booking reservation
ledger row in the same Flight database transaction. Duplicate booking ids
cannot reserve twice. Release uses that ledger and changes its state once in a
single Flight transaction; legacy bookings without a managed reservation use
a unique release ledger to avoid repeat increments.

Booking persists `reservation_pending` before calling Flight. If reserve fails,
Booking requests compensation. If it cannot reach Flight, the pending row is
left for the expiry worker to retry. If Flight reserved but Booking could not
mark the state initiated, the same compensation path is used. The worker
processes at most 100 expired unpaid records per run; it does not cancel
booked records. This is a small saga with idempotent Flight operations, not a
distributed transaction. There is no operator-facing reconciliation queue or
cross-database atomic commit; monitor unresolved `reservation_pending` rows.

Cancellation and expiry release inventory before committing `cancelled` in
Booking. If Flight is unavailable, the Booking transaction rolls back and a
later expiry pass can retry. Paid bookings are not cancelled through this
endpoint. Existing legacy rows are marked `reservationManaged=false` by the
additive migration and use the guarded legacy release route.

## Payment and notifications

Payment remains simulated. It locks the Booking row, verifies owner, amount,
state, and expiry, then records `booked`, the durable idempotency key, and
`paidAt`. It inserts one unique booking notification outbox row in the same
Booking database transaction. Repeating a successful request with the same
owner/key and amount returns the recorded success; a different key conflicts.
Failed/expired payment does not create a success notification.

After commit, Booking publishes pending outbox rows to RabbitMQ using a
publisher-confirm channel and marks them delivered only after broker
confirmation. A periodic dispatcher retries rows that remain pending. A crash
after broker confirmation but before the outbox update can publish a duplicate;
the Notification Service stores the event id and deduplicates processing.
This is at-least-once delivery across services, not exactly-once delivery.
`notificationStatus=queued` means the broker confirmed enqueueing; it does not
mean SMTP delivery succeeded. Without SMTP credentials, Notification logs the
notification locally and acknowledges it; it must not be represented as email
delivery.

## Passenger data

The additive `Passengers` table stores only `bookingId` and a required
`fullName` (maximum 150 characters), with one row required for each booked
seat. No passport, government identifier, date of birth, or contact details
are collected. The booking write and passenger inserts share a Booking DB
transaction. Existing bookings can have no passenger rows; the count rule
applies to new create requests.

## Airport coordinates

The coordinate columns are nullable and no coordinate records are imported by
this change. The airport catalog returns existing code/name/city labels and
coordinates/provenance when present. Reachable destinations are derived from
actual future `Flights` rows, not from a global airport directory.

Potential source for a later reviewed import: [OurAirports data downloads](https://ourairports.com/data/)
and its [data dictionary](https://ourairports.com/help/data-dictionary.html).
Its airport CSV is public domain, community-maintained, and explicitly carries
no accuracy guarantee. Do not bulk-import it blindly. For a coordinate import,
match only existing airport records by IATA code; review ambiguous/missing
matches against airport operator or national AIP sources; retain source URL,
source record id, retrieval date, and a reviewed release/version; validate
latitude/longitude ranges; stage a CSV for human review; and apply a
transactional, repeatable importer only after review. Leave unresolved records
null.

## Additive migrations

These new migration files have not been executed by this work:

| Service | Migration | Purpose |
| --- | --- | --- |
| Flight | `202611130001-create-flight-reservation.js` | Unique reservation/release ledger |
| Flight | `202611130003-add-airport-coordinates.js` | Nullable coordinates and provenance |
| Booking | `202611130001-add-reservation-pending-status.js` | Add saga state to Booking status enum |
| Booking | `202611130002-add-reservation-managed-flag.js` | Distinguish new ledger-managed bookings from legacy rows |
| Booking | `202611130003-create-passengers.js` | Passenger names linked to bookings |
| Booking | `202611130004-add-payment-idempotency.js` | Durable payment key and paid timestamp |
| Booking | `202611130005-create-notification-outbox.js` | Durable booking notification events |
| Notification | `202611130001-create-notification-events.js` | Notification event deduplication |

Down migrations refuse to remove populated ledgers, passenger data, payment
keys, outbox events, notification event history, or imported coordinates. That
guard is not a substitute for a backup. Do not run `db:migrate:undo` or any
database reset as part of applying this phase.

**Existing Flight migration warning:**
`Flight-Service/src/migrations/20250802065736-update-airport-flight-association.js`
contains `bulkDelete("Flights", {}, {})`. It can delete every Flight row if
that migration is pending. First run the service's `db:migrate:status` and
inspect its migration ledger. Do not run Flight `db:migrate` against a
populated database while that migration is pending. Apply Flight migrations
only if the migration is already recorded as executed, or the target is a
verified fresh/empty isolated demo database with a backup and the data deletion
is understood. This phase does not approve running migrations against existing
databases.

## Contract changes

- Signup response excludes the stored password hash.
- Flight search now returns HTTP 200 instead of the previous 201.
- Booking create returns HTTP 201 and requires `flightId`, `noofSeats`, and
  exactly one `{fullName}` passenger per seat.
- The Gateway-derived identity owns a booking. An optional supplied `userId`
  is accepted only when it matches the token owner.
- Booking history/detail and unpaid cancellation routes are added under
  `/bookingService/api/v1/bookings`.
- Payment requires `x-idempotency-key`, validates the persisted amount and
  owner, and returns a simulated payment result with the updated booking.
- Airport catalog and reachable-destination routes are added under
  `/flightsService/api/v1/airports`.
- New/updated booking and selected flight endpoints use `{success,message,data,error}`
  success envelopes and `{success,error:{code,message}}` error envelopes.

The complete route schemas, request bodies, response fields, and common status
codes are recorded in [OpenAPI](./openapi.yaml). Source tests are mocked; they
do not establish MySQL migration compatibility or live service behavior.
