# 阶段 2 验收清单（checklist-m2）

> 对应 `plan-m2-electron.md` AC-E1–E11。自动项尽量落到 `desktop` 单测与 `accept-m1.ps1`；其余手工填结果。
> 阶段 1 的四条口径（刷新不丢、断网 5 秒恢复、审批断线可批、1000 条滚动）在壳里**回归一遍**，不新造指标。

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
日志：`%APPDATA%\mewcode-desktop\logs\backend.log`。

### 2. 各项怎么造条件 / 看结果

| 项 | 你要做的 | 看到什么算过 |
|---|---|---|
| AC-E1 | 关掉所有窗口，双击 `desktop\release2\win-unpacked\mewcode.exe`，掐表到能输入 | ≤5 秒 |
| AC-E2 | 窗口开着，再双击一次 exe | 不出现第二个窗口，已有窗口跳到前面 |
| AC-E3 | 关窗口后执行 `tasklist \| findstr /i "java.exe"` | 没有 `mewcode.jar` 的 java 进程；`netstat -ano \| findstr :<端口>` 为空 |
| AC-E4 | 任务管理器结束 `java.exe`（或 `taskkill /IM java.exe /F`）后回到窗口 | 弹"后端已退出"，点重启后能继续；左栏点一个历史会话，消息能看到 |
| AC-E5 | 临时把 `JAVA_HOME` 改名：`Rename-Item D:\develop\jdk D:\develop\jdk.bak`，再启动 exe；验完改回 | 仍能启动（用 `resources\jre`） |
| AC-E6 | 托盘图标右键；菜单里点"打开项目"，选一个别的目录；重启壳 | 四项菜单可用；项目名/会话列表跟着变；重启记住上次项目 |
| AC-E7 | `java -jar build\libs\mewcode.jar --remote`，浏览器打开日志里的完整地址 | 发消息/工具/审批/追问/Diff/停止/刷新与阶段 1 一致 |
| AC-E8 | 壳里按 `F12` → Console 依次输入：`typeof window.require`、`typeof process`；再执行 `fetch('http://<本机局域网IP>:<端口>/healthz').then(r=>r.status).catch(e=>'blocked')`；Network 里点 `/` 看响应头 | `undefined`、`undefined`、`blocked`、响应头含 `content-security-policy` |
| AC-E9 | 用测试代替手工注入：`cd frontend; npx vitest run src/stores/reduce.test.ts`；DevTools 里页面有 ErrorBoundary，未知事件不会白屏 | 测试绿；页面不崩 |
| AC-E10 | 双击 `desktop\release2\mewcode-0.1.0-setup.exe` 安装→启动→控制面板卸载 | 安装目录含 `resources\jre\bin\java.exe` 与 `resources\mewcode.jar`；卸载后进程/服务无残留 |

### 3. 阶段 1 四项口径在壳里回归

| 口径 | 操作 | 判定 |
|---|---|---|
| 刷新不丢 | 生成中点 `Ctrl+R` | 已完成内容还在，继续生成能接上 |
| 断网 5 秒 | 禁用网卡 5 秒再启用 | 徽章先"重连中"后"已连接"，不重复块 |
| 审批断线 | 审批卡出现时禁网 10 秒，再允许 | 允许生效，卡片变灰；刷新后按钮不可点 |
| 1000 条 | `?seed=1000` 打开后滚动 10 秒 | FPS ≥55，输入框能打字 |

### 4. 卡住时看哪里

- 后端日志：`%APPDATA%\mewcode-desktop\logs\backend.log`（壳菜单"打开日志"直达）
- 端口/令牌：日志第一屏 `Remote UI: http://127.0.0.1:<port>/?token=...`
- 主进程日志：`%APPDATA%\mewcode-desktop\logs\main.log`
- 重装前先确认没有残留：`tasklist | findstr java`、`netstat -ano | findstr :<端口>`

## 自动部分

| # | 检查 | 命令 |
|---|---|---|
| 1 | 主进程纯函数单测 | `npm --prefix desktop test` |
| 2 | 后端全量回归 | `gradlew test --offline` |
| 3 | 前端全量回归 | `cd frontend; npx vitest run; npx tsc --noEmit` |
| 4 | 打包产物含 jre + jar + web | 检查 `desktop/release2/win-unpacked/resources/{runtime,mewcode.jar}` |
| 5 | 回环/鉴权/Origin/CSP | `accept-m1.ps1` 步骤 5 + 新增 Origin 用例 |

## 手工部分

### AC-E1 冷启动（≤5s）

1. 双击安装后的 exe（或 `win-unpacked/mewcode.exe`）。
2. 计时到"已连接"且能输入。
3. 结果：☐ 通过（____ 秒）/ ☐ 失败

### AC-E2 单实例

1. 已开一个窗口时再双击一次。
2. 预期：不新增窗口，已有窗口置前。
3. 结果：☐ 通过 / ☐ 失败

### AC-E3 退出干净

1. 关闭窗口 → 任务管理器看 `java.exe`。
2. 预期：5 秒内退出；无 `mewcode.jar` 残留。
3. 结果：☐ 通过 / ☐ 失败

### AC-E4 崩溃恢复

1. 任务管理器结束 java 进程。
2. 预期：弹窗"后端已退出"，点重启后恢复；打开一个历史会话可见消息。
3. 结果：☐ 通过 / ☐ 失败

### AC-E5 免装 Java

1. 临时把 `JAVA_HOME`/`PATH` 中的 Java 去掉（或改名 `D:\develop\jdk`）。
2. 启动壳。
3. 预期：仍能启动（使用 `resources/jre`）。
4. 结果：☐ 通过 / ☐ 失败

### AC-E6 壳能力

1. 托盘菜单：打开项目、重新加载、打开日志、退出。
2. 原生目录选择器切换到一个已有会话的项目；重启壳后记住上次项目。
3. 结果：☐ 通过 / ☐ 失败

### AC-E7 同一产物（浏览器回归）

1. 直接起 `java -jar build/libs/mewcode.jar --remote`，浏览器打开完整地址。
2. 跑一遍发消息/工具/审批/追问/Diff/停止/刷新。
3. 预期：与阶段 1 一致。
4. 结果：☐ 通过 / ☐ 失败

### AC-E8 安全基线

1. DevTools：`window.require` 为 undefined；`process` 不可见。
2. `fetch('http://<本机IP>:<port>/healthz')` 连接失败（只监听回环）。
3. 用非回环 `Origin` 手动发 `/events`、`/ws`，应被拒。
4. 页面响应头含 CSP。
5. 结果：☐ 通过 / ☐ 失败

### AC-E9 未知事件不崩

1. 用脚本向 `/events` 注入一条未知 `type`（可在测试里 mock）。
2. 预期：页面忽略，不白屏。
3. 结果：☐ 通过 / ☐ 失败

### AC-E10 安装包

1. 用 `desktop\release2\mewcode-0.1.0-setup.exe`（正常机器直接双击；本机 TEMP 受限时用解压后的 `win-unpacked`）。
2. 安装 → 启动 → 卸载。
3. 预期：安装目录含 `resources\runtime\bin\java.exe`（`jre` 是旧名）与 `mewcode.jar`；卸载后无残留。
4. 结果：☐ 通过 / ☐ 失败

### AC-E11 首启填 Key（新）

前提：这台机器上没有 `~/.mewcode/config.yaml`，且程序目录里也没有可用的 provider 配置。

1. 双击 `win-unpacked\mewcode.exe`（或安装后的快捷方式）。
2. 预期：先弹「配置模型服务」窗口，字段：API Key、Base URL、模型名、协议、工作目录。
3. 填 Key（Base URL 默认 `https://api.deepseek.com/v1`）→「保存并启动」。
4. 预期：配置写到用户级目录，随后主窗口打开，能发一条消息。位置按可写性自动选：`C:\Users\<你>\.mewcode\config.yaml` → `%LOCALAPPDATA%\mewcode-home\.mewcode\config.yaml` → 程序目录 `data\.mewcode\config.yaml` → `%TEMP%\mewcode-home\.mewcode\config.yaml`（`main.log` 里 `home dir=... redirected=` 会写明用了哪个）。
5. 菜单「文件 → 设置 API Key…」能重新打开该窗口。
6. 结果：☐ 通过 / ☐ 失败（哪一步：__通过，但是有需要改的地方：工作目录随便选一个空目录 → 「保存并启动」（并不能随便选是固定死的，改为可选择任意工作目录）__）

> **想让我帮你验时，把下面这段发给我（在项目目录开会话）：**
> 「按 docs/03-frontend/checklist-m2.md 验 AC-E11：先备份并移走 ~/.mewcode/config.yaml，再启动 desktop\release8\it\mewcode.exe --no-sandbox，把设置窗截图/字段和写入后的 config.yaml 发我。」

## 阶段 1 口径回归（壳内）

| 口径 | 结果 |
|---|---|
| 刷新不丢正在跑的任务 | ☐ |
| 拔网线 5 秒恢复、不重复块 | ☐ |
| 审批断线后可批、刷新后不可再点 | ☐ |
| 1000 条滚动 ≥55fps、输入框可打字 | ☐ |

## 结论

- 自动项：☐ 全绿
- 手工项：通过 ___ / 11
- 阶段 2 判定：☐ 完成 / ☐ 未完成（原因：__________）

