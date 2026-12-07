# 进度与交接（这个文件是记忆，不是文档）

> 新会话第一件事：读这个文件，从「下一步」继续。不要重读全部历史。
> 规则：每通过一个审批点，更新本文件的「当前阶段 / 已完成 / 下一步」三节。

**项目**：mewcode-java 可视化前端 v1（TUI 内核已有，补 Web 前端 + Electron 壳）
**更新**：2026-12-07

## 协作约定（任何会话、任何分叉都必须遵守）

> 约定写在文件里，而不是只活在某次对话里——所以换会话、开分叉都自动继承。

1. **审批点必须停。** 每份文档写完就停，等用户明确批准再进下一步；不用"看起来没问题"代替批准。
2. **自动裁定的范围。** 只自动定"取值类"决定（容量、超时、字段形态、类型合并）；凡影响 F/AC 范围的决定（是否落盘、是否允许部分回答、是否新增验收项）必须问。
3. **不交空心文档。** 交付审批的文档不留"待定 + 空值"；能按推荐值填的先填上，真可选项单独列出。
4. **裁定要留痕。** 每个自动决定写成 `决策: <结论> — <依据> — <错了的代价>`，并更新本文件。
5. **docs/ 单写者。** 同一时间只允许一个会话推进 `docs/` 下的文档，避免分叉会话互相覆盖（文件系统无冲突检测）。要并行，就在本文件写清"哪个会话负责哪个目录"。
6. **先证据后结论。** 报"通过/完成"之前先跑验证命令并看到输出。

## 当前阶段

阶段 1（浏览器闭环）**代码已写到 Task 13，用户主动暂停，明天继续**（2026-12-07 21:5x 暂停）。

- 分支 `feat/m1-web`，Task 1–12 已提交；工作区有一组待提交改动（Task 13：静态托管 + 应用装配 + SSE 传输修复）。
- **重要修复**：Javalin 的 `SseHandler` 在 `ctx.async(...)` 回调返回时就关连接，撑不住长连接——改为自建 `ServletSseSink`（`startAsync` + 持有 `ServletOutputStream`），`/events` 才真正常驻。已用 `curl` 与浏览器验证。
- Task 13 已验证：`frontend` 构建产物打进 jar 的 `web/`；`/` 直接吐 `index.html`（302 会丢 `?token=`）；`/assets/*` 200；无 token 的 `/sessions` 401；带 token 200；浏览器打开可见顶栏/会话列表/空时间线/输入区。
- **待办**：提交这批改动 → Task 14（`scripts/accept-m1.ps1` 自动化可测部分 + `checklist-v1.md` 手工验收 AC1–AC9：刷新不丢任务、拔网线重连、断线审批、1000 块 60fps）→ 更新本文件。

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

## 下一步（按序）

1. 用户审批阶段 1 计划（`99-approval-snapshot.md` 是摘要）→ 回 `计划过` 即开工
2. 按 `tasks-m1.md` Task 1 → 14 执行；每任务一次提交、勾表
3. 建议 Task 1–5 由我自己写（地基，顺序性强）；Task 6–11 可切 subagent-driven-development
4. 阶段 1 收尾：`accept-m1.ps1` + AC1–AC9 手工清单 → `checklist-v1.md`

## 未决问题（下次必须先问）

- ~~单会话还是多会话并行？~~ **已定（用户 2026-12-07）：单会话执行 + 多会话查看**，不做并行跑多个 Agent
- ~~事件环形缓冲容量？~~ **已定：4096 帧/会话**（`new SseHub(4096, sessionId)`），不落盘（历史走 `GET /sessions/{id}/messages`，阶段 1 补）
- Electron 版本是否与"纯浏览器模式"共用同一份前端构建产物？（当前假设：是）
- `AskUserRequestEvent` 的多问题是否允许部分回答后提交？（当前实现：整组提交，缺省空答案）
- `tool_output_chunk` 何时接上产生点？（当前只有契约与映射；需要 Bash 流式管道，建议阶段 2 之后）

## 关键事实锚点（省去重新读代码）

- 事件源：`src/main/java/com/mewcode/agent/AgentEvent.java`，**15 个 record**（原 13 个 + `ToolOutputChunkEvent(toolId, chunk, stream)` + `FileChangeEvent(path, kind, before, after, toolId)`）
- 桥层（全部在 `src/main/java/com/mewcode/remote/protocol/`）：`EventEnvelope(type,seq,sessionId,ts,data)`、`EventCodec`（`frame` 返回 LinkedHashMap，`toSseData` 出 JSON，`sseBlock` 出三行帧，`from(AgentEvent)` 出 `EventPayload`，审批/thinking-complete 返回 null）、`SeqAllocator`、`EventRingBuffer`（容量 ≤0 抛 IAE，`covers(lastSeq)` = 最旧 seq ≤ lastSeq+1）、`SseHub(容量, sessionId)`、`SseSink` 端口、`JavalinSseSink`、`ApprovalRegistry`（id `perm_N`/`ask_N`，同 id 只结算一次）、`ServerToken`（32 位小写 hex，`MessageDigest.isEqual` 常量时间）
- `RemoteServer`：`GET /`（静态页）、`GET /healthz`、`GET /events`（`new SseHandler(client -> ...)`，读 `Last-Event-ID` 头补发）、`GET /sessions`、`GET /approvals`、`POST /messages`（202）、`POST /approvals/{id}`（409 `already_settled`）、`WS /ws`（只上行，回包只有 `command_error` 的兼容位）；`before` 过滤器对除 `/`、`/healthz` 外全部路由校验 `Authorization: Bearer <token>`；启动打印 `Remote UI: http://127.0.0.1:<port>` 与 `Access token`
- 关键：Javalin 6.6 **没有** `app.sse(...)`；SSE 用 `io.javalin.http.sse.SseHandler(Consumer<SseClient>)` 注册成普通 `GET` 路由（已用 javap 核对），`SseClient` 有 `keepAlive()`/`sendEvent(name,msg,id)`/`terminated()`/`close()`
- 旧 `broadcast(Map)` 保留但已改为 `hub.publish(type, data)` 的薄封装，避免一次性改 20 个调用点；新代码用 `publish(type, data)`
- 文件变更产生点：`src/main/java/com/mewcode/agent/StreamingExecutor.java`（`executeSingle` 里 `FileChangeProbe.snapshot` → `tool.execute` → `diff` → 发 `FileChangeEvent`；`WriteFile`/`EditFile` 前缀 64 KB 截断）
- 构建：Gradle Kotlin DSL，Java 21 toolchain，JUnit 5.11.4，Jackson 2.21.3，Javalin 6.6.0
- 测试命令：`.\gradlew.bat test --console=plain`（**必须**带 `sandbox_permissions: danger-full-access`，workspace-write 下 java.exe 起不来）