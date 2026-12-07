<#
.SYNOPSIS
    MewCode 本地开发脚本：增量构建 + 在当前终端里启动 TUI。

.DESCRIPTION
    MewCode 是 JLine TUI 程序，必须有真实控制台（tty）才能进入 raw mode。
    在 IDEA 的 Run 窗口里启动会退化成 dumb terminal，所以改完代码后请用本脚本
    在 IDEA 底部 Terminal / Windows Terminal 里直接运行。

    每次运行都会先执行 gradlew shadowJar（增量构建，通常 1~3 秒），
    然后在当前进程里启动 java -jar，stdin/stdout 全部继承当前控制台，句柄不会丢。

.EXAMPLE
    .\dev.ps1
    构建并启动 TUI。

.EXAMPLE
    .\dev.ps1 -Test
    先跑 gradlew test，测试通过后再构建并启动。

.EXAMPLE
    .\dev.ps1 -BuildOnly
    只构建，不启动（快速检查能不能编译）。

.EXAMPLE
    .\dev.ps1 -SkipBuild
    跳过构建，直接用现有的 build\libs\mewcode.jar 启动。

.EXAMPLE
    .\dev.ps1 -p "解释一下这个项目"
    构建后以非交互模式（-p）运行，参数原样透传给 MewCode。

.EXAMPLE
    .\dev.ps1 --remote
    构建后启动 Remote 模式，参数原样透传。

.EXAMPLE
    .\dev.ps1 -Java "C:\Program Files\Java\jdk-21\bin\java.exe"
    指定 Java 21+ 解释器。不指定时按 -Java → MEWCODE_JAVA → JAVA_HOME → PATH
    → 常见安装目录的顺序查找，且优先选“正好 21”的（与 build.gradle.kts 的
    toolchain 21 对齐），同层找不到 21 才退回 21+ 里最接近的版本。

.NOTES
    可选开关：-Test  -BuildOnly  -SkipBuild  -Java <path>
    其余参数全部原样传给 MewCode，例如 -p "..."、--remote、--output-format。
#>

# 注意：本脚本故意不声明 param()，这样 -p、--remote 这类 App 参数
# 不会被 PowerShell 当成脚本参数而报错，全部落在 $args 里由我们分流。

$ErrorActionPreference = 'Stop'

$root = $PSScriptRoot
if (-not $root) { $root = (Get-Location).Path }
Set-Location -LiteralPath $root

# ── 解析参数 ────────────────────────────────────────────────────────────
$runTests  = $false
$buildOnly = $false
$skipBuild = $false
$javaPath  = $null
$appArgs   = New-Object System.Collections.ArrayList

for ($i = 0; $i -lt $args.Count; $i++) {
    $a = [string]$args[$i]
    if ($a -ieq '-Test') {
        $runTests = $true
    }
    elseif ($a -ieq '-BuildOnly') {
        $buildOnly = $true
    }
    elseif ($a -ieq '-SkipBuild') {
        $skipBuild = $true
    }
    elseif ($a -ieq '-Java') {
        if ($i + 1 -ge $args.Count) { throw '-Java 后面需要跟 java.exe 的路径' }
        $i++
        $javaPath = [string]$args[$i]
    }
    else {
        [void]$appArgs.Add($a)
    }
}

$jar = Join-Path $root 'build\libs\mewcode.jar'

# ── 中文 / UTF-8 控制台 ────────────────────────────────────────────────
try {
    [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
}
catch { }
try { & chcp.com 65001 | Out-Null } catch { }

# ── 句柄检查：stdin/stdout 被重定向时 TUI 必然退化 ─────────────────────
$stdinTty  = -not [Console]::IsInputRedirected
$stdoutTty = -not [Console]::IsOutputRedirected
if (-not ($stdinTty -and $stdoutTty)) {
    Write-Host '[warn] 当前 stdin/stdout 被重定向，TUI 会退化成 dumb terminal（不能用）。' -ForegroundColor Yellow
    Write-Host '       请在 IDEA 底部 Terminal 或 Windows Terminal 里直接运行本脚本。' -ForegroundColor Yellow
}

# ── 工具函数 ────────────────────────────────────────────────────────────
# 注意 1：不要用 Select-Object -First 截断管道——Windows PowerShell 5.1 会抛
#         PipelineStoppedException，导致版本号永远解析成 0。
# 注意 2：native 命令写 stderr 时，脚本级 $ErrorActionPreference='Stop' 会让 5.1
#         直接抛异常，所以函数内先临时放宽为 Continue。
function Get-JavaMajor {
    param([string]$Exe)
    $ErrorActionPreference = 'Continue'

    foreach ($flag in @('--version', '-version')) {
        $text = $null
        try { $text = (& $Exe $flag 2>&1 | Out-String) } catch { $text = $null }
        if (-not $text) { continue }

        # java version "1.8.0_301"（Java 8，走 stderr）
        if ($text -match 'version\s+"(?:1\.)?(\d+)') { return [int]$Matches[1] }
        # openjdk 21.0.13.1 2026-11-17 LTS（Java 9+，走 stdout）
        if ($text -match 'openjdk\s+(\d+)')        { return [int]$Matches[1] }
    }
    return 0
}

function Get-JavaTiers {
    # 第 1 层：显式指定（-Java / MEWCODE_JAVA）
    $t1 = New-Object System.Collections.ArrayList
    if ($javaPath)         { [void]$t1.Add($javaPath) }
    if ($env:MEWCODE_JAVA) { [void]$t1.Add($env:MEWCODE_JAVA) }

    # 第 2 层：环境默认（JAVA_HOME、PATH 上的 java）——优先于“扫描到的”
    $t2 = New-Object System.Collections.ArrayList
    if ($env:JAVA_HOME) { [void]$t2.Add((Join-Path $env:JAVA_HOME 'bin\java.exe')) }
    [void]$t2.Add('java')

    # 第 3 层：常见 JDK 安装位置（含 IDEA 自动下载的 ~\.jdks）
    $t3 = New-Object System.Collections.ArrayList
    $roots = @(
        (Join-Path $env:USERPROFILE '.jdks'),
        (Join-Path $env:ProgramFiles 'Java'),
        (Join-Path $env:ProgramFiles 'Eclipse Adoptium'),
        (Join-Path $env:ProgramFiles 'Microsoft'),
        (Join-Path $env:ProgramFiles 'Zulu'),
        (Join-Path $env:ProgramFiles 'BellSoft'),
        (Join-Path $env:ProgramFiles 'Amazon Corretto'),
        'D:\develop'
    )
    foreach ($r in $roots) {
        if (-not $r) { continue }
        if (-not (Test-Path -LiteralPath $r)) { continue }
        [void]$t3.Add((Join-Path $r 'bin\java.exe'))
        Get-ChildItem -LiteralPath $r -Directory -ErrorAction SilentlyContinue | ForEach-Object {
            [void]$t3.Add((Join-Path $_.FullName 'bin\java.exe'))
        }
    }

    return @($t1, $t2, $t3)
}

function Resolve-Java {
    $seen  = @{}
    $tried = New-Object System.Collections.ArrayList

    # 逐层查找：同一层里优先“正好 21”，否则取最接近 21 的（而不是越新越好）。
    # 目的：编译用 toolchain 21，运行也尽量用 21，避免误选 25 这类新版本。
    foreach ($tier in (Get-JavaTiers)) {
        $best      = $null
        $bestMajor = 0

        foreach ($c in $tier) {
            if (-not $c) { continue }

            # 'java' 只是 PATH 上的名字，先解析成真实路径，便于显示与去重
            if ($c -eq 'java') {
                $cmd = Get-Command java -CommandType Application -ErrorAction SilentlyContinue
                if (-not $cmd) { continue }
                $c = $cmd.Source
            }
            if (-not (Test-Path -LiteralPath $c)) { continue }

            $key = ([string]$c).ToLowerInvariant()
            if ($seen.ContainsKey($key)) { continue }
            $seen[$key] = $true

            $major = Get-JavaMajor $c
            if ($major -gt 0) {
                [void]$tried.Add(("{0} -> Java {1}" -f $c, $major))
            }
            else {
                [void]$tried.Add(("{0} -> 无法识别" -f $c))
            }

            if ($major -lt 21) {
                if ($major -gt 0) {
                    Write-Host ("[info] 跳过 {0}（Java {1}，本项目需要 21+）" -f $c, $major) -ForegroundColor DarkGray
                }
                continue
            }

            # 正好 21，直接用它
            if ($major -eq 21) { return $c }

            if ($null -eq $best -or $major -lt $bestMajor) {
                $best      = $c
                $bestMajor = $major
            }
        }

        if ($best) { return $best }
    }

    Write-Host '已检测过的 Java：' -ForegroundColor Yellow
    foreach ($t in $tried) { Write-Host ("  - {0}" -f $t) -ForegroundColor Yellow }
    throw '找不到 Java 21+。请安装 JDK 21，或用 -Java <path> / 环境变量 MEWCODE_JAVA 指定。'
}

function Invoke-Gradle {
    param([string[]]$Tasks)
    Write-Host ("==> gradlew {0}" -f ($Tasks -join ' ')) -ForegroundColor Cyan
    & (Join-Path $root 'gradlew.bat') @Tasks '--console=plain'
    if ($LASTEXITCODE -ne 0) { throw ("Gradle 执行失败（exit {0}）" -f $LASTEXITCODE) }
}

# ── 测试 / 构建 ─────────────────────────────────────────────────────────
if ($runTests) {
    Invoke-Gradle @('test')
    Write-Host '==> 单元测试通过' -ForegroundColor Green
}

if (-not $skipBuild) {
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    Invoke-Gradle @('shadowJar')
    $sw.Stop()
    Write-Host ("==> 构建完成（{0:N1}s）-> build\libs\mewcode.jar" -f $sw.Elapsed.TotalSeconds) -ForegroundColor Green
}

if (-not (Test-Path -LiteralPath $jar)) {
    throw ("找不到 {0}，请去掉 -SkipBuild 重新构建。" -f $jar)
}

# ── 选 Java 21+（顺带打印，方便排查环境问题）────────────────────────────
$javaExe = Resolve-Java
Write-Host ("==> 使用 {0}" -f $javaExe) -ForegroundColor DarkGray

if ($buildOnly) {
    Write-Host '==> -BuildOnly：不启动程序' -ForegroundColor Green
    exit 0
}

# ── 启动（当前控制台，继承 stdin/stdout，句柄不丢）──────────────────────
$argv = $appArgs.ToArray()

Write-Host ("==> {0} -jar build\libs\mewcode.jar {1}" -f $javaExe, ($argv -join ' ')) -ForegroundColor Cyan
& $javaExe '-Dfile.encoding=UTF-8' '-Dstdout.encoding=UTF-8' '-Dstderr.encoding=UTF-8' '-jar' $jar @argv
$code = $LASTEXITCODE

if ($code -ne 0) {
    Write-Host ("==> MewCode 退出码 {0}" -f $code) -ForegroundColor Yellow
}
exit $code