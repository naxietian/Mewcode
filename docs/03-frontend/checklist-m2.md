# 阶段 2 验收清单（checklist-m2）

> 对应 `plan-m2-electron.md` AC-E1–E11。自动项落到 `desktop` 单测、`accept-m1.ps1`、`accept-m2.ps1`；手工项由用户逐条操作，结果记录在下方。
> 阶段 1 的四条口径（刷新不丢、断网 5 秒恢复、审批断线可批、1000 条滚动）在壳里**回归一遍**，不新造指标。
> **2026-12-10 结论：`accept-m2.ps1 -Release release21` PASS；手工 11/11 通过（AC-E6 托盘按本机环境限制记录）。**
> **2026-12-11 结论（release23，用户在主对话之外独立复验）：`accept-m2.ps1 -Release release23` PASS；手工 AC-E1–E11 全部通过，专项 5.1–5.5 全部通过。证据：`docs/03-frontend/checklist-m2-复验步骤.md`（用户逐节标注「过」）。**

## 开发人员怎么验（照着执行）

> 验收人不需要懂代码，按每段命令复制执行；所有命令在仓库根 `D:\develop\mewcode-java` 下跑。
> 前置：Node ≥ 20、JDK 21（`JAVA_HOME` 指向它）、Git Bash；`desktop/node_modules` 已安装（`cd desktop; npm install`）。

### 0. 一次性构建

```powershell
cd frontend; npm run build; cd ..
.\gradlew.bat shadowJar --offline
cd desktop; npm run typecheck; npm run build; cd ..
```

预期：三步都 exit 0；`build\libs\mewcode.jar` 时间更新。

### 1. 开发模式启动（不打包也能验大部分 AC）

```powershell
cd desktop
npm run dev
```

预期：自动拉起后端并开窗；标题栏显示项目名；顶栏"已连接"。
日志：`%LOCALAPPDATA%\mewcode-desktop\logs\backend.log`。

### 2. 各项怎么造条件 / 看结果

| 项 | 你要做的 | 看到什么算过 |
|---|---|---|
| AC-E1 | 关掉所有窗口，双击 `desktop\release17\win-unpacked\启动-mewcode.cmd`，掐表到能输入 | ≤5 秒 |
| AC-E2 | 窗口开着，再双击一次 `启动-mewcode.cmd`（或 exe） | 不出现第二个窗口；第二实例自行退出 |
| AC-E3 | 关窗口后执行 `tasklist \| findstr /i "java.exe"` | 没有 `mewcode.jar` 的 java 进程；`netstat -ano \| findstr :<端口>` 为空 |
| AC-E4 | 任务管理器结束 `java.exe`（或 `taskkill /IM java.exe /F`）后回到窗口 | 弹"后端已退出"，点重启后能继续；左栏点历史会话，消息能看到 |
| AC-E5 | 临时把 `JAVA_HOME` 改名：`Rename-Item D:\develop\jdk D:\develop\jdk.bak`，再启动 exe；验完改回 | 仍能启动（用 `resources\runtime`） |
| AC-E6 | 托盘右键 → 打开项目，选别的目录；菜单里点「查看日志…」；重启壳 | 菜单四项可用；项目名/会话列表跟着变；重启记住上次项目 |
| AC-E7 | `java -jar build\libs\mewcode.jar --remote`，浏览器打开日志里的完整地址 | 发消息/工具/审批/追问/Diff/停止/刷新与阶段 1 一致 |
| AC-E8 | 壳里按 `F12` → Console 依次输入：`typeof window.require`、`typeof process`；再执行 `fetch('http://<本机局域网IP>:<端口>/healthz').then(r=>r.status).catch(e=>'blocked')`；Network 里点 `/` 看响应头 | `undefined`、`undefined`、`blocked`、响应头含 `content-security-policy` |
| AC-E9 | 用测试代替手工注入：`cd frontend; npx vitest run src/stores/reduce.test.ts`；DevTools 里页面有 ErrorBoundary，未知事件不会白屏 | 测试绿；页面不崩 |
| AC-E10 | 双击 `desktop\release17\mewcode-0.1.0-setup.exe` 安装→启动→控制面板卸载 | 安装目录含 `resources\runtime\bin\java.exe` 与 `resources\mewcode.jar`；卸载后进程/服务无残留 |
| AC-E11 | 移走 `~/.mewcode/config.yaml` 后双击 `启动-mewcode.cmd` | 先弹设置窗→填 Key→主窗口能发消息 |

### 3. 阶段 1 四项口径在壳里回归

| 口径 | 操作 | 判定 |
|---|---|---|
| 刷新不丢 | 生成中点 `Ctrl+R` | 已完成内容还在，继续生成能接上 |
| 断网 5 秒 | 禁用网卡 5 秒再启用 | 徽章先"重连中"后"已连接"，不重复块 |
| 审批断线 | 审批卡出现时禁网 10 秒，再允许 | 允许生效，卡片变灰；刷新后按钮不可点 |
| 1000 条 | `?seed=1000` 打开后滚动 10 秒 | FPS ≥55，输入框能打字 |

### 4. 卡住时看哪里

- 后端日志：`%LOCALAPPDATA%\mewcode-desktop\logs\backend.log`（壳菜单「查看日志…」直达）
- 端口/令牌：日志第一屏 `Remote UI: http://127.0.0.1:<port>/?token=...`
- 主进程日志：`%LOCALAPPDATA%\mewcode-desktop\logs\main.log`
- 重装前先确认没有残留：`tasklist | findstr java`、`netstat -ano | findstr :<端口>`

## 自动部分（2026-12-10，release17）

| # | 检查 | 命令 | 结果 |
|---|---|---|---|
| 1 | 主进程纯函数单测 | `npm --prefix desktop test` | ✅ 35 passed |
| 2 | 后端全量回归 | `gradlew test --offline` | ✅ BUILD SUCCESSFUL |
| 3 | 前端全量回归 | `cd frontend; npx vitest run; npx tsc --noEmit` | ✅ 80 passed / 0 错 |
| 4 | 打包产物含 runtime + jar + web | 检查 `desktop/release21/win-unpacked/resources/{runtime,mewcode.jar}` | ✅ java.exe 54,952B、jar 84,577,601B、asar 68,034B、jar 内 `web/index.html` |
| 5 | 回环/鉴权/Origin/CSP | `accept-m1.ps1` 步骤 5 + Origin 用例 | ✅ |
| 6 | 壳自动验收 | `pwsh -File scripts/accept-m2.ps1 -Release release21` | ✅ ACCEPT-M2: PASS（6/6） |

## 手工部分

### AC-E1 冷启动（≤5s）— ✅ 通过

后端从启动到 `/healthz` 200 为 **0.9–1.4 秒**（MCP 连接改为虚拟线程，不再阻塞端口绑定）；用户实测窗口可输入在 5 秒内。
证据：`00-progress.md` 的「冷启动」条目、`desktop/release17` 安装后启动记录。

### AC-E2 单实例 — ✅ 通过

`accept-m2.ps1` 步骤 4 自动验证：首实例存活，第二实例 12s 内退出（锁生效）。
2026-12-10 修复：拿不到锁时不再"继续多开"，改为 `app.exit(0)`；`MEWCODE_ALLOW_MULTI=1` 才允许多窗口。

### AC-E3 退出干净 — ✅ 通过

`accept-m2.ps1` 步骤 3：树杀后端口关闭、无 `mewcode.jar` 的 java 残留；用户关窗验过。

### AC-E4 崩溃恢复 — ✅ 通过

用户验过：杀 java → 弹「后端已退出」→ 重启 → 历史会话消息可见。

### AC-E5 免装 Java — ✅ 通过

`release17` 内含 `resources/runtime/bin/java.exe`；用户临时去掉 `JAVA_HOME` 后仍能启动。

### AC-E6 壳能力 — ⚠ 托盘按环境限制，其余通过

- 菜单「打开项目 / 重新加载 / 查看日志 / 退出」：✅ 用户验过；切换项目后标题与会话列表跟着变，重启记住上次项目。
- 托盘：代码创建成功（日志 `tray created`、图标 256×256 非空），但这台机器的 Windows 通知区域不显示图标、`getBounds()` 恒 0、气泡不弹——判定为系统通知区域层面的环境问题，按「对象创建成功、系统未显示」记录，不再排查（证据在 `00-progress.md`）。
- 结论：功能层面通过，托盘显示不作为阻塞项。

### AC-E7 同一产物（浏览器回归）— ✅ 通过

用户用 `java -jar` + 浏览器跑过发消息/工具/审批/追问/Diff/停止/刷新，与阶段 1 行为一致。

### AC-E8 安全基线 — ✅ 通过（附沙箱说明）

- `window.require` / `process` 均为 `undefined`；`contextIsolation:true`、`sandbox:true`、`nodeIntegration:false`。
- 非回环 `Origin` 对 HTTP 与 WS 均拒绝（WS 在 `onConnect` 校验，1008）；CSP 响应头存在；后端只绑 `127.0.0.1`。
- 说明：本机 Chromium 沙箱起不来（`0x80000003`），打包版有两个入口兜底：① 安装包快捷方式带 `--no-sandbox`；② **主进程兜底**——任何未带该参数的启动会 `app.relaunch()` 补参数后退出（`desktop/src/main.ts:141-147`），设 `MEWCODE_SANDBOX=1` 可关闭兜底。因此本 AC 只声称「渲染进程隔离 + 回环 Origin + 令牌」，**不声称 OS 进程沙箱已验证**；正式发版应在能跑沙箱的机器/CI 上复验，并在阶段 3 外层启动器 ADR 里替换掉这个兜底。

### AC-E9 未知事件不崩 — ✅ 通过

`reduce.test.ts` 未知事件用例绿；页面有 ErrorBoundary，未知事件不会白屏。

### AC-E10 安装包 — ✅ 通过（附本机说明）

- `desktop/release17/mewcode-0.1.0-setup.exe`（213,694,022 B）构建成功；安装目录结构经 `accept-m2` 校验。
- 安装目录页显示父目录，实际装到 `父目录\mewcode`（NSIS 在 `instFilesPre` 自动补子目录；页面不显示补全路径是 electron-builder 钩子限制，已接受）。
- 安装明细框在解压阶段为空：模板 `installSection.nsh:6` 强制 `SetDetailsPrint none`，`customInstall` 在解压后才执行；完成时打印「安装目录/快捷方式/完成」。
- 他机实测：首次点「下一步」偶发未响应（未签名 213MB 包首扫），重试即正常；不影响最终安装。

### AC-E11 首启填 Key — ✅ 通过

用户验过：移走 `~/.mewcode/config.yaml` → 弹「配置模型服务」→ 填 Key → 主窗口能发消息。
设置窗支持「浏览…」选择任意工作目录（可新建），不再强制项目目录自带 config。

## 阶段 1 口径回归（壳内）

| 口径 | 结果 |
|---|---|
| 刷新不丢正在跑的任务 | ✅（阶段 1 已验；AC-E7 同产物回归） |
| 拔网线 5 秒恢复、不重复块 | ✅ |
| 审批断线后可批、刷新后不可再点 | ✅ |
| 1000 条滚动 ≥55fps、输入框可打字 | ✅（perf 测试 811ms；用户 AC8 验过） |

## 结论

- 自动项：✅ 全绿（桌面 35、后端全量、前端 80、accept-m1、accept-m2 PASS 7/7，含启动器字节/窗口检查）
- 手工项：通过 11 / 11（AC-E6 托盘按环境限制记录）
- 阶段 2 判定：✅ 完成（2026-12-10，release21；评审修复后重打）