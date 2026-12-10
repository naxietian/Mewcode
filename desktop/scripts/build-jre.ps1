# 用 jlink 裁一个只够跑 mewcode.jar 的运行时，供 electron-builder 打进 resources/runtime。
# 用法：powershell -NoProfile -File scripts/build-jre.ps1 [-Jar <path>] [-Out <dir>]
# 依赖：JAVA_HOME 指向 JDK 21（jlink/jdeps 都在 bin 下）。
param(
  [string]$Jar = "",
  [string]$Out = "",
  [string]$JavaHome = ""
)

$ErrorActionPreference = "Stop"

function Get-JavaMajor([string]$jdkHome) {
  $release = Join-Path $jdkHome "release"
  if (Test-Path $release) {
    $text = Get-Content $release -Raw
    if ($text -match 'JAVA_VERSION="(\d+)') { return [int]$Matches[1] }
  }
  return 0
}

$desktop = Split-Path -Parent $PSScriptRoot
$repo = Split-Path -Parent $desktop
if (-not $Jar) { $Jar = Join-Path $repo "build\libs\mewcode.jar" }
if (-not $Out) { $Out = Join-Path $desktop "build\jre" }

if (-not (Test-Path $Jar)) { throw "找不到 jar：$Jar（先跑 gradlew.bat shadowJar）" }

# 项目 toolchain 是 21；系统 JAVA_HOME 可能是 17，不能拿 17 的 jlink 裁 21 的包。
if (-not $JavaHome) {
  $JavaHome = $env:JAVA_HOME
  if ($JavaHome -and (Get-JavaMajor $JavaHome) -lt 21) {
    $sibling = Get-ChildItem (Split-Path -Parent $JavaHome) -Directory -Filter "jdk-21*" -ErrorAction SilentlyContinue |
      Where-Object { (Get-JavaMajor $_.FullName) -ge 21 } | Select-Object -First 1
    if ($sibling) { $JavaHome = $sibling.FullName }
  }
}
if (-not $JavaHome -or -not (Test-Path $JavaHome)) { throw "JAVA_HOME 未设置，或没有可用的 JDK 21（可用 -JavaHome 指定）" }
$major = Get-JavaMajor $JavaHome
if ($major -lt 21) { throw "jlink 需要 JDK 21（jar 是 21 编的），当前：$JavaHome（major=$major）" }
$jlink = Join-Path $JavaHome "bin\jlink.exe"
$jdeps = Join-Path $JavaHome "bin\jdeps.exe"
if (-not (Test-Path $jlink)) { throw "JavaHome 下没有 jlink：$jlink" }

# fat jar 把第三方库摊平了，jdeps 会漏运行期模块；直接按 Java SE 聚合模块 + 几个 JDK 扩展模块。
# 实测：裁剪过窄（漏 jdk.crypto 等）时进程能启动但 MCP 初始化会挂；这组模块冷启动 ~48s（含 npx MCP），可接受。
$modules = "java.se,jdk.crypto.ec,jdk.unsupported,jdk.zipfs,jdk.localedata,jdk.charsets,jdk.management"

if (Test-Path $Out) { Remove-Item -Recurse -Force $Out }
# jlink 要求输出目录不存在；只保证父目录在。
New-Item -ItemType Directory -Path (Split-Path -Parent $Out) -Force | Out-Null

Write-Host "jlink --add-modules $modules"
& $jlink `
  --add-modules $modules `
  --strip-debug `
  --no-header-files `
  --no-man-pages `
  --compress=2 `
  --output $Out
if ($LASTEXITCODE -ne 0) { throw "jlink 失败，exit=$LASTEXITCODE" }

$javaExe = Join-Path $Out "bin\java.exe"
if (-not (Test-Path $javaExe)) { throw "jlink 产物里没有 bin/java.exe" }

$sizeMb = [math]::Round(((Get-ChildItem -Recurse $Out | Measure-Object Length -Sum).Sum / 1MB), 1)
Write-Host "运行时已生成：$Out（$sizeMb MB，模块：$modules）"