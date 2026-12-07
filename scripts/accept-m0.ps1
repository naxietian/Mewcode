# 阶段 0 验收（只读检查，不改任何文件）
# 用法： powershell -ExecutionPolicy Bypass -File scripts/accept-m0.ps1

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$fail = 0

function Step($name, [scriptblock]$check) {
    Write-Host "== $name" -ForegroundColor Cyan
    $msg = & $check
    if ($LASTEXITCODE -ne 0 -and $LASTEXITCODE -ne $null) { $script:fail++ }
    if ($msg) { Write-Host "   $msg" }
}

Step "1/5 编译与全部测试" {
    .\gradlew.bat test --console=plain -q 2>&1 | Select-String -Pattern 'FAILED|BUILD FAILED'
    if ($LASTEXITCODE -ne 0) { Write-Host "   Gradle 失败" -ForegroundColor Red; return "FAIL" }
    return "ok"
}

Step "2/5 禁止 0.0.0.0 监听（transport.md §7）" {
    $hit = Select-String -Path 'src/main/java/com/mewcode/remote/*.java' -Pattern 'start\("0\.0\.0\.0"' -SimpleMatch
    if ($hit) { $script:fail++; return "FAIL: $($hit.Line)" }
    return "ok"
}

Step "3/5 生产代码不出现前端端口硬编码（frontend/ 目录未被后端引用）" {
    $hit = Select-String -Path 'src/main/java/**/*.java' -Pattern 'localhost:51\d\d'
    if ($hit) { $script:fail++; return "FAIL: $($hit[0].Path):$($hit[0].LineNumber)" }
    return "ok"
}

Step "4/5 协议文件齐全" {
    $missing = @()
    foreach ($f in @('docs/02-protocol/events.md', 'docs/02-protocol/transport.md',
                     'src/main/java/com/mewcode/remote/protocol/EventEnvelope.java',
                     'src/main/java/com/mewcode/remote/protocol/EventCodec.java',
                     'src/main/java/com/mewcode/remote/protocol/SseHub.java',
                     'src/main/java/com/mewcode/remote/protocol/ApprovalRegistry.java',
                     'src/main/java/com/mewcode/remote/protocol/ServerToken.java')) {
        if (-not (Test-Path $f)) { $missing += $f }
    }
    if ($missing.Count -gt 0) { $script:fail++; return "FAIL: 缺 $($missing -join ', ')" }
    return "ok"
}

Step "5/5 测试覆盖 6 个协议测试类" {
    $classes = @('EventCodecTest', 'EventRingBufferTest', 'SseHubTest', 'EventMappingTest',
                 'NewEventMappingTest', 'ApprovalRegistryTest', 'ServerTokenTest', 'ContractSnapshotTest')
    $files = Get-ChildItem 'src/test/java/com/mewcode/remote/protocol' -Filter '*Test.java' | Select-Object -ExpandProperty BaseName
    $missing = $classes | Where-Object { $files -notcontains $_ }
    if ($missing) { $script:fail++; return "FAIL: 缺 $($missing -join ', ')" }
    return "ok"
}

Write-Host ""
if ($fail -eq 0) {
    Write-Host "阶段 0 验收：全部通过" -ForegroundColor Green
    exit 0
} else {
    Write-Host "阶段 0 验收：$fail 项失败" -ForegroundColor Red
    exit 1
}