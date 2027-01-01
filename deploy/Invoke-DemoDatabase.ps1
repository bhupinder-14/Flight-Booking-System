param(
  [Parameter(Mandatory=$true)][ValidatePattern('^aero-demo-[a-z0-9-]+$')][string]$Project,
  [Parameter(Mandatory=$true)][string]$Variables,
  [Parameter(Mandatory=$true)][ValidateSet('status','migrate','seed')][string]$Phase
)
$ErrorActionPreference = 'Stop'
$dc = @('compose','--env-file',$Variables,'-p',$Project,'-f','compose.yaml')
$volume = $Project + '_mysql_data'
$labels = docker volume inspect --format '{{json .Labels}}' $volume | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $labels.'com.docker.compose.project' -ne $Project) { throw 'Wrong volume owner' }
$services = @('gateway','flight','booking','notification')
if ($Phase -eq 'seed') { $services = @('gateway','flight') }
foreach ($service in $services) {
  Get-Content -Raw -LiteralPath "$PSScriptRoot/demo-db.cjs" |
    docker @dc run --rm -T --no-deps -e "AERO_FRESH_PROJECT=$Project" $service node - $Phase $service
  if ($LASTEXITCODE -ne 0) { throw "Stopped during $Phase for $service" }
}
