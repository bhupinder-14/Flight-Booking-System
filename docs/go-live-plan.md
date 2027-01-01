# Single-host release plan

**Scope** — A public-facing synthetic demo only. This is a proposal. The release review exercised Docker Desktop through loopback. No host, DNS record or certificate was provisioned.

## Decisions for the owner

- Approve a monthly spending cap, billing currency, overage policy and shutdown date.
- Choose provider, region, Linux distribution, DNS operator and demo hostname. Decide whether access is invite-only or public and set an expected concurrency target.
- Name the operators for deployment, alerting and recovery. Approve the maintenance window, synthetic data retention, maximum tolerable data loss and downtime.
- Provide scoped access through the provider's access controls and a private secret store for host administration, DNS, image pulls, off-host backups and certificate automation. Supply only access references to the operator. Never paste credentials in chat. Approve separate service secrets and a rotation owner.

**Unverified planning assumptions** — Start trials with 2 vCPU, 4–8 GiB RAM and 50 GiB SSD. Build images elsewhere. Measure peak memory, disk growth and latency under the agreed load before sizing. A hypothetical monthly USD allowance is $25 compute including disk + $5 off-host backups + $2 domain amortization + $3 monitoring = $35 before taxes, extra traffic and overages. No provider or pricing has been verified. Obtain a quote and approve alerts before spending. One machine is a single point of failure.

## Prepare before opening traffic

1. Patch the host, restrict SSH to operator keys over a management network and install Docker Engine with Compose. Use a separate project, private configuration and new persistent volumes. Keep the laptop environment isolated.
2. Build from a reviewed revision. Record immutable image digests, configuration version and previous working release. Run all five test suites and the temporary UI build. Check architecture compatibility and scan images. Keep one Booking replica for cron and the outbox.
3. Inject secrets at runtime from a restricted store into the server environment. Use separate non-root database identities, a dedicated broker account, a JWT key and three independent shared pairs (`GATEWAY_FLIGHT_SECRET`, `GATEWAY_BOOKING_SECRET`, `BOOKING_FLIGHT_SECRET`). Rotate both endpoints together. Restrict Docker access. Keep secrets out of images, browser variables, command output and logs. Disable automatic admin grants. Keep payment simulated and email in logging mode.
4. Prepare a Linux override for the edge. Bind only Nginx on 443 and 80 for redirect and certificate validation. Keep Gateway, downstream APIs, MySQL, RabbitMQ and health endpoints private. Verify actual exposure from outside for IPv4 and IPv6 using [Docker port publishing guidance](https://docs.docker.com/engine/network/port-publishing/). Preserve the known Nginx address trusted by the Gateway. Strip internal assertions and overwrite forwarded client IPs. Test spoof resistance and independent rate buckets from two clients.
5. Point the approved DNS A record to the host. Add AAAA only after IPv6 works. Terminate TLS directly at [Nginx](https://nginx.org/en/docs/http/configuring_https_servers.html) with a managed ACME certificate, restricted key mount, automatic renewal and tested reload. Check hostname, chain, redirect and renewal alerts. Keep application access restricted until release gates pass.

## Data and maintenance

- Persist MySQL and RabbitMQ on separate named volumes with stable project and broker identity. Back up before every change and nightly. Pause writes and workers for a consistent recovery point, capture all four databases with migration history, and take a coordinated stopped-broker backup including definitions and durable state. Encrypt backups off-host, store keys separately and test restoration in isolation. Proposed retention is seven daily and four weekly copies pending approval.
- Inspect `db:migrate:status` for each target using the matching migration image and runtime configuration. Confirm database names and pending files individually. **Flight-Service/src/migrations/20250802065736-update-airport-flight-association.js deletes all Flights rows. Keep it excluded even when reported pending.** Never run blanket migration or seed commands. Rehearse an explicit allowlist against a restored copy, review SQL and rollback compatibility, obtain approval, then apply individually in maintenance mode and recheck status. Keep the [fresh bootstrap](deployment.md) separate from upgrades.
- Schedule a daily preview of the guarded `demo:flights` utility for the isolated synthetic dataset only. Verify project guard, seven-day horizon, existing airport pairs and proposed count. Approve `--write` only for missing departures. Recheck a future search and existing inventory. Never override a failed guard or invent coordinates.
- Rotate bounded logs and redact tokens, credentials, emails and passenger data. Alert on external HTTPS failure, certificate expiry, internal `/health/live` or `/health/ready` failures, 5xx and 429 spikes, CPU, memory, disk, backup age, queue depth, failed delivery, outbox age and overdue holds. Assign a responder and rehearse alerts.

## Release and rollback

Repeat signup, search, two-seat payment replay, notification count, account isolation, cancellation, timed expiry and ordinary restart on the candidate. Test backup recovery, dependency interruption and expected concurrency. Stop rollout on duplicate effects, leaked data, failed probes or missed recovery targets.

Close ingress and pause writers before rollback. Preserve the failed state. Restore the previous image digests and matching configuration if schema-compatible. Otherwise restore the coordinated backup into separate volumes with owner approval for any data loss. Check migration status, reconcile reservations, paid bookings, outbox and consumer IDs, then repeat readiness and smoke tests before reopening. Retain old volumes until recovery is signed off.

## Decision

**No-Go for public launch.** The local edge demonstrated owner isolation, repeat-safe cancellation and a two-seat payment replay with one logged event. That evidence covers the synthetic workflow only. Public TLS, network exposure, load capacity, backup restoration and rollback still require a successful rehearsal and owner approval.

**Go for local synthetic demonstrations.** The unpaid hold expired at 5 minutes 34 seconds and inventory stayed stable through the next scan. All seven containers recovered after an ordinary restart. The paid booking, both passengers and one logged event persisted.
