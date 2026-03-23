$ErrorActionPreference = "Stop"

$source = "D:\LocalGIT\pkdnursing\dist"
$apiSource = "D:\LocalGIT\pkdnursing\api"
$destination = "D:\LocalGIT\pkdnursinghome\pkdnursing"

if (-not (Test-Path $source)) {
  throw "Source build folder not found: $source"
}

if (Test-Path $destination) {
  Remove-Item $destination -Recurse -Force
}

New-Item -ItemType Directory -Path $destination | Out-Null
Copy-Item -Path (Join-Path $source "*") -Destination $destination -Recurse -Force

if (Test-Path $apiSource) {
  $apiDestination = Join-Path $destination "api"
  New-Item -ItemType Directory -Path $apiDestination -Force | Out-Null
  Copy-Item -Path (Join-Path $apiSource "*") -Destination $apiDestination -Recurse -Force
}

Write-Host "Synced build and API from $source to $destination"
