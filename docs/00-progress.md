# 进度与交接（这个文件是记忆，不是文档）

> 新会话第一件事：读这个文件，从「下一步」继续。不要重读全部历史。
> 规则：每通过一个审批点，更新本文件的「当前阶段 / 已完成 / 下一步」三节。

**项目**：mewcode-java 可视化前端 v1（TUI 内核已有，补 Web 前端 + Electron 壳）
**更新**：2026-12-17

## 协作约定（任何会话、任何分叉都必须遵守）

> 约定写在文件里，而不是只活在某次对话里——所以换会话、开分叉都自动继承。

1. **审批点必须停。** 每份文档写完就停，等用户明确批准再进下一步；不用"看起来没问题"代替批准。
2. **自动裁定的范围。** 只自动定"取值类"决定（容量、超时、字段形态、类型合并）；凡影响 F/AC 范围的决定（是否落盘、是否允许部分回答、是否新增验收项）必须问。
3. **不交空心文档。** 交付审批的文档不留"待定 + 空值"；能按推荐值填的先填上，真可选项单独列出。
4. **裁定要留痕。** 每个自动决定写成 `决策: <结论> — <依据> — <错了的代价>`，并更新本文件。
5. **docs/ 单写者。** 同一时间只允许一个会话推进 `docs/` 下的文档，避免分叉会话互相覆盖（文件系统无冲突检测）。要并行，就在本文件写清"哪个会话负责哪个目录"。
6. **先证据后结论。** 报"通过/完成"之前先跑验证命令并看到输出。

## 当前阶段

**阶段 1 / 2 / 3 全部关账**（2026-12-13），交付 `desktop/release29/`：

- 阶段 3 四件套（历史持久化、工具输出流式、启动器沙箱降级、会话导出）全部落地；用户独立复验 AC-M3-1…6 全过（结果见 `checklist-m3.md` 结果表）。
- 本会话复核：`accept-m3 -Release release29` **PASS 4/4**；用户侧 `accept-m1` 7/7、`accept-m2` PASS。
- 交付物：`release29\mewcode-0.1.0-setup.exe`（213,700,145B）、`mewcode-0.1.0-portable.zip`（259,956,566B）、`win-unpacked\启动-mewcode.cmd`。
- 自动口径：前端 **96** 项、desktop **40** 项、后端全量绿。
- 分支只剩 `main`；`tasks-m0..m3` 全部 ☑；阶段 1/2/3 文档在 `docs/` 归档。

**遗留（均有兜底，不阻塞交付）**：托盘图标本机通知区域不显示；`%LOCALAPPDATA%` ACL 导致 userData 重定向；静默安装 `/S` 被本机安全软件拦（手动向导正常）。~~PTY 终端 / 待办面板 / 多窗口未做~~ → **阶段 4 已关账**（见下）。

**阶段 4（m4）关账**（2026-12-14）：四件套 = 签名接入 / 待办面板 / PTY 终端 / 多窗口（主可写+观察窗只读）。用户按 `checklist-m4.md` 手工复验 **B/C/D/E 段全部 PASS**（原话「BCDE我均已测试完成并通过了」）；A 段由脚本覆盖（A1、A3 已过，A2 自签为可选项未做）。

- A 段（签名）：☑ 构建接入 + `signing.md` + `signing-skipped.txt` 兜底（commit `ea1905a8` 起）。
- B 段（待办面板）：☑ `TodoStore`/`TodoWriteTool`/`todo_update`/服务端持久化/前端面板，测试全绿（commit `49886d41`、`2f987b81`）。
- C 段（PTY 终端）：☑ pty4j 0.14.0 + `/terminal` 帧 + xterm 面板；真机冒烟 PASS（commit `53667194`、`5c236458`、`ea0440f5`）。
- D 段（多窗口）：☑ 每会话 `SessionHubs` + `/events?session=` + 桌面观察窗 + 前端只读模式；`transport.md` v1.2（commit `304e7404` 与 D 段提交）。
- E 段：☑ `accept-m4.ps1` **6/6 PASS**；`checklist-m4.md` 含自动项 + 手工 AC "发给 AI 的话" 复验步骤；安装包重建于 2026-12-13 18:14（`desktop\release\mewcode-0.1.0-setup.exe`，218,088,932B，未签名 + `signing-skipped.txt`）。
- 阶段 4 关账并归档（2026-12-14）：自动项 `accept-m4.ps1` **6/6 可复现** + 手工 B/C/D/E 全 PASS + reviewer 终审问题清零；发布归档 **`desktop\release30`**（setup.exe 218,119,812B @19:41:39、win-unpacked.zip 256.41MB、`SHA256SUMS.txt`、`README-release30.md`）。
- 复验轮修复（全部计划外、已进主线）：发送无反应（TodoWrite schema NPE）、`/plan` 卡死（计划路径反斜杠未豁免 + ExitPlanMode 失败仍结束回合 + 远程模式不恢复权限）、命令回显与紧贴参数、终端不可用（`java.io.tmpdir` 固定到 userData）、终端满屏红（PSReadLine 历史路径）、右键菜单只在右键弹（`Menu.ContextMenu`）、观察窗「未活动」（localStorage + `storage` 事件）。
- 关账后热修（2026-12-13 17:5x）：**"发消息没反应"** 根因是 `TodoWriteTool.schema()` 返回裸 JSON Schema，`ToolRegistry` 在 openai 协议下 `Map.of(base.get("name")…)` 拿到 null 直接 NPE，每轮 `agentLoop` 首行崩溃；已修 schema + 补注册表级回归测试，并让 `Agent` 在 `LoopComplete(0)` 之前把异常当 `ErrorEvent` 抛出（此前错误被静默吞掉）。详见下文「2026-12-13 发送无反应的根因」。

**阶段 5（m5）D 方向（会话与记忆）关账**（2026-12-15）：

- [x] 检查点：每轮落 `FileHistory` 快照（`Snapshot{id, recordCount, userText, files}`），`checkpoint` 事件驱动时间线分隔标记；`GET /sessions/{id}/checkpoints` + `.../{cid}/preview`。
- [x] 三档回滚：`POST /sessions/{id}/rewind`（`code_and_conversation` / `conversation_only` / `code_only`），先截断对话再回滚文件、最后丢弃后续快照；`409 busy/wrong_session`、`410 snapshot_expired`；`rewind` 事件实时通知。
- [x] 跨会话搜索：`GET /search?q=&limit=` 全文扫描 `.mewcode/sessions/*.jsonl`；`record` 口径 = `SessionManager.loadSession` 记录空间（跳过空行/坏行/空记录），搜索面板按 record 跳到对应块。
- [x] 用量落盘：`.usage.jsonl` 侧车 + `GET /sessions/{id}/usage`（逐轮 + 累计，缺失时 200 空数据降级）；上下文占用条 + `context_usage` 事件。
- [x] 压缩可视化：`compact` 事件带 `summaryChars / keepCount / beforeTokens / afterTokens`，时间线压缩分隔条；手动 `/compact` 成功改发事件而非 `system` 消息。
- [x] 协议 v1.4（`events.md` §3.4、`transport.md` §5.5–5.7）+ `scripts/accept-m5.ps1`（模型无关冒烟）。
- [x] 结论（一行）：D 方向四项（检查点/回滚、跨会话搜索、用量、压缩可视化）全部落地，前端 **155** 项（27 文件）+ 后端 gradle 全量 **450** 项（74 类）全绿，协议升到 v1.4。
- [x] 发布归档 **`desktop\release31`**（2026-12-15）：`mewcode-0.1.1-setup.exe`（218,144,152B，sha256 `CAF6D560…`，未签名 + `signing-skipped.txt`）、`mewcode-0.1.1-win-unpacked.zip`（268,903,246B，271 项，sha256 `B65AE73B…`，根目录解压即用）、`SHA256SUMS.txt`、`README-release31.md`。
  - 打包取自 **`m5-d` tag / `8c17a1c3`**；`main` 与 `m5-d` tag 已推 `origin`。
  - 证据：`accept-m5.ps1`（pwsh 7 + Windows PowerShell 5.1）**6/6 PASS**；打包产物冒烟（win-unpacked 内置 JRE + 内置 jar）**5/5 PASS**（healthz / checkpoints / usage / search / rewind 410）；打包前全量 `gradlew test` **457/457**、vitest **156/156**、`tsc` 0。

**阶段 5 收尾关账**（2026-12-17）：用户按 `checklist-m5.md` 手工复验 **A–F 段全部 PASS**（含 D1–D4 压缩可视化/压缩后回滚、C3 桌面端 F5）。自动项 `accept-m5` 6/6、`accept-m5-packaged` 5/5。

- 验收轮修复（release32→36，全部计划外、已进主线）：
  - `794fa9ff fix(web): 回滚后发送被吞与忙提示不消失`；`9e9b4d70` 修正 B1 搜索示例词。
  - `087fc68f fix(ui): 累计用量随每轮刷新、上下文占用条加百分比读数、桌面端支持 F5 刷新`（C1/C2/C3）。
  - `c226d61d fix(llm): 关流兜底补 StreamEnd + 放宽空闲超时；一次性提示 3 秒自动消失`（D1 大上下文长输出误报 `Stream timeout`、一次性提示常驻）。
  - `2ea27df1 fix(filehistory): 快照按 @s{id} 独立存盘`（D3 抓到回归：同一文件多轮编辑后检查点备份互相覆盖，回滚会还原成错误版本）。
  - `f0f7878e fix(terminal): 重开仍存活的终端补一次屏幕重绘`（M4 C4 重开黑屏、要按键才出提示符）。
  - `8c7fde6d` 首字延迟分段计时（`MEWCODE_TIMING=1` 开启，默认关闭）；`1f099fb7` 等首字占位「等待模型响应… 已 Ns」。
- 证据：后端 `gradlew test --offline` → **76 suites / 466 tests（4 skipped）0 失败**；前端 `vitest` → **27 文件 / 163 项**；`tsc --noEmit` 0 错；`accept-m5-packaged.ps1` 对 release36 **5/5 PASS**；`git` `main` 已推 `origin`。
- **最终验收归档 `desktop\release36`**（2026-12-16 出包，2026-12-17 关账）：`mewcode-0.1.1-setup.exe`（218,146,419B，sha256 `DB06CDE5…C2638E`）、`mewcode-0.1.1-win-unpacked.zip`（268,906,562B，271 项，sha256 `081C4AF6…F33A00`）、`SHA256SUMS.txt`、`README-release36.md`；包内 `resources\mewcode.jar` 89,183,213B，sha256 `7391EBD9…275B1F`，与 `build\libs\mewcode.jar` 一致。
- 已知 minor（不阻塞交付）：实时 usage 不刷「累计」（刷新页面才更新）、rewind 不回滚 `.usage` 侧车、观察窗遇 `/clear` 会空屏。

## 阶段 3 收尾（2026-12-13，完成）

验收反馈修复（release25→29，均计划外，已进主线）：

1. **release25**：会话名显示时间戳（空标题→"新会话"）；新建会话后右上角一直"重连中"+消息被吞（activate 对新会话 404 → 前端从不 `conn.start()`；改为空会话 activate 不 404 + 前端 404/错误兜底 + `pushLocal` 乐观上屏）；新建会话列表不刷新。
2. **release26**：AC-M3-1"发一次显示两次"——本地回显 + 服务端 `replay_user` 双写；改为只认服务端事件（刷新/重连可从缓冲补回）。
3. **release27**：每次重启自动新建会话——启动时复用最近一条历史会话，无历史才新建空会话。
4. **release28**：AC-M3-5 导出失败——`Downloads` 目录 ACL 拒绝写入；改为 preload IPC → 主进程 `dialog.showSaveDialog`（默认文档）+ `fs.writeFile`，页面显示「已导出：<完整路径>」/具体错误；纯浏览器模式仍退回 `<a download>`。
5. **release29**：导出提示 3 秒自动消失（`frontend/src/lib/flash.ts`；失败提示常驻）。

计划内、明确留到 m4 的动机：PTY 终端需要原生依赖；待办面板缺 todo 工具契约；多窗口牵动单实例/端口模型。

阶段 1/2 已完成（见下方历史）。

- **已知环境限制（必须遵守，用户 2026-12-09 明确要求写进文档）**：
  1. `C:\Users\Lenovo\AppData\Roaming\mewcode-desktop` 的所有者是 `BUILTIN\Administrators`，ACL 授权表里 `CodexSandboxUsers` 只有 `(RX)`；普通权限进程在这个目录创建 Chromium 单实例锁文件失败（`Lock file can not be created! Error code: 5`），窗口起不来。**已由 userData 重定向解决（见下条），无需管理员**。
  2. 因此用户数据目录不再用 Roaming：`pickUserDataRoot()` 先探测 `%LOCALAPPDATA%\mewcode-desktop` 可写性，不可写退 `%TEMP%\mewcode-desktop-data`（`de9f33c7`）；日志写到 `userData\logs`，另在 `%TEMP%\mewcode-desktop-boot.log` 双写启动记录。**2026-12-10 普通权限实测通过**：打包版窗口创建 + 页面加载成功（`--no-sandbox` + `MEWCODE_PROJECT`），**不再需要管理员运行**。
  3. 主进程健康检查不能改用全局 `fetch`：本机系统代理会把 `127.0.0.1` 转发走 → 用 `node:http` + `app.commandLine.appendSwitch('no-proxy-server')`（`510bc0cd`）。
  4. 反复试错会留下后端 `java.exe` 孤儿进程并争抢会话库，拖慢冷启动；启动前清理或退出时确保回收。
  5. 本机 Electron 38 的 Chromium 沙箱起不来（`GPU process launch failed: error_code=18` → `FATAL GPU process isn't usable`，退出码 `-2147483645`=0x80000003）；**最小 hello-world 同样复现**，与业务代码无关。绕法：真实命令行带 `--no-sandbox`（已写进 `desktop/package.json` 的 `dev` 脚本）。
  6. `ELECTRON_RUN_AS_NODE=1` 若从宿主环境继承会让 `electron .` 退化为纯 Node（`app` undefined）秒退；`desktop/scripts/dev.js` 已 delete 该变量，正常终端无此问题。
- Electron 二进制下载需镜像：`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`（GitHub 直连 ECONNRESET，已实测；Electron 38.8.6 已装）。
- **本机打包 release25 的可用命令**（`%LOCALAPPDATA%` 不可写，必须全部重定向到项目内缓存）：
  ```
  cd desktop
  $env:ELECTRON_CACHE='D:\develop\mewcode-java\desktop\.cache\electron'
  $env:ELECTRON_BUILDER_CACHE='D:\develop\mewcode-java\desktop\.cache\electron-builder'
  $env:TMP='D:\develop\mewcode-java\desktop\.cache\tmp'; $env:TEMP=$env:TMP
  npx electron-builder --win nsis --publish never "--config.directories.output=release25" "--config.electronDist=node_modules/electron/dist"
  ```

- 2026-12-09 第六轮修复（AC5/AC6 复测）：① WS 上行帧漏了 `data` 层，`ask_user_response` 从未进入后端处理（按钮灰但模型收不到）→ 改为 `{type, data:{id, answers}}`，真实服务冒烟确认 `tool_result` 收到答案、模型继续；② OpenAI 兼容流 usage-only chunk 在 finish chunk 之后，`Agent` 见 0 值 `StreamEnd` 就退出导致用量恒 0 → 客户端暂存 stopReason、等 usage/`[DONE]` 合成唯一 StreamEnd，冒烟 `inputTokens=6295/outputTokens=3`。
- `pwsh scripts/accept-m1.ps1` **7/7** 通过（2026-12-09 15:43，最新一轮）：前端 **79** passed、1000 块渲染 772ms、后端全量绿、jar 含 `web/`、鉴权/补发/缺口/下行帧全对、历史回放 events=40 latest=40。
- 三轮修复的真问题：
  1. Javalin `SseHandler` 回调返回即关连接 → `ServletSseSink`。
  2. `EventRingBuffer.covers()` 把"客户端 seq 领先"误判为可补发 → 改为不可补发，触发 `resync_required`。
  3. **令牌流程**：启动日志打裸地址 → 用户把令牌粘进路径 → 读不到 `?token=`、回退旧 localStorage → 401 无限重连。已打印完整带令牌地址、401 显示"令牌无效"页、新增历史回放。
  4. `/ws` 之前不受令牌保护（before 不覆盖 WS 升级）→ WS 用 `?token=` 校验。
  5. **SSE 连接真的会断（关键）**：`/events` 路由返回时 Javalin 结束请求，`startAsync` 也活不下来 → 前端每秒重连、靠缓冲区重放，表现为"一直重连中 + 文本成批蹦出"。改为**路由线程守连接**（`Thread.sleep` + 15s 心跳，写失败退出）。实测 `stream_text` 逐帧到达（12 帧/200ms 级）。
  6. **状态徽章**：`Connection` 从不发 `open` → 徽章永远"重连中"。`sse.ts` 增加 `onOpen` 回调后按 `open` 显示"已连接"。
  7. **AC3 全部命令执行失败**：`BashTool` 硬编码 `bash -c`，Windows 上落到 WSL 入口（缺 `/bin/bash`）。新增 `tool/impl/ShellResolver`：优先 Git Bash、退回 `powershell.exe -NoProfile -Command`、`MEWCODE_SHELL` 可覆盖；实测 `echo mewcode-ok` 返回原文。
  8. **AC4 `Stream timeout`**：`consumeAgentEvents` 在审批挂起时 30 秒 poll 超时直接发 error；改为审批未决则继续等。
  9. **AC5 黑屏根因**：`ask_user` 的 options 发的是 `{label,description}` 对象，`QuestionCard` 当字符串渲染 → React 抛 "Objects are not valid as a React child" → 白屏。后端改发 `label` 字符串，前端加 ErrorBoundary。
- **多会话**：新建/切换/工具块回放已补（事件缓冲 + 磁盘工具链回放）；生成中切换返回 409，前端回退选中项。
- **日志**：`RemoteServer` 自带控制台日志（`log()`，前缀 `[HH:mm:ss]`）——访问日志（Javalin `requestLogger`，含 status/耗时）、SSE 建连/断开、用户消息/回合结束、工具调用/结果、审批请求/答复、LoopComplete、Agent 错误、会话新建/切换。项目依赖 `slf4j-nop`，Javalin/Jetty 自己的 slf4j 日志被丢弃；要看它们需换 `slf4j-simple`（要用户同意）。
- **打包陷阱**：`shadowJar` 不依赖 `npm run build`，改前端后必须先 `npm run build` 再打包。
- **下一步**：用户审阅 `plan-m2-electron.md` + `tasks-m2.md`；批准后从 Task 1（`desktop/` 脚手架）开始。

## 已冻结的决策（改动须写 ADR，不得直接改）

见 [frontend-selection-checklist.md](frontend-selection-checklist.md) §1.5，摘要：

- D1 Electron + 内置 JRE；D2 React 19 + TS + Vite；D3 Mantine 9（token 映射进 `createTheme`）
- D4 下行 SSE（带 `id`+`seq`、支持 `Last-Event-ID` 重放）+ 上行 WS（**只上行，永不回显事件**）+ 审批用 REST
- D5 react-markdown 增量批渲染；D6 schema 驱动通用工具卡；D7 全 CodeMirror（Diff 用 `@codemirror/merge`）
- D9 Zustand 切片（session / stream / ui / approval）；D10 jlink + jpackage；D8 终端延后；D10-b GraalVM 观察项不排期

## 已完成

- [x] 选型清单定稿（2026-12-07，见 `docs/frontend-selection-checklist.md`）
- [x] `docs/03-frontend/spec-visual-v1.md`：F1–F18 / N1–N7 / AC1–AC9 ← **已获用户批准 2026-12-07**
- [x] `docs/02-protocol/events.md` v0.1：帧格式、上下行事件表、seq 与重放、审批四态、错误码、兼容规则 ← **已获用户批准 2026-12-07**
- [x] `docs/01-architecture.md` v0.1：一页图、进程模型、三条不变量、职责边界、ADR 索引 ← **已获用户批准 2026-12-07**
- [x] `docs/02-protocol/transport.md` v0.1：端点表、SSE 细节、WS 指令、REST、鉴权、生命周期时序 ← **已获用户批准 2026-12-07**
- [x] `docs/99-approval-snapshot.md`：审批摘要（每份文档审批前先更新它）
- [x] `docs/03-frontend/plan-m0-protocol.md` v0.1：10 个任务（Files/Interfaces/失败测试先行）← **已获用户批准 2026-12-07（"计划过"）**
- [x] `docs/03-frontend/tasks-m0.md`：可勾选任务表 + 阶段收尾三连 ← **已获批准并全部勾完**
- [x] 阶段 0 实现（2026-12-07）：`remote/protocol/` 下 `EventEnvelope`、`EventCodec`（含 `from(AgentEvent)`）、`EventPayload`、`SeqAllocator`、`EventRingBuffer`、`SseHub`、`SseSink`、`JavalinSseSink`、`ApprovalRegistry`、`ServerToken`；`agent/FileChangeProbe.java`
- [x] `RemoteServer` 改造：`GET /events`（SSE）+ `GET /healthz` + `GET /sessions` + `GET /approvals` + `POST /messages` + `POST /approvals/{id}`；bind 改 `127.0.0.1`；WS 只上行；下行统一经 `SseHub`
- [x] 测试：EventCodecTest 5 / EventRingBufferTest 8 / SseHubTest 7 / EventMappingTest 11 / NewEventMappingTest 4 / FileChangeProbeTest 6 / ApprovalRegistryTest 6 / ServerTokenTest 3 / ContractSnapshotTest 4（共 54 个协议相关用例），全量 `gradlew test` 绿
- [x] `scripts/accept-m0.ps1`：5 项验收全部通过（用 `pwsh` 跑，别用 Windows PowerShell 5.1，中文编码会炸语法）
- [x] 阶段 1 计划：`docs/03-frontend/plan-m1-frontend.md` + `tasks-m1.md`（14 任务，分四段）← **已获用户批准 2026-12-07（"计划过"）**
- [x] 阶段 1 实现（2026-12-07 ~ 12-08，分支 `feat/m1-web`，13 个提交 `9fe9b86`…`b2445b6`）：
  - `frontend/`：React 19 + TS + Vite 8 + Mantine 9.9 + Zustand；`lib/`（api/sse/seq/connection/token/reduce）、`stores/`（session/stream/ui/approval）、`components/`（Shell/Timeline/各消息块/ToolCard/DiffView/审批卡/Composer）、`perf/render-1000.test.tsx`
  - `build.gradle.kts`：shadowJar 把 `frontend/dist` 打进 jar 的 `web/`；`RemoteServer` 静态托管 + 令牌白名单
  - `scripts/accept-m1.ps1`（6 步）+ `docs/03-frontend/checklist-v1.md`（自动项已填、手工项待用户）
- [x] 阶段 1 自动验收全绿（2026-12-08）：前端 66 passed、1000 块渲染 810ms、后端全量绿、jar 内含 `web/`、鉴权/补发/缺口/下行帧全对
- [x] 阶段 2（Electron 壳）实现与验收（2026-12-09 ~ 12-11，`release23`）：desktop 主进程/打包/首启设置/主题/日志窗/崩溃恢复；`accept-m2` PASS 7/7；用户 AC-E1–E11 全过
- [x] 阶段 3（体验补全）实现与验收（2026-12-11 ~ 12-13，`release29`）：历史持久化、工具输出流式（顺带修超时挂死 bug）、启动器沙箱降级、Markdown 导出；`accept-m3` PASS 4/4；用户 AC-M3-1…6 全过

## 下一步（按序）

**阶段 5（m5）已关账并归档（2026-12-17）**：用户 A–F 段手工复验全 PASS；最终验收归档 `desktop\release36`（详见「当前阶段」M5 收尾关账段）。

**阶段 4（m4）已关账并归档（2026-12-14）**：实现 + 自动验收（6/6 可复现）+ 用户手工复验（B/C/D/E）全部通过，终审问题已修完，发布归档 `desktop\release30`。

1. [x] A/B/C/D 四段实现，测试全绿
2. [x] `accept-m4.ps1` 6/6 PASS
3. [x] 用户手工复验 B/C/D/E 全 PASS
4. [x] 复验反馈修复（详见「当前阶段」关账段）
5. [x] reviewer 只读终审（结论：6 处高优先 + 若干中低，逐条修复并补测试）
6. [x] 出 release30 归档包（`desktop\release30\`：安装包 + win-unpacked zip + SHA256SUMS + README；A2 自签复验仍缺证书）
7. [ ] **下一阶段候选（需先出 spec 再开工，等用户点单）**：
   - 真证书代码签名 + 静默安装加固（本机安全软件拦 `/S`、SmartScreen 提示）
   - 多项目并行 / 多会话并行执行（当前明确只做"单会话执行 + 多会话查看"）
   - 托盘图标与通知区域兼容问题、`%LOCALAPPDATA%` ACL 报错打磨
   - TUI 侧功能追平（`docs/04-tui-manual.md` 与 Web 端差异）
   - `tool_output_chunk` 真正接上 Bash 流式管道（契约已有，产生点未接）

原 m4 候选清单（已被上面的正式范围取代，仅留历史）：

1. **m4 候选（需先出 spec/plan 再开工）**：PTY 终端面板（F19，需原生依赖）；待办/计划面板（F20，需先定 todo 工具契约）；多窗口/多项目并行（牵动单实例与端口模型）。
2. **可选加固**：安装包代码签名（降低 SmartScreen/杀软对静默安装的拦截）；把 `--no-sandbox` 自动降级扩展到安装版快捷方式（需要无控制台的启动器）。
3. **日常维护**：新会话先读本文件；改协议走 `docs/02-protocol/events.md` 并补契约测试；每个阶段按 `plan → tasks → checklist` 三段走。

## 未决问题（下次必须先问）

- ~~单会话还是多会话并行？~~ **已定（用户 2026-12-07）：单会话执行 + 多会话查看**，不做并行跑多个 Agent
- ~~事件环形缓冲容量？~~ **已定：4096 帧/会话**（`new SseHub(4096, sessionId)`），不落盘（历史走 `GET /sessions/{id}/messages`，**已实现**）
- Electron 版本是否与"纯浏览器模式"共用同一份前端构建产物？（当前假设：是）
- `AskUserRequestEvent` 的多问题是否允许部分回答后提交？（当前实现：整组提交，缺省空答案）
- ~~`tool_output_chunk` 何时接上产生点？~~ **已接**：`BashTool` 流式输出经 `StreamingExecutor` 产出 `ToolOutputChunkEvent`，`RemoteServer:1161` 广播 `tool_output_chunk`（终审 2026-12-14 核对）。
- 进程重启后历史丢失：`GET /sessions/{id}/messages` 只回本进程缓冲；要不要落盘到会话文件（阶段 3 再定）
- **多会话未实现**：侧栏只能展示当前会话，没有"新建/切换"；补做要重初始化 Agent/Conversation 并换 `SseHub`（建议单列任务，阶段 2 前定）

## 关键事实锚点（省去重新读代码）

- 事件源：`src/main/java/com/mewcode/agent/AgentEvent.java`，**16 个 record**（原 13 个 + `ToolOutputChunkEvent(toolId, chunk, stream)` + `FileChangeEvent(path, kind, before, after, toolId)` + `TodoUpdateEvent(items)`）
- 桥层（全部在 `src/main/java/com/mewcode/remote/protocol/`）：`EventEnvelope(type,seq,sessionId,ts,data)`、`EventCodec`（`frame` 返回 LinkedHashMap，`toSseData` 出 JSON，`sseBlock` 出三行帧，`from(AgentEvent)` 出 `EventPayload`，审批/thinking-complete 返回 null）、`SeqAllocator`、`EventRingBuffer`（容量 ≤0 抛 IAE；`covers(lastSeq)`：`lastSeq > latestSeq` 直接 false，空缓冲只认 0，否则最旧 seq ≤ lastSeq+1）、`SseHub(容量, sessionId)`、`SseSink` 端口、`ServletSseSink`（`startAsync` + `setTimeout(0)` + 持有 `ServletOutputStream`；Javalin 自带的 `SseHandler` 在回调返回时关连接，**不要用**）、`JavalinSseSink`（仅测试用）、`ApprovalRegistry`（id `perm_N`/`ask_N`，同 id 只结算一次）、`ServerToken`（32 位小写 hex，`MessageDigest.isEqual` 常量时间）
- `RemoteServer`：`GET /`（直接吐 `index.html` 字节，302 会丢 `?token=`）、`GET /index.html`、`GET /assets/*`（`/web` CLASSPATH 静态托管）、`GET /healthz`、`GET /events`（**路由线程守连接**：`ctx.res().getOutputStream()` + 15s 心跳 `Thread.sleep`，写失败退出；`startAsync`/`SseHandler` 都会被 Javalin 在路由返回时结束）、`GET /sessions`、`GET /sessions/{id}/messages`（历史回放：`{sessionId, seq, events:[Envelope]}`，别的 id 404 `unknown_session`）、`GET /approvals`、`POST /messages`（202）、`POST /approvals/{id}`（409 `already_settled`）、`WS /ws`（只上行，**query `?token=` 校验，失败 close 1008**）；`before` 过滤器放行 `/`、`/index.html`、`/healthz`、`/assets/`，其余校验 `Authorization: Bearer <token>`（**before 不覆盖 WS 升级**）；启动打印 `Remote UI: http://127.0.0.1:<port>/?token=<token>`（完整地址，直接可点）与 `Access token`；`/favicon.ico` 仍 401（噪音，未处理）
- 前端关键位置：`frontend/src/App.tsx`（装配：token → 启动时 `listSessions → history(id) → apply → conn.start(latestSeq)`；401 → `link='unauthorized'` 显示"令牌无效"页）、`lib/connection.ts`（SSE+WS+退避重连+`Last-Event-ID`；`start(lastSeq)` 先 seed 游标；SSE 401 停止重试）、`lib/sse.ts`（手写 fetch 解析，`SseHttpError.status`）、`lib/seq.ts`（游标/去重/缺口/`seed`）、`lib/reduce.ts`（块归并：`stream_text`/`thinking_text` 增量、`tool_use` 建卡）、`components/Shell.tsx`（切会话时 `setCurrent` + `stream.reset()`；`LinkState` 含 `unauthorized`）、`lib/token.ts`（URL `?token=` 优先，写 `localStorage.mewcode.token`）、`vite.config.ts`（dev 代理 `127.0.0.1:5200`、`base:'/'`）
- 验收：`pwsh scripts/accept-m1.ps1`（**7 步**，需 danger-full-access；外层别用 `| Select-Object` 接输出，会因缓冲显得卡死；用 `Start-Process -RedirectStandardOutput` 落盘看）
- 测试命令：`.\gradlew.bat test --console=plain`（**必须**带 `sandbox_permissions: danger-full-access`，workspace-write 下 java.exe 起不来）；前端 `cd frontend; npx vitest run` / `npx tsc --noEmit`（同样需要 danger-full-access）
- 旧 `broadcast(Map)` 保留但已改为 `hub.publish(type, data)` 的薄封装，避免一次性改 20 个调用点；新代码用 `publish(type, data)`
- 工具执行 shell：`src/main/java/com/mewcode/tool/impl/ShellResolver.java`（Windows 优先 `C:\Program Files\Git\bin\bash.exe`，否则 `powershell.exe -NoProfile -NonInteractive -Command`；`MEWCODE_SHELL` 覆盖；`BashTool` 已改用）
- 文件变更产生点：`src/main/java/com/mewcode/agent/StreamingExecutor.java`（`executeSingle` 里 `FileChangeProbe.snapshot` → `tool.execute` → `diff` → 发 `FileChangeEvent`；`WriteFile`/`EditFile` 前缀 64 KB 截断）
- 构建：Gradle Kotlin DSL，Java 21 toolchain，JUnit 5.11.4，Jackson 2.21.3，Javalin 6.6.0
- 测试命令：`.\gradlew.bat test --console=plain`（**必须**带 `sandbox_permissions: danger-full-access`，workspace-write 下 java.exe 起不来）
## 阶段 2 交接（2026-12-10，分叉会话末）

分支 `feat/m2-electron`。已提交到 `e3d19e7e`（含 AC-E11 反馈），工作区还有未提交的「日志窗口/托盘兜底」改动（`desktop/src/logWindow.ts` 新增，`main.ts`/`menu.ts`/`tray.ts` 修改）。

**已完成**：Task 1–14 基本落地——端口/令牌/启动器/健康检查/单实例/窗口/菜单/托盘/preload/IPC/jlink runtime/electron-builder 三件套/首启向导（可浏览目录、Key 掩码提示、保留旧 Key）/崩溃恢复/日志。产物：`desktop/release8/win-unpacked`（runtime 60.9MB + `mewcode.jar` 84.5MB + `app.asar`）、`mewcode-0.1.0-portable.zip`（约 213MB）、`release5` 里的装配安装包（213MB，NSIS 装配失败，未打自解压）。手工验收：AC-E1…AC-E11 除托盘外均已走通（用户逐条验过）。

**已知问题（重要）**
1. **托盘图标在本机不可见**：`tray constructed destroyed=false`、图标 256×256 非空、任务栏设置里能看到 `Electron` 项（带 M 图标、开关「开」），但 `^` 里没有；`tray.getBounds()` 在 Windows 恒为 0（不可靠）；`displayBalloon` 气泡也不弹（AUMID 已改 `process.execPath`，仍不弹，疑似本机通知被系统拦截）。代码侧已尽力：exe 图标兜底、32px、2s 重建、气泡测试菜单。**不要继续在这台机器上猜**，checklist-m2 的 AC-E7 记“托盘对象创建成功、系统未显示”，继续主线。
2. `shell.openPath`（文件/文件夹/explorer /select）在本机被安全软件拦，连 explorer 都报“Windows 无法访问指定设备”。已加**应用内日志窗口**（帮助 → 查看日志…）绕开 shell，这个可用。
3. 便携版正在运行时不能覆盖解压（`app.asar` 被占用）——更新时要先关程序或解压到新目录。

**打包/重打 asar 的方法（已验证）**：`cd desktop && npm run build` → `Copy-Item dist\*.js .cache\appstage\dist\` → `node node_modules\@electron\asar\bin\asar.js pack .cache\appstage release8\it9.asar` → 从 `release8\win-unpacked` robocopy 到新目录 → 用新 asar 覆盖 `resources\app.asar` → 拷贝 `data\.mewcode\config.yaml`。构建标记在 `src/main.ts` 的 `BUILD_STAMP`，每次改完换字符串方便用户确认版本。

**环境变量坑**：Electron 下载需 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`；NSIS 需要把 TEMP 指到 D: 下可写目录（`makensis` 的 `!tempfile` 失败）；`electron-builder` 需 `CSC_IDENTITY_AUTO_DISCOVERY=false` + `ELECTRON_CACHE` 指向已解压的 electron 缓存；`signAndEditExecutable:false` 会跳过 rcedit（exe 版本信息仍是 “Electron”，所以托盘设置里显示 Electron）。

**下一步**：① 提交当前日志窗口/托盘兜底改动；② Task 15：写 `scripts/accept-m2.ps1`（单实例、端口选择、健康检查、崩溃重启、打包产物结构）+ 跑通；③ Task 16：把 `checklist-m2.md` 里 AC-E1…AC-E11 的手工结果补齐（含托盘那条按上面口径）；④ 用最终 asar 重打 `win-unpacked` + 便携 zip + 安装包，更新 `00-progress.md` 后提交。

## 阶段 2 收尾（2026-12-10，完成）

上面交接里的「下一步」①–④ 已全部做完：

- **自动验收**：`pwsh -File scripts/accept-m2.ps1 -Release release11` 六步 PASS——desktop 29 单测 + tsc + build、端口/令牌、后端冒烟（0.9s 到 `/healthz`、无令牌 401、带令牌 200、树杀后端口关闭）、单实例（第二实例退出）、产物结构（runtime/jar/asar/asar 内 logWindow+setup-preload、jar 内 `web/index.html`）、首启配置写盘。可单跑 `node desktop/scripts/smoke-backend.js <win-unpacked>`。
- **单实例修复**（AC-E8 反馈）：`desktop/src/main.ts` 拿不到锁时改为 `app.exit(0)`，只有 `MEWCODE_ALLOW_MULTI=1` 才允许多开。
- **产物 `desktop/release11/`**：`win-unpacked`（runtime 60.9MB + `mewcode.jar` 84,577,730B + `app.asar` 58,642B）、`mewcode-0.1.0-setup.exe` 213,674,396B、`mewcode-0.1.0-portable.zip` 259,941,179B。asar 已排除 `*.test.js`；`electron-builder.yml` 的 `files` 改为 `dist/**/*.js` + 排除测试。
- **打包命令（干净可复现）**：`desktop` 下设 `ELECTRON_MIRROR`/`ELECTRON_CACHE`/`ELECTRON_BUILDER_CACHE`/`TEMP=TMP=desktop\.cache\tmp`/`CSC_IDENTITY_AUTO_DISCOVERY=false`，然后 `npx electron-builder --win nsis --config.directories.output=release11`；便携包用 `tar -a -c -f release11\mewcode-0.1.0-portable.zip -C release11\win-unpacked .`（先放入 `启动-mewcode.cmd`）。输出目录被占用会报 `app-builder.exe ... ERR_ELECTRON_BUILDER_CANNOT_EXECUTE`，换新目录即可。
- **托盘**：仍按环境限制记录（对象创建成功、系统不显示），checklist AC-E6 已写口径。
- **验收结果**：`checklist-m2.md` 已按 `release17` 回填：自动 6 项全绿（desktop 35、前端 80、accept-m2 PASS）、手工 11/11（E6 托盘按环境限制）；`tasks-m2.md` 状态改为完成并追加 A4（accept-m2）/A5（单实例修复）。

**下一步**：阶段 3（或先走一次合并收尾：requesting-code-review → verification-before-completion → finishing-a-development-branch）。

## 阶段 2 评审修复（2026-12-10，合并前）

按 `requesting-code-review` 的独立评审（结论「带修复合并」）修完再合：

- **Critical 1 窗口生命周期**：`mainWindow` 关闭后置 null；加 `liveWindow()/showMainWindow()`；第二实例/托盘/崩溃弹窗都走存活窗口，没有就重开（不重复 spawn）；关窗即退出（`window-all-closed` → `shutdown`），`uncaughtException` 先 `taskkill /T` 后端再退。
- **Critical 2 配置覆盖**：`setup.ts` 改为**合并**——只替换顶层 `providers:` 段，保留 `mcp_servers/hooks/permission_mode/sandbox` 等；先写 `.bak`，临时文件 + rename 原子落盘；补 2 条单测（含 MCP 保留、菜单改 Key 保留旧 Key）。
- **Important**：WS 在 `onConnect` 校验 Origin（Javalin 升级不走 before 链），OriginPolicy 收紧为仅回环（去掉同 Host 与 `"null"`）；`window.ts` 导航改用 `new URL()` 白名单且外链仅 http(s)；托盘补 `resources/icon.png`（`build/icon.png` 生成并打包）+ 4 项菜单 + `getFileIcon` 兜底；`restartBackend` 加 `expectingExit` 与串行门，主动重启不再弹“后端已停止”；`setupWindow` 直接显示；`accept-m2.ps1` 按 mtime 选最新产物、校验 `window shown`、退出后无 `mewcode.jar` 残留、asar 无测试文件；`pickPort` 失败重试一次；`MEWCODE_ALLOW_MULTI` 仅开发态生效。
- **验证**：desktop 34 单测 + `tsc` 0 错；`gradlew test --offline` 绿；`release13`（setup 213,680,483B）重建；`accept-m2 -Release release13` 6/6 PASS。
- **文档**：`transport.md` 的 WS 鉴权/Origin/CSP 描述改成与实现一致；`checklist-m2.md` AC-E6 托盘改为“图标已打包、待用 release13 复验”，AC-E8 明确 `--no-sandbox` 兜底与“不声称 OS 沙箱已验证”。

## 阶段 2 合并（2026-12-10）

阶段 2 收尾完成：评审修复提交 `5ea57e0b`，合并提交 `cac878c0`（`feat/m2-electron` → `feat/m1-web`，`--no-ff`），合并后 desktop 34 单测 + `gradlew test --offline` 均绿，`feat/m2-electron` 已删除。

- 产物：`desktop/release13/`（setup 213,680,483B、win-unpacked、`resources/icon.png`），`accept-m2 -Release release13` 6/6 PASS。
- 待用户复验（唯一）：用 release13 看托盘图标/菜单是否显示（若仍不显示，按环境限制记）。
- 下一步：阶段 3（差异化功能）或先处理阶段 3 规划。

### 2026-12-10 直接双击 exe 闪退（用户反馈）

- 现象：`release13\win-unpacked\mewcode.exe` 双击无反应。实测 exit code `0x80000003`（Chromium 沙箱崩溃，扫描/虚拟化环境常见），带 `--no-sandbox` 则正常。
- 根因：崩溃发生在 JS 执行前，`main.ts` 的 relaunch 兜底救不了；`win-unpacked` 目录里没有快捷方式，双击就是裸 exe。
- 修复：`electron-builder.yml` 增加 `extraFiles: scripts/双击这里启动-mewcode.cmd → 启动-mewcode.cmd`（输出名不带"双击这里"），`release14` 的 `win-unpacked` 根目录已有该脚本；安装包快捷方式本来就带 `--no-sandbox`。
- 结论：解包目录请用 `启动-mewcode.cmd`（或命令行 `mewcode.exe --no-sandbox`）；安装版用桌面/开始菜单快捷方式。

### 2026-12-10 首启填完 Key 后无主窗口（用户反馈，release14）

- 现象：设置窗里输完 API Key 保存后，应用退出/没有主窗口出现。
- 根因：`showSetupWindow` 在 `win.close()` 之前就 `resolve`，主流程随即 `liveWindow()` 拿到正在关闭的设置窗并 `loadURL` 进它；设置窗关闭触发 `window-all-closed` → `shutdown()`（此时主窗口尚未创建），应用被退掉。
- 修复：`setupWindow.ts` 改为监听 `closed` 事件后再 resolve（保证返回时设置窗已销毁）；`main.ts` 增加 `mainWindowReady`，`window-all-closed` 只在主窗口建好后退出；首启流程补 `setup required / setup result / starting backend` 日志。
- 产物：`desktop/release15/`（desktop 34 单测 + tsc 绿，setup 213,681,014B）。

### 2026-12-10 首启填 Key 后无窗口（已确认修复）

- 用户填完 Key 后实际已成功：日志 `setup required` → `setup result=saved` → `starting backend` → `page loaded`，`data\.mewcode\config.yaml` 已写，SSE 已连上。此前"没反应"的那次是双击了 `mewcode.exe`（沙箱崩溃且日志还没写，所以无痕迹）。
- 防呆：`win-unpacked` 里输出 `启动-mewcode.cmd`（源文件 `scripts/双击这里启动-mewcode.cmd`），带 `--no-sandbox`；`mewcode.lnk` 是 release15 的手工产物，后续版本不再生成。

### 观察项（记入阶段 3 再决定，2026-12-10 用户拍板）

- **`--no-sandbox` 自动降级启动器**：目前安装包快捷方式恒带 `--no-sandbox`（兼容"Chromium 沙箱起不来"的机器，如本机 `0x80000003`）。代价是所有机器都关沙箱。阶段 3 可改为：快捷方式正常启动，外层启动器检测退出码 `0x80000003` 后用带参方式重启，正常机器保持沙箱开启。用户 2026-12-10 决定：先按现状（方案 1）走，此项留到阶段 3。
- 卸载器由 electron-builder 生成：安装目录下 `Uninstall mewcode.exe`，并出现在「设置 → 应用」里；`deleteAppDataOnUninstall` 未开，用户目录 `~/.mewcode`（会话/配置）卸载后保留，需要彻底清理就手删。

### 2026-12-10 安装包观感问题（用户反馈，release15 安装）

1. 目录页默认 `D:\`：electron-builder 的 `instFilesPre` 会在安装前自动补 `mewcode` 子目录（`$INSTDIR` 不含 app 名时 `StrCpy $INSTDIR "$INSTDIR\mewcode"`），所以实际装到 `D:\mewcode`；但目录页字段仍显示用户选的 `D:\`。若要"页面里就显示补全后的路径"，需要 `customPageAfterChangeDir` 自绘页面，待定。
2. 图标黑边：`build/icon.png` 是不透明黑底 → 已重绘为透明底蓝圆 + 白色 M；新增 `build/icon.ico`（16/24/32/48/64/128/256，PNG 压缩项）。
3. 安装明细为空：`SetDetailsPrint` 原来放在 `customHeader`（全局作用域，NSIS 报 `not valid outside Section or Function`）→ 移到 `preInit`（.onInit 内），并在 `customInstall` 打印目录/快捷方式。
4. 快捷方式图标是 Electron 默认：`CreateShortCut` 增加 `IconFile "$INSTDIR\resources\icon.ico"`，`extraResources` 同时带 `icon.ico`；`win.icon: build/icon.ico`。
5. exe 图标/版本：`signAndEditExecutable:false` 时 electron-builder 不做 rcedit。现已脚本化：`electron-builder.yml` 增加 `afterPack: scripts/afterPack.js`，用 `desktop\.cache\builder\winCodeSign\<hash>\rcedit-x64.exe` 自动写 icon/FileDescription/ProductName/FileVersion（缓存缺失则跳过并打印提示）；图标源改为入库的 `desktop/assets/icon.ico|png`。此前手工 `--win dir` → rcedit → `--prepackaged` 的步骤保留在 `release16` 记录里，仅作历史。实测 exe VersionInfo 为 `mewcode / mewcode / 0.1.0`。
- 产物：`desktop/release16/mewcode-0.1.0-setup.exe`（213,693,652B）。
6. 主题：顶部原生菜单栏与深色界面不一致；用户要求"跟随系统 + 可自选黑白"。待实现（`nativeTheme.themeSource` + 前端 Mantine colorScheme + 视图菜单）。

### 2026-12-10 外观菜单与安装页结论

- 主题：`desktop/src/config.ts` 增 `themeSource`（system/light/dark，默认 system）；`main.ts` 启动时 `nativeTheme.themeSource = config.themeSource`，视图 → 外观 → 跟随系统/浅色/深色 三选一，切换即写配置并重建菜单；前端 `App.tsx` 改为 Mantine `defaultColorScheme="auto"`（`?theme=light|dark` 可强制），由 `prefers-color-scheme` 驱动，浏览器模式同样生效。该次测试：前端 79 项、桌面 34 项绿（2026-12-10 复跑为前端 80、桌面 35）。
- 自绘目录页：electron-builder 的 `customPageAfterChangeDir` 钩子在本版本**不可用**——生成的脚本里 `!include installer.nsh` 排在 `assistedInstaller.nsh` 之后，钩子做 `!ifmacrodef` 时宏还没定义（加 `!warning` 探针确认从未展开），且宏在 `customHeader` 里展开只能插到 finish 页之后。结论：要么改 `node_modules` 模板（打包脚本打补丁，脆弱），要么保持现状。**现状**：目录页仍显示用户选的父目录，实际安装目录 = 父目录\mewcode，安装明细页会打印 `安装目录: …`。
- `release17` 产物：`mewcode-0.1.0-setup.exe` 213,694,022B（带主题切换 + 新图标）。

### 2026-12-10 第二轮评审修复（fork 增量）与 release19

评审对象 `5ea57e0b..6c10a40e`（fork 新增的主题/图标/首启竞态），结论「修完再关账」。本轮改动：

- **Critical 启动失败空壳**：`startBackend` 失败且没有存活主窗口时（首启设置刚结束/窗口已关），原来只 `showErrorBox` 然后留在后台占单实例锁。现改为：先 `stopBackend` 回收失败子进程，提示一次后 `app.exit(1)`（`desktop/src/main.ts:479-497`）。
- **浅色主题可读性**：`Markdown` 代码块底色改 `light-dark(gray-1, dark-8)` + 默认边框；用户气泡文字 `c="white"`；错误/重试/已提交/ErrorBoundary 颜色改 `light-dark(...)`；思考块左边线改 `--mantine-color-default-border`。覆盖桌面浅色与浏览器浅色两种场景。
- **图标入库**：图标移到 `desktop/assets/icon.png|ico`（`.gitignore` 删除失效的 `!desktop/build/icon.png` 取反），`electron-builder.yml`/`assets.ts` 指向新路径；新增 `afterPack: scripts/afterPack.js`，用缓存 rcedit 自动写 exe 图标/版本，**打包链路可复现**（`release18` 实测 VersionInfo `mewcode/mewcode/0.1.0`，不再依赖手工步骤）。
- **验收记录纠错**：前端实际 **80** 项（此前误记 34）、桌面 **35** 项；AC-E8 补上「主进程 `app.relaunch` 兜底 + `MEWCODE_SANDBOX=1` 关闭」的真实机制；安装器文档名改为 `启动-mewcode.cmd`；`installer.nsh` 删除无效的 `preInit`，保留 `customHeader` 的 `ShowInstDetails show`。
- **补测**：`config.test.ts` 增 `themeSource` 非法值回退；`theme.test.ts` 增 `resolveColorScheme` 边界。当前 desktop 35、前端 80、`tsc` 0 错。
- **产物 `release19`**：`mewcode-0.1.0-setup.exe` 213,694,081B（含修复后的前端 jar 84,577,601B）；`accept-m2 -Release release19` PASS 6/6；`release18\win-unpacked` 用于 afterPack 链路验证，可删。
- 说明：`release19\win-unpacked\data` 若在人工启动后出现，属运行时用户数据，不是安装包内容；打 NSIS 前应清掉。

### 2026-12-10 他机安装：首次点下一步未响应，重试正常；明细仍为空

- 现象：另一台电脑装 `release17`，第一次在「安装选项」页点下一步后窗口 "(未响应)"，强杀后重试一次正常完成。判定为**未签名 213MB 安装包首次运行时被杀软/Defender 全量扫描**造成的阻塞，不是脚本死锁（脚本里没有会阻塞的网络/驱动扫描逻辑，且重试即好）。
- 安装明细：electron-builder 的 `installSection.nsh:6` 在非静默安装里强制 `SetDetailsPrint none`，解压阶段（`installApplicationFiles`）不输出任何行；`customInstall` 在解压之后才执行，所以明细区在进度条走完前是空的，完成后才打印「安装目录/快捷方式/完成」。要解压过程中逐文件滚动，只能改 `node_modules` 模板（NsisTarget 注入点），不值得。
- 结论：改为在完成页显示信息（现状），不再追解压过程明细。

### 2026-12-11 关账前 minor 修复与 release20

第二轮评审遗留的三项观感/健壮性问题已修（用户要求修好再合并）：

- **浅色底色**：`desktop/src/window.ts` 的加载底色按 `nativeTheme.shouldUseDarkColors` 取 `#f8f9fa`/`#1a1b1e`；`logWindow.ts`/`setupWindow.ts` 改为 CSS 变量 + `prefers-color-scheme`，浅色模式下不再是深色底。
- **`?theme=` 强制**：`App.tsx` 解析到明确的 `light|dark` 时用 `forceColorScheme`（否则 `defaultColorScheme="auto"`），不再被 localStorage 旧值盖掉；`index.html` 在首屏渲染前按 URL/localStorage/系统偏好写入 `data-mantine-color-scheme`，消除闪烁。
- **设置窗并发**：`setupWindow.ts` 用模块级 `active` 串行化，重复调用聚焦已有窗口并复用同一个 Promise，避免两个窗口抢 `setup:save`/`setup:pick-dir` 的 IPC channel。
- 验证：desktop 35、frontend 80、`tsc` 0 错；jar 84,577,968B（含新 `index.html` 首屏脚本）；`release20` setup 213,694,436B、portable zip 264,548,291B；`accept-m2 -Release release20` PASS 6/6。
- 提交后合并到 `main`（`--no-ff`），删除 `feat/m1-web`。

### 2026-12-11 双击启动器无响应：批处理编码根因与 release21

用户复验 `release20\win-unpacked\启动-mewcode.cmd` 双击无窗口。定位：

- 启动器是 UTF-8 中文注释 + LF 行尾的 `.cmd`。cmd.exe 按 OEM 码页（GBK）逐行解析批处理，UTF-8 中文注释让注释行被截断/拼接，剩余片段被当成命令执行（实测报 `'）。' 不是内部或外部命令`），`start` 永远没执行；双击时窗口一闪而过，表现为"没反应"。
- 修复：`desktop/scripts/双击这里启动-mewcode.cmd` 改为纯 ASCII 注释 + CRLF + 先 `cd /d "%~dp0"` 再 `start "" "%~dp0mewcode.exe" --no-sandbox`；`dev.cmd` 同步改 ASCII。新增 `desktop/test/launcher.test.ts` 锁 ASCII/CRLF/参数；`accept-m2` 增加第 7 步：经 `cmd /c` 跑启动器并要求 12s 内 `window shown`（此前验收直接跑 `mewcode.exe`，所以没覆盖到这个洞）。
- `release21`：setup 213,695,046B、portable zip 264,549,143B；desktop 38 项（含 3 项启动器测试）、前端 80 项、`tsc` 0 错；`accept-m2` PASS 7/7。
- `docs/03-frontend/checklist-m2-复验步骤.md` 已改为 release21。

### 2026-12-11 首启设置窗被跳过：userData 隔离缺陷与 release23

用户反馈"打包版没有先弹配置服务窗口，直接显示主窗口"。根因两处，都是验收污染，不是产品逻辑错：

- 打包版 `userData` 落在 `win-unpacked\data\userdata`（本机 `%LOCALAPPDATA%` ACL 不可写，`pickUserDataRoot()` 退到 exe 旁）。此前 `accept-m2` 直接复用默认真实 userData，并用临时项目写了 `lastProject` + `data\.mewcode\config.yaml`（假 key `sk-accept-not-real`），打包版启动时 `hasProviderConfig` 命中 → 跳过设置窗。仓库根 `.mewcode\config.yaml` 也会被真实用户场景误读。
- 修复：`desktop/src/main.ts` 支持 `MEWCODE_USER_DATA` 覆盖（不可写时回落 `pickUserDataRoot()`，避免落回不可写的 `%APPDATA%` 触发 `Lock file can not be created! Error code: 5`）；`scripts/accept-m2.ps1` 改为把隔离 userData/临时项目放在 `desktop\.cache\accept-*`（**不能放 `%TEMP%`**：本机 `%TEMP%` ACL 有坑，Chromium 建锁报 error 5、进程静默退出 code 0），并把隔离日志路径加进 `logCandidates`。
- 另一个反复踩的坑：**asar 里的 dist 是旧的**。`electron-builder` 不会自动 `npm run build`；改了 `main.ts` 必须先 `npm run build` 再打包，否则 asar 里仍是旧代码（本次 `release22` 的 asar 就缺 override）。排查方法：`asar extract-file <asar> dist/main.js` 到独立目录再 grep。
- `release23`（分支 `main`）：setup 213,695,121B、portable zip 264,556,306B；desktop 38 项、前端 80 项、`gradlew test` 绿；`accept-m2` **PASS 7/7**（含启动器步骤）。`win-unpacked` 已清掉运行残留 `data\` 再打 zip。
- 首启验证：移走 `D:\develop\mewcode-java\.mewcode\config.yaml`（改 `.off`）后，以干净 userData 启动 `release23\win-unpacked\mewcode.exe --no-sandbox`，`main.log` 出现 `setup required`，进程存活并在设置窗等待；测完已还原配置。

### 2026-12-11 用户独立复验：AC-E1–E11 全过（release23）

- 用户在主对话之外按 `docs/03-frontend/checklist-m2-复验步骤.md` 逐节执行，回执"已全部通过"；各节标题后标「过」留痕。
- 覆盖：AC-E1 冷启动、AC-E2 单实例、AC-E3 退出干净、AC-E4 崩溃恢复、AC-E5 免装 Java、AC-E6 菜单/托盘/日志（托盘沿用本机环境限制记录）、AC-E7 浏览器回归、AC-E8 安全基线、AC-E9 未知事件、AC-E10 安装/卸载、AC-E11 首次配置；专项 5.1 深色、5.2 浅色、5.3 `?theme=`、5.4 首屏不闪、5.5 设置窗并发。
- 期间文档修正：5.3 改为打包版可直接粘贴的启动步骤（`ae4b83ef`）；5.3 收尾改 pid 精确关闭并说明停服后的重连报错（`4aeae57b`）；复验步骤补 userData 定位与配置清理范围（`b7f23fee`、`9dae3465`）。
- 结论：阶段 2 验收闭环，`release23` 可作为阶段 2 交付物；`checklist-m2.md` 已补 2026-12-11 结论行。
- 下一步（给主对话）：阶段 2 收尾（tasks-m2 勾完、进度归档），再写阶段 3 的 `plan-m3` + `tasks-m3`；已知遗留只有两项环境问题（托盘图标本机不显示、`%LOCALAPPDATA%` ACL 导致 userData 重定向，均已有兜底）。

### 2026-12-13 发送无反应：TodoWrite schema 缺外壳导致 NPE；待办空面板改成不占位

用户复验阶段 4 时报「发消息没反应」，右侧还有一个没有任何说明的空框。定位与修复：

- **现象**：`POST /messages` 返回 202，SSE 只有 `connected` / `replay_user` / `loop_complete`（`totalTurns:0`、0.015s），没有任何模型调用，也没有任何错误帧——静默失败。
- **根因**：`ToolRegistry.getAllSchemas`（`src/main/java/com/mewcode/tool/ToolRegistry.java:104-110`）在 openai 协议下用 `Map.of("type","function","name",base.get("name"),"description",base.get("description"),"parameters",base.get("input_schema"))` 包装；而 `TodoWriteTool.schema()` 返回的是**裸 JSON Schema**（无 `name`/`description`/`input_schema`），于是 `Map.of` 收到 null → `NullPointerException`（`ImmutableCollections$MapN.<init>`）→ 每轮 `Agent.agentLoop` 第一行算 schema 就崩，**所有消息都发不出去**。B 段引入，`accept-m4` 6/6 与全部单测都没覆盖「内建工具 + openai 协议」组合，所以一路绿灯。
- **为什么看不见错误**：`Agent.agentLoop` 的 `finally` 会先补一个 `LoopComplete(0)`，而 `run()` 的 catch 只在之后往队列塞 `ErrorEvent`；`RemoteServer` 收到 `LoopComplete` 就 `return` 不再消费，错误帧永远发不出来。已改为在 `finally` 之前 catch 并把 `ErrorEvent` 先入队（同时 `printStackTrace`），以后同类崩溃会直接显示在气泡里。
- **修复**：`TodoWriteTool.schema()` 改为内建工具统一的外壳结构（`name` / `description` / `input_schema`，对齐 `AskUserTool.schema()`）；`TodoWriteToolTest` 原断言写的是错误裸结构（`assertEquals("object", schema.get("type"))`）所以一直绿，改为断言外壳，并新增 `registersIntoRegistryWithoutBreakingSchemaList`（注册表 + `openai-compat` / `anthropic` 两种协议取 schema 都不得 NPE）。
- **右侧空框**：那是待办面板（`TodoPanel`，显示模型用 `TodoWrite` 规划的任务清单，只读，底部「让 AI 更新」把焦点交回输入框）。它空态 `return null`，但 `App.tsx` 无条件把 `aside` 传给 `AppShell`，于是渲染出一条 280px 宽、没有任何文字的侧栏。已改为 `hasTodos` 为真时才挂 `aside`——没有计划时右侧不占位，模型规划后自动出现。
- **验证**：`gradlew test --tests '*TodoWriteToolTest*' --tests '*TodoWiringTest*'` 绿；`frontend` `tsc` 0 错 + vitest **121** 项绿；`npm run build` 后重打 jar（89,113,750B，含 `web/assets/index-DsWiS4kM.js`）并重打安装包；用**打包内**的 `release\win-unpacked\resources\mewcode.jar` 真机冒烟：`healthz=200`、首页引用新 bundle、发「只回复两个字：收到」→ `stream_text` / `stream_end` / `loop_complete`（`totalTurns:1`）。
- **教训**：`accept-m4` 的协议冒烟只测了 SSE 事件形状，没有真的发一条消息让 agent 跑一轮；以后冒烟应至少包含「发一句话 → 收到 `stream_end`」。已在 checklist 复验步骤里要求真实发一条。

### 2026-12-13 启动入口与打包加固：RunAsNode fuse、MEWCODE_HOME、win-unpacked 刷新

用户报「`release\win-unpacked\mewcode.exe` 双击没反应」「到底装哪个包」。查清两个启动坑并加固：

- **双击 exe 无窗口**：不带参数启动时，本机 Chromium 沙箱初始化即崩，退出码 `-2147483645`（`0x80000003`）；崩溃发生在 JS 之前，`main.ts` 里补 `--no-sandbox` 的 relaunch 来不及。免安装目录要双击同目录的 `双击这里启动-mewcode.cmd`（正常先起，检测到该退出码再带 `--no-sandbox` 重启）；安装包快捷方式由 `desktop/scripts/installer.nsh` 直接带参数。
- **`ELECTRON_RUN_AS_NODE`**：从 VS Code 等 Electron 应用的终端启动会继承 `ELECTRON_RUN_AS_NODE=1`，exe 被当纯 node 跑、秒退且退出码 0（stderr 报 `bad option: --no-sandbox`）。启动器现在先清 `ELECTRON_RUN_AS_NODE` / `ELECTRON_NO_ATTACH_CONSOLE`，再起 exe。
- **RunAsNode fuse**：`desktop/scripts/afterPack.js` 用 `@electron/fuses`（devDependency 2.1.3）在 `editExeResources` 之后、签名之前把 `FuseV1Options.RunAsNode` 置 DISABLE，日志 `[afterPack] RunAsNode fuse 已关闭（sentinels=1）`；读回 fuse wire `index0=48`（DISABLE）。即使环境带 `ELECTRON_RUN_AS_NODE=1`，exe 也不再变成 node。
- **重打包不丢配置**：electron-builder 每次重建 `appOutDir`（清空 `win-unpacked`），home 在里面就得重走设置向导。`desktop/src/main.ts` 的 `resolveRuntimeHome()` 增加 `MEWCODE_HOME` 首选候选；仓库内启动器检测到 `..\..\..\.cache` 时把 home 指到 `<repo>\.cache\mewcode-home`，所以免安装目录重打包后配置保留。安装版不受影响（无该环境变量，仍按 `%LOCALAPPDATA%` 的既有顺序）。
- **启动器硬约束**：必须是纯 ASCII + CRLF（cmd.exe 按 OEM 码页读批处理，UTF-8 中文注释会破坏解析），`desktop/test/launcher.test.ts` 有断言；改它时用 `[System.IO.File]::WriteAllText(..., Encoding::ASCII)` 写。
- **验证**：desktop `npm run build` 0 错、vitest 10 文件 50 项绿；新产物 `desktop\release-latest\win-unpacked`（exe 20:16:36、app.asar 20:16:35、`mewcode.jar` 18:14:21 未变）、`release-latest\mewcode-0.1.0-setup.exe` 218,089,118B；用 `启动-mewcode.cmd` 启动 → 窗口「mewcode 设置」、`<repo>\.cache\mewcode-home\.mewcode` 被创建（说明 home 覆盖生效）。
- **踩坑（打包）**：`desktop\release\win-unpacked\resources\app.asar` 被一个长期句柄占用（Restart Manager 报持有者 `DeepSeek Harness`），导致 `npm run dist` 反复 `⨯ EBUSY: resource busy or locked, unlink ...app.asar`，旧目录删不掉、改名也被拒。绕法：`electron-builder --win nsis --publish never --config.directories.output=release-next` 出到独立目录，再整理成 `release-latest`。**以后重打包前先确认没有进程/句柄占用 `app.asar`**。
- **遗留**：`desktop\release\win-unpacked` 还是 20:09 的旧产物且被占用，`release\mewcode-0.1.0-setup.exe` 已更新为 20:16 版；重启 DSH 释放句柄后可直接删旧目录，统一用 `release-latest`。

### 2026-12-13 阶段 4 复验两处缺口：待办面板不弹、API Key 掩码没进输入框

用户按 `docs/03-frontend/checklist-m4.md` 复验 B1 时发「列 3 步计划，第一步开始做」，模型只在气泡里写了文字计划、右侧待办面板不出现；另外指出「重新设置 API Key 时输入框里应该显示前后明文、中间打码」。两处都修了：

- **待办面板不弹：不是前端没接，是提示词让模型去用了另一个工具。** 后端 `RemoteServer.java:499` 已注册 `TodoWriteTool`、`:1341` 起发布 `todo_update`，前端 `App.tsx:39-41` 收事件、`hasTodos` 为真才挂 `TodoPanel`（`TodoPanel.tsx:16` 空态 `return null`）——链路是通的。真正的问题是系统提示 `PromptSections.USING_TOOLS_CONTENT` 里那句「Use TaskCreate to plan and track work when a task has 3+ steps」是从 Claude Code 抄来的：在我们的实现里 `TaskCreate` 是团队任务板，前端不渲染；渲染待办面板的是 `TodoWrite`，而系统提示对 `TodoWrite` 一字未提（`src/main/resources` 下也没有任何提示词资源），模型自然不会调。
- **修复**：新增 `PromptSections.planningSection()`（priority 35，排在动作段和工具段之间）并在 `PromptBuilder.buildSystemPrompt` 注册，明确「多步任务先用 TodoWrite 建清单、一次只留一个 `in_progress`、做完立刻置 `completed`、用户要 N 步就得有 N 项」「只写在聊天文字里的计划用户看不到」；原 TaskCreate 那句改成 TodoWrite 用法，并点明 `TaskCreate/TaskList` 是另一套任务板。
- **API Key 掩码**：`desktop/src/setupWindow.ts` 的 `#apiKey` 原本是 `type="password"` 且值恒为空，只能靠 `#keyHint` 小字提示 `sk-ws-****fKOs`。现在改成 `type="text"`，存在 `apiKeyMasked` 时直接把掩码值预填进输入框（聚焦时全选，粘贴即覆盖），`keepKey` 判定改为「空 或 仍等于掩码」都算保留旧 Key；提示文案改为「当前已保存（中间打码）。不修改就保持原样，直接粘贴新 Key 会覆盖。」；`html()` 导出为 `setupWindowHtml()` 便于单测。
- **新增测试**：`desktop/test/setup-window.test.ts` 3 项（输入框必须是 text、掩码预填、keepKey 判定存在）；`src/test/java/com/mewcode/prompt/PromptSectionsTest.java` 2 项（Planning 段在动作段与工具段之间、提示里必须出现 `Use TodoWrite to plan and track work` 且不再出现 `Use TaskCreate to plan and track work`）。
- **提示词要写到"机械"才管用（三次探针实测）**：`deepseek-v4.1-flash-1017` 这种小模型会自己找借口不建清单。第一次写"多步任务先建待办"→ 它先跑 `Bash: git log/ls` 去猜任务（探针里 reasoning 明说「instruction 让我先 TodoWrite，但任务不明，先看看目录」）；改成「列 N 步计划 = 同一轮先调 TodoWrite、N 项、不许只写散文、不许先 ls/git/读文件猜任务」「『第一步开始做』= 先 TodoWrite 把第 1 项设 in_progress 再执行」后，同一句「列 3 步计划，第一步开始做」的首个工具调用就变成 `TodoWrite`（`Bash=false`）。探针脚本在 `.cache/verify-m4/probe/Probe.java`（读真实 config 的 key/base/model + `PromptBuilder.buildSystemPrompt`，直连 `/chat/completions` 看 `tool_calls`），不进产品代码。
- **验证**：`gradlew test` 全绿（含新增 2 项）；desktop `npm run build` 0 错、vitest **11 文件 53 项**绿；定稿提示词后再跑 `gradlew test shadowJar`（全绿，jar 89,114,440B @21:03:09）并重打包装到 **`desktop\release-m4b`**（21:04）：`mewcode-0.1.0-setup.exe` 218,090,463B @21:04:18、`win-unpacked\mewcode.exe` 210,124,288B、`app.asar` 77,739B、`mewcode.jar` 89,114,440B；解压核验包内 `PromptSections.class` 含 `Planning with todos` / `never a prose plan only` / `call TodoWrite first`，`app.asar` 含 `setupWindowHtml` / `keyNow === masked`。
- **顺带踩到 EBUSY**：重打 `release-m4` 时 `⨯ EBUSY: resource busy or locked, unlink '…\release-m4\win-unpacked\resources\app.asar'`，删目录/改名都被拒（有系统进程按句柄扫杀毒/索引，进程列表里看不到持有者），所以换输出目录到 `release-m4b` 才打成功。以后再遇到同样提示：先停掉正在运行的 mewcode/java，再直接换一个新 output 目录，不要在旧目录上硬删。
- **教训（打包）**：`electron-builder` 的 NSIS 阶段会在 `%LOCALAPPDATA%\electron-builder` 建缓存目录，本会话沙箱拒绝写 AppData，报 `⨯ mkdir C:\Users\Lenovo\AppData\Local\electron-builder: Access is denied`；解法是设 `ELECTRON_BUILDER_CACHE=<repo>\.cache\electron-builder`（同时保持 `TEMP/TMP` 指到仓库内）。另外检查 jar 内容时不能直接对整包做 UTF-8 字符串搜索（条目是 DEFLATE 压缩的），要解压具体 class 再看。
- **下一步**：用户从 `desktop\release-m4b\win-unpacked\启动-mewcode.cmd`（或装 `release-m4b\mewcode-0.1.0-setup.exe`）重启，重发「列 3 步计划，第一步开始做」复验 B1，并点「设置」核对 API Key 输入框里是 `sk-ws-****xxxx` 这种前后明文、中间打码的形态、留空保存仍保留旧 Key；`release-latest`/`release-m4` 暂留作对照，确认没问题后再替换。

### 2026-12-14 B1–B4 通过；观察窗右键菜单补齐（release-m4c）

用户复验结果：B1（3 项待办面板弹出）、B2（第一项进行中、计数 1/3）、B3（刷新/重启恢复）、B4（两个会话互不串）**均符合期望**。B5 一度找不到「只读观察模式」——产品里并没有这个开关，是清单措辞把两件事混了：

- **观察窗**（D 段）：侧栏会话项**右键**开独立窗口，顶部徽章「只读观察」、底部「不能发送消息、审批或回答提问」，人只读；`Shell.tsx` 里 `onContextMenu` 直接调 `onObserve`，原先**没有菜单项**。
- **B5 的「只读模式」= `/plan` 计划模式**：`CommandRegistry` 的 `plan` 命令（"Switch to plan mode (read-only)"），模型侧只读、但 `TodoWriteTool.category()` 是 `READ`、`PermissionMode.PLAN.decide(READ)` 走默认 `READ -> ALLOW`，所以计划模式下改清单不弹审批。已把清单 B5 操作列改成「输入 `/plan` 进入计划模式（只读）后」，D1 与已知限制同步说明，避免再按"观察窗"复验。
- **补右键菜单**：用户要求「侧栏会话右键要有『在新窗口打开』入口」。`Shell.tsx` 会话项改为 Mantine `Menu` 包裹（`@mantine/core ^9`，受控 `opened`/`onChange`，`position="right-start"`、`withinPortal`）：右键 `preventDefault` 后弹菜单，点「在新窗口打开（只读）」才调 `onObserve`；无 `onObserve`（观察窗自身）时退回普通按钮不挂菜单。`Shell.test.tsx` 原「右键即触发」用例改为「右键只弹菜单、点菜单项才触发」，并断言右键前菜单项不存在。
- **验证**：前端 `npx tsc --noEmit` 0 错、`npx vitest run` **23 文件 121 项**全绿；`npm run build` 产物新字符串「在新窗口打开（只读）」确认进了 `frontend/dist`；`gradlew shadowJar` 重打 jar 89,139,770B @14:27:59，解压核验 `web/assets/index-*.js` 含该字符串（前端 bundle 经 `build.gradle.kts:66 from("frontend/dist") into("web")` 进 jar，所以改界面必须重打 jar，不是只打 asar）。
- **再次 EBUSY**：`release-m4b` 的 `app.asar` 被一个看不见的句柄占着（`Rename-Item` 也报 being used by another process，进程表里没有 mewcode/java 持有点），按既定经验直接换新输出目录 **`desktop\release-m4c`** 打包成功，不再在旧目录上纠缠。

### 2026-12-14 `/plan` 卡死修复；release-m4d

用户复验 B5 时报「输入 `/plan` 没反应呀，直接卡死了」：assistant 说计划文件写入被拒，随后两张 `ExitPlanMode` 卡——一张失败、一张永远「执行中」。查会话 jsonl（`20261214-111228-dd72`）后确认是三个后端 bug + 一个前端 bug 叠在一起：

1. **写计划文件误弹审批**（`PermissionChecker.java` Layer 0）：计划模式豁免原来只判 `path.contains(".mewcode/plans/")`，Windows 传来的是反斜杠路径，永不匹配 → 落到 `WRITE` 审批；用户拒绝后计划文件为空，后面必然失败。改为 `isPlanFilePath()`：分隔符归一化后匹配计划目录，或与当前 `planFilePath` 忽略大小写相等。
2. **ExitPlanMode 失败也结束回合**（`Agent.java`）：原来只要本轮出现 `ExitPlanMode` 调用就 `TurnComplete + LoopComplete + break`，模型拿到 "No plan file found" 也只能闭嘴。改为仅在对应 `tool_result` `isError=false` 时才 break，失败则继续循环让模型补齐计划；错误文案同时告诉模型「用 WriteFile 写计划文件不需要审批，然后再调 ExitPlanMode」。
3. **远程模式从不退出计划模式**（`RemoteServer.java`）：`handlePlan` 只 `setMode(PLAN)`，全仓库远程路径没有恢复点。新增 `prePlanMode` 记账 + `ExitPlanModeTool.setOnExit(...)`：成功后恢复原模式、广播 `{"type":"mode","data":{"mode":"default"}}`；进入计划模式时同样广播 `mode=plan`，前端据此在输入框上方显示「计划模式（只读）」徽章。
4. **前端重复工具卡**（`reduce.ts`）：`updateTool` 只补第一块、`tool_use` 无条件 push，重放/重连产生的重复事件会留下永远转圈的第二张卡。改为 `tool_use` 幂等、补丁应用到所有同 `toolId` 块。协议文档 `03-.../events.md` 3.2 补 `mode` 事件。

**验证**：
- 后端 `gradlew test`：410 项中 1 项失败——`TerminalSmokeTest` 报 `Couldn't create PTY / Error starting winpty: agent died`（环境性：从本工具的受限控制台起不了 PTY；隔离复跑仍失败，与本轮改动无关，普通终端里跑应恢复）。新增 `PermissionCheckerTest.planModeAllowsWindowsBackslashPlanPath`、`ExitPlanModeToolTest`（2 项）全过。
- 前端 `tsc --noEmit` 0 错、`vitest run` **23 文件 122 项**绿（新增「重复 tool_use 不追加第二张卡」）。
- 重新 `npm run build` → `gradlew shadowJar`：jar 89,140,687B @15:34:25，解压核验 `web/assets/index-*.js` 同时含「计划模式（只读）」和「在新窗口打开（只读）」。
- 打包到 **`desktop\release-m4d`**（EBUSY 老规矩：先确认无 mewcode/java 进程、换新输出目录）：`mewcode-0.1.0-setup.exe` 218,116,291B @15:34:56、`win-unpacked\mewcode.exe` 210,124,288B、`app.asar` 77,739B、`mewcode.jar` 89,140,687B。
- 端到端（打包版 `启动-mewcode.cmd`，后端端口 42353，`POST /sessions` 建新会话 → `POST /messages {content:"/plan …"}`）：事件流 `mode=plan` → `WriteFile` 计划文件成功（**`permission_request=0`**，计划 778B）→ `ExitPlanMode` 结果 `isError=false` → `mode=default`；`LoopComplete turns=2 4.6s`。同一 toolId 的 `tool_use` 在事件流里确实连发两次（seq 59/60），前端幂等补丁正是为它准备的。
- `release-latest` 里的旧 asar 仍被一个不显示的句柄占着（无法覆盖更新），`release-m4`/`m4b`/`m4c` 保留作对照；**当前可复验产物：`desktop\release-m4d`**。

### 2026-12-14 命令回显与 /plan 无空格（release-m4e）

用户复验 B1–B5 **全部通过**，同时报两个小问题：`/plan` 后面必须打空格，`/plan更新一下清单，标记第二项完成` 直接报红 Unknown command；更要紧的是报红之后**下一条用户消息不再显示成气泡**（只剩思考块），用户要求"报红下继续显示 user 对话信息别吞了"。

根因在 `RemoteServer.handleUserMessage`：以 `/` 开头的输入直接转给 `handleSlashCommand` 后 `return`，**命令分支从不 publish `replay_user`**（普通消息有），所以命令本身、以及报错那条都不会渲染成用户气泡；前端只认 `replay_user`，于是看起来"被吞"。修复：

- 命令分支之前统一 `publish("replay_user", Map.of("text", content))`，命令输入同样显示为用户气泡（含报错那条）。
- `handleSlashCommand` 未知命令时做**最长前缀回退**：在 `cmdRegistry.listAll()` 的 name + aliases 里找输入的最长前缀，前缀后若是中文/数字/空白就当作参数（`/plan更新…` → `/plan` + `更新…`），命中则执行；只有真找不到才报 Unknown command。注意 `Command.aliases()` 返回 `String[]`，要用 `java.util.Arrays.stream`。

**验证**（打包版 release-m4e，端口 24033）：

- `/plan更新一下清单，标记第二项完成` → `replay_user` → `mode{plan}` → `system{Entered Plan mode…}`，无 error。
- `/xyz 测试未知命令` 后再发 `你好` → `replay_user{/xyz…}` → `error{Unknown command…}` → `command_done` → `replay_user{你好}` → `loop_complete`，下一条不再被吞。
- 打包前 `gradlew shadowJar -x test` 成功，jar 89,141,266B @15:55:39；产物在 **`desktop\release-m4e`**（setup.exe 218,117,261B @15:56:37）。打包仍按老规矩：先停 mewcode/java 进程，再换新输出目录。
- 计划模式下 Bash 仍会弹审批（Plan 模式对 COMMAND 走 ASK，符合设计）；测试会话因等我回答 `ask_user` 一直占着全局 `streaming`，收尾时重启应用即恢复。
### 2026-12-14 终端「连接断开」排查：是启动环境的沙箱，不是代码（release-m4f）

用户报「每一个对话都是 终端 · 连接断开」。直接对 `/terminal` WS 复现：`terminal_open` 后服务端 `close=InternalServerError desc="Could not initialize class com.pty4j.windows.winpty.WinPty"`。把错误改成可读后拿到真因：

```
java.lang.UnsatisfiedLinkError: Failed to create temporary file for
/com/sun/jna/win32-x86-64/jnidispatch.dll library: 拒绝访问。
```

原因：这次实例是 agent 从**文件沙箱**里 `Start-Process` 起的，java 子进程继承"只许写 workspace"的限制；pty4j/JNA 需要把 `jnidispatch.dll` 解到 `%TEMP%`（`C:\Users\…\AppData\Local\Temp`）被拒 → PTY 起不来 → WS 抛错关闭 → 前端只能显示"连接断开"。打包本身没问题（jar 内 `resources/com/pty4j/native/win/x86_64/` 下 winpty/conpty 原生库齐全）。

**改进**（`RemoteServer.java`）：`/terminal` 的 OPEN 分支改 `catch (Throwable)`——`NoClassDefFoundError` 是 `LinkageError`，原先只接 `RuntimeException`，错误冒到 WS 层变 500；新增 `describeTerminalError()` 把根因带给前端，UI 显示「终端 · 不可用 · <原因>」。

**验证**：把 `TEMP/TMP` 指到可写目录重启打包版 → `terminal_ready{shell: pwsh.exe}`，WS 发 `echo mewcode-ok\r` 回显 `mewcode-ok`（C1 路径通）；不指 TEMP 时显示「终端不可用：Failed to create temporary file … 拒绝访问」。

**结论**：用户从桌面双击 `启动-mewcode.cmd`／安装包启动即可，终端无需改代码；agent 沙箱里起的实例必然没有终端（PSReadLine 历史也会报 `Access to the path … is denied`，同一个原因）。产物：**`desktop\release-m4f`**（setup.exe 218,117,838B @16:37:10、jar 89,141,527B）。
### 2026-12-14 终端不可用的真正修复：后端临时目录固定到 userData（release-m4g）

用户自己启动 m4f 后终端仍报「终端不可用」，日志里还是 `UnsatisfiedLinkError: Failed to create temporary file for … jnidispatch.dll`——说明这台机器的安全软件连正常启动的后端也拦用户目录/`%TEMP%` 写入（`desktop/src/main.ts` 里早就有「安全软件会拦 Electron 写整个用户目录（含 %TEMP%）」的注释）。

**修复**：后端 java 子进程不再依赖 `%TEMP%`。
- `desktop/src/backend.ts`：`buildSpawnPlan` 新增 `tempDir`，生成 `-Djava.io.tmpdir=<dir>`（在 `-Duser.home` 之前）。
- `desktop/src/main.ts`：`startBackend()` 用 `join(app.getPath('userData'), 'tmp')` 建目录并传入（userData 本身经过写探测，必定可写）。
- 测试：`desktop/test/backend.test.ts` 新增参数顺序断言（11 文件 54 项全绿，tsc 0 错）。

**验证（release-m4g，默认用户 TEMP 启动）**：java 命令行含 `-Djava.io.tmpdir=…\data\userdata\tmp`；`/terminal` 返回 `terminal_ready{shell: pwsh.exe}`，`echo fix-ok` 回显 `fix-ok`；`data\userdata\tmp` 下出现 `jna--…/pty4j-win-x86-64-…` 解压目录。产物：`desktop\release-m4g`（setup.exe 218,117,979B @16:47:48）。
### 2026-12-14 终端打开一片红：PowerShell 历史文件写在被拦的 %APPDATA%（release-m4h）

m4g 终端能用了，但一打开满屏红：

```
Error reading or writing history file 'C:\Users\Lenovo\AppData\Roaming\Microsoft\Windows\PowerShell\PSReadLine\ConsoleHost_history.txt': Access to the path '…' is denied.
```

同一台机器的安全策略拦对用户目录的写入（和 userData、%TEMP% 被拦是同一件事），PSReadLine 默认把历史写 `%APPDATA%` 就每开一个终端报一次。

**修复**：`src/main/java/com/mewcode/terminal/Pty4jFactory.java` 新增 `commandFor(shell)`：pwsh/powershell 启动参数改为 `-NoLogo -NoExit -Command "Set-PSReadLineOption -HistorySavePath '<java.io.tmpdir>\mewcode-ps-history.txt'"`（桌面端已把 `java.io.tmpdir` 固定到安装目录下可写位置）；cmd/unix shell 不变。顺带去掉了 PowerShell 版本横幅。单测 `TerminalSessionTest.powershellGetsWritableHistoryPathAndOtherShellsAreLeftAlone`。

**验证**（m4h 的 jar 直跑，`%TEMP%` 用系统默认）：`terminal_ready` → 提示符直接出现、无红字 → `echo clean-ok` 回显 `clean-ok`，`RED_ERROR_PRESENT=False`。后端 411 项仅 `TerminalSmokeTest` 环境性失败（沙箱里建不了 PTY，和本次改动无关）。产物：**`desktop\release-m4h`**（setup.exe 218,118,862B @16:55:48、jar 89,142,301B）。

### 2026-12-14 D 段两处修正：右键菜单只在右键弹、观察窗补「未活动」（release-m4i）

用户复验到 D 段，反馈两条（C 段已全部 PASS，C4 口径确认为"重开看不到上次输出才是对的"）：

1. **D1**：左键点会话也会弹出「在新窗口打开（只读）」，应该只有右键弹。
2. **D3**：主窗口切到 B 后，观察窗没有显示「未活动」，还能随意切换会话。

**D1 根因**：侧栏用的是受控 `Menu`（`opened` + `onChange`），但 Mantine 9.9 的 `Menu` 默认 `trigger="click"`——只要包了 `Menu.Target`，左键就被它接管成开菜单。`trigger="contextMenu"` 这个值在 9.9 的类型里不存在（`"click" | "hover" | "click-hover" | undefined`），正解是 9.9 新增的 `<Menu.ContextMenu>` 子组件（走 `useContextMenuHandlers`，按指针位置弹）。改法：`Shell.tsx` 把 `<Menu.Target>` 换成 `<Menu.ContextMenu>`，删掉手写的 `onContextMenu`；左键回到按钮自己的 `onClick`（只切会话）。另外观察窗（`readOnly`）里会话项的可点性也关掉了——D3 里"能随意切换会话"就是它。

**D3 根因**：这个能力**从来没实现过**——观察窗只是 URL 带 `observe=1&session=<id>` 固定目标，没有任何"主窗口当前会话"的信息源，所以谈不上"未活动"。补法：主窗口把 `currentId` 写进同源 `localStorage`（`mewcode.activeSession`），观察窗监听 `storage` 事件；两者不一致时在时间线上方渲染橙色「未活动：主窗口当前打开的是其他会话；切回本会话后恢复实时」，切回即消失。桌面壳两个 `BrowserWindow` 同源同分区，`storage` 事件照常互通。

**验证**：前端 `tsc` 0 错、`vitest` 23 文件 **123 项全绿**（新增「左键不弹菜单」「观察窗里点会话不切换目标」两条）；再用 m4i 的 jar 直跑 + 浏览器双标签实测：右键 → 出现「在新窗口打开（只读）」✓；左键 → 不弹菜单且会话切到被点的那条 ✓；观察标签在主窗口切到 B 后出现橙色「未活动」✓，切回 A 后消失 ✓。产物：**`desktop\release-m4i`**（setup.exe 218,119,014B @17:21:20、jar 89,142,514B）。

### 2026-12-14 终审修复 + 验收可复现 + release30 归档

用户批准「先 reviewer 终审、再 release30 归档，阶段 5 归档后再开」。reviewer 只读终审的结论是：m4 主链路与产物证据充分，但**"6/6 PASS" 在当前代码下不可复现**，且协议文档有 6 处高优先漂移。逐条修复：

**自动验收（高 1）**：`scripts/accept-m4.ps1` 第 5 步断言 `connected` 含 `"sessionId"`，实现只发 `{session, cwd}`——改为兼容 `sessionId|session`；第 6 步 `-Signature valid` 设的是 `CSC_LINK`，打包侧只读 `WIN_CSC_LINK`（`desktop/scripts/signing.js:25`）——改为读 `WIN_CSC_LINK`（源 `$env:MEWCODE_SIGN_PFX` 或 `.cache\codesign\*.pfx` + `CSC_KEY_PASSWORD`）；签名校验从"不存在的 `scripts\verify-signature.ps1 -Expect Valid`"改为 `desktop\scripts\verify-signature.ps1 -Path …` 并检查退出码。

**系统提示空白（高 2）**：后端 `system` 事件载荷是 `{message}`，前端 `reduce.ts` 只读 `d.text`——改为 `d.message ?? d.text`，补两条单测。

**AC-M4-C4 口径（高 3）**：spec 要求"重开能看到上次输出"，实现也回放 buffered，但用户 2026-12-14 明确"重开看不到才是对的"。按用户口径改实现：`RemoteServer` 终端 OPEN 不再回放 `session.buffered()`，`TerminalFrames.ready(..., new byte[0])`（PTY 进程保留）；spec-m4 的 C3/AC-M4-C4 与 transport §10 同步改写。

**`Ctrl+`` ` `` 未实现（高 4）**：`App.tsx` 补 keydown 监听，只读观察窗不接管。

**协议漂移（高 5/6 + 中低）**：`events.md` 升 v1.3（replay_* 用 `text`、ask_user options 为 `string[]` 并注明 header/description/multiSelect 未下发、去 serverVersion/expiresAt、预留帧改为实现未接清单）；`transport.md` 升 v1.3（`POST /messages` 只回 `{accepted:true}` 无 seq、terminal_open 复用进程不回放、buffered 恒空）；`TodoStore` 自动 id 登记 `ids`；`Pty4jFactory` 终端 env 改白名单（不把 `MEWCODE_REMOTE_TOKEN` 等带进 shell，AC-M4-C5）；`TerminalSmokeTest` 在无控制台环境按 `assumeTrue` 跳过（不再把环境限制当回归）；`TerminalFrames` 注释 §9→§10；plan 终端高度 260→300；progress 旧锚点与 checklist 准备路径同步。

**复验结果（关键：这次真的可复现）**：`pwsh -NoProfile -File scripts\accept-m4.ps1` → **6/6 PASS**。证据：① jar 89,143,643B（`build\libs\mewcode.jar`）；② 后端 415 项绿（1 项按环境跳过）；③ 前端 `tsc` 0 错 + 23 文件 **125 项**绿；④ 桌面壳 **54 项**绿；⑤ 真机 SSE：`/healthz` 200、`/` 200、`/events?session=未知` 404、主路/观察路 `connected`；⑥ 安装包 218,119,812B @19:41:39、`signing-skipped.txt` 存在。

**release30 归档**（`desktop\release30\`）：`mewcode-0.1.0-setup.exe`（218,119,812B，sha256 `f3928764…`）、`mewcode-0.1.0-win-unpacked.zip`（256.41MB，272 项，未包含用户数据目录，内含启动器与内置 JRE，sha256 `f9f6acd4…`）、`SHA256SUMS.txt`、`README-release30.md`（启动方式/已知限制/卸载）。A2 自签复验仍缺证书（`.cache\codesign` 无 PFX），属于需用户提供凭据的可选项。
