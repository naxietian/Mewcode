# 事件契约 v1.4（阶段 5 D 方向已实现）

> 状态：**v1.4（2026-12-15，阶段 5 D 方向落地：新增 `checkpoint`/`rewind`，`context_usage` 转已实现，`compact` 加压缩指标，回放帧加 `record` 锚点）**；v1.0 字段与命名仍冻结。此后只允许"加字段/加类型"，不允许改名或改语义。
> 上位文件：[spec-visual-v1.md](../03-frontend/spec-visual-v1.md)；选型依据：[frontend-selection-checklist.md](../frontend-selection-checklist.md) §1.5、§4
> 机器可读版本：`schema/`（待生成）；本文与 schema 冲突时以 schema 为准。

## 1. 传输分工（一句话规则）

**Agent 事件只走 SSE 下行；WS 只承载上行指令，永不回显事件；请求-响应型操作（审批答复、发消息）走 REST。**

| 通道 | 用途 | 不用它做什么 |
|---|---|---|
| `GET /events`（SSE） | 全部下行事件，带 `id` = `seq` | 不作为上行，不承载审批答复 |
| `WS /ws` | 只上行：中断、追加输入、终端按键 | 不回显事件，不重复下发 |
| `POST /messages` | 用户发消息 | 不返回事件流 |
| `POST /approvals/{id}`、`GET /approvals` | 审批答复 / 查询未决项 | 不阻塞等待 |
| `GET /healthz` | 壳层就绪探测 | — |

理由：上行要低延迟与顺序（WS），下行要断线重连与补发（SSE 自带 `Last-Event-ID`）。两条通道各管一个方向，从结构上消除双发、去重与乱序。

## 2. 帧格式

现状是 `{type, data}`，无序号、无会话标识、无时间戳。目标 v1：

```json
{
  "type": "tool_use",
  "seq": 1042,
  "sessionId": "s_20261207_ab12",
  "ts": 1767000000123,
  "data": { }
}
```

| 字段 | 必有 | 语义 |
|---|---|---|
| `type` | 是 | 事件类型，蛇形命名，稳定不变 |
| `seq` | 是 | 服务端分配，会话内单调递增、不跳号；**全局唯一顺序源** |
| `sessionId` | 是 | 事件所属会话；前端按它路由，A 会话事件不得进入 B |
| `ts` | 是 | 服务端毫秒时间戳，仅用于展示，不用于排序 |
| `data` | 是 | 类型专属负载；无负载时为 `{}`，不省略 |

`seq` 规则：从 1 开始；服务端只增不减；同一 `seq` 永不重复下发；环形缓冲按会话保留最近 N 帧（建议 2000，待定）。**前端只能以 `seq` 判断连续性**，不得依赖时间戳。

## 3. 下行事件

### 3.1 已有（沿用，补字段）

| type | data 字段 | 语义 |
|---|---|---|
| `connected` | `session`, `cwd` | 建连后首个事件；可重复下发（`serverVersion` 曾列、实现未下发，已删） |
| `commands` | `commands[]` | 可用命令列表 |
| `stream_text` | `text` | 助手增量文本；需按 `seq` 拼接到当前助手消息 |
| `thinking_text` | `text` | 思考增量文本 |
| `stream_end` | `text`（本段全文） | 一段流式文本结束；可多次出现 |
| `tool_use` | `toolId`, `toolName`, `args`（回放时另带 `record`） | 工具开始；`toolId` 为本次调用唯一标识 |
| `tool_result` | `toolId`, `toolName`, `output`, `isError`, `elapsed`（回放时另带 `record`） | 工具结束 |
| `permission_request` | `id`, `toolName`, `description` | 审批请求；超时（实现为 5 分钟）后自动 DENY，**不**另发 `approval_expired`/`approval_cancelled` |
| `ask_user` | `id`, `questions[{question, options: string[]}]` | 追问请求；**当前只下发选项 label**，`header`/`description`/`multiSelect` 未过 Web 通道（m5 候选） |
| `turn_complete` | `turn` | 一轮结束 |
| `loop_complete` | `totalTurns` | 整个循环结束 |
| `usage` | `inputTokens`, `outputTokens`, `cacheReadTokens?`, `cacheWriteTokens?` | 用量；缓存字段待定 |
| `error` | `message`, `code?` | 错误；`code` 待定 |
| `compact` | `message`, `summaryChars`, `keepCount`, `beforeTokens`, `afterTokens` | 上下文压缩提示 + 压缩指标（详见 §3.4） |
| `retry` | `reason`, `waitMs` | LLM 重试提示 |
| `system` | `message` | 系统提示文本 |
| `command_done` | `{}` | 命令执行完成（替代超时猜测） |
| `clear` | `{}` | 清空当前会话视图并切到**新会话**：服务端给 `/clear` 分配新 `sessionId`（新记录空间/新事件总线），旧会话文件原样保留、可 `/resume` 回来。旧总线上紧接着还会下发一条 `connected`（新会话 id），前端据此切换（transport.md §5.3.2） |
| `replay_user` / `replay_assistant` | `text`, `record` | 历史回放（实现与前端均按 `text`，旧写 `content` 已更正）；`record` 为 0-based 记录下标（§3.4.3） |
| `pong` | `{}` | 应用层心跳应答 |

### 3.2 新增（v1 必须）

| type | data 字段 | 语义 | 服务的需求 |
|---|---|---|---|
| `tool_output_chunk` | `toolId`, `chunk`, `stream`(stdout/stderr) | 工具执行中的增量输出（Bash 流式管道已接产生点） | F8 |
| `todo_update` | `items[{id, content, status(pending/in_progress/completed), priority?}]` | 待办整表更新（每次都是完整列表，不是增量） | spec-m4 B2 |
| `mode` | `mode`(`plan`/`default`) | 计划模式进入/退出通知；前端据此显示「计划模式（只读）」徽章。重放不含该事件，刷新后按默认处理 | spec-m4 B5 |

### 3.3 预留（v1 不下发，前端须忽略）

`plan_update`、`subagent_progress`、`a2ui_chunk`、`resync_required`。

终端下行帧（`terminal_ready`/`terminal_output`/`terminal_exit`/`terminal_error`）走 `/terminal` WS，**已实现**，契约见 [transport.md](transport.md) §10。

`file_change` 已接产生点（阶段 4），`context_usage` 已实现（阶段 5，见 §3.4）；仅 `approval_expired`、`approval_cancelled` **仍是契约、实现未接**（审批超时只自动 DENY，不下发过期事件）。

### 3.4 v1.4 新增事件（阶段 5 D 方向）

字段以**当前实现**为准；v1.0 冻结字段一个没动，只加类型/字段。

#### 3.4.1 新增类型

| type | data 字段 | 语义 |
|---|---|---|
| `checkpoint` | `id`, `recordCount`, `userText`, `ts`, `files[]` | 每轮正常完成后生成的检查点。`id` 会话内自增且稳定；`ts` 为毫秒 epoch（与帧头 `ts` 同单位）；`recordCount` 为该检查点对应的对话记录数（记录空间见 §3.4.3）；`files[]` 为纳入快照的已跟踪文件路径。会话激活/重放时也按记录位置补发，前端据此在时间线上插入分隔标记 |
| `rewind` | `id`, `mode`, `userText`, `recordCount` | 回滚成功的**实时**通知（不重放、不落盘）。`id` 为回滚到的检查点；`mode` ∈ `code_and_conversation` / `conversation_only` / `code_only`；`recordCount` 为该检查点的记录数（**不是被删掉的条数**：`code_only` 时 REST 的 `truncatedRecords` 恒为 0，但本字段仍是检查点记录数） |
| `context_usage` | `used`, `window` | 每轮结束、回滚后各下发一次。`used` 是按当前对话消息估算的 token 数，`window` 是模型解析出的上下文窗口；统计失败只记日志、不发事件，不影响正常回合 |

#### 3.4.2 扩展字段

| type | 新增字段 | 语义 |
|---|---|---|
| `compact` | `summaryChars`, `keepCount`, `beforeTokens`, `afterTokens`（外加原有 `message`） | 压缩摘要字符数、原样保留的近期消息条数、压缩前后 token 估算。自动压缩与手动 `/compact` 成功都发此事件；手动成功不再用 `system` 消息承载压缩结果（跳过/失败仍发 `system`/`error`） |
| `replay_user` / `replay_assistant` | `record` | 回放锚点：0-based 记录下标（§3.4.3）；实时发送的用户消息帧不带该字段 |
| `tool_use` / `tool_result` | `record` | 同上，**仅回放时**带；实时工具帧不带 |

#### 3.4.3 `record` 与 `recordCount` 的口径

- 下标空间 = `SessionManager.loadSession` 返回的记录列表（从 0 开始）：读会话 JSONL 时跳过空行、坏行、**既无文本又无工具块**的记录，所以**不是 JSONL 物理行号**。
- 检查点的 `recordCount`、回放帧的 `record`、搜索命中的 `record` 全部同一口径。
- 搜索命中的 `record` 可能指向工具/系统记录：它们没有独立的可见块，前端跳转按"第一个 `record >= 命中值` 的块"定位，落点通常是后一条用户/助手消息；命中片段仍在搜索面板展示。
- **已知漂移**：写入检查点时取的是会话 JSONL 的**物理非空行数**；正常情况下它等于 `loadSession` 下标，但 `max_tokens` 恢复可能多写空 assistant 记录（`loadSession` 会跳过），此时 `recordCount` 会略大于真实下标，检查点在时间线上的插入位置也跟着后移同样行数。

#### 3.4.4 回放限制

- `GET /sessions/{id}/messages` 只返回**本进程 SSE 环形缓冲**；进程重启后缓冲为空。
- 重启后首次激活/恢复会话时，服务端从磁盘重放 `replay_*`、`tool_use`/`tool_result` 与 `checkpoint`，但**不重放** `compact` / `usage` / `context_usage`（这些帧只存在于进程内缓冲，未落盘）。因此刷新后压缩分隔条与上下文占用条会消失，这是已知取舍；`/usage` 的累计值来自 `.usage.jsonl` 侧车，重启后仍在（见 [transport.md](transport.md) §5.6）。
- **`/resume` 与 activate 是同一条回放路径**：输入框里的 `/resume <n|id>` 走 `RemoteServer.switchToSession` → `replayFrames`，与 `POST /sessions/{id}/activate`、重启后首次激活完全一致——消息帧用 `text` 键、带 0-based `record` 锚点，按序回放 `tool_use`/`tool_result`，并在 `recordCount` 对应消息之前补发 `checkpoint`。`/resume` 还会切换事件总线（`GET /sessions/{id}/messages` 与之后的实时 SSE 都指向目标会话），并通过旧总线上的 `clear` + `connected`（新会话 id）通知客户端重连；对当前会话重复 `/resume` 与 activate 一样不重建/不重放。
- 回放帧的生成是纯逻辑（`RemoteServer.replayFrames`），由 `RemoteReplayTest` 锁住 `text` 键、`record` 锚点、检查点插入位置与工具帧顺序，防止再次出现"Web UI `/resume` 空块"这类跨端口径分叉。

## 4. 上行指令

| type | data | 说明 |
|---|---|---|
| `user_message` | `content`, `conversationId?` | 发消息（REST `POST /messages` 为 v1 正式入口；WS 版本保留兼容） |
| `permission_response` | `id`, `response`(allow/allowAlways/deny), `feedback` | 建议走 `POST /approvals/{id}` |
| `ask_user_response` | `id`, `answers{问题: 选项}` | 部分回答是否允许待定 |
| `cancel` | `{}` | 中断当前生成 |
| `ping` | `{}` | 保活 |

## 5. 重放

- 客户端首次连接：`GET /events`，可选 `?lastEventId=<seq>`。
- 浏览器原生重连：`EventSource` 自动带 `Last-Event-ID`，服务端据此补发 `seq > lastEventId` 的帧。
- 补发只发缓冲区内仍存在的帧；超出缓冲区时下发 `resync_required`（**新增事件，需确认**），前端据此整会话重拉历史。
- 补发与实时推送不得重复：同一 `seq` 至多投递一次（服务端保证，前端以 `seq` 去重）。

## 6. 审批状态机

```
                 ┌──────────── allow / allowAlways / deny ────────────► answered
pending ─────────┤
                 ├──────────── 超时（默认 120s，待定）──────────────► expired
                 └──────────── 生成被中断 / 会话关闭 ──────────────► cancelled
```

- 只有 `pending` 可答复；对 `answered/expired/cancelled` 的答复返回 `409`。
- `GET /approvals` 返回该会话全部未决项，用于刷新/重连后恢复。
- 答复幂等：同一 `id` 重复提交返回首次结果，不二次执行。

## 7. 错误码（REST）

| HTTP | code | 场景 |
|---|---|---|
| 400 | `bad_request` | 帧结构不合法 |
| 401 | `unauthorized` | token 缺失/失效 |
| 404 | `not_found` | 会话或审批 id 不存在 |
| 409 | `already_settled` | 审批已答复/已过期 |
| 429 | `too_many` | 上行过频 |
| 500 | `internal` | 未分类 |

## 8. 兼容规则

1. `type` 只增不改；语义变更必须新类型（如 `tool_result_v2`）并双发一个版本周期。
2. `data` 只加字段，不删不改类型；前端必须容忍未知字段。
3. 未知 `type` 前端静默忽略并计数（便于发现协议漂移），不弹错。
4. 每个事件类型在 `schema/` 有对应 JSON Schema；快照测试锁住"字段集合 + 必填性"。

## 9. 待定项（审批时逐条确认）

- [ ] 缓冲容量 N 与是否需要落盘（决定"刷新后能否恢复正在跑的任务"）
- [ ] 审批超时时长，以及超时后 Agent 侧的行为（拒绝？重问？）
- [x] `usage` 与 `context_usage` 是否合并为一个类型 —— **不合并**（阶段 5 已落地：`usage` 是逐轮 run 增量，`context_usage` 是当前上下文估算，口径不同）
- [ ] `resync_required` 是否引入
- [ ] 追问是否允许部分回答
- [ ] `file_change` 的 `before/after` 是全量内容还是补丁（影响大文件与带宽）
- [ ] 是否需要 `session_list` / `session_history` 的 REST 端点（F1 依赖）

## 10. 版本记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v1.0 | 2026-12-07 | 冻结首版：帧格式、15 个下行 type、6 个上行指令、重放与审批状态机 |
| v1.1 | 2026-12-13 | 新增下行 `todo_update`（阶段 4 待办面板）；其余不变，旧客户端忽略未知 type 即可 |
| v1.2 | 2026-12-14 | `mode`（计划模式进入/退出）落地并为前端徽章所依赖；`tool_output_chunk` 接上 Bash 流式产生点 |
| v1.3 | 2026-12-14 | 终审对齐：`connected` 删 `serverVersion`；`replay_*` 字段 `content`→`text`；`ask_user` 明确为 `options: string[]`；`permission_request` 去掉未实现的 `expiresAt`；`terminal_*` 移出租留区并指向 transport §10 |
| v1.4 | 2026-12-15 | 阶段 5 D 方向：新增 `checkpoint`/`rewind`，`context_usage` 转已实现（§3.4）；`compact` 加 `summaryChars/keepCount/beforeTokens/afterTokens`；`replay_user`/`replay_assistant` 与回放期 `tool_use`/`tool_result` 加 `record` 锚点。终审勘误（同日）：`/resume` 回放与 activate 同路径（§3.4.4）；`/clear` 改为新会话语义（`clear` 行）；补 `recordCount` 物理行数漂移限制（§3.4.3） |

## 附录：Java 侧对照（非规范，仅供实现参考）

| 契约 type | 现有 AgentEvent record |
|---|---|
| `stream_text` | `StreamText(text)` |
| `thinking_text` | `ThinkingText(text)` |
| （无下行） | `ThinkingComplete(thinking, signature)` |
| `tool_use` | `ToolUseEvent(toolId, toolName, args)` |
| `tool_result` | `ToolResultEvent(toolId, toolName, output, isError, elapsed)` |
| `turn_complete` | `TurnComplete(turn)` |
| `loop_complete` | `LoopComplete(totalTurns)` |
| `usage` | `UsageEvent(inputTokens, outputTokens)` |
| `error` | `ErrorEvent(message)` |
| `compact` | `CompactEvent(message)` |
| `retry` | `RetryEvent(reason, waitMs)` |
| `permission_request` | `PermissionRequestEvent(..., CompletableFuture<PermissionReply>)` |
| `ask_user` | `AskUserRequestEvent(questions, CompletableFuture<Map<String,String>>)` |

缺口：`seq`/`sessionId`/`ts` 需在桥接层注入；`context_usage` 已由桥接层直接构造 `{used, window}`（阶段 5）；`file_change` 已接产生点；仅审批超时/取消事件（`approval_expired`/`approval_cancelled`）**未实现**；`tool_output_chunk` 已接产生点。
