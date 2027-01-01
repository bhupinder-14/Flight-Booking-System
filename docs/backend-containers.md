# AERO backend containers

Use each service directory as its own Docker build context. The images run
`npm start` as the unprivileged Node user. Startup never creates databases,
applies migrations or seeds data. The process needs an initialized schema.
Keep MySQL, RabbitMQ, backend ports and health paths on the private network.
Only proxy the intended application routes through the public frontend.

## Configuration for Compose

Inject production settings at runtime. The templates are examples, with empty
secret fields. Never pass secrets through build arguments or Vite variables.
All services must receive the same four non-secret schema names from one
Compose configuration. Each service selects its own name and rejects missing
or duplicate names. The process cannot compare its environment with a peer.

| Service | Internal port | Schema variable | Example schema |
| --- | ---: | --- | --- |
| Gateway | 3002 | GATEWAY_DB_NAME | aero_gateway_demo |
| Flight | 3000 | FLIGHT_DB_NAME | aero_flight_demo |
| Booking | 3001 | BOOKING_DB_NAME | aero_booking_demo |
| Notification | 3003 | NOTIFICATION_DB_NAME | aero_notification_demo |

Set `NODE_ENV=production`, `DB_HOST=mysql`, `DB_PORT=3306` and `DB_DIALECT=mysql`.
Inject only the service's own non-root `DB_USERNAME` and `DB_PASSWORD`. Restrict
that account to its schema. Omit legacy `DB_NAME` and `DB_NAME_PROD` in
production. A conflicting value stops startup. Development still uses
`DB_NAME` and the service-local environment file. Use synthetic demo data only.

Gateway and Booking use `FLIGHT_SERVICE=http://flight:3000`. Gateway uses
`BOOKING_SERVICE=http://booking:3001`. Use these DNS aliases in Compose.
Gateway alone needs `JWT_SECRET`, `JWT_EXPIRY` (e.g. `1h`) and `SALT_ROUNDS`
(e.g. `12`). Supply independent random signing values of at least 32 characters.
Share each internal value with exactly its two participants.

| Variable | Participants |
| --- | --- |
| GATEWAY_FLIGHT_SECRET | Gateway and Flight |
| GATEWAY_BOOKING_SECRET | Gateway and Booking |
| BOOKING_FLIGHT_SECRET | Booking and Flight |

Only Booking and Notification need `AMQP_URL`. Use the same RabbitMQ virtual
host, with credentials for each client encoded as URI components, e.g.
`amqp://<user>:<password>@rabbitmq:5672/%2F`. The clients default to
`frameMax=8192` and retain explicit compatible values and other URI options.
Outside production a missing URL uses the local broker. Production requires
an explicit authenticated URL. Do not configure SMTP in the demo. Notification
ignores Gmail settings in production, logs synthetic event details and skips
email. Booking uses a synthetic recipient.

## Health

Probe `GET /health/live` for HTTP liveness and `GET /health/ready` for readiness.
The Docker health check uses readiness. It returns 503 on failed or slow MySQL
authentication. Booking also requires an established confirm channel with the
queue declared. Notification requires a registered consumer. These probes use
connection events, not test messages. They do not verify schema versions,
downstream HTTP routes or end-to-end delivery. Gateway health requests bypass
the application rate limiter.

## Migration safety gate

**Never automatically run Flight-Service migration
`20250802065736-update-airport-flight-association.js`. It deletes every
row in Flights.** Never attach a demo bootstrap to an existing volume.

Before any future migration, verify the target host, selected schema and volume
identity using a read-only account. Check for an existing `SequelizeMeta` table
first. If absent, stop and review the isolated bootstrap plan separately.
Even a CLI status check can attempt to initialize migration metadata.

For an initialized schema, inspect status from the matching service image in
`/app` with the same production schema settings and read-only grants. The
locked CLI is a production dependency. Use the installed binary directly.

```sh
./node_modules/.bin/sequelize db:migrate:status --env production --config src/config/config.js --migrations-path src/migrations
```

Stop on any error, unexpected target, inconsistent history or pending destructive
migration. Review every pending file and require a verified backup and a
separate, explicitly approved plan before making changes. Do not mark migrations
as applied to bypass this check.
