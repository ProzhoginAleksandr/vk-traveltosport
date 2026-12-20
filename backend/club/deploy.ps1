param(
  [string]$FolderId = "",
  [string]$Secret = "",
  [string]$FunctionName = "club-stats",
  [string]$BucketName = "",
  [string]$ServiceAccountName = "club-stats"
)

$ErrorActionPreference = "Stop"

function Step([string]$Text) {
  Write-Host ""
  Write-Host "== $Text ==" -ForegroundColor Cyan
}

# Имя вспомогательной функции не должно совпадать с вызываемой программой:
# PowerShell ищет функцию раньше внешней команды, поэтому helper с именем Yc
# превращал «& yc ...» в бесконечный вызов себя (call depth overflow).
function InvokeYc {
  param([string[]]$YcArgs)
  # yc печатает ход операции («...1s...done») в stderr. При
  # $ErrorActionPreference = "Stop" эта строка превращается в исключение ещё
  # до проверки кода возврата, поэтому на время вызова гасим строгий режим, а
  # вывод приводим к строкам: смешанный поток иначе ломает ConvertFrom-Json.
  $previous = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    $output = @(& yc $YcArgs 2>&1 | ForEach-Object { "$_" })
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
  }
  if ($code -ne 0) { throw (($output -join "`n").Trim()) }
  return $output
}

# Пробный вызов: ответ «не найдено» от yc — обычный результат, а не повод
# остановить скрипт. При $ErrorActionPreference = "Stop" вывод yc в stderr
# иначе превращается в исключение.
function TryYc {
  param([string[]]$YcArgs)
  $previous = $ErrorActionPreference
  $ErrorActionPreference = "SilentlyContinue"
  try {
    return & yc $YcArgs 2>$null
  } finally {
    $ErrorActionPreference = $previous
  }
}

if (-not (Get-Command yc -ErrorAction SilentlyContinue)) {
  throw "yc CLI not found. Install it and run 'yc init' first."
}
if (-not (Get-Command tar -ErrorAction SilentlyContinue)) {
  throw "tar not found. Windows 10+ includes tar.exe."
}

if (-not $FolderId) {
  $FolderId = ((InvokeYc -YcArgs @("config", "get", "folder-id")) | Out-String).Trim()
}
if (-not $FolderId) { throw "Folder id is empty. Run 'yc config set folder-id <id>'." }

# Настройки живой функции. При повторном деплое берём их оттуда: секрет не
# нужно вводить заново, а бакет не переедет на новый по ошибке. Имя бакета по
# умолчанию собиралось из folder-id, но рабочий бакет создан из cloud-id —
# запуск «как есть» молча переключал клубный пробег на пустой бакет.
$currentEnv = @{}
$existingVersions = TryYc -YcArgs @(
  "serverless", "function", "version", "list",
  "--function-name", $FunctionName, "--format", "json"
)
if ($LASTEXITCODE -eq 0 -and $existingVersions) {
  $activeVersion = (($existingVersions | Out-String | ConvertFrom-Json) |
    Where-Object { $_.status -eq 'ACTIVE' } | Select-Object -First 1)
  if ($activeVersion -and $activeVersion.environment) {
    $activeVersion.environment.PSObject.Properties | ForEach-Object {
      $currentEnv[$_.Name] = $_.Value
    }
  }
}

if (-not $Secret) { $Secret = $currentEnv['VK_APP_SECRET'] }
if (-not $Secret) { $Secret = Read-Host "Paste the VK app secure key" }
if (-not $Secret) { throw "VK secure key is required." }

if (-not $BucketName) { $BucketName = $currentEnv['CLUB_BUCKET'] }
if (-not $BucketName) { $BucketName = "club-stats-data-$FolderId" }
Write-Host "bucket: $BucketName"

$backendDir = $PSScriptRoot
$repoRoot = Split-Path -Parent (Split-Path -Parent $backendDir)
Set-Location $repoRoot

Step "1/5 Service account"
$saJson = TryYc -YcArgs @("iam", "service-account", "get", $ServiceAccountName, "--format", "json")
if ($LASTEXITCODE -ne 0) {
  InvokeYc -YcArgs @("iam", "service-account", "create", "--name", $ServiceAccountName) | Out-Null
  $saJson = InvokeYc -YcArgs @("iam", "service-account", "get", $ServiceAccountName, "--format", "json")
}
$serviceAccountId = ($saJson | Out-String | ConvertFrom-Json).id
if (-not $serviceAccountId) { throw "Cannot read the service account id." }
Write-Host "id: $serviceAccountId"

Step "2/5 Roles"
InvokeYc -YcArgs @("resource-manager", "folder", "add-access-binding", $FolderId, "--role", "storage.editor", "--subject", "serviceAccount:$serviceAccountId") | Out-Null
InvokeYc -YcArgs @("resource-manager", "folder", "add-access-binding", $FolderId, "--role", "functions.functionInvoker", "--subject", "serviceAccount:$serviceAccountId") | Out-Null
Write-Host "storage.editor and functions.functionInvoker granted"

Step "3/5 Bucket"
$bucketJson = TryYc -YcArgs @("storage", "bucket", "get", "--name", $BucketName, "--format", "json")
if ($LASTEXITCODE -ne 0) {
  InvokeYc -YcArgs @("storage", "bucket", "create", "--name", $BucketName, "--folder-id", $FolderId) | Out-Null
}
Write-Host "bucket: $BucketName"

Step "4/5 Function archive"
Push-Location $backendDir
try {
  if (Test-Path "club.zip") { Remove-Item "club.zip" -Force }
  tar -a -c -f club.zip index.js auth.js storage.js events.js
} finally {
  Pop-Location
}
$zipPath = Join-Path $backendDir "club.zip"
Write-Host "archive: $zipPath"

Step "5/5 Function version"
$fnJson = TryYc -YcArgs @("serverless", "function", "get", $FunctionName, "--format", "json")
if ($LASTEXITCODE -ne 0) {
  InvokeYc -YcArgs @("serverless", "function", "create", "--name", $FunctionName) | Out-Null
}
$envLine = "VK_APP_SECRET=$Secret,CLUB_BUCKET=$BucketName"
$versionArgs = @(
  "serverless", "function", "version", "create",
  "--function-name", $FunctionName,
  "--runtime", "nodejs18",
  "--entrypoint", "index.handler",
  "--memory", "256MB",
  "--execution-timeout", "15s",
  "--service-account-id", $serviceAccountId,
  "--source-path", $zipPath,
  "--environment", $envLine
)
InvokeYc -YcArgs $versionArgs | Out-Null
InvokeYc -YcArgs @("serverless", "function", "allow-unauthenticated-invoke", $FunctionName) | Out-Null

$fn = (InvokeYc -YcArgs @("serverless", "function", "get", $FunctionName, "--format", "json")) | Out-String | ConvertFrom-Json
$url = $fn.http_invoke_url
if (-not $url) { throw "Cannot read the function URL." }

Write-Host ""
Write-Host "Done. Function URL:" -ForegroundColor Green
Write-Host "  $url" -ForegroundColor Yellow
Write-Host ""
try {
  $month = Get-Date -Format 'yyyy-MM'
  $check = Invoke-RestMethod -Uri "$url`?month=$month" -TimeoutSec 20
  Write-Host ($check | ConvertTo-Json -Compress)
  $events = Invoke-RestMethod -Uri "$url`?action=events&days=2" -TimeoutSec 20
  Write-Host ($events | ConvertTo-Json -Compress)
} catch {
  Write-Host "check failed: $($_.Exception.Message)" -ForegroundColor Yellow
}
Write-Host ""
Write-Host "Next:"
Write-Host "1. GitHub -> Settings -> Secrets and variables -> Actions -> Variables"
Write-Host "2. Add VITE_CLUB_API_URL = $url"
Write-Host "3. Push to main; Pages rebuilds and the club block appears."
