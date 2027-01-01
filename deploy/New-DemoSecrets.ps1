param([Parameter(Mandatory=$true)][string]$Path)
$ErrorActionPreference = 'Stop'
$names = @(
  'AERO_MYSQL_ROOT_PASSWORD', 'AERO_GATEWAY_PASSWORD', 'AERO_FLIGHT_PASSWORD',
  'AERO_BOOKING_PASSWORD', 'AERO_NOTIFICATION_PASSWORD', 'AERO_BROKER_PASSWORD',
  'JWT_SECRET', 'GATEWAY_FLIGHT_SECRET', 'GATEWAY_BOOKING_SECRET', 'BOOKING_FLIGHT_SECRET'
)
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
try {
  $lines = foreach ($name in $names) {
    $bytes = New-Object byte[] 32
    $rng.GetBytes($bytes)
    $name + '=' + [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
  }
  $file = [IO.File]::Open($Path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
  try {
    $data = [Text.Encoding]::ASCII.GetBytes(($lines -join "`n") + "`n")
    $file.Write($data, 0, $data.Length)
  } finally { $file.Dispose() }
} finally { $rng.Dispose() }
