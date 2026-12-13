# release23 手工复验步骤（逐条照着点）

> 目标产物：`desktop\release23\`（分支 `main`）。安装包 `desktop\release23\mewcode-0.1.0-setup.exe`，便携版 `desktop\release23\mewcode-0.1.0-portable.zip`（解压后跑 `启动-mewcode.cmd`）。
> **2026-12-11 用户已在主对话之外按本文件逐节复验：AC-E1–E11、专项 5.1–5.5 全部通过（各节标题后标「过」留痕）。**
> 不要用 `release17` / `release19` / `release21` / `release22`：release23 才修复了"首启跳过设置窗"和启动器编码。
> 建议按顺序做：先做第 1 节（会重置配置），最后做第 12 节（安装/卸载）。
> 第 1 节特别说明：判定"需要首次配置"的范围包括 `%USERPROFILE%\.mewcode\config.yaml`、`config.json` 的 `lastProject`、以及程序目录旁的 `data\.mewcode\config.yaml`。本仓库自带 `D:\develop\mewcode-java\.mewcode\config.yaml`，如果你从仓库根目录启动打包版，它也会被读；复现首启前先改名。

> 这几个路径分别是什么（一次说清）：
>
> | 路径 | 谁读/谁写 | 作用 | 移走后 |
> |---|---|---|---|
> | `%USERPROFILE%\.mewcode\config.yaml` | Java 后端读；桌面「设置 API Key」写 | **用户级**配置：providers（base_url/model/api_key）、mcp_servers、hooks、permission_mode。项目级找不到时用它；都找不到后端直接报 "No config file found" | 下次启动弹首次设置窗（没有 Key 不能跑） |
> | `<exe目录>\data\.mewcode\config.yaml` | 同上，但 `-Duser.home` 被指到 `<exe目录>\data` | **重定向后的"用户级"配置**。`%USERPROFILE%`/`%LOCALAPPDATA%` 不可写时，`resolveRuntimeHome()` 按 home → `%LOCALAPPDATA%\mewcode-home` → `<exe>\data` → `%TEMP%\mewcode-home` 逐级回退，选中的目录成为 jar 的"用户主目录"，配置/会话/记忆都落这里 | 同用户级：视为没配置 |
> | `D:\develop\mewcode-java\.mewcode\config.yaml` | Java 后端读（cwd 下的项目级配置） | **项目级**配置，优先于用户级；仓库自带，给开发和"从仓库根启动"用 | 只影响从仓库根启动；打包后从别的目录启动本来就读不到 |
> | `<userData>\config.json`（本机 `<exe>\data\userdata\config.json`） | Electron 主进程读写 | **壳自己的**状态：`lastProject`、`recentProjects`、窗口尺寸、主题。与 API Key 无关 | 只丢"上次打开的目录/窗口大小"，不丢 Key |
>
> 一句话：`config.yaml` 决定后端"能不能跑"（Key/模型/MCP），`config.json` 决定壳"上次停在哪"（目录/窗口）。首启判定看前者有没有可用 provider key；`lastProject` 只影响首启后默认打开哪个目录。


## 0. 准备（1 分钟）

```powershell
cd D:\develop\mewcode-java

# 关掉所有旧实例（只杀 mewcode 的 java，别误伤别的 Java 程序）
Get-CimInstance Win32_Process -Filter "Name='mewcode.exe'" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process -Filter "Name='java.exe'" |
  Where-Object { $_.CommandLine -like '*mewcode.jar*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

# 先定位"这台机器上真正的数据目录"。
# 注意：本机 %LOCALAPPDATA%\mewcode-desktop 不可写，程序会退到程序目录旁的 data\userdata；
# 直接对 %LOCALAPPDATA%\mewcode-desktop\logs 删文件会报"路径不存在"，那是正常的——先按下面解析出真实目录。
$candidates = @(
  "$env:LOCALAPPDATA\mewcode-desktop",
  "$PWD\desktop\release23\win-unpacked\data\userdata",
  "$env:TEMP\mewcode-desktop-data"
)
$ud   = $candidates | Where-Object { Test-Path (Join-Path $_ 'logs') } | Select-Object -First 1
if (-not $ud) { $ud = $candidates[0] }
$logs = Join-Path $ud 'logs'
"userData = $ud"
"logs     = $logs"

# 备份现有用户级配置，稍后第 1 节要移走它
Copy-Item "$env:USERPROFILE\.mewcode\config.yaml" "$env:USERPROFILE\.mewcode\config.yaml.bak" -ErrorAction SilentlyContinue

# 清空日志，方便掐时间（目录不存在时静默）
Remove-Item "$logs\*" -Recurse -Force -ErrorAction SilentlyContinue
```

---

## 1. AC-E11 首启设置窗（先做）(过)

1. 把配置移走（三处都要看，哪存在移哪）：
   ```powershell
   Move-Item "$env:USERPROFILE\.mewcode\config.yaml" "$env:USERPROFILE\.mewcode\config.yaml.off" -ErrorAction SilentlyContinue
   # 本机用户目录不可写时，配置会被重定向到程序目录旁：
   Move-Item "D:\develop\mewcode-java\desktop\release23\win-unpacked\data\.mewcode\config.yaml" "D:\develop\mewcode-java\desktop\release23\win-unpacked\data\.mewcode\config.yaml.off" -ErrorAction SilentlyContinue
   # 仓库自带的项目级配置也会被读（见下面说明）：
   Rename-Item D:\develop\mewcode-java\.mewcode\config.yaml config.yaml.off -ErrorAction SilentlyContinue
   ```
2. 双击 `desktop\release23\win-unpacked\启动-mewcode.cmd`

> **为什么有时不弹设置窗**：只有“完全找不到 provider 配置”才会弹。判定范围是 `%USERPROFILE%\.mewcode\config.yaml`、上次用的项目目录、程序目录。本仓库根目录自带 `.mewcode\config.yaml`（有真实 key），所以只移用户级配置不够，项目级也要临时移走：
>
> ```powershell
> Rename-Item D:\develop\mewcode-java\.mewcode\config.yaml config.yaml.off
> ```
>
> 测完改回来。不想动仓库配置的话，也可以点菜单「文件 → 设置 API Key…」验证同一个窗口（但不算首启路径）。

3. **看**：先弹「配置模型服务」窗口（不是主窗口）。
   - 此时系统若是浅色，设置窗应为**白底深字**；深色则为深底浅字（这是本次修复点）。
4. 填 API Key；Base URL 默认 `https://api.deepseek.com/v1`；模型默认即可。
5. 点「浏览…」→ 新建并选择 `D:\develop\mewcode-test`（任意空目录）。
6. 点「保存并启动」。
7. **看**：主窗口出现，标题是 `mewcode — mewcode-test`；顶部「已连接」；发一句「你好」，能收到回复。
8. 确认写盘：看下面两处哪份刚更新（本机多半是第二处），内容应含 `api_key` 和刚才选的 `workspace`：
   ```powershell
   Get-Item "$env:USERPROFILE\.mewcode\config.yaml", "D:\develop\mewcode-java\desktop\release23\win-unpacked\data\.mewcode\config.yaml" -ErrorAction SilentlyContinue |
     Sort-Object LastWriteTime -Descending | Select-Object -First 1 FullName,LastWriteTime
   ```

**通过标准**：设置窗→保存→主窗能对话；设置窗颜色跟随系统。

---

## 2. AC-E1 冷启动 ≤5 秒（过）

1. 关掉主窗口（确认托盘也退出）。
2. 清日志：`Remove-Item "$logs\*" -Recurse -Force`
3. 运行并计时：

```powershell
$sw = [Diagnostics.Stopwatch]::StartNew()
Start-Process "D:\develop\mewcode-java\desktop\release23\win-unpacked\启动-mewcode.cmd"
while (-not (Select-String "$logs\main.log" -Pattern 'window shown' -Quiet -ErrorAction SilentlyContinue)) { Start-Sleep -Milliseconds 100 }
$sw.Elapsed.TotalSeconds
```

4. **看**：数字 ≤5.0；窗口出现后能立刻输入。
5. 后端自身耗时：`Select-String "$logs\backend.log" -Pattern 'Remote UI'`，日志时间戳与启动时间差应在 2 秒内。

> 首次运行会被 Defender 扫，可能 6–8 秒；以第二次为准。

---

## 3. AC-E2 单实例（过）

1. 主窗口开着。
2. 再双击一次 `启动-mewcode.cmd`。
3. **看**：没有第二个窗口；任务管理器里 `mewcode.exe` 仍只有一个主进程组。
4. 命令行复核：

```powershell
(Get-Process mewcode -ErrorAction SilentlyContinue | Measure-Object).Count
```

预期 1（Electron 会有一个主进程 + 若干 renderer，都叫 mewcode.exe，属于同一实例；看窗口数更直观）。

---

## 4. AC-E3 退出干净（过）

1. 关窗口（不是最小化）。
2. 等 3 秒，执行：

```powershell
$port = (Select-String "$logs\backend.log" -Pattern 'Remote UI: http://127\.0\.0\.1:(\d+)').Matches.Groups[1].Value
"port=$port"
netstat -ano | findstr ":$port"
Get-CimInstance Win32_Process -Filter "Name='java.exe'" | Where-Object { $_.CommandLine -like '*mewcode.jar*' } | Select-Object ProcessId
```

3. **看**：`netstat` 无输出；java 列表为空。

---

## 5. 本次修复专项（重点）（过）

### 5.1 深色

1. Windows 设置 → 个性化 → 颜色 → 选「深色」。
2. 重启 mewcode。
3. 依次打开：
   - 主窗口（应是深色底）
   - 菜单「文件 → 设置 API Key…」→ 设置窗**深色底**
   - 菜单「后端 → 查看日志…」→ 日志窗**深色底**

### 5.2 浅色

1. 系统切「浅色」，重启 mewcode。
2. 同样看三个窗口：
   - 设置窗：**白底、深色字**，输入框白底、边框浅灰（不是黑底白字）
   - 日志窗：**白底深字**
   - 主窗：加载瞬间不应出现深色块

### 5.3 `?theme=` 强制（浏览器）（过）

不用第 9 节的开发构建，直接用打包产物自带的 JRE 起后端（就是 AC-E7 要验的同一份产物）。PowerShell 粘贴：

```powershell
cd D:\develop\mewcode-java
$java = "desktop\release23\win-unpacked\resources\runtime\bin\java.exe"
$jar  = "desktop\release23\win-unpacked\resources\mewcode.jar"
$env:MEWCODE_REMOTE_TOKEN = -join ((1..32) | ForEach-Object { '{0:x}' -f (Get-Random -Maximum 16) })
$srv = Start-Process $java -ArgumentList "-Duser.home=$env:USERPROFILE","-jar","$jar","--remote=:18765" -WindowStyle Hidden -PassThru
Start-Sleep -Seconds 3
"backend pid = $($srv.Id)"
(Invoke-WebRequest http://127.0.0.1:18765/healthz -UseBasicParsing).Content   # 期望 {"ok":true}
"http://127.0.0.1:18765/?token=$env:MEWCODE_REMOTE_TOKEN"                    # 复制这行地址
```

> 记下 `backend pid`。后面第 6 步用它精确关闭；如果关掉了这个 PowerShell 窗口，用第 6 步的兜底命令。

1. 浏览器打开上一步打印的 `http://127.0.0.1:18765/?token=...`。地址栏里的 `?token=` 会自动消失（正常，已存进 localStorage）。
2. `F12` → Console，执行 `localStorage.setItem('mantine-color-scheme-value','dark')` → 回车。
3. 按 `Ctrl+R` 刷新：页面应变成**深色**（证明 localStorage 生效）。
   控制台核对：`document.documentElement.dataset.mantineColorScheme` 应为 `"dark"`。
4. 地址栏改成 `http://127.0.0.1:18765/?theme=light`（令牌已在 localStorage，不用再带）→ 回车：
   页面应是**浅色**（白底深字），控制台核对 `document.documentElement.dataset.mantineColorScheme` 为 `"light"`。
5. 地址栏改回 `http://127.0.0.1:18765/` → 回车：应变回**深色**（URL 参数优先，去掉后 localStorage 仍生效），控制台应为 `"dark"`。
6. 收尾停后端：优先用第 0 步记下的 pid（`$srv` 还在同一个窗口里时直接可用）：

```powershell
Stop-Process -Id $srv.Id -Force
```

窗口已关、`$srv` 没了就用兜底（只杀命令行同时含 `mewcode.jar` 和 `18765` 的那个 java，不碰 IDE 等其它 java）：

```powershell
Get-CimInstance Win32_Process -Filter "Name='java.exe'" |
  Where-Object { $_.CommandLine -like '*mewcode.jar*' -and $_.CommandLine -like '*18765*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
```

> 停掉后端后，仍开着的页面会一直打印 `GET /events net::ERR_CONNECTION_REFUSED`、`WebSocket ... failed`——那是页面在自动重连，属正常现象，关掉标签页即可；要再验就重跑第 0 步。

注意：localStorage 按「协议+主机+端口」隔离。如果你换了端口，第 4、5 步会回到「令牌无效或已过期」页——重新用带 `?token=` 的地址打开一次即可，主题测试本身不受影响。

### 5.4 首屏闪烁（过）

浅色模式下按 `Ctrl+R` 连刷 5 次：不应看到「先黑一下再变白」。

### 5.5 设置窗并发（可选）（过）

快速连点两次「设置 API Key…」：只应出现**一个**设置窗，第二次是把已有窗口提到前面。

---

## 6. AC-E4 崩溃恢复（过）

1. 记下 java pid：

```powershell
Get-CimInstance Win32_Process -Filter "Name='java.exe'" | Where-Object { $_.CommandLine -like '*mewcode.jar*' } | Select-Object ProcessId
```

2. `Stop-Process -Id <pid> -Force`（模拟后端崩溃）。
3. **看**：主窗弹「后端已退出」；点「重启后端」后能继续发消息。
4. 左栏点一条历史会话，消息还在。

---

## 7. AC-E5 免装 Java（过）

```powershell
Remove-Item Env:JAVA_HOME -ErrorAction SilentlyContinue
& "D:\develop\mewcode-java\desktop\release23\win-unpacked\启动-mewcode.cmd"
```

**看**：仍能启动并对话（用的是 `resources\runtime\bin\java.exe`）。
日志里不应出现「找不到 java」。

---

## 8. AC-E6 菜单 / 托盘 / 日志（过）

1. 菜单「文件 → 打开项目…」选另一个目录 → 标题变化、会话列表切换；重启后记住该目录。
2. 菜单「后端 → 查看日志…」→ 新窗口，内容可滚动、可选中复制。
3. 托盘图标右键（本机可能不显示，见备注）：打开项目 / 查看日志 / 退出 三项可用。
4. 托盘「退出」后复查第 4 节命令：无端口、无 java 残留。

> 备注：这台机器的 Windows 通知区域不显示 Electron 托盘图标（对象创建成功，系统层吞掉）。此项按「代码创建成功、系统未显示」记录，不算失败。

---

## 9. AC-E7 同一产物浏览器回归（过）

```powershell
cd D:\develop\mewcode-java
java -jar build\libs\mewcode.jar --remote
```

1. 复制日志里的完整地址（带 token）到浏览器。
2. 逐项做：发消息、触发一次工具调用、出现审批卡时点允许、点停止、`Ctrl+R` 刷新。
3. **看**：与阶段 1 行为一致；刷新后已完成内容还在。

---

## 10. AC-E8 安全基线（过）

主窗 F12 → Console：

```js
typeof window.require   // 期望 "undefined"
typeof process          // 期望 "undefined"
fetch('http://<你的局域网IP>:<port>/healthz').then(r => r.status).catch(() => 'blocked')  // 期望 "blocked"
```

Network 面板点 `/`，看响应头含 `content-security-policy`。

---

## 11. AC-E9 未知事件不崩（过）

```powershell
cd D:\develop\mewcode-java\frontend
npx vitest run src/stores/reduce.test.ts
```

**看**：全绿；页面有异常时显示错误卡片而不是白屏。

---

## 12. AC-E10 安装 / 卸载（最后做）（过）

1. 双击 `desktop\release23\mewcode-0.1.0-setup.exe`。
2. 安装目录保持默认（或选 D 盘）；装完从开始菜单/桌面快捷方式启动。
3. **看**：能启动、能对话；安装目录下有 `resources\runtime\bin\java.exe` 和 `resources\mewcode.jar`。
4. 控制面板卸载 → 卸载后任务管理器无 `mewcode.exe`/`mewcode.jar` 残留。

> 本机已知：脚本静默安装 `/S` 会被安全软件拦（退出码 2），**手动点向导正常**；第一次点「下一步」若短暂未响应，等几秒或重试一次。

---

## 13. 结果记录（填完发我）

| 项 | 结果（✅/❌） | 备注（❌ 时写看到什么） |
|---|---|---|
| AC-E11 首启设置 | 过 | 设置窗颜色： |
| AC-E1 冷启动 | 过 | 秒数： |
| AC-E2 单实例 | 过 |  |
| AC-E3 退出干净 | 过 |  |
| 5.1 深色三窗 | 过 |  |
| 5.2 浅色三窗 | 过 |  |
| 5.3 `?theme=` 强制 | 过 |  |
| 5.4 首屏不闪 | 过 |  |
| 5.5 设置窗并发 | 过 |  |
| AC-E4 崩溃恢复 | 过 |  |
| AC-E5 免装 Java | 过 |  |
| AC-E6 菜单/托盘 | 过 |  |
| AC-E7 浏览器回归 | 过 |  |
| AC-E8 安全基线 | 过 |  |
| AC-E9 未知事件 | 过 |  |
| AC-E10 安装/卸载 | 过 |  |

**卡住时抓这三样发我**：截图（或录屏）、`$logs\backend.log` 最后 30 行、`$logs\main.log` 最后 30 行。

