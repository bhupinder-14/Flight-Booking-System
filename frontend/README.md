# AERO web client

React, Vite, Tailwind CSS and Lucide power a one-way flight search and simulated checkout. The [root README](../README.md) covers API payloads and the 90-second walkthrough.

## Local setup

For the complete system use the [Compose demo](../docs/deployment.md). Its frontend Dockerfile installs from the lockfile, builds current source and serves it through Nginx. Open the published loopback port. The browser uses the same origin for all requests. Keep `VITE_API_BASE_URL` empty and never put credentials or signing keys in Vite variables.

For standalone development with Node 22 and npm, run these commands inside `frontend`.

```powershell
npm ci
npm test
npm run dev -- --host 127.0.0.1
```

Vite proxies `/api`, `/flightsService` and `/bookingService` to `http://localhost:3002`. Use this mode for live requests only with a known isolated development Gateway there. Compose keeps port 3002 private. Use the Nginx URL for the containerized system.

For a build check in PowerShell, reserve a new temporary directory and remove only that build.

```powershell
$check = Join-Path (Get-Location).Path '.aero-check'
if (Test-Path -LiteralPath $check) { throw 'Choose a clean workspace first' }
try {
    npm run build -- --outDir .aero-check
    if ($LASTEXITCODE) { throw 'Build failed' }
} finally {
    if (Test-Path -LiteralPath $check) { Remove-Item -LiteralPath $check -Recurse -Force }
}
```

Leave tracked `dist` untouched. The test suite uses fixtures. It cannot establish live inventory, payment replay or queue delivery.

## What to verify

- **Explore** — Sign in to load the catalog. Change departures and check that destinations follow the latest selection. Search with an optional calendar date. Compare INR fares per person and for the party.
- **Globe** — Desktop loads `react-globe.gl` lazily with a local NASA Blue Marble texture. The static Earth supports small screens and unavailable WebGL. Only verified endpoint coordinates can produce a route arc. The four demo airports lack sourced coordinates.
- **Checkout** — Enter one synthetic name per traveller. The reservation supplies the payable total. No card data is needed. The receipt uses the booking ID. After an uncertain response, refresh My Trips before trying again.
- **My Trips** — Refresh the server list, open passenger details and resume payment or cancel an eligible unpaid hold. Flight details can be missing. Sign out before switching accounts. Local storage retains the session token and email while signed in. Trip history and passenger names come from the server.
- **Mobile smoke check** — At 390 × 844, reload the edge URL. Check the sign-in action, static Earth, attribution and horizontal fit. For a separate desktop fallback test, launch a WebGL-disabled browser profile, open Explore, verify the static scene after initialization and search while the globe is unavailable.

## Code map

`src/App.jsx` composes the session and screens. `src/api/client.js` unwraps the API envelope and retains HTTP status. `src/checkout/` handles passenger validation, submit gating, reconciliation and payment keys. `src/my-trips/` and `src/components/MyTrips.jsx` handle owner-scoped list and detail state. A 401 ends the session. A 429 calls for waiting before retrying.
