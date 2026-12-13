# 阶段 4 验收脚本（accept-m4.ps1）
# 用法：
#   pwsh -NoProfile -File scripts/accept-m4.ps1                  # 无证书路径（默认）
#   pwsh -NoProfile -File scripts/accept-m4.ps1 -Signature valid # 有自签证书路径
# 退出码：0 = 6/6 PASS；非 0 = 失败（看最后一行）
param([ValidateSet('skipped','valid')][string]$Signature = 'skipped')

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$failed = 0
$env:TEMP = Join-Path $root '.cache\tmp'
$env:TMP = $env:TEMP   # NSIS/makensis 的 GetTempPath 先看 TMP；只设 TEMP 时 !tempfile 会失败
$env:ELECTRON_CACHE = Join-Path $root '.cache\electron'
$env:ELECTRON_BUILDER_CACHE = Join-Path $root '.cache\eb'
New-Item -ItemType Directory -Force -Path $env:TEMP, $env:ELECTRON_CACHE, $env:ELECTRON_BUILDER_CACHE | Out-Null

function Step([string]$name, [scriptblock]$body) {
  Write-Host "`n== $name =="
  try { & $body } catch { Write-Host "FAIL: $name -> $($_.Exception.Message)"; $script:failed++; return }
}

# 1. 后端构建
Step '1/6 后端构建 shadowJar' {
  & .\gradlew.bat shadowJar --console=plain 2>&1 | Select-Object -Last 3
  if ($LASTEXITCODE -ne 0) { throw "gradle exit $LASTEXITCODE" }
  $jar = Get-Item 'build\libs\mewcode.jar'
  if ($jar.Length -lt 60MB) { throw "jar 过小: $($jar.Length)" }
  Write-Host "jar = $($jar.FullName) ($([math]::Round($jar.Length/1MB))MB)"
}

# 2. 后端单测
Step '2/6 后端测试（gradle test）' {
  & .\gradlew.bat test --console=plain 2>&1 | Select-Object -Last 3
  if ($LASTEXITCODE -ne 0) { throw "gradle test exit $LASTEXITCODE" }
  Write-Host 'backend tests OK'
}

# 3. 前端类型检查 + 单测
Step '3/6 前端 tsc + vitest' {
  Push-Location frontend
  try {
    npx tsc --noEmit
    if ($LASTEXITCODE -ne 0) { throw "tsc exit $LASTEXITCODE" }
    npx vitest run 2>&1 | Select-Object -Last 4
    if ($LASTEXITCODE -ne 0) { throw "vitest exit $LASTEXITCODE" }
    Write-Host 'frontend tests OK'
  } finally { Pop-Location }
}

# 4. 桌面壳测试
Step '4/6 桌面壳测试（signing/observe/ipc）' {
  Push-Location desktop
  try {
    npm test 2>&1 | Select-Object -Last 4
    if ($LASTEXITCODE -ne 0) { throw "desktop tests exit $LASTEXITCODE" }
    Write-Host 'desktop tests OK'
  } finally { Pop-Location }
}

# 5. 真机协议冒烟：SSE 主路 + 会话观察路 + 未知会话 404
Step '5/6 真机 SSE（主路/观察路/404）' {
  $port = 19050 + (Get-Random -Maximum 200)
  $log = Join-Path $root ".cache\accept-m4-$port.log"
  $p = Start-Process -FilePath 'java' -ArgumentList '-jar','build\libs\mewcode.jar',"--remote=$port" -WorkingDirectory $root -RedirectStandardOutput $log -RedirectStandardError "$log.err" -WindowStyle Hidden -PassThru
  try {
    $deadline = (Get-Date).AddSeconds(40)
    $token = $null
    while (-not $token -and (Get-Date) -lt $deadline) {
      Start-Sleep -Milliseconds 500
      $line = Select-String -Path $log -Pattern 'Remote UI' -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($line) { $token = ([regex]::Match($line.Line, 'token=([0-9a-f]+)')).Groups[1].Value }
    }
    if (-not $token) { throw '未拿到 token（后端没起来）' }
    $h = @{ Authorization = "Bearer $token" }
    $health = (curl.exe -s -o NUL -w '%{http_code}' "http://127.0.0.1:$port/healthz")
    if ($health -ne '200') { throw "healthz=$health" }
    $index = (curl.exe -s -o NUL -w '%{http_code}' "http://127.0.0.1:$port/?token=$token")
    if ($index -ne '200') { throw "index=$index" }
    $notFound = (curl.exe -s -o NUL -w '%{http_code}' -H "Authorization: Bearer $token" "http://127.0.0.1:$port/events?session=nope")
    if ($notFound -ne '404') { throw "unknown session=$notFound" }
    $sessions = curl.exe -s -H "Authorization: Bearer $token" "http://127.0.0.1:$port/sessions" | ConvertFrom-Json
    $sid = $sessions[0].sessionId
    if (-not $sid) { throw '没有会话可观察' }
    $frame = (curl.exe -s -N --max-time 3 -H "Authorization: Bearer $token" "http://127.0.0.1:$port/events?session=$sid" 2>&1 | Select-Object -First 3) -join "`n"
    if ($frame -notmatch 'event: connected') { throw "观察路未收到 connected: $frame" }
    if ($frame -notmatch ('"sessionId":"' + $sid + '"')) { throw "观察路 sessionId 不符: $frame" }
    Write-Host "SSE 主路/观察路/404 OK（session=$sid）"
  } finally {
    if ($p -and -not $p.HasExited) { Stop-Process -Id $p.Id -Force }
  }
}

# 6. 签名路径 + 打包
Step "6/6 打包（Signature=$Signature）" {
  if ($Signature -eq 'valid') {
    $cert = Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert | Select-Object -First 1
    if (-not $cert) { throw '本机没有代码签名证书，-Signature valid 需要先造自签证书（见 docs/03-frontend/signing.md）' }
    $env:CSC_LINK = $cert.Thumbprint
  }
  Push-Location desktop
  try {
    npm run dist 2>&1 | Select-Object -Last 6
    if ($LASTEXITCODE -ne 0) { throw "dist exit $LASTEXITCODE" }
  } finally { Pop-Location }
  $setup = Get-ChildItem 'desktop\release' -Filter '*.exe' | Where-Object { $_.Name -notmatch 'blockmap' } | Select-Object -First 1
  if (-not $setup -or $setup.Length -lt 100MB) { throw "安装包缺失或过小: $($setup.FullName)" }
  Write-Host "setup = $($setup.FullName) ($([math]::Round($setup.Length/1MB))MB)"
  if ($Signature -eq 'skipped') {
    $skip = Get-ChildItem 'desktop\release' -Filter 'signing-skipped.txt' -Recurse | Select-Object -First 1
    if (-not $skip) { throw '缺少 signing-skipped.txt' }
    Write-Host '签名跳过标记 OK'
  } else {
    & .\scripts\verify-signature.ps1 -Expect Valid
    if ($LASTEXITCODE -ne 0) { throw 'verify-signature 未通过' }
  }
}

Write-Host "`n========================"
if ($failed -eq 0) { Write-Host 'accept-m4：6/6 PASS'; exit 0 } else { Write-Host "accept-m4：$failed 项 FAIL"; exit 1 }
