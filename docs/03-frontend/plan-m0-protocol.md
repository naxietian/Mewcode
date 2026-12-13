# 阶段 0 计划：协议先行（plan-m0-protocol）

> 状态：**完成**（2026-12-07 批准并执行；`tasks-m0` 全部 ☑，`accept-m0` 5/5）。规格来源：[spec-visual-v1.md](spec-visual-v1.md)（F1–F18 / AC1–AC9）、[events.md](../02-protocol/events.md) v1.0、[transport.md](../02-protocol/transport.md) v1.0、[architecture.md](../01-architecture.md) v1.0。
> 格式：superpowers `writing-plans`——每任务含 **Files / Interfaces / 失败测试 → 实现 → 通过 → 提交**。
> 阶段 0 结束时**不产出任何前端代码**；产出是"契约可跑通 + 有测试锁住"的桥层。

## Goal

在 `mewcode-java` 里把事件契约 v0.1 落地：事件带 `seq/sessionId/ts`、SSE 下行带 `id` 与重放、WS 只收上行指令、审批有 REST 端点与四态生命周期、工具输出增量与文件变更作为结构化事件下发。完成后 AC7（重连不丢不重）与 AC4 的后端一半可在 Java 侧独立验证。

## Architecture

`RemoteServer` 从"一个大类里 switch 事件并 broadcast 到 WS"改为"**薄桥**"：`EventCodec` 把 `AgentEvent` 转成线上 JSON，`SseHub` 分配 `seq`、维护环形缓冲、负责补发与心跳，`ApprovalRegistry` 接管权限/追问的 future 与四态，路由只做参数校验与转发。core（`com.mewcode.agent`）只**增加两个事件 record**，不感知 HTTP。

## Tech Stack

Java 21（record + switch 模式匹配已在用）、Javalin 6.6.0（`config.routes.sse()`、`SseClient`、`javalin-testtools`）、Jackson 2.21.3、JUnit 5.11.4、Gradle Kotlin DSL（`build.gradle.kts`）。

## Global Constraints

- **不改 TUI 行为**：`com.mewcode.tui` 与现有 21 个下行 `type` 的语义不变；新增字段可加，旧字段不可删改。
- **core 不引入 HTTP/Javalin 类型**：`AgentEvent` 只能加 record，不能加 servlet 概念。
- **只 bind `127.0.0.1`**（当前 `RemoteServer.java:159` 是 `0.0.0.0`，必须改）。
- **不新增生产依赖**；测试依赖只允许 `io.javalin:javalin-testtools:6.6.0`。
- 每任务结束跑 `./gradlew test --tests "com.mewcode.remote.*"` 全绿再提交；提交信息 `feat(protocol): <任务名>`。
- 契约字段以 `docs/02-protocol/events.md` 为准；代码与文档冲突时**先改文档再改代码**（文档是上游）。

## Review Focus

1. 帧字段集合与 events.md 逐字一致（快照测试锁住）。
2. `seq` 单调、不跳号、补发区间正确、同帧不重复投递。
3. 审批四态与幂等：`answered/expired/cancelled` 再提交必须 409。
4. 任何事件路径都不阻塞 Agent 循环（队列有界 + 丢弃策略）。
5. `127.0.0.1` 绑定 + token 校验 + Origin 校验三者同时生效。

---

## Task 1：事件信封与编码器

**Files**
- Create `src/main/java/com/mewcode/remote/protocol/EventEnvelope.java`
- Create `src/main/java/com/mewcode/remote/protocol/EventCodec.java`
- Test: `src/test/java/com/mewcode/remote/protocol/EventCodecTest.java`

**Interfaces**
- Consumes：`com.mewcode.agent.AgentEvent`（13 个 record，见 events.md 附录）
- Produces：
  - `record EventEnvelope(String type, long seq, String sessionId, long ts, Object data)`
  - `static String EventCodec.toSseData(EventEnvelope e)` → 完整帧 JSON 字符串
  - `static EventEnvelope EventCodec.from(AgentEvent event, long seq, String sessionId)` → 纯映射，不递增 seq
  - `static String EventCodec.sseBlock(EventEnvelope e)` → `id: <seq>\nevent: <type>\ndata: <json>\n\n`

**Step 1 失败测试**：`EventCodecTest` 断言
- 任意事件编码后含且仅含 `type/seq/sessionId/ts/data` 五个顶层键；
- `data` 为空时是 `{}` 而非 `null`；
- 文本含换行/引号/emoji 时 JSON 合法且能反序列化回等值；
- `sseBlock` 的 `data:` 行是单行，`id:` 等于 `seq`。

**Step 2 跑** `./gradlew test --tests "com.mewcode.remote.protocol.EventCodecTest"` → 失败（类不存在）。
**Step 3 实现** `EventEnvelope` + `EventCodec`（Jackson `ObjectMapper`，`@JsonInclude(NON_NULL)` 不适用于空 data，显式 `Map.of()`）。
**Step 4 跑** 同上 → 通过。
**Step 5 提交** `feat(protocol): event envelope and sse codec`。

## Task 2：seq 分配器与环形缓冲

**Files**
- Create `src/main/java/com/mewcode/remote/protocol/SeqAllocator.java`
- Create `src/main/java/com/mewcode/remote/protocol/EventRingBuffer.java`
- Test: `src/test/java/com/mewcode/remote/protocol/EventRingBufferTest.java`

**Interfaces**
- Produces：
  - `final class SeqAllocator { long next(); long latest(); }`（`AtomicLong`，从 1 开始）
  - `final class EventRingBuffer`：
    - `EventRingBuffer(int capacity)`
    - `void add(EventEnvelope e)`（容量满时淘汰最旧）
    - `List<EventEnvelope> since(long lastSeq)` → `seq > lastSeq` 的帧，升序
    - `boolean covers(long lastSeq)` → `lastSeq` 是否仍在缓冲区间内（否则需 `resync`）
    - `long latestSeq()`

**Step 1 失败测试**：连续 5 次 `next()` 得 1..5；容量 3 时加入 1..5 后 `since(2)` 返回 3,4,5；`since(0)` 在容量 3 下 `covers(0)` 为 false；并发 8 线程各 1000 次 `next()` 无重复。
**Step 4 通过**。
**Step 5 提交** `feat(protocol): seq allocator and ring buffer`。

## Task 3：SSE 集线器

**Files**
- Create `src/main/java/com/mewcode/remote/protocol/SseHub.java`
- Test: `src/test/java/com/mewcode/remote/protocol/SseHubTest.java`（用 fake client，不启服务器）

**Interfaces**
- Consumes：`EventEnvelope`、`EventRingBuffer`、`SeqAllocator`、`io.javalin.http.sse.SseClient`
- Produces：
  - `final class SseHub { SseHub(int bufferCapacity); void attach(SseClient client, String lastEventId); void publish(EventEnvelope e); int clientCount(); }`
  - 内部：`attach` 先按 `lastEventId` 补发、再注册为广播目标；`onClose` 自动摘除。

**Step 1 失败测试**（fake `SseClient` 记录 `sendEvent(name, msg, id)` 调用）：
- `attach(client, null)` 不出补发；`publish` 后 client 收到一帧且 `id == seq`；
- `attach(client, "3")` 先收到 4..latest 再收实时帧，顺序升序无重复；
- 缓冲不覆盖时 `attach(client, "1")` 触发 `resync_required`（先按 Task 5 的事件名占位，测试用固定字符串断言）；
- 关闭的 client 不再收帧（`terminated() == true` 后 publish 不抛异常）。

**Step 3 实现**：`ConcurrentHashMap.newKeySet()` 存 client；`publish` 里对每个 client `sendEvent(type, json, String.valueOf(seq))`；心跳用 Javalin `client.keepAlive()`（文档确认存在），不自己造 ping。
**Step 5 提交** `feat(protocol): sse hub with replay and keepalive`。

## Task 4：事件语义映射（替换 consumeAgentEvents 的 switch）

**Files**
- Modify `src/main/java/com/mewcode/remote/RemoteServer.java`（`consumeAgentEvents()` 约 730–853 行）
- Test: `src/test/java/com/mewcode/remote/protocol/EventMappingTest.java`

**Interfaces**
- Produces：`EventEnvelope EventCodec.from(AgentEvent, long seq, String sessionId)` 覆盖全部 13 个 record，`type` 与 events.md §3.1 表逐字一致。
- Consumes：`BlockingQueue<AgentEvent>`、`SseHub.publish`。

**Step 1 失败测试**：参数化断言每个 record → 期望 `type` 与 `data` 键集合，例如：
`ToolResultEvent("t1","Bash","out",false,12)` → `type="tool_result"`，`data` 键 `{toolId, toolName, output, isError, elapsed}`；
`ThinkingComplete` → **不下发任何帧**（现有前端也不期望它），映射返回 `null` 并计数。

**Step 3 实现**：把 `consumeAgentEvents` 里的 `broadcast(Map.of(...))` 全部替换为 `hub.publish(codec.from(e, seq.next(), sessionId))`；`streamBuf`/`stream_end` 逻辑保留（它属于"回合边界"语义，不迁到 codec）。
**Step 5 提交** `refactor(remote): route agent events through codec and sse hub`。

## Task 5：新增两个 core 事件

**Files**
- Modify `src/main/java/com/mewcode/agent/AgentEvent.java`（sealed interface + 2 record）
- Modify 所有 `switch (event)` 处（编译器会指出；至少 `RemoteServer`、`com.mewcode.tui.MewCodeModel` 的事件泵）
- Test: `src/test/java/com/mewcode/remote/protocol/NewEventMappingTest.java`

**Interfaces**
- Produces：
  - `record ToolOutputChunkEvent(String toolId, String chunk, String stream)`（stream ∈ `stdout|stderr`）
  - `record FileChangeEvent(String path, String kind, String before, String after, String toolId)`（kind ∈ `create|modify|delete`；v1 `before/after` 传全量，超 64 KB 截断并在 `after` 末尾标注，待定项按推荐值先做）
- `ToolOutputChunkEvent` → `tool_output_chunk`；`FileChangeEvent` → `file_change`。

**Step 1 失败测试**：映射断言 + 编译期 sealed 穷尽性（加 record 后旧 switch 报错即证明覆盖面）。
**Step 3 实现**：加 record；在工具执行路径（`ToolRegistry`/工具调用包装处，plan 执行时定位具体文件）产出 `ToolOutputChunkEvent`；在写文件类工具（`WriteFileTool`/`EditFileTool`）产出 `FileChangeEvent`。
**Step 5 提交** `feat(core): tool output chunk and file change events`。

## Task 6：审批注册表

**Files**
- Create `src/main/java/com/mewcode/remote/protocol/ApprovalRegistry.java`
- Create `src/main/java/com/mewcode/remote/protocol/PendingApproval.java`
- Test: `src/test/java/com/mewcode/remote/protocol/ApprovalRegistryTest.java`

**Interfaces**
- Consumes：`PermissionRequestEvent`、`AskUserRequestEvent`、`SseHub`（发 `approval_expired`/`approval_cancelled`）
- Produces：
  - `record PendingApproval(String id, Kind kind, String toolName, String description, long createdAt, long expiresAt)`
  - `enum Kind { PERMISSION, ASK }`；`enum State { PENDING, ANSWERED, EXPIRED, CANCELLED }`
  - `String registerPermission(PermissionRequestEvent e, Duration ttl)` → 返回 `id`
  - `SubmitResult submit(String id, String response, String feedback)` → `{ OK, NOT_FOUND, ALREADY_SETTLED }`
  - `SubmitResult submitAsk(String id, Map<String,String> answers)`
  - `List<PendingApproval> pending()`
  - `void cancelAll(String reason)`（中断/会话关闭时）
  - `void tick()`（由调度器每分钟调用，超时转 EXPIRED 并推事件）

**Step 1 失败测试**：
- 注册 → `pending()` 含 1 条；`submit("allow")` → future 完成、`pending()` 空、状态 ANSWERED；
- 再 `submit` 同 id → `ALREADY_SETTLED`（不二次完成 future）；
- 未知 id → `NOT_FOUND`；
- `ttl=0` 时 `tick()` → EXPIRED 且 `pending()` 不含它，且抛出/回调一次 `approval_expired`；
- `cancelAll` 后 future 完成（拒绝语义），状态 CANCELLED。

**Step 3 实现**：内部 `ConcurrentHashMap<String, Slot>`，`Slot` 持 future 与 state，状态迁移用 `compareAndSet` 式的锁内判断。
**Step 5 提交** `feat(protocol): approval registry with four states`。

## Task 7：SSE 路由与 WS 收缩

**Files**
- Modify `src/main/java/com/mewcode/remote/RemoteServer.java`（`run()` 约 125–165 行：bind、路由注册；`ws.onConnect` 约 139–157 行）
- Create `src/main/java/com/mewcode/remote/protocol/ServerToken.java`（一次性 token 生成与校验）
- Test: `src/test/java/com/mewcode/remote/ProtocolEndpointsTest.java`（JavalinTest）

**Interfaces**
- Produces：
  - `GET /events` → SSE，`Last-Event-ID` 头或 `?lastEventId=` 均可；
  - WS `/ws` 收到 `user_message/permission_response/ask_user_response/cancel/ping` 时**不再 broadcast**，只转内部；对未知 type 回 `command_error`（仅该连接）；
  - `run()` 改为 `.start("127.0.0.1", port)`。

**Step 1 失败测试**：
- `GET /events` 返回 200 且 `Content-Type: text/event-stream`；
- 服务端 publish 一帧后客户端读到 `id:` 与 `data:`；
- 未携带 token 的请求 → 401（Task 8 实现后转绿，先 @Disabled 标注）。

**Step 3 实现**：`config.routes.sse("/events", client -> hub.attach(client, lastEventIdOf(client)))`；WS 回调改调 `ApprovalRegistry`/内部指令分发。
**Step 5 提交** `feat(remote): sse endpoint and inbound-only ws`。

## Task 8：REST 端点与鉴权

**Files**
- Modify `src/main/java/com/mewcode/remote/RemoteServer.java`（路由注册）
- Test: `src/test/java/com/mewcode/remote/ProtocolEndpointsTest.java`（同文件继续）

**Interfaces**
- Produces：
  - `POST /messages` `{content, conversationId?}` → 202 `{accepted:true, seq:<latest>}`；生成中 → 409 `busy`
  - `POST /approvals/{id}` `{response, feedback?}` → 200 / 404 / 409
  - `GET /approvals` → `{pending:[...]}`
  - `GET /sessions` → 列表；`GET /healthz` → `{"ok":true,"session":"..."}`
  - 鉴权：`Authorization: Bearer <token>`；`Origin` 白名单校验

**Step 1 失败测试**：无 token → 401；错 token → 401；正确 token 的各端点状态码与 body 形态；重复审批 → 409 `already_settled`；`/healthz` 不含 token 也可（壳探测用）。
**Step 5 提交** `feat(remote): rest endpoints and token auth`。

## Task 9：契约快照与 Mock 回放素材

**Files**
- Create `src/test/java/com/mewcode/remote/protocol/ContractSnapshotTest.java`
- Create `docs/02-protocol/fixtures/m0-session.jsonl`（录制一段完整会话的帧序列，供阶段 1 前端 Mock）

**Interfaces**
- Produces：每个 `type` 一行快照（字段集合 + 必填性）；`fixtures/m0-session.jsonl` 每行一个完整帧。

**Step 1 失败测试**：对 events.md §3.1/§3.2 的每个 type 断言实际编码字段集合 == 文档列出的集合（多字段、少字段都失败）。
**Step 3 实现**：测试内维护 `expectedFields(type)` 表；`fixtures` 由测试生成，提交进仓库。
**Step 5 提交** `test(protocol): freeze event contract with snapshots`。

## Task 10：阶段 0 验收脚本

**Files**
- Create `src/main/java/com/mewcode/remote/protocol/SelfCheck.java`（`main` 启动服务器 + 打印 smoke 指令）
- Modify `docs/03-frontend/checklist-v1.md`（新建：AC1–AC9 的验证步骤与命令）

**Step 1**：手写验收清单（AC7 的"拔网线 5 秒"在无 UI 时用 curl 断开/重连模拟）。
**Step 3 实现**：`SelfCheck` 只做"起服务 + 打印 URL + token"，不做业务。
**Step 5 提交** `test(protocol): self-check smoke runner`。

---

## 完成定义（阶段 0 的 DoD）

- `./gradlew test` 全绿（含全部既有测试）。
- `GET /events` 在 curl 下能读到 `id:`/`event:`/`data:`，断线重连带 `Last-Event-ID` 能补发。
- 审批：curl 提交一次 → 200；再提交 → 409。
- `netstat` 确认只监听 `127.0.0.1`。
- `docs/02-protocol/fixtures/m0-session.jsonl` 可被阶段 1 前端直接回放。
- `docs/00-progress.md` 更新到"阶段 0 完成，进入阶段 1"。

## 已知风险与回退

- **Javalin `sendEvent(String,String,String)` 对 String 的处理**若实际做了 JSON 转义（把字符串再包一层引号），Task 3 的失败测试会立刻暴露；回退方案：改用 `sendEvent(name, new RawJson(json), id)` 或直接用 `ctx.` 底层写流（需验证，本计划先按"String 原样"假设，测试兜底）。
- `AgentEvent` 加 record 会让所有 sealed switch 编译失败——这是**有意**的，用于找出所有必须更新的事件消费点。
- `FileChangeEvent` 全量内容对大文件不友好：v1 按 64 KB 截断；若阶段 1 反馈卡顿，改补丁形态需新 ADR。