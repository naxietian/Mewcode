# 阶段 0 任务表（tasks-m0）

> 配套 [plan-m0-protocol.md](plan-m0-protocol.md)。执行时**只勾这张表**，细节回查 plan。
> 规则：一个任务 = 一次提交；验证没过不许勾。

| # | 任务 | 文件（改/建） | 验证结果 | 状态 |
|---|---|---|---|---|
| 1 | 事件信封与编码器 | `remote/protocol/EventEnvelope.java`、`EventCodec.java` | EventCodecTest 5/5 | ✅ |
| 2 | seq 分配器 + 环形缓冲 | `SeqAllocator.java`、`EventRingBuffer.java` | EventRingBufferTest 8/8 | ✅ |
| 3 | SSE 集线器（补发/断线） | `SseHub.java`、`SseSink.java`、`JavalinSseSink.java` | SseHubTest 7/7 | ✅ |
| 4 | 事件语义映射（EventCodec.from） | `EventPayload.java`、`EventCodec.java` | EventMappingTest 11/11 | ✅ |
| 5 | 新增 core 事件 + 文件变更探针 | `AgentEvent.java`、`FileChangeProbe.java`、`StreamingExecutor.java` | NewEventMappingTest 4/4、FileChangeProbeTest 6/6 | ✅ |
| 6 | 审批注册表（幂等/查询/关闭结算） | `ApprovalRegistry.java` | ApprovalRegistryTest 6/6 | ✅ |
| 7 | SSE 路由 + WS 只上行 + bind 回环 | `RemoteServer.java` | `./gradlew test` 全量绿 | ✅ |
| 8 | REST 端点 + Bearer 令牌鉴权 | `RemoteServer.java`、`ServerToken.java` | ServerTokenTest 3/3 | ✅ |
| 9 | 契约快照（14 个 type + 帧外壳） | `ContractSnapshotTest.java` | ContractSnapshotTest 4/4 | ✅ |
| 10 | 验收脚本 | `scripts/accept-m0.ps1` | 5/5 通过 | ✅ |

## 阶段 0 收尾记录（与原计划的偏差）

| 偏差 | 原因 |
|---|---|
| 没有"每任务一次提交" | `D:\develop\mewcode-java` 不是一个 git 仓库；要不要 `git init` 等用户决定 |
| 原 Task 6 的 `PendingApproval.java` 未单独建 | 四态 + 幂等 + 查询全部收进 `ApprovalRegistry`，一个类够了 |
| 原 Task 9 的 `fixtures/m0-session.jsonl` 未建 | `ContractSnapshotTest` 逐 type 断言比手抄 fixture 更严，避免两份真相 |
| 原 Task 10 的 `SelfCheck.java` 换成 `scripts/accept-m0.ps1` | 脚本比 Java 自检更贴近"别人也能跑一遍"的验收口径 |
| `tool_output_chunk` 只有事件类型与映射，还没有产生点 | 工具增量输出要从 Bash/子进程的流式管道里接，属阶段 1 之后的增强；契约先冻住不影响前端 |
| 验收脚本改用 `pwsh` 运行 | Windows PowerShell 5.1 按 ANSI 解码本文件的中文会破坏语法；文件本身是 UTF-8 |

## 每任务固定动作（后续阶段继续用）

1. 写失败测试 → 跑（红）→ 实现 → 跑（绿）
2. `./gradlew test`（全量，防回归）
3. 提交 `feat(protocol): <任务名>`
4. 勾本表 + 更新 `00-progress.md`

## 阶段收尾三连（有服务进程时手工跑一遍）

```bash
# 1. SSE 能读（token 在服务启动日志里）
curl -N -H "Authorization: Bearer $TOKEN" http://127.0.0.1:$PORT/events
# 2. 审批幂等：第一次 200，重复同一 id → 409 already_settled
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
     -d '{"response":"allow"}' http://127.0.0.1:$PORT/approvals/$ID
# 3. 只监听回环
ss -ltnp | grep $PORT   # 期望 127.0.0.1:$PORT
```

## 不许做的事（阶段 0 已执行完毕，保留作后续约束）

- 不写任何前端/TS 代码（阶段 1 才动）
- 不引入 Spring/Netty/自研 Web 框架（Javalin 够用）
- 不把业务判断塞进 `RemoteServer`（它只能是桥）
- 不为"以后可能的多会话并行"提前抽象（v1 已定单会话执行）