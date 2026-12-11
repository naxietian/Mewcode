# 阶段 1 验收（自动部分，只读检查 + 临时起服务）
# 用法： pwsh -File scripts/accept-m1.ps1
# 必须用 pwsh 7；Windows PowerShell 5.1 按 ANSI 解码中文会报语法错（与 accept-m0 同因）。

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$fail = 0
$port = 5210 + (Get-Random -Minimum 0 -Maximum 40)
$base = "http://127.0.0.1:$port"
$proc = $null

function Step($name, [scriptblock]$check) {
    Write-Host "== $name" -ForegroundColor Cyan
    try {
        $msg = & $check
        if ($msg) { Write-Host "   $msg" }
    } catch {
        $script:fail++
        Write-Host "   FAIL: 脚本异常 $_" -ForegroundColor Red
    }
}

try {
    Step "1/7 前端：单元测试 + 类型检查 + 生产构建" {
        Push-Location frontend
        $out = (npx vitest run 2>&1 | Out-String)
        if ($LASTEXITCODE -ne 0) { Pop-Location; $script:fail++; return "FAIL: vitest`n$out" }
        Write-Host "   " + (($out -split "`n") | Where-Object { $_ -match 'Tests\s+\d+ passed' } | Select-Object -Last 1)
        $tsc = (npx tsc --noEmit 2>&1 | Out-String)
        if ($LASTEXITCODE -ne 0) { Pop-Location; $script:fail++; return "FAIL: tsc`n$tsc" }
        $build = (npm run build 2>&1 | Out-String)
        Pop-Location
        if ($LASTEXITCODE -ne 0) { $script:fail++; return "FAIL: build`n$build" }
        return "ok"
    }

    Step "2/7 1000 块渲染烟测（N3 近似，真帧率看 checklist AC8）" {
        Push-Location frontend
        $out = (npx vitest run src/perf 2>&1 | Out-String)
        Pop-Location
        if ($LASTEXITCODE -ne 0) { $script:fail++; return "FAIL`n$out" }
        return (($out -split "`n") | Where-Object { $_ -match '\[perf\]' } | Select-Object -First 1).Trim()
    }

    Step "3/7 后端全量测试" {
        $out = (.\gradlew.bat test --console=plain -q 2>&1 | Out-String)
        if ($LASTEXITCODE -ne 0) { $script:fail++; return "FAIL`n$out" }
        return "ok"
    }

    Step "4/7 打包产物包含 web/ 与 SPA 入口" {
        $out = (.\gradlew.bat shadowJar --console=plain -q 2>&1 | Out-String)
        if ($LASTEXITCODE -ne 0) { $script:fail++; return "FAIL: shadowJar`n$out" }
        $entries = (& jar tf build\libs\mewcode.jar | Out-String)
        if ($entries -notmatch 'web/index\.html') { $script:fail++; return "FAIL: jar 缺 web/index.html" }
        if ($entries -notmatch 'web/assets/index-.*\.js') { $script:fail++; return "FAIL: jar 缺 web/assets/*.js" }
        return "ok"
    }

    Step "5/7 起服务：静态页 + 鉴权 + SSE 补发/缺口" {
        $log = Join-Path $env:TEMP 'mew-accept-m1.log'
        Remove-Item $log, "$log.err" -ErrorAction SilentlyContinue
        $script:proc = Start-Process -FilePath java -ArgumentList '-jar', 'build\libs\mewcode.jar', "--remote=:$port" `
            -RedirectStandardOutput $log -RedirectStandardError "$log.err" -PassThru
        $script:token = $null
        for ($i = 0; $i -lt 60; $i++) {
            Start-Sleep -Milliseconds 500
            if (Test-Path $log) {
                $raw = Get-Content $log -Raw -ErrorAction SilentlyContinue
                if ($raw) {
                    $m = [regex]::Match($raw, 'Bearer \.\.\.\): ([0-9a-f]{32})')
                    if ($m.Success) { $script:token = $m.Groups[1].Value; break }
                }
            }
        }
        if (-not $script:token) { $script:fail++; return "FAIL: 服务未在 30 秒内打印 token，看 $log" }
        Write-Host "   token=$($script:token.Substring(0,8))… port=$port"

        $r = Invoke-WebRequest "$base/healthz" -SkipHttpErrorCheck
        if ($r.StatusCode -ne 200) { $script:fail++; return "FAIL: /healthz $($r.StatusCode)" }
        $r = Invoke-WebRequest "$base/" -SkipHttpErrorCheck
        if ($r.StatusCode -ne 200 -or $r.Content -notmatch 'id="root"') { $script:fail++; return "FAIL: / 未返回 SPA 入口" }
        $js = [regex]::Match($r.Content, 'src="(/assets/[^"]+)"').Groups[1].Value
        $r = Invoke-WebRequest "$base$js" -SkipHttpErrorCheck
        if ($r.StatusCode -ne 200) { $script:fail++; return "FAIL: $js $($r.StatusCode)" }
        $r = Invoke-WebRequest "$base/sessions" -SkipHttpErrorCheck
        if ($r.StatusCode -ne 401) { $script:fail++; return "FAIL: 无令牌 /sessions 应为 401，实际 $($r.StatusCode)" }
        $auth = @{ Authorization = "Bearer $script:token" }
        $r = Invoke-WebRequest "$base/sessions" -Headers $auth -SkipHttpErrorCheck
        if ($r.StatusCode -ne 200 -or $r.Content -notmatch 'sessionId') { $script:fail++; return "FAIL: 带令牌 /sessions 异常" }
        $r = Invoke-WebRequest "$base/approvals" -Headers $auth -SkipHttpErrorCheck
        if ($r.StatusCode -ne 200 -or $r.Content -notmatch 'pending') { $script:fail++; return "FAIL: /approvals 异常" }

        # Last-Event-ID 补发：从 1 开始应收到后续帧
        $replay = (& curl.exe -s -N --max-time 3 -H "Authorization: Bearer $script:token" -H "Last-Event-ID: 1" "$base/events" 2>$null | Out-String)
        if ($replay -notmatch '"type":"connected"') { $script:fail++; return "FAIL: SSE 补发没收到 connected 帧`n$replay" }
        # 缺口：上报一个未来 seq，应收到 resync_required
        $gap = (& curl.exe -s -N --max-time 3 -H "Authorization: Bearer $script:token" -H "Last-Event-ID: 999999" "$base/events" 2>$null | Out-String)
        if ($gap -notmatch 'resync_required') { $script:fail++; return "FAIL: 缺口未下发 resync_required`n$gap" }
        return "ok"
    }

    Step "6/7 上行链路：POST /messages 后 SSE 有下行帧" {
        $auth = @{ Authorization = "Bearer $script:token" }
        $body = @{ content = '你好' } | ConvertTo-Json -Compress
        $r = Invoke-WebRequest "$base/messages" -Method Post -Headers $auth -ContentType 'application/json' -Body $body -SkipHttpErrorCheck
        if ($r.StatusCode -ne 202) { $script:fail++; return "FAIL: /messages $($r.StatusCode) $($r.Content)" }
        $frames = (& curl.exe -s -N --max-time 8 -H "Authorization: Bearer $script:token" -H 'Last-Event-ID: 0' "$base/events" 2>$null | Out-String)
        $types = [regex]::Matches($frames, '"type":"([a-z_]+)"') | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique
        if (-not $types) { $script:fail++; return "FAIL: 无下行帧`n$frames" }
        return "frames: $($types -join ', ')"
    }

    Step "7/7 历史回放：刷新后能按 seq 重建时间线" {
        $auth = @{ Authorization = "Bearer $script:token" }
        $sid = ((Invoke-WebRequest "$base/sessions" -Headers $auth).Content | ConvertFrom-Json)[0].sessionId
        $h = (Invoke-WebRequest "$base/sessions/$sid/messages" -Headers $auth).Content | ConvertFrom-Json
        if ($h.seq -lt 1) { $script:fail++; return "FAIL: 历史 seq=$($h.seq)" }
        if ($h.events.Count -lt 1) { $script:fail++; return "FAIL: 历史无事件" }
        $seqs = $h.events | ForEach-Object { $_.seq }
        if (($seqs | Measure-Object -Maximum).Maximum -ne $h.seq) { $script:fail++; return "FAIL: 事件 seq 与 seq 字段不一致" }
        return "session=$sid events=$($h.events.Count) latest=$($h.seq)"
    }
}
finally {
    if ($script:proc) { Stop-Process -Id $script:proc.Id -Force -ErrorAction SilentlyContinue }
}

Write-Host ""
if ($fail -eq 0) {
    Write-Host "阶段 1 自动验收：全部通过（手工项见 docs/03-frontend/checklist-v1.md）" -ForegroundColor Green
    exit 0
} else {
    Write-Host "阶段 1 自动验收：$fail 项失败" -ForegroundColor Red
    exit 1
}



