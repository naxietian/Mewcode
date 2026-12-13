# 阶段 4 C 段真机冒烟：/terminal 起真实 shell、回显、切走再切回缓冲仍在、退出不留孤儿进程。
# WS 客户端用 scripts/term-smoke.mjs（Node 内置 WebSocket，行为与浏览器一致；
# PowerShell 的 ClientWebSocket 会在收到 ready 后自行关连接，不适合当验收工具）。
# 用法：pwsh -NoProfile -File scripts\smoke-terminal.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$Port = 18000 + (Get-Random -Maximum 1000)
$jar = Join-Path $root 'build\libs\mewcode.jar'
$log = Join-Path $root 'build\terminal-smoke.log'
$err = Join-Path $root 'build\terminal-smoke.err.log'
Remove-Item $log, $err -Force -ErrorAction SilentlyContinue

$java = Start-Process -FilePath 'java' -ArgumentList @('-jar', $jar, "--remote=:$Port") -WorkingDirectory $root -RedirectStandardOutput $log -RedirectStandardError $err -PassThru -WindowStyle Hidden
$exitCode = 0
try {
    $token = $null
    for ($i = 0; $i -lt 120 -and -not $token; $i++) {
        Start-Sleep -Milliseconds 500
        if (Test-Path $log) {
            $hit = Select-String -Path $log -Pattern 'Access token.*: (\w+)' | Select-Object -First 1
            if ($hit) { $token = $hit.Matches[0].Groups[1].Value }
        }
    }
    if (-not $token) { throw "服务端 60s 内没打出 token：$(Get-Content $log -Raw)" }
    Write-Host "STEP 1 服务端就绪 port=$Port"

    Push-Location $root
    try {
        node scripts\term-smoke.mjs $Port $token
        $exitCode = $LASTEXITCODE
    } finally {
        Pop-Location
    }
    if ($exitCode -ne 0) { throw 'SMOKE FAIL：终端帧验收未通过（见上方输出）' }
}
catch {
    Write-Host "SMOKE FAIL：$($_.Exception.Message)" -ForegroundColor Red
    $exitCode = 1
}
finally {
    if ($java -and -not $java.HasExited) {
        # 与桌面壳的 stopBackend 一致：tree-kill（否则 JVM 被强杀时 ConPTY 的 shell 会成孤儿）
        & taskkill /PID $java.Id /T /F 2>$null | Out-Null
        $java.WaitForExit(5000) | Out-Null
    }
    Start-Sleep -Milliseconds 1200
    # 递归找全部后代，确认没有 shell 被留成孤儿（C3 的"退出回收"）
    $descendants = @()
    $frontier = @($java.Id)
    while ($frontier.Count -gt 0) {
        $next = @()
        foreach ($procId in $frontier) {
            $kids = Get-CimInstance Win32_Process -Filter "ParentProcessId=$procId" -ErrorAction SilentlyContinue
            foreach ($kid in $kids) { $descendants += $kid; $next += $kid.ProcessId }
        }
        $frontier = $next
    }
    $shells = $descendants | Where-Object { $_.Name -match '^(pwsh|powershell|cmd|bash|wsl)\.exe$' }
    if ($shells) {
        Write-Host "WARN 残留 shell 进程 $($shells.Count) 个（已强杀）" -ForegroundColor Yellow
        $shells | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
        $exitCode = 1
    } else {
        Write-Host "STEP 5 退出后无残留 shell 进程"
    }
    exit $exitCode
}
