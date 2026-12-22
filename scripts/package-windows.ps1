param(
    [string]$Output = (Join-Path (Get-Location) 'Hostel-Atatau-Windows-x64.zip')
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = Split-Path -Parent $PSScriptRoot
$outputPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output)
if (Test-Path -LiteralPath $outputPath) { throw "El archivo ya existe: $outputPath" }
$nodeVersion = 'v22.23.4'
$nodeArchive = "node-$nodeVersion-win-x64.zip"
$nodeDist = "https://nodejs.org/dist/$nodeVersion"
$temp = Join-Path ([System.IO.Path]::GetTempPath()) ('atatau-package-' + [guid]::NewGuid())
$stage = Join-Path $temp 'Hostel-Atatau'

Push-Location $root
try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Falló la compilación.' }

    New-Item -ItemType Directory -Path $stage, "$stage/backend", "$stage/frontend", "$stage/runtime" | Out-Null
    Copy-Item -LiteralPath package.json, package-lock.json, README.md, VERSION.txt -Destination $stage
    Copy-Item -LiteralPath docs -Destination $stage -Recurse
    Copy-Item -LiteralPath backend/package.json, backend/src -Destination "$stage/backend" -Recurse
    Copy-Item -LiteralPath frontend/package.json, frontend/dist -Destination "$stage/frontend" -Recurse
    $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    if (!(Test-Path -LiteralPath $compiler)) { throw 'No se encontró el compilador de .NET Framework de Windows.' }
    $version = (Get-Content -LiteralPath (Join-Path $root 'VERSION.txt') -Raw).Trim()
    if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'VERSION.txt debe contener una versión numérica mayor.menor.parche.' }
    $assembly = Join-Path $temp 'AssemblyInfo.cs'
    @"
[assembly: System.Reflection.AssemblyTitle("Hostel Atatau")]
[assembly: System.Reflection.AssemblyVersion("$version.0")]
[assembly: System.Reflection.AssemblyFileVersion("$version.0")]
"@ | Set-Content -LiteralPath $assembly -Encoding UTF8
    $launcherSource = Join-Path $root 'scripts\windows\Atatau.cs'
    $launcherIcon = Join-Path $root 'scripts\windows\Atatau.ico'
    & $compiler "/win32icon:$launcherIcon" /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 "/out:$stage\Atatau.exe" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll $launcherSource $assembly
    if ($LASTEXITCODE -ne 0) { throw 'Falló la creación de Atatau.exe.' }
    Get-Content -LiteralPath scripts/windows/Iniciar-Atatau.cmd |
        Set-Content -LiteralPath "$stage/Iniciar-Atatau.cmd" -Encoding Ascii
    Get-Content -LiteralPath scripts/windows/Configurar-Radmin.cmd |
        Set-Content -LiteralPath "$stage/Configurar-Radmin.cmd" -Encoding Ascii
    Push-Location $stage
    try {
        npm ci --omit=dev --workspace backend --include-workspace-root=false
        if ($LASTEXITCODE -ne 0) { throw 'Falló la instalación de dependencias del paquete.' }
    } finally { Pop-Location }
    # Node resolves the app from backend/src. The npm workspace junction is unnecessary.
    $workspaceLink = Get-Item -LiteralPath "$stage/node_modules/@atatau/backend" -ErrorAction SilentlyContinue
    if ($workspaceLink) {
        if (!$workspaceLink.LinkType) { throw 'Se esperaba un enlace de npm para el backend.' }
        $workspaceLink.Delete()
    }

    $download = Join-Path $temp $nodeArchive
    Invoke-WebRequest -UseBasicParsing -Uri "$nodeDist/$nodeArchive" -OutFile $download
    $checksums = (Invoke-WebRequest -UseBasicParsing -Uri "$nodeDist/SHASUMS256.txt").Content
    $line = ($checksums -split '\r?\n') | Where-Object { $_.EndsWith("  $nodeArchive") }
    if (!$line -or (Get-FileHash -Algorithm SHA256 -LiteralPath $download).Hash -ne ($line -split '\s+')[0]) {
        throw 'La descarga de Node.js no coincide con su suma SHA-256.'
    }
    Expand-Archive -LiteralPath $download -DestinationPath $temp
    $nodeFolder = Join-Path $temp "node-$nodeVersion-win-x64"
    Copy-Item -LiteralPath "$nodeFolder/node.exe", "$nodeFolder/LICENSE" -Destination "$stage/runtime"
    # Write standard ZIP paths with forward slashes for Windows Explorer.
    tar.exe -a -cf $outputPath -C $temp 'Hostel-Atatau'
    if ($LASTEXITCODE -ne 0) { throw 'Falló la creación del ZIP.' }
    Get-Item -LiteralPath $outputPath
} finally {
    Pop-Location
    $tempParent = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath()).TrimEnd('\')
    $tempPath = [System.IO.Path]::GetFullPath($temp)
    if ((Split-Path -Parent $tempPath) -eq $tempParent -and (Split-Path -Leaf $tempPath) -match '^atatau-package-[0-9a-f-]{36}$' -and (Test-Path -LiteralPath $tempPath)) {
        Remove-Item -LiteralPath $tempPath -Recurse -Force
    }
}
