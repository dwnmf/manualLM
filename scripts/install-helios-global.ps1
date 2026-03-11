[CmdletBinding()]
param(
    [string]$Package = "@snoglobe/helios",
    [switch]$ForceReinstall
)

$ErrorActionPreference = "Stop"

function Install-HeliosPackage {
    param([Parameter(Mandatory = $true)][string]$PackageName)

    if ($ForceReinstall) {
        npm uninstall -g $PackageName | Out-Null
    }

    npm install -g $PackageName
    if ($LASTEXITCODE -ne 0) {
        throw "npm install failed."
    }
}

Install-HeliosPackage -PackageName $Package

Write-Host ""
Write-Host "Helios installed successfully."
Write-Host "Package: $Package"
