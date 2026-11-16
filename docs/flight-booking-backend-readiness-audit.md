# Flight Booking System — Backend Readiness & Frontend Integration Audit

> Historical read-only snapshot from before Phase 1 remediation. Current
> implementation changes and updated integration contracts are documented in
> [the Phase 1 remediation notes](./backend-remediation-contract.md) and
> [OpenAPI specification](./openapi.yaml). The original findings below are
> retained as an audit record and should not be read as the current contract.

**Audit date:** 2026-11-13

**Scope:** Read-only inspection of the current repository source, migrations, seeders, package manifests, and local runtime availability. No application files, database records, dependencies, or services were changed.

## 1. Executive Summary

This is a four-service Express/Sequelize backend with an API Gateway on port 3002. The Gateway authenticates browser-facing requests and proxies them to the Flight Service (3000) and Booking Service (3001). Booking publishes payment-confirmation messages to RabbitMQ; Notification consumes them and either logs locally or attempts Gmail delivery.

**Frontend development can begin for the landing page, auth screens, airport directory, flight search UI, booking summary UI, and a clearly labeled simulated-payment demo.** However:

- The airport schema and seeded airport records have no latitude/longitude. A geographic globe cannot be grounded accurately yet.
- No booking-list/detail, booking-history, cancellation, or profile endpoint exists. “My Trips” and account profile need backend work.
- Booking and payment accept client-supplied `userId`; the Gateway validates a token but does not bind that authenticated identity to the downstream payload. This is a high-priority authorization gap.
- Signup serializes the Sequelize user instance, which includes its bcrypt password hash. The plaintext password is hashed, but the hash should not be returned.
- Flight inventory checking/update is not atomic across services; concurrent bookings can oversell. The current lock query also interpolates the route ID and is not run in the transaction that later updates the row.
- Payment is a simulation. Idempotency is only a process-local object and the payment success path returns no result object.
- No automated tests were found, and the package manifests expose only `npm run dev`. No local service listener was found on ports 3000–3003, 3306, or 5672 during this audit. A read-only MySQL query attempt was blocked with `EACCES`; database contents therefore remain **unverified**.

**Readiness:** Source-contract readiness is partial. A visual frontend prototype and non-mutating discovery integration can start, but real booking UX should be treated as a demo until identity binding, inventory consistency, booking retrieval, and stable API response contracts are addressed.

## 2. Repository Architecture

There is no root `package.json`; each service is an independent Node application with its own package manifest, lockfile, `src/index.js` entry point, configuration, and `npm run dev` script (`node --watch src/index.js`). All four `node_modules` directories and `.env` files were present locally at audit time. The service `.env` values were not printed or included in this report.

| Service directory | Entry/start command | Main source areas | DB / port |
| --- | --- | --- | --- |
| `Flight-API-Gateway` | `src/index.js`; `npm run dev` | `routes`, `controllers`, `services/user-service.js`, `middlewares/auth-request-middleware.js`, `models`, `repositories`, `config` | `api_gateway_db`, 3002 |
| `Flight-Service` | `src/index.js`; `npm run dev` | `routes`, CRUD controllers/services/repositories, flight query repository, `models`, `migrations`, `seeders`, `middlewares` | `flight_service_db`, 3000 |
| `Flight-Booking-Service` | `src/index.js`; `npm run dev` | booking routes/controller/service/repository/model, Rabbit publisher, cron job, migration | `booking_service_db`, 3001 |
| `Flights-Notification-Service` | `src/index.js`; `npm run dev` | info/ticket routes, ticket model/repository, email service, Rabbit consumer, email config, migration | `notification_service_db`, 3003 |

All services use Express 4, Sequelize 6, Sequelize CLI 6, and mysql2. Gateway additionally uses bcrypt, jsonwebtoken, express-rate-limit, and http-proxy-middleware. Booking uses axios, amqplib, and node-cron. Notification uses amqplib and nodemailer. `dotenv` loads each service’s own root `.env` from `src/config/server-config.js`; DB CLI configuration is `src/config/config.js`.

**Routes and implementation locations:**

- Gateway: [`src/index.js`](../Flight-API-Gateway/src/index.js), [`routes/v1`](../Flight-API-Gateway/src/routes/v1), [`controllers/user-controller.js`](../Flight-API-Gateway/src/controllers/user-controller.js), [`services/user-service.js`](../Flight-API-Gateway/src/services/user-service.js), [`middlewares/auth-request-middleware.js`](../Flight-API-Gateway/src/middlewares/auth-request-middleware.js).
- Flight: [`src/index.js`](../Flight-Service/src/index.js), [`routes/v1`](../Flight-Service/src/routes/v1), [`controllers`](../Flight-Service/src/controllers), [`services`](../Flight-Service/src/services), [`repositories`](../Flight-Service/src/repositories).
- Booking: [`src/index.js`](../Flight-Booking-Service/src/index.js), [`routes/v1`](../Flight-Booking-Service/src/routes/v1), [`booking-controller.js`](../Flight-Booking-Service/src/controllers/booking-controller.js), [`booking-service.js`](../Flight-Booking-Service/src/services/booking-service.js), [`booking-repository.js`](../Flight-Booking-Service/src/repositories/booking-repository.js).
- Notification: [`src/index.js`](../Flights-Notification-Service/src/index.js), [`routes/v1/index.js`](../Flights-Notification-Service/src/routes/v1/index.js), [`notification-consumer.js`](../Flights-Notification-Service/src/services/notification-consumer.js), [`email-service.js`](../Flights-Notification-Service/src/services/email-service.js).

**Health/readiness:** Each service has `GET /api/v1/info` returning `{ success: true, msg: "API is live.", error: {}, data: {} }`. Gateway’s info endpoint requires JWT; the other three info routes are public. These handlers do not check MySQL, RabbitMQ, migrations, or downstream health. There is no dedicated `/health` or dependency-aware `/ready` endpoint.

**Environment configuration (names only):** Gateway reads `PORT`, `SALT_ROUNDS`, `JWT_SECRET`, `JWT_EXPIRY`, `FLIGHT_SERVICE`, `BOOKING_SERVICE`, `DB_NAME`, `DB_USERNAME`, `DB_PASSWORD`, `DB_HOST`, `DB_DIALECT`. Booking reads `PORT`, `FLIGHT_SERVICE`, `RECEPIENT_EMAIL`, and the six DB settings. Flight reads `PORT` and the six DB settings. Notification reads `PORT`, `GMAIL_EMAIL`, `GMAIL_PASS`, and the six DB settings; `SMTP_CONFIGURED` is derived from the two Gmail values. RabbitMQ URLs/queue names are hardcoded in publisher/consumer code, not environment-configured. Values were not exposed.

**Documentation:** The root README and the Gateway, Flight, Booking, and Notification READMEs cover local setup at varying levels. They are setup guides, not a canonical API schema. The code remains the contract source for request names, route behavior, response status codes, authorization, notification retry semantics, and the lack of profile/trip endpoints. No OpenAPI document was found.

**Tests:** No `*.test.*`, `*.spec.*`, or `__tests__` files were found. Each `package.json` only defines `dev`; none defines a `test` script.

## 3. Complete API Inventory

### Gateway routing and shared conventions

Gateway mounts its own `/api` routes and two authenticated catch-all proxies. Requests under `/flightsService` are forwarded to `FLIGHT_SERVICE` with that prefix rewritten away; requests under `/bookingService` similarly target `BOOKING_SERVICE`. Every request under either proxy prefix runs `checkAuth`, which reads `x-access-token`, verifies JWT, and looks up the user. Gateway applies a process-local IP limiter to all routes: 100 requests per 15 minutes.

Gateway-owned successes generally use `{success:true,message:"Successfully completed the request",data:...,error:{}}`, except info’s `msg` shape. Errors are inconsistent: some return the shared `ErrorResponse`, some return a bare `{message}`, some wrap an `AppError`, and some use different HTTP status codes for similar failures. Error object serialization commonly contains `statusCode` and `explanation`; consumers should not assume one stable schema.

All routes below are **source-inspected only**, not test- or runtime-verified. “Gateway path” is the browser-facing URL on `http://localhost:3002`; the internal path is what the downstream service registers after proxy prefix removal.

| Service | Method | Gateway path → internal path | Auth | Request | Success response / errors | Implementation / verification |
| --- | --- | --- | --- | --- | --- | --- |
| Gateway | POST | `/api/v1/user/signup` → same | No | JSON `{email,password}` | 201; `{success,message,data:<User>,error}`. Validation checks presence; Sequelize validates email/uniqueness. ErrorResponse, typically 400 for Sequelize validation or 500 otherwise. `data` includes the stored bcrypt hash field. | User routes → UserController → UserService/User model; source only |
| Gateway | POST | `/api/v1/user/signin` → same | No | JSON `{email,password}` | 201; `{success,message,data:<JWT string>,error}`. Missing values 400; unknown email 404; wrong password 400. | User routes → UserController → UserService/Auth; source only |
| Gateway | GET | `/api/v1/info` → same | Yes | `x-access-token` | 200; `{success:true,msg:"API is live.",error:{},data:{}}`. Auth errors return serialized `AppError`. | v1 info route/controller; source only |
| Gateway | POST | `/api/v1/user/role` → same | Admin JWT | JSON `{id,role}`; role values include `admin`, `customer`, `flight_company` | 201; `{success,message,data:<User>,error}`; errors via ErrorResponse. | UserController → UserService role assignment; source only |
| Gateway | POST | `/api/v1/user/addAdminRole` → same | Admin JWT | JSON `{id}` | 201; success envelope with User data; errors via ErrorResponse. | UserController/UserService; source only |
| Gateway | POST | `/api/v1/user/addFlightCompanyRole` → same | Admin JWT | JSON `{id}` | 201; success envelope with User data; errors via ErrorResponse. | UserController/UserService; source only |
| Flight | GET | `/flightsService/api/v1/info` → `/api/v1/info` | Any valid JWT through Gateway | None | 200; info shape above. | Flight info controller; source only |
| Flight | GET | `/flightsService/api/v1/airports` → `/api/v1/airports` | Any valid JWT through Gateway | None | 200; success envelope with an Airport array. Records have `cityId`, but this list query does not include City. | AirportController → AirportService/Repository; source only |
| Flight | GET | `/flightsService/api/v1/airports/:id` → `/api/v1/airports/:id` | Any valid JWT through Gateway | Path `id` | 200; success envelope with Airport; not-found/error through ErrorResponse. | AirportController/Service; source only |
| Flight | POST | `/flightsService/api/v1/airports` → `/api/v1/airports` | Any valid JWT through Gateway | `{name,code,cityId,address?}`; middleware requires name/code/cityId | 201; success envelope with created Airport; validation/service errors use ErrorResponse. | AirportController + airport middleware; source only |
| Flight | PATCH | `/flightsService/api/v1/airports/:id` → `/api/v1/airports/:id` | Any valid JWT through Gateway | Path `id`; body must include `name`, `code`, `cityId` despite PATCH; optional `address` | 200; success envelope with updated Airport; ErrorResponse on failure. | AirportController/Service; source only |
| Flight | DELETE | `/flightsService/api/v1/airports/:id` → `/api/v1/airports/:id` | Any valid JWT through Gateway | Path `id` | 200; success envelope with repository destroy result; errors via ErrorResponse. | AirportController/Service; source only |
| Flight | GET | `/flightsService/api/v1/cities` → `/api/v1/cities` | Any valid JWT through Gateway | None | 200; success envelope with City array. | CityController/Service; source only |
| Flight | GET | `/flightsService/api/v1/cities/:id` → `/api/v1/cities/:id` | Any valid JWT through Gateway | Path `id` | 200; success envelope with City; errors via ErrorResponse. | CityController/Service; source only |
| Flight | POST | `/flightsService/api/v1/cities` → `/api/v1/cities` | Any valid JWT through Gateway | JSON `{name}` | 201; success envelope with City; validation/service errors via ErrorResponse. | CityController + city middleware; source only |
| Flight | PATCH | `/flightsService/api/v1/cities/:id` → `/api/v1/cities/:id` | Any valid JWT through Gateway | Path `id`; JSON body passed to City update (validator requires name) | 200; success envelope with City; errors via ErrorResponse. | CityController/Service; source only |
| Flight | DELETE | `/flightsService/api/v1/cities/:id` → `/api/v1/cities/:id` | Any valid JWT through Gateway | Path `id` | 200; success envelope with repository destroy result; errors via ErrorResponse. | CityController/Service; source only |
| Flight | GET | `/flightsService/api/v1/airplanes` → `/api/v1/airplanes` | Any valid JWT through Gateway | None | 200; success envelope with Airplane array. | AirplaneController/Service; source only |
| Flight | GET | `/flightsService/api/v1/airplanes/:id` → `/api/v1/airplanes/:id` | Any valid JWT through Gateway | Path `id` | 200; success envelope with Airplane; errors via ErrorResponse. | AirplaneController/Service; source only |
| Flight | POST | `/flightsService/api/v1/airplanes` → `/api/v1/airplanes` | Any valid JWT through Gateway | JSON `{modelNumber,capacity}`; model number required | 201; success envelope with Airplane; errors via ErrorResponse. | AirplaneController + middleware; source only |
| Flight | PATCH | `/flightsService/api/v1/airplanes/:id` → `/api/v1/airplanes/:id` | Any valid JWT through Gateway | Path `id`; body `{modelNumber,capacity}` (validator requires modelNumber) | 200; success envelope with updated Airplane; errors via ErrorResponse. | AirplaneController/Service; source only |
| Flight | DELETE | `/flightsService/api/v1/airplanes/:id` → `/api/v1/airplanes/:id` | Any valid JWT through Gateway | Path `id` | 200; success envelope with repository destroy result; errors via ErrorResponse. | AirplaneController/Service; source only |
| Flight | GET | `/flightsService/api/v1/flights` → `/api/v1/flights` | Any valid JWT through Gateway | Query: `trips=FROM-TO`, `price=min-max` (max optional/default 20000), `travellers`, `tripDate`, `sort=field_DESC,...` | 201 (controller uses CREATED for GET); `{success,message,data:<Flight[] with airplaneDetail, departureAirport+City, arrivalAirport+City>,error}`. Errors via ErrorResponse. | FlightController → FlightService → FlightRepository; source only |
| Flight | GET | `/flightsService/api/v1/flights/:id` → `/api/v1/flights/:id` | Any valid JWT through Gateway | Path `id` | 200; success envelope with Flight; errors via ErrorResponse. | FlightController/Service; source only |
| Flight | POST | `/flightsService/api/v1/flights` → `/api/v1/flights` | Any valid JWT through Gateway | `{flightNumber,airplaneId,departureAirportId,arrivalAirportId,departureTime,arrivalTime,price,totalSeats,boardingGate?}` | 201; success envelope with created Flight; errors via ErrorResponse. | FlightController + create middleware; source only |
| Flight | PATCH | `/flightsService/api/v1/flights/:id/seats` → `/api/v1/flights/:id/seats` | Any valid JWT through Gateway | `{seats,dec?}`; `dec=0` increments, otherwise decrements | 200; success envelope with updated Flight; errors via ErrorResponse. | FlightController → FlightService/Repository; source only |
| Booking | GET | `/bookingService/api/v1/info` → `/api/v1/info` | Any valid JWT through Gateway | None | 200; info shape above. | Booking info controller; source only |
| Booking | POST | `/bookingService/api/v1/bookings` → `/api/v1/bookings` | Any valid JWT through Gateway | `{flightId,userId,noofSeats}` | 200; success envelope with the created Booking row (`id,flightId,userId,status,noofSeats,totalCost,timestamps`). Service errors are returned as HTTP 500 by controller. | BookingController → BookingService/Repository; source only |
| Booking | POST | `/bookingService/api/v1/bookings/payments` → `/api/v1/bookings/payments` | Any valid JWT through Gateway | Header `x-idempotency-key`; JSON `{totalCost,userId,bookingId}` | Missing/repeated in-process key returns 400 bare `{message}`. Success is 200 envelope but `BookingService.makePayment` returns no value, so `data` is omitted by JSON serialization. Errors are flattened to 500 ErrorResponse. | BookingController → BookingService; source only |

There are no routes for booking GET/list/history, user profile, cancellation, available destinations by origin, or notification delivery status. A route being proxied does not mean its functionality was runtime-tested.
Notification Service is not mounted behind the Gateway; its `/api/v1/info` and `/api/v1/tickets` APIs are available only on its own service port (3003) in the current source architecture.

### Source-grounded examples (not runtime examples)

Signup request:

```http
POST /api/v1/user/signup
Content-Type: application/json
{"email":"demo@example.test","password":"a-demo-password"}
```

Source predicts HTTP 201 with `success`, `message`, `data` holding the Sequelize User instance, and `error`. The `data` includes the hash-valued `password` attribute; do not use this response as a public user DTO.

Flight search:

```http
GET /flightsService/api/v1/flights?trips=MUM-DEL&travellers=1
x-access-token: <JWT>
```

Source predicts HTTP 201 and a success envelope whose `data` is an array. Rows include joined airplane and departure/arrival Airport with City. This route query does not independently filter `departureAirportId` and `arrivalAirportId`; it splits the `trips` string.

Booking request:

```http
POST /bookingService/api/v1/bookings
x-access-token: <JWT>
Content-Type: application/json
{"flightId":6,"userId":1,"noofSeats":1}
```

This is a source example only. Successful persistence and cross-service seat update have **not** been re-executed in this audit.

## 4. Database and Data Model Inventory

| Service | Models and material fields | Relationships / notes |
| --- | --- | --- |
| Gateway | User (`email`,`password`); Role (`name` enum: admin/customer/flight_company); User_Role (`userId`,`roleId`) | User/Role many-to-many through `User_Roles`. Password hash stored in User. Gateway has three migrations and role/user seeders. |
| Flight | City (`name`); Airport (`name`,`code`,`address`,`cityId`); Airplane (`modelNumber`,`capacity`); Flight (`flightNumber`,`airplaneId`,`departureAirportId`,`arrivalAirportId`,`arrivalTime`,`departureTime`,`price`,`boardingGate`,`totalSeats`); Seat (`airplaneId`,`row`,`col`,`type`) | City has many Airports; Airplane has Flights and Seats; Flight belongs to airplane and departure/arrival Airports. `departureAirportId`/`arrivalAirportId` store airport codes in migrations, although model declarations say STRING. Seat model exists, but no flight-seat allocation endpoint or seed records are present in the inspected seeders. |
| Booking | Booking (`flightId`,`userId`,`status`,`noofSeats`,`totalCost`) | IDs are scalar references across service DBs; no DB-level cross-service foreign keys. Status enum includes `initiated`, `pending`, `booked`, `cancelled`; default `initiated`. Migration column is spelled `noOfSeats` while model attribute is `noofSeats`; MySQL identifiers are ordinarily case-insensitive, but this casing inconsistency remains an integration hazard. |
| Notification | Ticket (`subject`,`content`,`recepientEmail`,`status`) | Status enum `PENDING/SUCCESS/FAILED`, default PENDING. Ticket has no relation to booking events. The queue consumer does not update Ticket rows. |

Flight migrations create Airplanes, Cities, Airports, Flights, Seats and then adjust Flight→Airport FK constraints. **The 20250802065736 migration calls `bulkDelete("Flights", {}, {})` before adding constraints.** On a database with existing flight rows and that migration still pending, applying it deletes those rows. This audit did not run migrations or touch data. Fresh-clone setup docs should warn users to inspect migration state and take a backup before applying migrations to any non-empty Flight DB.

The airport and flight seeders are static examples. Flight seeder derives `departureTime` from `new Date()` and uses hour offsets, so seed routes are time-relative rather than persistent future schedules. No business status field exists on Flight. `totalSeats` is used as the remaining count and is decremented in place; there is no separate `availableSeats` field.

## 5. Airport and Route Readiness

### Source seed inventory

Database state could not be queried in this environment. The following is the **seed-file inventory**, not a claim about current stored rows:

| Airport code | Seeded airport name | Associated seeded city | Address | Coordinates |
| --- | --- | --- | --- | --- |
| BLR | Kempegawds Airport | Bangaluru (seed spelling) | null | Not present |
| DEL | Indira Gandhi International Airport | Delhi | null | Not present |
| LKO | Lucknow Airport | Lucknow | null | Not present |
| MUM | CSI Airport | Mumbai | null | Not present |

The City seeder also contains Kolkata, but the Airport seeder does not associate an airport with it. There are no latitude/longitude columns in Airport model or migration and no coordinates in seeders. Airport retrieval exists at `GET /flightsService/api/v1/airports`, but its repository returns Airport rows without joining City; use `cityId` and a separate city list/detail call if the UI needs city names. Flight search results do include both Airport and City joins.

### Seeded route inventory

These are the eight Flight seeder entries, with times relative to seeding time—not verified live DB records:

| Flight | Route | Seed price | Seed total/initial seats |
| --- | --- | ---: | ---: |
| UK 808 | BLR → DEL | 2000 | 120 |
| AI 202 | DEL → MUM | 3500 | 180 |
| 6E 305 | MUM → LKO | 2200 | 160 |
| SG 401 | LKO → BLR | 1800 | 150 |
| IX 555 | BLR → MUM | 1700 | 140 |
| QF 789 | MUM → DEL | 2600 | 200 |
| EK 123 | DEL → LKO | 8000 | 300 |
| LH 789 | LKO → MUM | 12000 | 350 |

### Globe and discovery findings

- Airport coordinates are absent, so airport pins and arcs cannot be placed accurately from this backend as-is. Do not infer coordinates from city names or airport codes in the frontend.
- Enrich Airport rows with verified geographic data keyed by IATA code and airport identity (official/authoritative airport source or a reputable maintained aviation dataset); preserve the source and licensing/attribution. Validate duplicate codes and city matches before import. Add explicit coordinate fields in a separately reviewed schema migration only after the data source is chosen.
- Manual airport selection can begin with the airport list API, but labels need a separate City lookup or backend include. Searchable fields currently available are airport `code`, `name`, `cityId`, and `address` (address nullable).
- There is no origin-only “reachable destinations” API. `GET /flights` can filter the exact pair with `trips=FROM-TO`; it has no pagination or limit. A frontend could fetch the flight list once and derive destinations client-side, but that exposes the whole current schedule and can become unbounded. Better long-term: a compact cached route/airport catalog endpoint with distinct origin-destination pairs and coordinates.
- Efficient globe plan: fetch a static/slow-changing airport catalog once and cache it; fetch search results only after user intent; derive arcs from returned flights rather than issuing one request per airport. Add pagination/limits or a dedicated route catalog before scale. The current seed is only eight example flights.
- Search supports route pair, price range, travellers threshold, date, and sort. It does not offer independent origin/destination filters, cabin class, stops, airline, duration, or pagination. `tripDate` is compared as a same-day range assembled from the supplied string plus `23:59:00`; timezone/input validation is not robustly specified.

## 6. Authentication and Security

- Signup checks email/password presence at middleware; Sequelize validates email format and uniqueness. A `beforeCreate` hook bcrypt-hashes the password using `SALT_ROUNDS`. Hashing is synchronous. The signup controller returns the full User instance, including the hash attribute.
- Signin loads by email and uses `bcrypt.compareSync`; it signs a JWT containing `{id,email}` with `JWT_SECRET` and `JWT_EXPIRY`. `jsonwebtoken.verify` enforces expiry. Role claims are not embedded; admin role is checked from the DB on admin routes.
- JWT transport is the `x-access-token` request header. There is no session, cookie, refresh-token, logout/revocation, CSRF, or HttpOnly-cookie support in source.
- `checkAuth` looks up the user for each protected request. Gateway applies it to its info route and every proxy path. The admin role endpoints add `isAdmin`. Flight write routes have no role check; a normal valid customer token can reach flight/airport/city/airplane mutations through the Gateway. The Flight Service also exposes its own port and has no service-level auth middleware, so direct access bypasses Gateway auth.
- Booking routes have no downstream authentication middleware. Gateway auth establishes `req.user` in Gateway, but the proxy does not bind that identity into Booking request data. `userId` is supplied by the client and is trusted by Booking Service. Payment only checks supplied `userId` against the booking’s `userId`; it does not compare to the JWT identity.
- No CORS middleware/configuration or cookie handling was found. A Vite app on a different origin will need a same-origin development proxy or a future explicit CORS policy. For local Vite, proxy `/api`, `/flightsService`, and `/bookingService` to port 3002 and call relative URLs to avoid browser CORS during development.
- Validation is mostly presence-only. There is no shared request schema, size/format constraints for IDs/dates/prices, or consistent error middleware. Gateway rate limiting is in-memory and per process.
- `x-access-token` can be retained for this existing local demo. An HttpOnly cookie cannot be introduced purely in React; it requires backend cookie issuance/validation, CORS credentials policy, and CSRF considerations. For the existing header approach, keep JWT in memory where practical (or short-lived session storage for a demo), attach it via Axios interceptor, never place it in URLs/logs, and clear client state on 401/expiry. Client-side protected routes are UX only; backend auth remains authoritative.

## 7. Booking and Payment Lifecycle

1. **Selection:** Client obtains Flight results from Flight Service search. Seed route data is listed above. Search returns `totalSeats`; no explicit `availableSeats` property exists.
2. **Create:** Client POSTs `{flightId,userId,noofSeats}`. Booking opens a local Booking DB transaction, fetches Flight by HTTP, compares requested seats to `flightData.totalSeats`, calculates `noofSeats * price`, inserts an `initiated` Booking, then PATCHes Flight `/flights/:id/seats` to decrement `totalSeats`, then commits Booking DB transaction.
3. **Persist:** Booking schema persists booking ID, flight ID, user ID, seat quantity, integer total cost, status, timestamps. No passenger name/contact/document/seat assignment is persisted. `userId` and `flightId` are not cross-service foreign keys.
4. **Payment:** Client POSTs `{totalCost,userId,bookingId}` with `x-idempotency-key`. Controller checks the key in a process-local object, then service validates booking status, five-minute expiration, amount, and user ID. It assumes payment succeeded and sets status to `booked`; there is no external provider, payment intent, charge/refund, or persisted payment record.
5. **Status:** `initiated` → `booked` on assumed success, or `cancelled` on expiry/cancellation. `pending` exists in enum but no shown lifecycle transition sets it. There is no public cancel route and no booking retrieval route.
6. **Notification:** Payment service builds a JSON message and calls the Queue publisher before committing the Booking DB transaction. The publisher is fire-and-forget from this caller, uses `sendToQueue` without confirms, and catches/logs failures; therefore a success response can commit without a confirmed event, or the consumer can observe a notification before booking commit.
7. **Consume:** Notification validates JSON and required shape, then either logs selected notification details and acknowledges when SMTP credentials are absent, or tries Nodemailer. It acknowledges email only after SMTP success. Transient SMTP failures are republished with a retry header to `noti-queue.retry` (5-second TTL, up to three retries); malformed/permanent/exhausted messages are republished to `noti-queue.dead`. Publisher confirms are awaited before acking the source message. Rabbit connection/channel failures schedule reconnect after five seconds and close the channel/connection so unacked deliveries are requeued.

### Booking consistency and product gaps

- **Oversell risk:** Booking checks `totalSeats` in a separate service call, then Flight decrements separately. Concurrent requests can both pass the check. Flight repo issues `SELECT ... FOR UPDATE` by interpolating `flightId`; that query is not passed the transaction used by the subsequent decrement. The lock is therefore not reliably held through the update, and path ID interpolation creates an injection risk.
- **Cross-service transaction:** A Booking DB transaction cannot roll back the Flight DB decrement if the HTTP update succeeds and Booking commit later fails (or vice versa). There is no reservation/saga/compensation protocol.
- **Expiry seat leak:** The cron job calls `BookingRepository.cancelOldBookings`, which marks old non-booked rows cancelled but does not call Flight Service to restore seats. `cancelBooking` does restore seats, but there is no HTTP cancellation endpoint, and cron does not use it. This can permanently reduce the displayed inventory after expiry.
- **Payment idempotency is not durable:** `inMemDb` is process-local, lost on restart, and records a key only after success. It is not scoped/persisted by user or booking and returns 400 for a repeated success rather than replaying the original result. Concurrent identical keys can race. Do not use automatic client retries for payment as if this were provider-grade idempotency.
- **Payment response gap:** `BookingService.makePayment` commits but does not return the updated booking or a payment result. The controller sets `SuccessResponse.data` to undefined; JSON omits that field. UI must not rely on receiving a confirmation object.
- **No passenger information or individual seat assignment.** The quantity supports booking multiple seats, not recording each passenger.
- **No customer trip list/profile/cancel endpoint.** A frontend cannot reload “My Trips” from this API.
- Booking response status on create is 200 (not 201); successful payment is 200; Flight search GET is 201. These codes should be normalized in the client and corrected only as an intentional API contract change.

## 8. RabbitMQ and Notifications

- Publisher: Booking `src/config/queue-config.js`; hardcoded `amqp://localhost?frameMax=8192`; asserts `noti-queue`. No named exchange is configured; `sendToQueue` routes through AMQP’s default exchange. `sendData` does not use confirms and catches errors, and the payment caller does not await it.
- Consumer: Notification `src/services/notification-consumer.js`; same hardcoded broker URL and `frameMax=8192`; durable `noti-queue`, `noti-queue.retry`, and `noti-queue.dead`; confirm channel, `prefetch(1)`, manual ack, one consumer, malformed-payload dead-letter forwarding, bounded retry TTL, and reconnect delay.
- Event payload from Booking: top-level `recepientEmail`, `subject`, `text`, `flightData` (`flightId`,`flightNumber`,`departure`,`arrival`,`departureTime`,`arrivalTime`,`price`,`airline`), and `bookingDetails` (`bookingId`,`noofSeats`,`totalCost`,`userId`). The email recipient spelling is `recepientEmail`.
- With no Gmail settings, the consumer logs a clearly labeled local notification with booking/flight detail subset, says no email was sent, and acks after logging. With Gmail settings it calls `MAILER.sendMail`; only successful send is logged as delivered and acked. Transient errors retry at most three times, then dead-letter. These facts are source inspected; no Rabbit runtime processing was verified in this audit.
- The independent `POST /api/v1/tickets` writes a Ticket row with status defaulting to PENDING, but `getPendingEmails()` is not routed and there is no code here to mark Ticket SUCCESS/FAILED. The queue consumer does not use Ticket records. A frontend cannot query notification status.

## 9. Frontend Feature Feasibility Matrix

| Feature | Readiness | Finding |
| --- | --- | --- |
| Premium landing page | READY | No backend dependency. |
| Interactive 3D globe | BACKEND WORK REQUIRED | Airport coordinates absent; source route set is small and time-relative. Build a visual prototype with clearly synthetic display data only if labeled, otherwise defer actual plotted locations. |
| Manual airport selection | PARTIALLY READY | Airport list exists, but no city-name join/search/filter/pagination. UI can fetch airports + cities separately and search client-side. |
| Destination filtering | PARTIALLY READY | Exact route search requires both codes; no origin-only reachable-destination endpoint. Can derive from a fetched flight list for this tiny demo seed. |
| Flight search results | PARTIALLY READY | Search exists; contract has no pagination and GET returns 201. Search filters: route pair, price range, travellers threshold, date, sort. Runtime behavior not verified. |
| Flight sorting/filtering | PARTIALLY READY | Supported query fields as above. No airline/class/stops/duration filters; date parsing/timezone caveat. |
| Signup/signin | PARTIALLY READY | Exists with token-header model. Signup response exposes bcrypt hash; avoid surfacing it and fix DTO before public use. |
| Passenger details | BACKEND WORK REQUIRED | Booking takes only userId/flightId/seat count; no passenger fields persist. |
| Booking summary | PARTIALLY READY | Create response returns a Booking row and totalCost; no joined flight details or stable view DTO. Payment response returns no result data. |
| Payment page | PARTIALLY READY | Can demo assumed success using amount/user/booking IDs and idempotency header; not real payment. Do not imply actual payment. |
| Booking confirmation | PARTIALLY READY | One-shot create response has booking row; notification may log/email separately. There is no booking detail/reload endpoint and notification delivery is not exposed to user. |
| My Trips | BACKEND WORK REQUIRED | No authenticated booking list/detail and ownership filtering endpoint. |
| Profile | BACKEND WORK REQUIRED | No profile endpoint. User model only has email/password. |
| Cancellation | BACKEND WORK REQUIRED | Internal `cancelBooking` exists for expiry path, but no cancellation API; cron cancellation does not restore seats. |
| Admin flight/airport management UI | NOT RECOMMENDED FOR INITIAL RELEASE | Mutations are exposed to any valid Gateway JWT and validation is thin; no need for recruiter-facing customer demo. |

## 10. Frontend Integration Contract

### Base URL and Axios

For local development, configure a same-origin Vite dev proxy to `http://localhost:3002`, or set `VITE_API_BASE_URL=http://localhost:3002` after arranging CORS/same-origin routing. No frontend environment variables exist yet. Never put secrets in `VITE_*`; those values are public in a browser build.

Suggested client signatures (illustrative only; no files created):

```ts
authApi.signup(input: { email: string; password: string }): Promise<SignupResult>
authApi.signin(input: { email: string; password: string }): Promise<{ token: string }>
flightApi.listAirports(): Promise<Airport[]>
flightApi.listCities(): Promise<City[]>
flightApi.search(input: {
  trips?: `${string}-${string}`;
  price?: `${number}-${number}`;
  travellers?: number;
  tripDate?: string;
  sort?: string;
}): Promise<Flight[]>
bookingApi.create(input: { flightId: number; userId: number; noofSeats: number }): Promise<Booking>
bookingApi.pay(input: { bookingId: number; userId: number; totalCost: number }, key: string): Promise<void>
```

These names mirror the source contract and highlight the client-supplied `userId` problem; they are not an endorsement of that trust model for production. Normalize service envelopes in one API layer: some info routes use `msg`, most CRUD routes use `message/data`, and errors are inconsistent. Preserve backend status and safe error text for UI, but never display raw stack traces or serialized internal error details.

Attach `x-access-token` through a request interceptor after signin. Keep token handling centralized; make a 401 clear auth state and route to signin. Use protected React routes only for navigation UX. Retry idempotent GETs with bounded backoff for network errors/502/503; do not automatically retry booking/payment POSTs without durable server idempotency and a deduplication contract. Show loading/empty/error states separately; a 200/201 HTTP response is not proof that notification email was sent.

Organize modules by capability (`authApi`, `flightApi`, `bookingApi`) around the exact paths above. Keep airport catalog caching separate from query-specific flight search. Use an airport catalog and route graph for the globe; do not issue a request per marker or invent coordinates. The API currently has no pagination parameters.

## 11. Missing Backend Capabilities

1. Safe user response DTO that never serializes the password hash.
2. Derive booking user identity from authenticated JWT at trusted backend boundary; do not accept arbitrary userId from client.
3. Booking list/detail scoped to authenticated owner; customer profile endpoint if product requires one.
4. Explicit cancellation endpoint and a single expiration/cancellation path that restores inventory correctly.
5. Atomic seat reservation/availability checks with a cross-service consistency strategy and parameterized locking query.
6. Durable payment idempotency/result record; actual provider integration only if required (simulation is sufficient for the current demo if labeled).
7. Booking/payment response DTOs, consistent HTTP status/error format, and a documented contract (OpenAPI recommended).
8. Airport latitude/longitude sourced from verified data; city included in airport catalog; airport search and reachable-route endpoint if globe/filter UX requires it.
9. Pagination/limits and explicit flight query validation/timezone semantics.
10. CORS or same-origin deployment strategy for a browser frontend.
11. Dependency-aware readiness endpoint and automated tests covering JWT, search filters, seat concurrency, booking/payment validation, and notification delivery semantics.
12. Notification/ticket status retrieval only if the UI needs user-visible delivery state; currently absent.

## 12. Risks and Recommendations

**High priority before exposing beyond a trusted local demo:**

- Signup hash disclosure; return only safe user fields.
- Client-controlled `userId` on booking/payment; enforce identity and ownership server-side.
- Flight mutation routes lack admin/flight-company authorization; restrict writes.
- Race-prone inventory decrement and cross-service transaction gap; prevent oversell and reconcile partial failures.
- Payment idempotency is memory-only and its result is undefined; do not treat as real payment safety.
- The Flight migration noted in section 4 deletes existing Flight rows; review before applying to any non-empty DB.

**Before building the globe/search UX:**

- Select and document a verified coordinate dataset; add coordinates with a controlled migration/import.
- Define airport catalog and route response contracts, including city labels, coordinate provenance, schedule timezone, pagination, and cache policy.
- Clarify whether the seed schedule is only demo data; times move whenever seeded.

**For the initial recruiter demo:**

- The cinematic landing page and visual booking flow can be built independently.
- Use only seeded flights after confirming their present time window; current times are relative to seeding.
- Label payment as simulated and notification logging as not email delivery.
- Avoid “My Trips”, profile, passenger-name, cancellation, or real-world map claims until backed by APIs/data.
- Treat source-derived contracts as provisional until tests or runtime checks are added.

## 13. Test and Runtime Verification Results

### Source inspection

- All four service trees, package manifests, route mounts, controllers/services/models, migrations/seeders, environment loaders, and Rabbit publisher/consumer were inspected.
- No code/config changes were made. Environment values and credentials were not emitted.

### Automated tests

- Tests discovered: **0** (`*.test.*`, `*.spec.*`, and `__tests__` search).
- Tests run: **0**. No package has a `test` script; there was no existing automated suite to invoke.

### Runtime checks

- `Get-NetTCPConnection` showed no listeners for ports 3000, 3001, 3002, 3003, 3306, or 5672 at audit time.
- No info endpoint requests were made because no service listener was observed.
- A read-only Flight DB query for Airports/Cities/Flights was attempted using the existing local environment/config without printing credentials. Node/MySQL connection failed with `EACCES` before query results; whether MySQL would otherwise authenticate and what rows currently exist remain unknown.
- Therefore no route, authentication, booking, payment, database, RabbitMQ, or email behavior is runtime-verified in this report. All API examples and seeded inventories are explicitly source-derived.

## 14. Recommended Frontend Implementation Order

1. Build the landing page and responsive visual system with no backend dependencies.
2. Prototype globe rendering/performance separately; defer real airport placement until verified coordinates are available.
3. Build a thin API client and error/loading states, with Vite same-origin proxy for local development.
4. Integrate signin/signup and token header, while never displaying or persisting the signup `data.password` hash; backend DTO fix should precede recruiter use.
5. Integrate airport/city catalogs and flight search using only existing fields and exact filters; handle GET 201 and no-results carefully.
6. Build booking summary and the simulated payment screen with explicit “simulation” labeling. Do not automatically retry mutation POSTs.
7. Before a complete user-facing booking demo, address identity binding, inventory consistency, booking retrieval, cancellation semantics, and a safe payment result response.
8. Add map coordinates, route catalog/pagination, and tests before expanding to a premium global discovery experience.

## Decision

- **Can frontend development begin?** Yes: the visual shell and source-grounded discovery/auth prototypes can begin. This audit does not establish that the current local services are running.
- **Integrate immediately?** Signup/signin header flow, airport/city catalogs, flight search, and create-booking/simulated-payment are present in source, but are not runtime-verified and carry the contract/security caveats above.
- **Essential backend work before basic UI coding?** None for a static prototype. Before a trustworthy end-to-end booking experience, identity ownership, password-hash response removal, inventory consistency, and booking retrieval/result contracts are essential.
- **Can wait?** Real payment integration, notification status UI, and administrative management UI can wait for the initial demo; payment must remain clearly labeled simulated.
- **Highest risks:** exposed password hash, client-controlled booking identity, oversold/incorrect seat inventory, in-memory payment idempotency, missing booking history, absent airport coordinates, and the destructive Flight migration when applied to an existing populated database.
