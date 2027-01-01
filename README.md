# AERO Flight Booking System

AERO is a one-way flight booking demo. Choose a departure, see reachable destinations, compare INR fares and reserve seats for named travellers. A simulated payment creates a receipt with the booking reference. Sign in again to retrieve the itinerary from My Trips.

Use synthetic data only. There is no live airline inventory, ticket issuance or money movement. Notification handling runs in logging mode with no email delivery. The demo catalog has no source-backed coordinates for BLR, DEL, LKO or MUM. The globe omits unverified markers and arcs. Search works independently of WebGL.

## Run locally

Use Docker Desktop in Linux container mode and PowerShell from this directory. There is no root npm package.

**First run** — Follow the [isolated demo runbook](docs/deployment.md) in order. Allocate a fresh project and private variables file outside the checkout, build images, start MySQL and RabbitMQ, inspect migration status, review the migration allowlist, migrate, inspect again, then seed synthetic data once. Startup never performs these operations. **Never run blanket migrations.** Flight migration `20250802065736-update-airport-flight-association.js` deletes every Flights row and must stay excluded.

**Return to an initialized demo** — Confirm the project, Docker context, existing MySQL and RabbitMQ volume labels, original port and matching variables file using the runbook. Stop if anything is missing. With the original images available run the following.

```powershell
$project = Read-Host 'Existing isolated demo project'
$vars = Join-Path $env:LOCALAPPDATA "AERO-demo\$project.vars"
$env:AERO_PORT = Read-Host 'Original loopback port'
$dc = @('--context','desktop-linux','compose','--env-file',$vars,'-p',$project,'-f','compose.yaml')
docker @dc config --quiet
if ($LASTEXITCODE) { throw 'Invalid configuration' }
docker @dc up -d --no-build --pull never --wait --wait-timeout 300
docker @dc ps
```

Open `http://127.0.0.1:<port>/` after all seven containers are healthy. Use `docker @dc stop` when finished. Keep both volumes and the private variables file. Avoid printing the expanded configuration.

## Request and data flow

Nginx serves the React build and forwards three API prefixes to the Gateway. Only the edge binds to loopback. Four Node.js / Express services use Sequelize with separate users on a private MySQL instance.

| Service | Internal port | Database | Responsibility |
| --- | ---: | --- | --- |
| Flight-API-Gateway | 3002 | api_gateway_db | JWT, roles, 100 requests per IP per 15 minutes, signed internal requests |
| Flight-Service | 3000 | flight_service_db | Catalog, schedules and atomic reservations on future flights with sufficient seats |
| Flight-Booking-Service | 3001 | booking_service_db | Owner-scoped bookings, passengers, payment, expiry and outbox |
| Flights-Notification-Service | 3003 | notification_service_db | RabbitMQ consumer and event deduplication |

Run one Booking replica. Its once-per-minute cron scan releases overdue unpaid holds after five minutes. A countdown reaching zero can precede the release. The payment outbox publishes to `noti-queue` with confirms. The consumer deduplicates by message ID. See [backend configuration](docs/backend-containers.md) and the [single-host plan](docs/go-live-plan.md).

## HTTP contract at the edge

Send JSON on POST. Create an account with `POST /api/v1/user/signup` and sign in with `POST /api/v1/user/signin`, both with `email` and `password`. Use the returned `data` token directly in `x-access-token` for protected requests. Read successful payloads from `data` once. The Gateway signs the authenticated subject. Omit `userId` from checkout.

| Under `/flightsService/api/v1` | Purpose |
| --- | --- |
| GET `/airports/catalog` | Departure choices |
| GET `/airports/DEL/destinations` | Reachable airports for DEL |
| GET `/flights?trips=DEL-MUM&travellers=2&sort=price_ASC` | Search one way. Optional `tripDate=YYYY-MM-DD`. Sort by price or departure time. |
| GET `/flights/{id}` | Flight details including available `totalSeats` |

Use `/bookingService/api/v1/bookings` as the collection URL.

- POST to the collection with a current flight ID and one full name per seat. Each trimmed name must contain 1–150 characters. Example body with an illustrative ID follows.

```json
{"flightId":2,"noofSeats":2,"passengers":[{"fullName":"Demo Mira"},{"fullName":"Demo Arjun"}]}
```

- POST `/payments` relative to the collection with `bookingId` and the server's `totalCost`. Set `x-idempotency-key` once per payment attempt and repeat the same key and body on retry.
- GET `?page=1&limit=10` returns `items` and `pagination`. GET `/{id}` includes owner passenger details. Another account received 404 in the demo.
- POST `/{id}/cancel` releases an unpaid hold. Repeating cancellation left inventory unchanged.

## 90-second recruiter walkthrough

1. **0–20 s** — Sign in with a synthetic account. Pick DEL and a reachable destination such as MUM. Leave the date open and choose two travellers.
2. **20–40 s** — Compare departure times and INR totals. Choose a future flight and enter two synthetic names.
3. **40–60 s** — Show the hold and server total. Submit simulated payment and point out the booking reference.
4. **60–75 s** — Refresh My Trips and open the itinerary. Explain how the signed subject scopes the passenger list.
5. **75–90 s** — Switch to an empty account. Explain the replay check from release testing. One two-seat purchase took availability from 179 to 177 and a repeated payment left it at 177 with one logged event.

## Checks and troubleshooting

Run `npm ci` then `npm test` separately inside each service and [frontend](frontend/README.md) for a fresh development checkout. These suites run independently of the live demo.

- **No future flights** — Clear filters and date. Preview `demo:flights -- --dry-run` via the guarded command in the runbook. Review the target and missing departures before using `--write`. Keep the dataset code MUM.
- **401 or 429** — Sign in again for an expired session. For throttling, pause until the rate window resets.
- **409 or interrupted checkout** — Check My Trips before creating another hold. Refresh availability if seats have gone.
- **Unhealthy dependency** — Check `docker @dc ps`, then the internal `/health/live` and `/health/ready` probes as described in the runbook. Preserve volumes while diagnosing.
