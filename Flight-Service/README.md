# Flight Service

Flight Service listens on port 3000 and owns airport, city, airplane, flight, and seat availability data. The root [README](../README.md) covers the full monorepo setup and demo workflow.

## Local setup

Create `Flight-Service/.env` from [.env.example](.env.example), configure MySQL credentials and `flight_service_db`, and from the repository root run:

```powershell
Set-Location .\Flight-Service
npm ci
npx sequelize-cli db:migrate --config src/config/config.js --migrations-path src/migrations --env development
npx sequelize-cli db:seed:all --config src/config/config.js --seeders-path src/seeders --env development
npm run dev
```

The service loads its own `.env`. The existing migration and seeder directories are under `src`; do not run Sequelize initialization commands. Seeded flight departure times are generated relative to the time the flight seeder runs.

The `GATEWAY_FLIGHT_SECRET` must match Gateway and `BOOKING_FLIGHT_SECRET`
must match Booking Service. Public reads require a Gateway assertion; flight,
airport, city, and airplane writes require the Gateway assertion to carry the
admin role. Booking Service uses its separate assertion for internal flight
lookups and inventory operations. This protects normal Gateway access but is
not mutual TLS; keep service ports on trusted interfaces.

## Routes

Routes are mounted directly by the service and are also reached through the Gateway's `/flightsService/` proxy prefix.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/v1/info` | Service info |
| GET/POST | `/api/v1/airplanes` | List/create airplanes |
| GET/POST | `/api/v1/cities` | List/create cities |
| GET/POST | `/api/v1/airports` | List/create airports |
| GET/POST | `/api/v1/flights` | Search/list or create flights |
| GET | `/api/v1/flights/:id` | Fetch a flight |
| GET | `/api/v1/airports/catalog` | Airport/city catalog with nullable coordinates and provenance |
| GET | `/api/v1/airports/:code/destinations` | Destinations from actual future flight rows |

Only airports with reviewed coordinate provenance should be placed on a map;
the Phase 1 migration adds nullable coordinate columns but imports no geographic
data. Flight Service's historical migration
`20250802065736-update-airport-flight-association.js` deletes all `Flights`
rows. Before migrating an existing database, inspect migration status and do
not run that migration while pending against populated data. See the [migration
and data notes](../docs/backend-remediation-contract.md).
| GET | `/api/v1/flights/:id/seats` | Fetch seat availability |

Flight search accepts `trips=FROM-TO`, `travellers`, `price`, `tripDate`, and `sort`. For example, `trips=MUM-DEL&travellers=1` searches one seat between Mumbai and Delhi. Sorting uses comma-separated field/direction entries such as `price_DESC,departureTime_ASC`.

## Environment variables

Set `PORT` (demo default 3000), `DB_NAME`, `DB_USERNAME`, `DB_PASSWORD`, `DB_HOST`, and `DB_DIALECT` in the service `.env`. Use `127.0.0.1` for a native Windows MySQL server and `flight_service_db` for the database in the root guide. No RabbitMQ or email configuration is used by this service.
