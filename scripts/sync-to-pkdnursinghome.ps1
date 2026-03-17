$ErrorActionPreference = "Stop"

$source = "D:\LocalGIT\pkdnursing\dist"
$destination = "D:\LocalGIT\pkdnursinghome\pkdnursing"

if (-not (Test-Path $source)) {
  throw "Source build folder not found: $source"
}

if (Test-Path $destination) {
  Remove-Item $destination -Recurse -Force
}

New-Item -ItemType Directory -Path $destination | Out-Null
Copy-Item -Path (Join-Path $source "*") -Destination $destination -Recurse -Force

Write-Host "Synced build from $source to $destination"
