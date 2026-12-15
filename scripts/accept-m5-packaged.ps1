# 阶段 5（m5）打包产物冒烟：accept-m5-packaged.ps1
# 不测源码，测「最终发出去的包」：用包内内置 JRE 启动包内内置 jar，验 v1.4 REST 端点。
#
# 用法（仓库根目录）：
#   pwsh -NoProfile -File scripts\accept-m5-packaged.ps1
#   pwsh -NoProfile -File scripts\accept-m5-packaged.ps1 -UnpackedDir D:\somewhere\mewcode-0.1.1-win-unpacked
#   pwsh -NoProfile -File scripts\accept-m5-packaged.ps1 -WorkDir D:\my-project   # 指定含 .mewcode\config.yaml 的目录
#
# 退出码：0 = 5/5 PASS；非 0 = 失败（看最后一行）
#
# 断言（与 accept-m5.ps1 同口径，但跑的是包内 jar）：
#   GET  /healthz                          → 200
#   GET  /sessions/{id}/checkpoints        → 200 {"checkpoints":[...]}
#   GET  /sessions/{id}/usage              → 200 或 404（老会话无 sidecar 也接受）
#   GET  /search?q=<非空>                  → 200 {"results":[...]}
#   POST /sessions/{id}/rewind {id,mode}   → 不存在 id → 410 {"error":"snapshot_expired"}

param(
  [string]$UnpackedDir = "",
  [string]$WorkDir = "",
  [int]$Port = 0
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $UnpackedDir) {
  # 默认优先用最新归档里的已解压目录（release32 → release31），其次用打包刚产出的 win-unpacked
  $candidates = @(
    (Join-Path $root 'desktop\release32\mewcode-0.1.1-win-unpacked'),
    (Join-Path $root 'desktop\release31\mewcode-0.1.1-win-unpacked'),
    (Join-Path $root 'desktop\release31\win-unpacked'),
    (Join-Path $root 'desktop\release\win-unpacked')
  )
  foreach ($dir in $candidates) { if (Test-Path -LiteralPath (Join-Path $dir 'resources\mewcode.jar')) { $UnpackedDir = $dir; break } }
  if (-not $UnpackedDir) { $UnpackedDir = $candidates[0] }
}
if (-not $WorkDir) { $WorkDir = $root }
if ($Port -le 0) { $Port = 19400 + (Get-Random -Maximum 300) }

$java = Join-Path $UnpackedDir 'resources\runtime\bin\java.exe'
$jar = Join-Path $UnpackedDir 'resources\mewcode.jar'
if (-not (Test-Path -LiteralPath $java)) { throw "找不到内置 java: $java（先解压 release31 的 win-unpacked.zip）" }
if (-not (Test-Path -LiteralPath $jar)) { throw "找不到内置 jar: $jar" }
if (-not (Test-Path -LiteralPath (Join-Path $WorkDir '.mewcode\config.yaml'))) {
  throw "工作目录没有 .mewcode\config.yaml: $WorkDir（用 -WorkDir 指到配置所在的工程目录）"
}

$bodyFile = Join-Path $root '.cache\accept-m5-packaged-body.json'
$reqFile = Join-Path $root '.cache\accept-m5-packaged-req.json'
New-Item -ItemType Directory -Force -Path (Join-Path $root '.cache') | Out-Null
$log = Join-Path $root ".cache\accept-m5-packaged-$Port.log"
$failed = 0

function Read-Utf8([string]$path) {
  if (-not (Test-Path -LiteralPath $path)) { return '' }
  return [System.IO.File]::ReadAllText($path, [System.Text.Encoding]::UTF8)
}

function Step([string]$name, [scriptblock]$body) {
  Write-Host "`n== $name =="
  try { & $body } catch { Write-Host "FAIL: $name -> $($_.Exception.Message)"; $script:failed++ }
}

function Get([string]$label, [string]$url, [string]$expected) {
  $code = ([string](& curl.exe -s -o $script:bodyFile -w '%{http_code}' --max-time 15 -H "Authorization: Bearer $script:token" $url)).Trim()
  if ($code -ne $expected) { throw "$label 期望 $expected，实际 $code（body: $(Read-Utf8 $script:bodyFile)）" }
  Write-Host "PASS $label → $code"
  return (Read-Utf8 $script:bodyFile)
}

Write-Host "打包产物: $UnpackedDir"
Write-Host "工作目录: $WorkDir"
$proc = Start-Process -FilePath $java -ArgumentList '-jar', $jar, "--remote=$Port" -WorkingDirectory $WorkDir -RedirectStandardOutput $log -RedirectStandardError "$log.err" -WindowStyle Hidden -PassThru

try {
  Step '0/5 内置 JRE + 内置 jar 启动并拿 token' {
    $script:token = $null
    $deadline = (Get-Date).AddSeconds(40)
    while (-not $script:token -and (Get-Date) -lt $deadline) {
      Start-Sleep -Milliseconds 500
      $line = Select-String -Path $log -Pattern 'Remote UI' -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($line) { $script:token = ([regex]::Match($line.Line, 'token=([0-9a-f]+)')).Groups[1].Value }
    }
    if (-not $script:token) {
      $err = Read-Utf8 "$log.err"
      throw "包内后端没起来（检查 $log 与 $log.err）$err"
    }
    Write-Host "token OK，port=$Port"
  }

  Step '1/5 GET /healthz（期望 200）' {
    $h = ([string](& curl.exe -s -o NUL -w '%{http_code}' --max-time 10 "http://127.0.0.1:$Port/healthz")).Trim()
    if ($h -ne '200') { throw "healthz=$h" }
    Write-Host 'PASS healthz → 200'
  }

  Step '2/5 取会话 + GET /checkpoints（期望 200）' {
    $raw = & curl.exe -s --max-time 10 -H "Authorization: Bearer $script:token" "http://127.0.0.1:$Port/sessions"
    $parsed = $raw | ConvertFrom-Json
    if ($parsed -is [array]) { $arr = @($parsed) }
    elseif ($parsed -and $null -ne $parsed.sessions) { $arr = @($parsed.sessions) }
    else { $arr = @($parsed) }
    $arr = @($arr | Where-Object { $_ })
    $cur = @($arr | Where-Object { $_.current } | Select-Object -First 1)
    if (-not $cur) { $cur = @($arr | Select-Object -First 1) }
    if (-not $cur -or -not $cur.sessionId) { throw '打包版没有会话，无法验证 rewind' }
    $script:sid = $cur.sessionId
    Write-Host "session = $($script:sid)"
    $cj = (Get 'GET /sessions/{id}/checkpoints' "http://127.0.0.1:$Port/sessions/$($script:sid)/checkpoints" '200') | ConvertFrom-Json
    if ($null -eq $cj.checkpoints) { throw '响应缺少 checkpoints 字段' }
    Write-Host "checkpoints = $(@($cj.checkpoints).Count) 个"
  }

  Step '3/5 GET /usage（接受 200 或 404）' {
    $args = @('-s', '-o', $script:bodyFile, '-w', '%{http_code}', '--max-time', '15',
              '-H', "Authorization: Bearer $script:token",
              "http://127.0.0.1:$Port/sessions/$($script:sid)/usage")
    $code = ([string](& curl.exe @args)).Trim()
    Write-Host "GET /usage → $code"
    if ($code -ne '200' -and $code -ne '404') { throw "usage 期望 200 或 404，实际 $code" }
    if ($code -eq '200') {
      $j = (Read-Utf8 $script:bodyFile) | ConvertFrom-Json
      if ($null -eq $j.turns -or $null -eq $j.totals) { throw 'usage 响应缺少 turns/totals' }
    }
    Write-Host "PASS usage → $code"
  }

  Step '4/5 GET /search（非空 q 期望 200）' {
    $j = (Get 'GET /search?q=mewcode' "http://127.0.0.1:$Port/search?q=mewcode" '200') | ConvertFrom-Json
    if ($null -eq $j.results) { throw '搜索响应缺少 results 字段' }
    Write-Host "results = $(@($j.results).Count) 个会话"
  }

  Step '5/5 POST /rewind 不存在 id（期望 410 snapshot_expired）' {
    [System.IO.File]::WriteAllText($reqFile, '{"id":999999,"mode":"code_and_conversation"}', (New-Object System.Text.UTF8Encoding($false)))
    $code = ([string](& curl.exe -s -o $script:bodyFile -w '%{http_code}' --max-time 15 -X POST -H "Authorization: Bearer $script:token" -H 'Content-Type: application/json' --data-binary "@$reqFile" "http://127.0.0.1:$Port/sessions/$($script:sid)/rewind")).Trim()
    $j = (Read-Utf8 $script:bodyFile) | ConvertFrom-Json
    if ($code -ne '410' -or $j.error -ne 'snapshot_expired') { throw "rewind 期望 410 snapshot_expired，实际 $code / $($j | ConvertTo-Json -Compress)" }
    Write-Host 'PASS rewind → 410 {"error":"snapshot_expired"}'
  }
}
finally {
  if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 300
  Remove-Item -LiteralPath $log, "$log.err", $bodyFile, $reqFile -Force -ErrorAction SilentlyContinue
}

Write-Host "`n========================"
if ($failed -eq 0) { Write-Host 'accept-m5-packaged：5/5 PASS'; exit 0 }
Write-Host "accept-m5-packaged：$failed 项 FAIL"
exit 1
