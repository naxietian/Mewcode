# 阶段 2 验收（可自动部分）
# 用法： pwsh -File scripts/accept-m2.ps1 [-Release release8]
# 必须 pwsh 7；会起一次 java 后端 + 两次 mewcode.exe（单实例检查），结束会清理。
# 手工项（托盘/菜单/弹窗/安装向导）见 docs/03-frontend/checklist-m2.md。

param(
    [string]$Release = ''
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$fail = 0

function Fail($m) { $script:fail++; Write-Host "   FAIL: $m" -ForegroundColor Red }
function Ok($m) { Write-Host "   OK: $m" -ForegroundColor Green }

if (-not $Release) {
    # 按目录修改时间选最新，别用 Name 排序（release9 会排在 release11 后面）
    $Release = Get-ChildItem desktop -Directory -Filter 'release*' |
        Where-Object { Test-Path (Join-Path $_.FullName 'win-unpacked\mewcode.exe') } |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty Name
    Write-Host "自动选择最新产物：$Release" -ForegroundColor Yellow
}
$unpacked = Join-Path $root "desktop\$Release\win-unpacked"
$exe = Join-Path $unpacked 'mewcode.exe'
Write-Host "== 0/6 前置：$Release" -ForegroundColor Cyan
if (-not (Test-Path $exe)) {
    Fail "找不到 $exe"
    exit 1
}
Ok "exe 存在：$exe"

# shell 里若带 ELECTRON_RUN_AS_NODE，exe 会当 Node 跑（见 00-progress 交接）
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue

Write-Host "== 1/7 桌面端：单测 + 类型检查 + 构建" -ForegroundColor Cyan
Push-Location desktop
$t = npx vitest run 2>&1 | Out-String
if ($LASTEXITCODE -ne 0) { Fail "vitest`n$t" } else {
    Ok (($t -split "`n" | Where-Object { $_ -match 'Tests\s+\d+ passed' } | Select-Object -Last 1))
}
$tc = npx tsc -p tsconfig.json --noEmit 2>&1 | Out-String
if ($LASTEXITCODE -ne 0) { Fail "tsc`n$tc" } else { Ok 'tsc 0 错' }
$bd = npm run build 2>&1 | Out-String
if ($LASTEXITCODE -ne 0) { Fail "build`n$bd" } else { Ok '构建通过' }
Pop-Location

Write-Host "== 2/7 端口选择 + 令牌" -ForegroundColor Cyan
Push-Location desktop
$ports = node -e "const b=require('./dist/backend.js');Promise.all([b.pickPort(),b.pickPort()]).then(([a,c])=>{console.log(a+','+c);process.exit(a>0&&a<65536&&c>0&&c<65536&&a!==c?0:1)}).catch(e=>{console.error(e.message);process.exit(1)})"
if ($LASTEXITCODE -ne 0) { Fail "pickPort: $ports" } else { Ok "两个不同空闲端口：$ports" }
$tok = node -e "const b=require('./dist/backend.js');const t=b.newToken();console.log(t);process.exit(/^[0-9a-f]{32}$/.test(t)?0:1)"
if ($LASTEXITCODE -ne 0) { Fail "newToken: $tok" } else { Ok '令牌 32 位 hex' }
Pop-Location

Write-Host "== 3/7 后端冒烟：健康检查 / 鉴权 / 树杀" -ForegroundColor Cyan
$smoke = node desktop\scripts\smoke-backend.js $unpacked 2>&1 | Out-String
$smoke -split "`n" | Where-Object { $_ -match '^(OK|FAIL):' } | ForEach-Object {
    if ($_ -match '^OK:') { Write-Host "   $_" -ForegroundColor Green } else { Fail $_ }
}
if ($LASTEXITCODE -ne 0) { Fail 'smoke-backend 退出码非 0' }

# 隔离 userData：不能放 %TEMP%——本机 %TEMP% 的 ACL 有坑，Chromium 建单实例锁会报 error 5 直接退出。
# 放仓库 desktop\.cache（D 盘，写探测确认可写），跑完删除。
$cacheRoot = Join-Path $PSScriptRoot '..\desktop\.cache'
New-Item -ItemType Directory -Force $cacheRoot | Out-Null
$env:MEWCODE_USER_DATA = Join-Path $cacheRoot "accept-userdata-$(Get-Random)"
New-Item -ItemType Directory -Force $env:MEWCODE_USER_DATA | Out-Null
Write-Host "== 4/7 单实例 + 首屏：第二次启动应退出，首实例 10s 内 window shown" -ForegroundColor Cyan
Get-Process mewcode -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*mewcode.jar*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 800
# 首启若没有 provider 配置会停在设置窗，后端不起——用临时项目配置绕开，专测壳逻辑
$proj = Join-Path $cacheRoot "accept-proj-$(Get-Random)"
New-Item -ItemType Directory -Force (Join-Path $proj '.mewcode') | Out-Null
Set-Content -Path (Join-Path $proj '.mewcode\config.yaml') -Encoding utf8 -Value @"
providers:
  - name: default
    protocol: openai-compat
    base_url: 'https://api.deepseek.com/v1'
    api_key: 'sk-accept-not-real'
    model: 'deepseek-chat'
permission_mode: default
"@
$env:MEWCODE_PROJECT = $proj
$env:MEWCODE_SANDBOX = '1'
$startAt = Get-Date
$p1 = Start-Process -FilePath $exe -ArgumentList '--no-sandbox' -PassThru
Start-Sleep -Seconds 2
$logCandidates = @(
    (Join-Path $env:MEWCODE_USER_DATA 'logs\main.log'),
    (Join-Path $env:LOCALAPPDATA 'mewcode-desktop\logs\main.log'),
    (Join-Path $env:TEMP 'mewcode-desktop-data\logs\main.log'),
    (Join-Path (Split-Path $exe -Parent) 'data\userdata\logs\main.log')
)
$shown = $false
for ($i = 0; $i -lt 20 -and -not $shown; $i++) {
    foreach ($lg in $logCandidates) {
        if (-not (Test-Path $lg)) { continue }
        $tail = Get-Content $lg -Tail 80 -ErrorAction SilentlyContinue
        if ($tail -match 'window shown' -or $tail -match 'window created') {
            $line = ($tail | Where-Object { $_ -match 'window (shown|created)' } | Select-Object -Last 1)
            $ts = [datetime]::Parse(($line -split ' ')[0])
            if ($ts -ge $startAt.AddSeconds(-2)) { $shown = $true; break }
        }
    }
    if (-not $shown) { Start-Sleep -Milliseconds 500 }
}
if ($shown) { Ok '首实例 10s 内出现窗口（main.log window shown）' } else { Fail '首实例 10s 内没有 window shown 日志' }
if ($p1.HasExited) {
    Fail "首实例提前退出（code=$($p1.ExitCode)）"
} else {
    Ok "首实例存活 pid=$($p1.Id)"
    $p2 = Start-Process -FilePath $exe -ArgumentList '--no-sandbox' -PassThru
    if (-not $p2.WaitForExit(12000)) {
        Fail '第二实例 12s 内未退出（单实例锁失效）'
        Stop-Process -Id $p2.Id -Force -ErrorAction SilentlyContinue
    } elseif ($p2.ExitCode -ne 0) {
        Fail "第二实例退出码 $($p2.ExitCode)"
    } else {
        Ok '第二实例已退出（锁生效）'
    }
}
taskkill /PID $p1.Id /T /F 2>&1 | Out-Null
Start-Sleep -Milliseconds 1200
$left = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*mewcode.jar*' } |
    Select-Object -ExpandProperty ProcessId
if ($left) { Fail "退出后仍残留 java：$($left -join ',')" } else { Ok '树杀后无 mewcode.jar 残留' }
Remove-Item Env:MEWCODE_PROJECT -ErrorAction SilentlyContinue
Remove-Item Env:MEWCODE_SANDBOX -ErrorAction SilentlyContinue
# 隔离目录在仓库 desktop\.cache（已 gitignore）下；脚本不递归删除（CC Safety Net 会拦跨目录删除），
# 由 .cache 目录自然丢弃，验收后需要时手工清理 accept-* 目录。

Write-Host "== 5/7 产物结构：runtime / jar / asar" -ForegroundColor Cyan
$java = Join-Path $unpacked 'resources\runtime\bin\java.exe'
$jar = Join-Path $unpacked 'resources\mewcode.jar'
$asar = Join-Path $unpacked 'resources\app.asar'
foreach ($p in @($java, $jar, $asar)) {
    if (-not (Test-Path $p)) { Fail "缺 $p" } else { Ok "$(Split-Path $p -Leaf) 存在（$((Get-Item $p).Length) B）" }
}
$asarList = node desktop\node_modules\@electron\asar\bin\asar.js list $asar 2>&1 | Out-String
foreach ($need in @('dist\main.js', 'dist\setup-preload.js', 'dist\logWindow.js', 'dist\tray.js')) {
    if ($asarList -notmatch [regex]::Escape($need)) { Fail "asar 缺 $need" } else { Ok "asar 含 $need" }
}
if ($asarList -match '\.test\.js') { Fail 'asar 里混进了 *.test.js' } else { Ok 'asar 不含测试文件' }
try {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [System.IO.Compression.ZipFile]::OpenRead($jar)
    $names = $zip.Entries | ForEach-Object { $_.FullName }
    $zip.Dispose()
    if ($names -contains 'web/index.html') { Ok 'jar 含 web/index.html' } else { Fail 'jar 缺 web/index.html' }
    Ok "jar 条目数 $($names.Count)"
} catch {
    Fail "读 jar 失败：$_"
}

Write-Host "== 6/7 首启配置写盘（setup.ts）" -ForegroundColor Cyan
Push-Location desktop
$cfg = node -e "const s=require('./dist/setup.js');const fs=require('fs'),os=require('os'),path=require('path');const h=fs.mkdtempSync(path.join(os.tmpdir(),'mwc-setup-'));s.writeUserConfig(h,{apiKey:'sk-test123',baseUrl:'https://api.deepseek.com/v1',model:'deepseek-chat',protocol:'openai-compat'});const t=fs.readFileSync(path.join(h,'.mewcode','config.yaml'),'utf8');if(!t.includes('api_key')||!t.includes('sk-test123')||!t.includes('base_url'))process.exit(1);console.log('ok')"
if ($LASTEXITCODE -ne 0) { Fail "写盘失败：$cfg" } else { Ok '~/.mewcode/config.yaml 生成正确' }
Pop-Location

Write-Host "== 7/7 双击启动器：cmd → start → mewcode.exe（批处理编码/参数）" -ForegroundColor Cyan
$launcher = Join-Path $unpacked '启动-mewcode.cmd'
if (-not (Test-Path $launcher)) { Fail '缺 启动-mewcode.cmd' }
$lb = [System.IO.File]::ReadAllBytes($launcher)
if (@($lb | Where-Object { $_ -gt 127 }).Count -gt 0) {
    Fail '启动器含非 ASCII 字符（cmd.exe 按 OEM 码页解析会坏）'
} else {
    Ok '启动器为纯 ASCII'
}
$proj2 = Join-Path $env:TEMP "mewcode-accept-launch-$(Get-Random)"
New-Item -ItemType Directory -Force (Join-Path $proj2 '.mewcode') | Out-Null
Set-Content -Path (Join-Path $proj2 '.mewcode\config.yaml') -Encoding utf8 -Value @"
providers:
  - name: default
    protocol: openai-compat
    base_url: 'https://api.deepseek.com/v1'
    api_key: 'sk-accept-not-real'
    model: 'deepseek-chat'
permission_mode: default
"@
$env:MEWCODE_PROJECT = $proj2
$env:MEWCODE_SANDBOX = '1'
$startAt2 = Get-Date
Start-Process cmd.exe -ArgumentList '/c', "`"$launcher`"" -WindowStyle Hidden
$shown2 = $false
for ($i = 0; $i -lt 24 -and -not $shown2; $i++) {
    foreach ($lg in $logCandidates) {
        if (-not (Test-Path $lg)) { continue }
        $tail = Get-Content $lg -Tail 120 -ErrorAction SilentlyContinue
        foreach ($line in ($tail | Where-Object { $_ -match 'window (shown|created)' })) {
            try { $ts = [datetime]::Parse(($line -split ' ')[0]) } catch { continue }
            if ($ts -ge $startAt2.AddSeconds(-2)) { $shown2 = $true; break }
        }
        if ($shown2) { break }
    }
    if (-not $shown2) { Start-Sleep -Milliseconds 500 }
}
if ($shown2) { Ok '双击启动器 12s 内出现窗口' } else { Fail '双击启动器 12s 内没有 window shown（批处理解析或参数问题）' }
Get-Process mewcode -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*mewcode.jar*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 800
Remove-Item Env:MEWCODE_PROJECT -ErrorAction SilentlyContinue
Remove-Item Env:MEWCODE_SANDBOX -ErrorAction SilentlyContinue
Remove-Item Env:MEWCODE_USER_DATA -ErrorAction SilentlyContinue  # temp userData left for %TEMP% to clean

Write-Host ""
if ($fail -eq 0) {
    Write-Host "ACCEPT-M2: PASS（手工项见 checklist-m2.md）" -ForegroundColor Green
    exit 0
} else {
    Write-Host "ACCEPT-M2: $fail 项失败" -ForegroundColor Red
    exit 1
}