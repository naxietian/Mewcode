# 阶段 4 任务清单（tasks-m4）

> 计划：`plan-m4-signing-todo-terminal-windows.md`（v1.0，2026-12-13 批准）
> 规格：`spec-m4.md`（v1.0，2026-12-13 批准）
> 执行方式：**Native**（本会话逐任务 TDD，四段完成后整体 reviewer）
> 状态：进行中（A1 起）

## 任务表

| # | 任务 | 段 | 状态 | 证据 |
|---|---|---|---|---|
| 1 | 签名决策纯函数（resolveSigningPlan/signCommand/skippedNotice） | A | ☑ | `desktop/scripts/signing.test.mjs` 5 测试绿（ea1905a8） |
| 2 | 构建接入签名 + verify-signature.ps1 + signing.md | A | ☑ | 构建成功 + `release/signing-skipped.txt`（78B）；setup.exe 213,700,145B 未签名 exit=2；yml 增加 `afterAllArtifactBuild` 与 `compression: normal` |
| 3 | TodoStore + TodoWriteTool + 会话落盘 | B | ☑ | `TodoStoreTest` 10 + `TodoWriteToolTest` 5 + `SessionManagerTodosTest` 5 全绿 |
| 4 | `todo_update` 事件与契约（events.md v1.1） | B | ☑ | `EventMappingTest.todoUpdateMapsItems` + `ContractSnapshotTest` 15 类型全绿；events.md §3.2/§10 |
| 5 | 执行器发事件 + 服务端注册/持久化/切换装载 | B | ☑ | `TodoWiringTest`（工具→队列→落盘→装载）+ `SessionManagerTodosTest` + `TodoStoreTest` 全绿 |
| 6 | 前端待办面板（TodoPanel + reduce + Shell aside） | B | ☑ | `TodoPanel.test.tsx` 3 + `reduce.test.ts` reduceTodos 4，前端 103 测试全绿 |
| 7 | 终端会话/注册表（可注入工厂）+ pty4j 依赖 | C | ☑ | `TerminalSessionTest` 6 + `TerminalSmokeTest`（真 ConPTY 回显）；pty4j 0.14.0 |
| 8 | `/terminal` WS + 帧协议 + transport.md v1.1 | C | ☑ | `TerminalFramesTest` 6 绿 + 编译通过；复用/只解除跟随/错误帧已在路由内实现，C3 真机验收留 D 段 |
| 9 | 前端终端面板（xterm、字节级、会话跟随） | C | ☑ | `TerminalPanel.test.tsx` 4 + `base64.test.ts` 3 绿；前端 110 测试全绿 |
| 10 | 打包/运行时/进程回收验证 | C | ☑ | jar 85MB + `smoke-terminal.ps1` 真机 PASS（open/echo/reopen 缓冲/tree-kill 无残留 shell）；jlink 运行时不涉及新模块，打包冒烟并入 E 段 accept-m4 |
| 11 | 会话事件总线注册表 + `/events?session=` | D | ☑ | `SessionHubsTest` 5 绿（隔离/补发/淘汰）+ `/sessions/{id}/messages` 按目标会话读缓冲；后端 404 测试全绿 |
| 12 | 桌面壳观察窗（URL/级联/IPC/生命周期） | D | ☑ | `desktop/test/observe.test.ts` + `ipc.test.ts` + `preload.test.ts` 绿（55 测试） |
| 13 | 前端观察模式（只读、指定会话 SSE、右键开窗） | D | ☑ | `frontend/src/lib/observe.test.ts` + Shell 只读/右键测试；121 前端测试绿 |
| 14 | 观察窗联调（双路 SSE、只读证据） | D | ☑ | 浏览器 `?observe=1` 只读证据（截图）+ curl：`/events?session=已知` 返回 `connected` 且 sessionId 一致、未知 404 |
| 15 | `accept-m4.ps1` + `checklist-m4.md` + 进度关账 | E | ☑ | `accept-m4.ps1` **6/6 PASS**（jar 85MB / 后端绿 / 前端 121+tsc / 桌面 50 / SSE 三路 / 安装包 208MB+跳过标记） |

## 验收映射

| 段 | spec AC | 自动化 | 手工 |
|---|---|---|---|
| A | AC-M4-A1/A2/A3 | verify-signature.ps1 + accept 第 5 步 | 有证书机器复验（可选） |
| B | AC-M4-B1…B5 | 后端 3 组测试 + 前端 2 组 | B1/B2 真实会话观察 |
| C | AC-M4-C1…C6 | TerminalSession/Frames 测试 + accept 第 4 步 | C1–C5 终端交互、C6 隔离 |
| D | AC-M4-D1…D5 | SessionHubs/observe/Shell 测试 | 双窗口联调截图 |

## 偏差记录（执行中追加）

- （2026-12-13）无。
- （2026-12-13）A2：本机 `%LOCALAPPDATA%`/`%TEMP%` ACL 拒绝，打包须设 `ELECTRON_CACHE`/`ELECTRON_BUILDER_CACHE`/`TEMP` 到工作区；已写入 `signing.md` 并将在 `accept-m4.ps1` 内置。
- （2026-12-13）B1：工具名按内建风格用 `TodoWrite`（计划草案写 `TodoWrite`，spec 未约束）；校验规则严格按 spec B1（content/三态/可选 priority），不引入草案里的"至少 3 项、最多 1 个进行中"硬限制；`TodoStore.Item` 带 `id` 与 `priority`。
- （2026-12-13）A1：测试文件用 `signing.test.mjs`（ESM + createRequire 加载 CJS 实现），计划里写的 `.test.js` 在无 `"type":"module"` 的 package.json 下无法用 `import`；实现仍为 CJS 供 electron-builder `require()`。
- （2026-12-13）C1：pty4j 用 **0.14.0**（计划写 0.12.7）；0.12.7 传递依赖 `org.jetbrains.pty4j:purejavacomm:0.0.11.1` 不在 Maven Central（解析 FAILED），0.14.0 只依赖 kotlin-stdlib + jna，可正常解析。真机 ConPTY 冒烟已通过（`TerminalSmokeTest`）。
- （2026-12-13）D1–D3：函数/键名按既有风格命名为 `observeUrl`/`cascadeBounds`/`createObserveWindow`、`parseObserve`/`openObserve`、IPC `observe:open`、徽章 `readonly-badge`（计划草案写 `observerUrl`/`nextWindowBounds`/`readObserverParams`/`openObserver`/`readonly-banner`）；行为与 spec 一致。另外：只读模式隐藏"＋ 新会话"和终端按钮（比计划更严，防止只读窗触发写操作）。
- （2026-12-13）E1：打包在本机两次失败均非代码问题：① `app-builder` 受限网络重新下载 Electron 卡住 → `electron-builder.yml` 增 `electronDist: node_modules/electron/dist` 离线复用；② NSIS `!tempfile: Unable to create temporary file` → `accept-m4.ps1` 同时设 `TEMP` 与 `TMP`。修复后 6/6 PASS；`signing.md` 已记录。
- （2026-12-13）B1 回归热修：`TodoWriteTool.schema()` 返回裸 JSON Schema，`ToolRegistry.getAllSchemas` 在 openai 协议下 `Map.of(base.get("name")…)` 拿到 null → NPE → 每轮 `agentLoop` 首行崩溃，用户侧表现为「发消息没反应」。已把 schema 改成内建工具统一外壳（name/description/input_schema），并补注册表级回归测试 `registersIntoRegistryWithoutBreakingSchemaList`；`Agent` 同时改为在 `LoopComplete(0)` 之前把未捕获异常作为 `ErrorEvent` 入队，避免再次静默。另：`App.tsx` 只在 `todos.length>0` 时挂 `aside`，修掉"空待办面板占 280px 无说明侧栏"。
