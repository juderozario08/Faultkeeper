<#
Set up Issue Insights in the background (start.ps1 runs this detached, logging to .run\ai-setup.log).
Starts the Ollama container (Docker downloads the image only if it is missing), then downloads the
Insights model only if it is missing. With -Native it uses an Ollama already running on the machine.

  scripts\ai-setup.ps1            use the Ollama container
  scripts\ai-setup.ps1 -Native    use the Ollama installed on this machine
#>
param([switch]$Native)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$Model = if ($env:INSIGHTS_MODEL) { $env:INSIGHTS_MODEL } else { "qwen2.5-coder:3b" }

function Log($text) { Write-Host "[$(Get-Date -Format HH:mm:ss)] $text" }
function Get-Tags {
    try { return Invoke-RestMethod -Uri "http://localhost:11434/api/tags" -TimeoutSec 3 } catch { return $null }
}
function Test-Model {
    $tags = Get-Tags
    return [bool]($tags -and ($tags.models | Where-Object { $_.name -eq $Model -or $_.name -eq "${Model}:latest" }))
}

if (-not $Native) {
    Log "Starting the Ollama container (the first run downloads the image, about 3 GB)"
    & docker compose --profile ai up -d ollama
    if ($LASTEXITCODE -ne 0) { Log "Could not start the Ollama container"; exit 1 }
}

for ($i = 0; $i -lt 120 -and -not (Get-Tags); $i++) { Start-Sleep -Seconds 1 }
if (-not (Get-Tags)) { Log "Ollama did not answer on :11434"; exit 1 }

if (Test-Model) {
    Log "Model $Model is already downloaded"
} else {
    Log "Downloading the model $Model (first run only, about 2 GB)"
    if ($Native) { & ollama pull $Model } else { & docker compose exec -T ollama ollama pull $Model }
    if ($LASTEXITCODE -ne 0 -or -not (Test-Model)) { Log "Model download failed"; exit 1 }
}
Log "Issue Insights is ready"
