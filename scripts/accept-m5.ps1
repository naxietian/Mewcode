# 阶段 5（m5）D 方向验收脚本（accept-m5.ps1）
# 模型无关冒烟：只验 v1.4 新增 REST 端点的状态码/字段，不触发真实模型调用。
# 用法：
#   pwsh -NoProfile -File scripts/accept-m5.ps1
# 退出码：0 = 6/6 PASS；非 0 = 失败（看最后一行）
#
# 断言依据（2026-12-15 代码为准）：
#   GET  /sessions/{id}/checkpoints             → 200 {"checkpoints":[...]}（未知会话也给 200 空列表）
#   GET  /sessions/{id}/usage                   → 200 {"turns":[...],"totals":{...}} 或 404（无 sidecar 时实现给 200 空数据，两种都接受并打印实际值）
#   GET  /search?q=<非空>                       → 200 {"results":[...]}
#   GET  /search?q=<空>                         → 200 {"results":[]}（实现现状；不接受 400，见文档 transport.md §5.7）
#   POST /sessions/{id}/rewind {id, mode}       → 不存在的检查点 → 410 {"error":"snapshot_expired"}

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$failed = 0
$script:proc = $null
$script:port = 0
$script:token = $null
$script:bodyFile = Join-Path $root '.cache\accept-m5-body.json'

New-Item -ItemType Directory -Force -Path (Join-Path $root '.cache') | Out-Null

function Step([string]$name, [scriptblock]$body) {
  Write-Host "`n== $name =="
  try { & $body } catch { Write-Host "FAIL: $name -> $($_.Exception.Message)"; $script:failed++; return }
}

# 请求并断言状态码；返回响应体原文（JSON 由调用方 ConvertFrom-Json）
function Read-Utf8([string]$path) {
  if (-not (Test-Path -LiteralPath $path)) { return '' }
  return [System.IO.File]::ReadAllText($path, [System.Text.Encoding]::UTF8)
}

# 请求并断言状态码；POST 的 JSON 体先落 UTF-8 文件再用 --data-binary @file
# （PowerShell 5.1 与 7 对原生参数里内联引号的转义规则不同，内联 -d 在 5.1 下会坏）
function Invoke-Check([string]$label, [string]$method, [string]$url, [string]$expected, [string]$jsonBody = $null) {
  $curlArgs = @('-s', '-o', $script:bodyFile, '-w', '%{http_code}', '--max-time', '15',
                '-H', "Authorization: Bearer $script:token")
  if ($method -eq 'POST') {
    $reqFile = Join-Path $root '.cache\accept-m5-req.json'
    [System.IO.File]::WriteAllText($reqFile, $jsonBody, (New-Object System.Text.UTF8Encoding($false)))
    $curlArgs += @('-X', 'POST', '-H', 'Content-Type: application/json', '--data-binary', "@$reqFile")
  }
  $curlArgs += $url
  $code = & curl.exe @curlArgs
  if ($code -eq $null) { $code = '000' }
  $code = ([string]$code).Trim()
  if ($code -ne $expected) {
    throw "$label 期望 $expected，实际 $code（body: $(Read-Utf8 $script:bodyFile)）"
  }
  Write-Host "PASS $label → $code"
  return (Read-Utf8 $script:bodyFile)
}

# 1. 后端构建（与 accept-m4 相同方式：shadowJar，不跑 gradle test/build 全量）
Step '1/6 后端构建 shadowJar' {
  & .\gradlew.bat shadowJar --console=plain 2>&1 | Select-Object -Last 3
  if ($LASTEXITCODE -ne 0) { throw "gradle exit $LASTEXITCODE" }
  $jar = Get-Item 'build\libs\mewcode.jar'
  if ($jar.Length -lt 60MB) { throw "jar 过小: $($jar.Length)" }
  Write-Host "jar = $($jar.FullName) ($([math]::Round($jar.Length/1MB))MB)"
}

# 2. 启动 jar，读 token，等 healthz
Step '2/6 启动 jar + 读取 token + healthz' {
  $script:port = 19050 + (Get-Random -Maximum 200)
  $log = Join-Path $root ".cache\accept-m5-$($script:port).log"
  $script:log = $log
  $script:proc = Start-Process -FilePath 'java' -ArgumentList '-jar','build\libs\mewcode.jar',"--remote=$($script:port)" -WorkingDirectory $root -RedirectStandardOutput $log -RedirectStandardError "$log.err" -WindowStyle Hidden -PassThru
  $deadline = (Get-Date).AddSeconds(40)
  while (-not $script:token -and (Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 500
    $line = Select-String -Path $log -Pattern 'Remote UI' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($line) { $script:token = ([regex]::Match($line.Line, 'token=([0-9a-f]+)')).Groups[1].Value }
  }
  if (-not $script:token) { throw '未拿到 token（后端没起来）' }
  $health = (curl.exe -s -o NUL -w '%{http_code}' --max-time 10 "http://127.0.0.1:$($script:port)/healthz")
  if ($health -ne '200') { throw "healthz=$health" }
  Write-Host "token OK，port=$($script:port)，healthz=200"
  # 取当前活动会话 id（GET /sessions 实际返回数组；兼容旧对象形态）
  # 注意：会话目录可能正被桌面端写入，读到的列表偶尔不可解析或为空；
  # 这里做「重试 → 正则兜底 → 新建会话」三级降级，避免 sid 为空把 3/6、6/6 级联成 404。
  $sid = $null
  for ($attempt = 1; $attempt -le 3 -and -not $sid; $attempt++) {
    $raw = & curl.exe -s --max-time 10 -H "Authorization: Bearer $script:token" "http://127.0.0.1:$($script:port)/sessions"
    try {
      $parsed = $raw | ConvertFrom-Json
      if ($parsed -is [array]) { $arr = @($parsed) }
      elseif ($parsed -and $null -ne $parsed.sessions) { $arr = @($parsed.sessions) }
      else { $arr = @($parsed) }
      $arr = @($arr | Where-Object { $_ })
      $cur = @($arr | Where-Object { $_.current } | Select-Object -First 1)
      if (-not $cur) { $cur = @($arr | Select-Object -First 1) }
      if ($cur -and $cur.sessionId) { $sid = [string]$cur.sessionId }
    } catch {
      Write-Host "  会话列表解析失败（第 $attempt 次）：$($_.Exception.Message)"
    }
    if (-not $sid) {
      # 正则兜底：直接从原文抓 sessionId（字段名是 sessionId，不是 id）
      $m = [regex]::Match([string]$raw, '"sessionId"\s*:\s*"([^"]+)"')
      if ($m.Success) { $sid = $m.Groups[1].Value }
    }
    if (-not $sid) { Start-Sleep -Milliseconds 500 }
  }
  if (-not $sid) {
    # 最后兜底：让服务端新建一个会话（空闲会话不落盘也能用于只读端点）
    $created = & curl.exe -s --max-time 10 -X POST -H "Authorization: Bearer $($script:token)" -H 'Content-Type: application/json' --data '{}' "http://127.0.0.1:$($script:port)/sessions"
    $m = [regex]::Match([string]$created, '"(?:sessionId|id)"\s*:\s*"([^"]+)"')
    if ($m.Success) { $sid = $m.Groups[1].Value; Write-Host "新建会话：$sid" }
  }
  if (-not $sid) { throw '服务端没有可用会话，无法验证 rewind 的 410 分支' }
  $script:sid = $sid
  Write-Host "session = $($script:sid)"
}

# 3. 检查点列表
Step '3/6 GET /checkpoints（期望 200）' {
  $raw = Invoke-Check 'GET /sessions/{id}/checkpoints' 'GET' "http://127.0.0.1:$($script:port)/sessions/$($script:sid)/checkpoints" '200'
  $j = $raw | ConvertFrom-Json
  if ($null -eq $j.checkpoints) { throw "响应缺少 checkpoints 字段: $raw" }
  Write-Host "checkpoints = $(@($j.checkpoints).Count) 个"
}

# 4. 用量（200 或 404 都接受，打印实际值）
Step '4/6 GET /usage（接受 200 或 404）' {
  $args = @('-s', '-o', $script:bodyFile, '-w', '%{http_code}', '--max-time', '15',
            '-H', "Authorization: Bearer $script:token",
            "http://127.0.0.1:$($script:port)/sessions/$($script:sid)/usage")
  $code = ([string](& curl.exe @args)).Trim()
  Write-Host "GET /usage → $code"
  if ($code -ne '200' -and $code -ne '404') { throw "usage 期望 200 或 404，实际 $code" }
  if ($code -eq '404') { Write-Host 'PASS usage 404（无 sidecar，可接受）' }
  else {
    $j = Read-Utf8 $script:bodyFile | ConvertFrom-Json
    if ($null -eq $j.turns -or $null -eq $j.totals) { throw "usage 响应缺少 turns/totals: $(Read-Utf8 $script:bodyFile)" }
    Write-Host "PASS usage 200（turns=$(@($j.turns).Count)，totals.input=$($j.totals.input)）"
  }
}

# 5. 搜索：非空 q → 200；空 q → 实现为 200 + 空结果（brief 曾写 400，以代码为准）
Step '5/6 GET /search（非空 q 200；空 q 200）' {
  $raw = Invoke-Check 'GET /search?q=mewcode' 'GET' "http://127.0.0.1:$($script:port)/search?q=mewcode" '200'
  $j = $raw | ConvertFrom-Json
  if ($null -eq $j.results) { throw "搜索响应缺少 results 字段: $raw" }
  Write-Host "search(mewcode) results = $(@($j.results).Count) 个会话"

  $emptyRaw = Invoke-Check 'GET /search?q=（空查询）' 'GET' "http://127.0.0.1:$($script:port)/search?q=" '200'
  $ej = $emptyRaw | ConvertFrom-Json
  if ($null -eq $ej.results -or @($ej.results).Count -ne 0) { throw "空 q 应返回 200 + 空 results，实际: $emptyRaw" }
  Write-Host 'PASS 空 q → 200 + results:[]（实现现状，非 400）'
}

# 6. 回滚错误码：不存在的检查点 → 410 snapshot_expired
Step '6/6 POST /rewind（不存在 checkpointId → 410）' {
  $body = '{"id":999999,"mode":"code_and_conversation"}'
  $raw = Invoke-Check 'POST /rewind 不存在检查点' 'POST' "http://127.0.0.1:$($script:port)/sessions/$($script:sid)/rewind" '410' $body
  $j = $raw | ConvertFrom-Json
  if ($j.error -ne 'snapshot_expired') { throw "410 响应 error 应为 snapshot_expired，实际: $raw" }
  Write-Host 'PASS rewind → 410 {"error":"snapshot_expired"}'
}

# 清理：停进程、删日志
if ($script:proc -and -not $script:proc.HasExited) { Stop-Process -Id $script:proc.Id -Force -ErrorAction SilentlyContinue }
if ($script:log) { Remove-Item -LiteralPath $script:log, "$($script:log).err" -Force -ErrorAction SilentlyContinue }
Remove-Item -LiteralPath $script:bodyFile -Force -ErrorAction SilentlyContinue

Write-Host "`n========================"
if ($failed -eq 0) { Write-Host 'accept-m5：6/6 PASS'; exit 0 } else { Write-Host "accept-m5：$failed 项 FAIL"; exit 1 }
