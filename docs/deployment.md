# AERO local Compose demo

Use Docker Desktop in Linux-container mode with Compose v2 or newer. Run the
PowerShell 5.1 examples from the repository root in a dedicated shell. No
cloud account, external database, mail account or public endpoint is required.
Use synthetic data only. See [backend settings](backend-containers.md) for
the signing pairs and CLI contract.

## 1. Isolate a fresh project

Use the local Docker Desktop context. Confirm it is local before proceeding.
Do not use an existing project, database or volume for these steps. The
example starts with a fresh project name and refuses matching resources.
PowerShell 5.1 does not automatically stop on native command errors.

```powershell
$ErrorActionPreference = 'Stop'
$env:DOCKER_CONTEXT = 'desktop-linux'
docker context show
docker version --format '{{.Server.Os}} {{.Server.Version}}'
if ($LASTEXITCODE) { throw 'Start Docker Desktop with Linux containers' }
docker compose version
$project = 'aero-demo-' + [guid]::NewGuid().ToString('N').Substring(0,10)
$volumes = @(docker volume ls -q --filter "name=$project")
if ($LASTEXITCODE -or $volumes.Count) { throw 'Choose a fresh project' }
$containers = @(docker ps -aq --filter "label=com.docker.compose.project=$project")
if ($LASTEXITCODE -or $containers.Count) { throw 'Project already exists' }
$networks = @(docker network ls -q --filter "name=$project")
if ($LASTEXITCODE -or $networks.Count) { throw 'Network already exists' }
$project
```

Record the project name. Use a private directory, preferably outside the
checkout. The generator creates a new file and refuses to overwrite one.
Keep it private and back it up securely with your volume inventory. Do not
reuse passwords from an existing stack. Shell variables override Compose
files, so start without inherited AERO or signing variables.

```powershell
$private = Join-Path $env:LOCALAPPDATA 'AERO-demo'
New-Item -ItemType Directory -Force -Path $private | Out-Null
$vars = Join-Path $private "$project.vars"
& .\deploy\New-DemoSecrets.ps1 -Path $vars
$env:AERO_PORT = '8080'
$dc = @('compose','--env-file',$vars,'-p',$project,'-f','compose.yaml')
docker @dc config --quiet
if ($LASTEXITCODE) { throw 'Invalid configuration' }
$env:COMPOSE_PARALLEL_LIMIT = '2'
docker @dc build
if ($LASTEXITCODE) { throw 'Image build failed' }
```

Avoid bare `docker compose config`, environment dumps and full container
inspection. They can reveal secrets. The ten independent 32-byte hex values
are suitable for the bootstrap script and the AMQP URI without escaping.
The frontend uses an empty API origin and a fresh Vite build. Docker never
copies the repository's `frontend/dist` or local dependency directories.

## 2. Start infrastructure only

```powershell
docker @dc up -d --wait --wait-timeout 300 mysql rabbitmq
if ($LASTEXITCODE) { throw 'Check infrastructure readiness before proceeding' }
docker @dc ps
```

The official MySQL entrypoint runs `deploy/init-databases.sh` only when
initializing an empty data directory. It creates four empty schemas and four
non-root accounts. Each has DML and migration privileges on its own schema.
The root account stays local to MySQL. Each app gets only its own password.

| Service | Private port | Database | Account |
| --- | ---: | --- | --- |
| gateway | 3002 | api_gateway_db | aero_gateway |
| flight | 3000 | flight_service_db | aero_flight |
| booking | 3001 | booking_service_db | aero_booking |
| notification | 3003 | notification_service_db | aero_notification |

RabbitMQ uses the private `aero_events` account on vhost `/` and an explicit
`frameMax=8192`. Its persistent hostname is `rabbitmq`. Neither MySQL nor
RabbitMQ has a host port. Changing generator values later does not rotate
accounts on existing volumes.

## 3. Inspect, migrate and seed separately

**Fresh demo only.** Inspect the project name and the MySQL volume label.
The helper verifies the project label, server-selected schema, non-root
account, host and migration history. The first explicit status on an empty
schema can create an empty SequelizeMeta table. Missing metadata on a
populated database is a stop condition. For any existing environment use
the read-only inspection procedure in [backend containers](backend-containers.md)
instead of this bootstrap.

```powershell
$db = @{ Project = $project; Variables = $vars }
& .\deploy\Invoke-DemoDatabase.ps1 @db -Phase status
```

Expect four empty schemas and all migrations down on the first inspection.
Read the filenames against the allowlist in `deploy/demo-db.cjs`. Stop for
unexpected targets, data, migrations or errors. Never run unrestricted
`db:migrate`, `db:seed:all` or an automatic migration on startup.

**Flight migration 20250802065736-update-airport-flight-association.js deletes
all Flights rows.** The reviewed plan excludes it completely. The original
create-flight migration already declares both airport foreign keys against
Airports.code. Do not mark the excluded migration applied. Future migration
work must keep this exception and review pending files individually.

After review, request the one-off migration of just the allowlisted files.
The helper refuses any schema containing more than empty migration metadata.

```powershell
& .\deploy\Invoke-DemoDatabase.ps1 @db -Phase migrate
& .\deploy\Invoke-DemoDatabase.ps1 @db -Phase status
```

Confirm only the excluded Flight migration remains down. Seed only the role
definitions and the synthetic aircraft, cities, airports and flight schedule.
The helper checks the complete migration set and refuses non-empty data tables.
No default login or privileged account is created. If bootstrap partially
fails, stop and inspect. Preserve the volume and use a fresh isolated project
for a new attempt.

```powershell
& .\deploy\Invoke-DemoDatabase.ps1 @db -Phase seed
```

For future schedules, the Stage 5 refresher has a separate Compose opt-in.
Preview first and inspect the UTC dates and airport codes. Only run the
second command when you intend to add missing departures to this demo.

```powershell
$refresh = @('run','--rm','-T','--no-deps','-e','NODE_ENV=demo','-e',"AERO_FRESH_PROJECT=$project",'flight','npm','run','demo:flights','--')
docker @dc @refresh --dry-run
# Optional after review
docker @dc @refresh --write
```

The standard service environment is production and cannot run the refresher.
The original localhost-only mode still uses aero_flight_demo. The Compose
mode requires mysql, flight_service_db and aero_flight. Neither invents
airport coordinates. Sign up as a synthetic customer and search DEL to MUM,
one traveller, with no date. A missing globe marker does not prevent search.

## 4. Run and inspect

```powershell
docker @dc up -d --no-build --wait --wait-timeout 300
if ($LASTEXITCODE) { throw 'Stack did not become healthy' }
docker @dc ps
docker @dc exec -T edge nginx -t
(Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:$env:AERO_PORT/").StatusCode
foreach ($service in 'gateway','flight','booking','notification') {
  Write-Output $service
  docker @dc exec -T $service node -e "Promise.all(['live','ready'].map(async p=>console.log(p,(await fetch('http://127.0.0.1:'+process.env.PORT+'/health/'+p)).status)))"
}
```

Only the edge binds to the host, on IPv4 loopback. Open
[the default demo](http://127.0.0.1:8080). The app containers inherit their
Stage 6 readiness probes. A failed health check marks the service unhealthy.
Restart policies handle process exits, not a running but unhealthy process.
Allow extra time for the broker on a low-memory laptop. Never scale Booking
beyond one copy because it runs Node-Cron and the outbox dispatcher.

Nginx overwrites the forwarding chain using the TCP peer and allowlists
application headers. Express trusts only 172.30.247.14 on the dedicated
172.30.247.0/28 proxy network. If the subnet overlaps another network,
choose a free range and update both copies of the edge address before
creating the project. Docker Desktop NAT can group clients behind one
visible peer. Do not accept client-supplied forwarding chains to compensate.
The Gateway still limits each observed client IP to 100 requests per 15 minutes.

## Operations and recovery

In another PowerShell session set the same context, project, file and port.
Do not regenerate secrets or repeat bootstrap.

```powershell
$env:DOCKER_CONTEXT = 'desktop-linux'
$project = Read-Host 'Previously recorded demo project name'
$private = Join-Path $env:LOCALAPPDATA 'AERO-demo'
$vars = Join-Path $private "$project.vars"
$env:AERO_PORT = '8080'
$dc = @('compose','--env-file',$vars,'-p',$project,'-f','compose.yaml')
docker @dc config --quiet
if ($LASTEXITCODE) { throw 'Check the selected project and variables file' }
docker @dc ps -a
# Local troubleshooting only. Logs may contain synthetic identifiers.
docker @dc logs --tail 40 --no-color gateway booking
docker @dc restart edge
docker @dc stop
docker @dc up -d --no-build --wait --wait-timeout 300
```

Use `stop` to preserve containers and data. Do not use volume removal or
prune commands. Keep secret files and backups outside source control.
A new project needs a different available proxy subnet if another project
still owns the existing network.

### Backup and rollback

Before an update record the release bundle, Compose file, protected variables
and exact image IDs. Tag the existing application images before rebuilding.
Use a unique backup directory and keep a copy on protected storage.

```powershell
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backup = Join-Path $private "$project-$stamp"
New-Item -ItemType Directory -Path $backup -ErrorAction Stop | Out-Null
Copy-Item -LiteralPath compose.yaml -Destination $backup
docker @dc images | Out-File -Encoding utf8 (Join-Path $backup 'images.txt')
foreach ($service in 'edge','gateway','flight','booking','notification') {
  $id = docker @dc images -q $service
  if ($LASTEXITCODE -or !$id) { throw "No image for $service" }
  docker image tag $id "$project-${service}:$stamp"
  if ($LASTEXITCODE) { throw 'Image tagging failed' }
}
docker @dc stop edge gateway booking flight notification
if ($LASTEXITCODE) { throw 'Check application shutdown' }
docker @dc exec -T mysql sh -ec 'umask 077; export MYSQL_PWD=$MYSQL_ROOT_PASSWORD; mysqldump --single-transaction --no-tablespaces --set-gtid-purged=OFF --databases api_gateway_db flight_service_db booking_service_db notification_service_db > /tmp/aero-backup.sql'
if ($LASTEXITCODE) { throw 'Dump failed' }
docker @dc cp mysql:/tmp/aero-backup.sql (Join-Path $backup 'aero.sql')
if ($LASTEXITCODE) { throw 'Backup copy failed' }
Get-FileHash (Join-Path $backup 'aero.sql')
docker @dc up -d --no-build --wait --wait-timeout 300
```

The dump covers application data and migration history. It excludes broker
state and MySQL grants. Preserve the original RabbitMQ volume, hostname and
credentials. Before any broker upgrade, stop the broker and take a separate
cold snapshot of its named volume. Validate recovery in isolation before
depending on a backup. Do not pipe SQL through PowerShell 5.1 text redirection.

For a code-only rollback with unchanged compatible schemas, use the saved
release's Compose file and the same project, variable file and backup stamp.
Run from the matching release root so relative paths still work.

```powershell
docker @dc stop edge gateway booking flight notification
foreach ($service in 'edge','gateway','flight','booking','notification') {
  docker image tag "$project-${service}:$stamp" "$project-${service}:latest"
  if ($LASTEXITCODE) { throw 'Rollback image unavailable' }
}
docker @dc up -d --no-build --wait --wait-timeout 300
docker @dc ps
```

If schemas changed, stop and recover into separate clean volumes using the
matching release and verified backup. Never run blind down migrations or
overwrite an existing database. Keep the original volumes until recovery
is verified.

### Frontend artifacts and Linux handoff

For local builds use `npm run build -- --outDir .aero-check` in frontend and
remove only that temporary directory afterwards. Stage source files by explicit
path. Inspect `git diff --cached --name-only` before any future commit.
If generated files were staged unintentionally, `git restore --staged -- frontend/dist`
keeps their working-tree edits. Ignore rules alone do not hide already tracked
files. A future approved repository cleanup can untrack those files separately.

On a Linux host keep the same Compose service names and private networks,
use a local Docker context, LF scripts and a mode-0600 variables file.
Use a separate isolated project and the same reviewed bootstrap phases.
Keep loopback binding until TLS, firewall policy, trusted proxy topology,
logging, backups and the demo-only configuration are independently reviewed.
This setup does not publish a public site.
