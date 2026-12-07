# 审批快照：阶段 0 计划（给用户看的摘要，不是文档）

> 审批对象：[plan-m0-protocol.md](03-frontend/plan-m0-protocol.md)、[tasks-m0.md](03-frontend/tasks-m0.md)

## 一句话

把桥层从"一个大 switch + WS 广播"改成 **编解码 / SSE 集线器 / 审批注册表 / 路由** 四块，10 个任务，每个任务先写失败测试，阶段末 curl 三连验收。**不写前端**。

## 四个新组件（决定代码怎么拆）

| 组件 | 只做一件事 |
|---|---|
| `EventCodec` | `AgentEvent` → 线上 JSON（唯一编解码点） |
| `SseHub` | 分配 `seq`、环形缓冲、`Last-Event-ID` 补发、心跳 |
| `ApprovalRegistry` | 审批四态 + 幂等 + `GET /approvals` 查询 |
| `ServerToken` | 一次性 token 生成与校验 |

`RemoteServer` 退化成路由 + 参数校验。

## 10 个任务（顺序即依赖）

1 信封与编码器 → 2 seq/环形缓冲 → 3 SSE 集线器 → 4 事件映射替换 switch → 5 新增两个 core 事件 → 6 审批注册表 → 7 SSE 路由 + WS 只上行 + 改 bind → 8 REST + 鉴权 → 9 契约快照 + Mock 素材 → 10 验收脚本。

## 三个"必须现在决定"的坑（我已按推荐值写进计划）

1. **Javalin `sendEvent` 会不会把字符串再包一层引号**：计划里用失败测试兜底；如果真包了，回退方案是 `sendRaw`/底层写流。
2. **`AgentEvent` 加 record 会让所有 sealed switch 编译失败**：这是故意的，用来找出全部事件消费点，编译错误就是清单。
3. **`file_change` 传全量还是补丁**：v1 传全量、超 64 KB 截断；阶段 1 若卡顿再走 ADR 改补丁。

## 验收三连（阶段末手工跑）

```bash
curl -N -H "Authorization: Bearer $TOKEN" http://127.0.0.1:$PORT/events   # 能看到 id:/event:/data:
curl -X POST … /approvals/$ID   # 200；再跑一次 → 409 already_settled
ss -ltnp | grep $PORT           # 必须是 127.0.0.1，不是 0.0.0.0
```

## 我要你做的

回 `计划过`（我按 tasks-m0 从 Task 1 开始写代码，每个任务提交一次），或指出哪条要改：
- 任务拆得太细/太粗
- 某个组件不该存在
- 验收标准不够
- 阶段 0 范围想扩/缩