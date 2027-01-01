# Aether Frontend

Premium React frontend for the Flight Booking System monorepo.

## Run locally

1. Start MySQL, RabbitMQ, and the four backend services using the instructions in the repository root README.
2. From the repository root, open a new PowerShell window:

```powershell
Set-Location .\frontend
npm install
npm run dev
```

3. Open the Vite URL printed in the terminal (normally `http://localhost:5173`).

The Vite development server proxies `/api`, `/flightsService`, and `/bookingService` to `http://localhost:3002`. This keeps browser requests on the frontend origin while the API Gateway continues to proxy to the Flight and Booking services. No browser-to-microservice calls are made.

To use a different Gateway URL, set `VITE_API_BASE_URL` in a local `.env` file. Leave it empty for the built-in local proxy. Do not put service credentials or JWT secrets in frontend environment variables.

## Implemented journey

- Customer signup and signin through `POST /api/v1/user/signup` and `POST /api/v1/user/signin`.
- Authenticated airport catalogue from `GET /flightsService/api/v1/airports/catalog`.
- One-way flight search from `GET /flightsService/api/v1/flights?trips=FROM-TO&travellers=N&sort=price_ASC`, with optional `tripDate=YYYY-MM-DD` when the traveller selects a date.
- Per-seat traveller names in checkout, sent as `{ flightId, noofSeats, passengers: [{ fullName }] }` to `POST /bookingService/api/v1/bookings`. Names are trimmed and validated at 1–150 characters; ownership comes from the authenticated token, not a body `userId`.
- One created booking is retained for checkout. A lost or ambiguous creation response requires a booking-history check before another reservation can be attempted; matching passenger lists are shown for explicit selection.
- Simulated payment through `POST /bookingService/api/v1/bookings/payments` with `{ bookingId, totalCost }`. The payment key is reused across retries of the same booking, and an ambiguous payment requires `GET /bookingService/api/v1/bookings/{id}` before any retry. An expired or cancelled reservation blocks retry.
- Owner-scoped booking history from `GET /bookingService/api/v1/bookings`, with pagination. Passenger names and trip details are not cached in browser storage.

All protected requests send the JWT in the `x-access-token` header. Signup is followed by signin because the Gateway signup endpoint returns a user record while signin returns the JWT.

## Current backend contract limitations

The frontend intentionally does not invent APIs:

- Payment is a simulated backend state change. No card data is collected and no real payment provider is integrated.
- “My trips” shows the booking status returned by the Booking Service. It does not offer cancellation, and there is no ticket-download endpoint.
- Search is one-way because the Flight Service search contract currently accepts a single `tripDate` and `trips=FROM-TO` pair. The seeded demo flights are dated relative to the time the seeder is run; the date filter is optional so existing inventory can be inspected, but flights whose scheduled departure has passed are shown as unavailable for booking.

These limitations are displayed in the relevant screens rather than represented as completed backend capabilities.

## Build

```powershell
npm run build
npm run preview
```

Focused fixture tests run with `npm test`. They use Node's built-in test runner and make no live API requests.

The project uses React, Vite, Tailwind CSS, and Lucide icons.
