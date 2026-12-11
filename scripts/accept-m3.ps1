# 阶段 3 验收（自动部分）
# 用法： pwsh -File scripts/accept-m3.ps1 [-Release release24]
# 必须 pwsh 7（Windows PowerShell 5.1 按 ANSI 解码中文会报语法错）。
# 手工项（重启不丢、慢工具、导出、启动器）见 docs/03-frontend/checklist-m3.md。

param(
    [string]$Release = "release24"
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$fail = 0
$port = 19800 + (Get-Random -Minimum 0 -Maximum 80)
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
    Step "1/4 历史：磁盘会话出现在列表、activate 后可回放" {
        # 临时项目放在仓库 .cache 下（D 盘可写；不要放 %TEMP%，本机 ACL 有坑）
        $proj = Join-Path $root "desktop\.cache\accept-m3-$(Get-Random)"
        $sessDir = Join-Path $proj ".mewcode\sessions"
        New-Item -ItemType Directory -Force $sessDir | Out-Null
        New-Item -ItemType Directory -Force (Join-Path $proj ".mewcode") | Out-Null
        @"
providers:
  - name: default
    protocol: openai-compat
    base_url: 'https://api.deepseek.com/v1'
    api_key: 'sk-accept-not-real'
    model: 'deepseek-chat'
"@ | Set-Content -Path (Join-Path $proj ".mewcode\config.yaml") -Encoding utf8

        $sid = "20260101-000000-m3t1"
        $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $lines = @(
            (@{ role = "user"; content = "第一条消息：苹果"; ts = $now - 2000 } | ConvertTo-Json -Compress),
            (@{ role = "assistant"; content = "收到：香蕉"; ts = $now - 1000 } | ConvertTo-Json -Compress)
        )
        Set-Content -Path (Join-Path $sessDir "$sid.jsonl") -Value $lines -Encoding utf8

        $log = Join-Path $root "desktop\.cache\accept-m3-backend.log"
        Remove-Item $log, "$log.err" -ErrorAction SilentlyContinue
        $jar = Join-Path $root "build\libs\mewcode.jar"
        if (-not (Test-Path $jar)) {
            $script:fail++
            return "FAIL: 缺 $jar（先 gradlew.bat shadowJar）"
        }
        # 后端以 cwd 为项目目录（Java 侧统一用 user.dir），所以 WorkingDirectory 必须指到临时项目
        $script:proc = Start-Process -FilePath java -ArgumentList '-jar', $jar, "--remote=:$port" `
            -WorkingDirectory $proj -RedirectStandardOutput $log -RedirectStandardError "$log.err" -PassThru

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
        $auth = @{ Authorization = "Bearer $script:token" }

        $health = Invoke-WebRequest "$base/healthz" -SkipHttpErrorCheck
        if ($health.StatusCode -ne 200) { $script:fail++; return "FAIL: /healthz $($health.StatusCode)" }

        $sessions = (Invoke-WebRequest "$base/sessions" -Headers $auth -SkipHttpErrorCheck).Content | ConvertFrom-Json
        $hit = $sessions | Where-Object { $_.sessionId -eq $sid }
        if (-not $hit) { $script:fail++; return "FAIL: 列表里没有磁盘会话 $sid" }
        if ($hit.title -ne "第一条消息：苹果") { $script:fail++; return "FAIL: 标题不是首条 user 消息：$($hit.title)" }
        if ([int]$hit.messageCount -ne 2) { $script:fail++; return "FAIL: messageCount=$($hit.messageCount) 应为 2" }

        $act = Invoke-WebRequest "$base/sessions/$sid/activate" -Method Post -Headers $auth -SkipHttpErrorCheck
        if ($act.StatusCode -ne 200) { $script:fail++; return "FAIL: activate $($act.StatusCode)" }
        $actBody = $act.Content | ConvertFrom-Json
        if ($actBody.sessionId -ne $sid) { $script:fail++; return "FAIL: activate 返回的 sessionId=$($actBody.sessionId)" }

        $hist = (Invoke-WebRequest "$base/sessions/$sid/messages" -Headers $auth -SkipHttpErrorCheck).Content | ConvertFrom-Json
        if (-not $hist.events -or $hist.events.Count -lt 2) {
            $script:fail++
            return "FAIL: 回放事件数 $($hist.events.Count) < 2"
        }
        $texts = ($hist.events | ForEach-Object { $_.data.text }) -join '|'
        if ($texts -notmatch '第一条消息：苹果' -or $texts -notmatch '收到：香蕉') {
            $script:fail++
            return "FAIL: 回放内容不完整：$texts"
        }
        return "会话 $sid：标题/条数/activate/回放 全对（events=$($hist.events.Count)）"
    }

    Step "2/4 流式：ToolOutput / Executor / BashTool 单测" {
        $out = (.\gradlew.bat test --offline --console=plain -q --tests "com.mewcode.tool.ToolOutputTest" --tests "com.mewcode.agent.StreamingExecutorTest" --tests "com.mewcode.tool.impl.BashToolTest" 2>&1 | Out-String)
        if ($LASTEXITCODE -ne 0) { $script:fail++; return "FAIL`n$out" }
        return "ok"
    }

    Step "3/4 启动器：脚本规则与打包产物" {
        $cmdPath = Join-Path $root "desktop\scripts\双击这里启动-mewcode.cmd"
        if (-not (Test-Path $cmdPath)) { $script:fail++; return "FAIL: 缺启动器脚本" }
        $bytes = [System.IO.File]::ReadAllBytes($cmdPath)
        if (@($bytes | Where-Object { $_ -gt 127 }).Count -gt 0) { $script:fail++; return "FAIL: 启动器含非 ASCII" }
        $txt = Get-Content $cmdPath -Raw
        foreach ($code in @('-2147483645', '2147483651', '-1073741819', '3221225477')) {
            if ($txt -notmatch [regex]::Escape($code)) { $script:fail++; return "FAIL: 启动器缺退出码 $code" }
        }
        if ($txt -notmatch 'MEWCODE_FORCE_SANDBOX_FAIL') { $script:fail++; return "FAIL: 缺测试钩子 MEWCODE_FORCE_SANDBOX_FAIL" }
        $unpacked = Join-Path $root "desktop\$Release\win-unpacked"
        if (Test-Path $unpacked) {
            if (-not (Test-Path (Join-Path $unpacked '启动-mewcode.cmd'))) { $script:fail++; return "FAIL: $Release 未带启动器" }
            return "启动器规则 OK；$Release 已带启动器"
        }
        return "启动器规则 OK（$Release 不存在，跳过产物检查）"
    }

    Step "4/4 回归：前端 + 后端全量" {
        Push-Location frontend
        $out = (npx vitest run 2>&1 | Out-String)
        $code = $LASTEXITCODE
        Pop-Location
        if ($code -ne 0) { $script:fail++; return "FAIL: 前端 vitest`n$out" }
        $out2 = (.\gradlew.bat test --offline --console=plain -q 2>&1 | Out-String)
        if ($LASTEXITCODE -ne 0) { $script:fail++; return "FAIL: 后端`n$out2" }
        return "前端/后端全绿"
    }
}
finally {
    if ($script:proc -and -not $script:proc.HasExited) {
        taskkill /PID $script:proc.Id /T /F 2>&1 | Out-Null
    }
    Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -like '*mewcode.jar*' -and $_.CommandLine -like "*:$port*" } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

Write-Host ""
if ($fail -eq 0) {
    Write-Host "PASS 4/4" -ForegroundColor Green
    exit 0
} else {
    Write-Host "FAIL 项：$fail" -ForegroundColor Red
    exit 1
}