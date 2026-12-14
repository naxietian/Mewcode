# 传输契约 v1.3（阶段 4 已关账）

> 状态：**v1.0 已批准（2026-12-07）；v1.1 `/terminal` 终端帧；v1.2 观察模式；v1.3 终审对齐（见版本记录）**。上位文件：[events.md](events.md)、[architecture.md](../01-architecture.md)
> 内容：端点表、SSE 细节、WS 帧、REST 约定、鉴权、生命周期时序、幂等与错误处理。
> 与 events.md 的分工：events.md 定义**事件语义**，本文定义**它们怎么在路上走**。

## 1. 端点总表

| 方法 | 路径 | 用途 | 谁调用 |
|---|---|---|---|
| `GET` | `/` | 托管前端单页 | 壳/浏览器 |
| `GET` | `/events` | SSE 下行事件流；带 `?session=<id>` 时跟随指定会话（观察模式） | 前端 |
| `WS` | `/ws` | 上行指令 | 前端 |
| `WS` | `/terminal` | 终端字节流（base64 帧，独立连接） | 前端（阶段 4） |
| `POST` | `/messages` | 发送用户消息 | 前端 |
| `POST` | `/approvals/{id}` | 审批答复 | 前端 |
| `GET` | `/approvals` | 查询未决审批 | 前端（重连/刷新时） |
| `GET` | `/sessions` | 会话列表 | 前端（F1） |
| `GET` | `/sessions/{id}/messages` | 会话历史 | 前端（F1，可选走重放） |
| `GET` | `/healthz` | 就绪探测 | 壳 |

**不做**：`GET /events` 之外的第二条下行通道；`WS` 上的事件回放；任何写操作走 `GET`。

> `GET /events?session=<id>`：不带参数 = 主窗口跟随当前会话；带参数 = 只读跟随指定会话（多窗口观察用）。未知会话 404；SSE 上从不接受写操作。

## 2. SSE 下行（`GET /events`）

### 2.1 帧

```
id: 1042
event: tool_use
data: {"type":"tool_use","seq":1042,"sessionId":"s_...","ts":1767000000123,"data":{...}}
```

- `id` = `seq`（十进制字符串）。浏览器据此自动带 `Last-Event-ID`。
- `event` = `type`，便于 EventSource 按类型订阅；不写 `event:` 视为 `message`。
- `data` 是**完整帧 JSON**（含 `type/seq/sessionId/ts/data`），不是裸 `data`。
- 多行文本必须编码为单个 JSON 字符串，禁止在 SSE 里出现裸换行。

### 2.2 连接与心跳

- 连接后 200ms 内下发 `connected`（含 `session`、`cwd`；`serverVersion` 未实现，已从契约删除）。
- 每 15s 下发 `: keep-alive` 注释行（或 `event: ping`），防止中间设备断连。
- `retry: 2000` 由服务端首帧给出，覆盖浏览器默认退避。
- 客户端**不**在断线时轮询；完全依赖 `EventSource` 自动重连 + 补发。

### 2.3 补发与重放

- 请求带 `Last-Event-ID: N` → 补发 `seq > N` 且仍在缓冲区内的帧，然后转实时。
- 缓冲区按会话保留最近 **N 帧**（默认 2000，待定）；超界下发 `resync_required`（待定是否引入）。
- **同帧不重复投递**：补发与实时推送之间以 `seq` 为界，服务端保证一次投递。
- 若 `Last-Event-ID` 比缓冲区最新值还新（客户端被回滚/换了后端），服务端从当前最新开始实时推送，并在首帧告知 `resync_required`。

### 2.4 边界

- 一个标签页一条 SSE；多标签页各自独立，`seq` 在会话内共享，不影响正确性。
- 单连接最长空闲不受限；服务端不主动关闭，除非进程退出。

## 3. WS 上行（`/ws`）

### 3.1 帧

```json
{ "type": "cancel", "data": {} }
```

- **没有 `seq`、没有 `sessionId` 回显**；WS 是纯指令通道。
- 服务端不回显事件；对无效指令回 `{"type":"command_error","data":{"code":"...","message":"..."}}`（仅此一种下行，且只回给该连接）。

### 3.2 指令

| type | data | 幂等 | 说明 |
|---|---|---|---|
| `user_message` | `content` | 否 | v1 主用 `POST /messages`；WS 版本保留兼容 |
| `cancel` | `{}` | 是 | 中断当前生成；无生成时为 no-op |
| `ping` | `{}` | 是 | 保活；回 `pong` 走 SSE 还是 WS 待定 |

连接鉴权：token 走 `?token=`（浏览器 WS 不能带 `Authorization` 头；服务只监听回环）。Javalin 的 WS 升级不走 HTTP `before` 链，服务端在 `onConnect` 校验 `Origin` 与 token，失败以 `1008` 关闭；非回环 Origin（含同 Host 的 DNS rebinding 情形）一律拒绝。

## 4. 鉴权与网络边界

1. 服务只 bind `127.0.0.1`，不可从局域网访问（N5）。
2. 启动生成**一次性 token**，有效期 = 进程生命周期；写入壳可读位置，前端随每个请求带上（`Authorization: Bearer <token>`）。
3. 校验 `Origin` 白名单：只允许回环 host（`127.0.0.1`/`localhost`/`::1`，端口不限）；无 Origin 的非浏览器客户端放行、由 token 兜底；`"null"` 不放行。WS 在 `onConnect` 复核同一策略。
4. 设置 CSP：默认 `default-src 'self'`；`img-src 'self' data:`；禁止 `unsafe-eval`。
5. token 现实上走 URL query（SSE `/events?token=`、WS `/ws?token=`）：浏览器 EventSource/WebSocket 带不了自定义头，这是阶段 1 的既定取舍；日志脱敏列为阶段 3 项。
6. 壳层 `nodeIntegration: false`、`contextIsolation: true`，仅通过 preload 暴露白名单方法。

## 5. REST 约定

### 5.1 审批

```http
POST /approvals/{id}
{ "response": "allow" | "allowAlways" | "deny", "feedback": "可选理由" }
```

- 200 → `{ "status": "answered", "response": "allow" }`
- 404 → 审批不存在；409 → 已答复/已过期/已取消（`code: already_settled`）。
- 幂等：同一 `id` 重复提交返回首次结果，不二次执行。
- `GET /approvals` → `{ "pending": [ {id, toolName, description, createdAt, expiresAt} ] }`，仅未决项。

### 5.2 消息

```http
POST /messages
{ "content": "…", "conversationId": "可选" }
```

- 202 → `{ "accepted": true }`（不含 `seq`，实现如此；要 seq 用 `GET /sessions/{id}/messages`）；后续全部经 SSE 下发（服务端会先发一条 `replay_user` 进缓冲，刷新后可恢复用户气泡）。
- 生成中重复提交：**409**（`code: busy`），前端提示"上一轮还在执行"。

### 5.3 会话

- `GET /sessions` → `{ "sessions": [ {sessionId, title, updatedAt, messageCount, current} ], "currentId": "…" }`；`current` 标记服务端当前激活的会话。
- `GET /sessions/{id}/messages` → 本进程缓冲的历史事件（与 SSE 同结构、带 `seq`，可直接 `apply` 回放）；额外带 `settledPermissions`（id → `allow`/`deny`）与 `settledQuestions`（id → `answered`），供前端把刷新前的旧审批/追问卡置灰。
- `POST /sessions` → 新建会话 `{ "sessionId": "…", "seq": 0 }`；执行中返回 409 `busy`。
- `POST /sessions/{id}/activate` → 切到该会话并回放历史 `{ "sessionId": "…", "seq": n }`；执行中 409 `busy`；**目标会话没有落盘消息时按"新建同 id 空会话"处理**（2026-12-11 改：先前 404 会让前端在"新建后没发消息就切走/重启"时卡住）。切换后下行会先发 `commands`、`connected`，再发 `replay_user` / `replay_assistant`（v1 工具块不回放）。
- **存储来源**：列表与 activate 都读项目目录下 `.mewcode/sessions/<id>.jsonl`（每行一条消息；空文件/坏行跳过，不占列表）。远程服务只读这份文件，写入仍由 Agent 落盘。
- activate 会把磁盘消息转成 `replay_user` / `replay_assistant` 以及工具 `tool_use` / `tool_result` 帧灌入当前会话总线，因此 `GET .../messages` 返回的是"激活后的缓冲"，与 SSE 同构。

### 5.3.1 工具输出流（`tool_output_chunk`）

- 数据：`{ "toolId": "...", "chunk": "...", "stream": "stdout" }`；`stream` 目前只有 `stdout`（Bash 合并了 stderr）。
- 时机：工具执行期间增量下发，约 100 ms 一批、单块 ≤4 KB；**保证先于同一 `toolId` 的 `tool_result`**。
- 上限：单次工具累计 256 KB，超出后不再发增量，最终输出以 `tool_result` 为准（不截断语义由工具自己负责）。
- 前端：执行中把增量追加到工具卡（`outputStream`），`tool_result` 到达后显示终态（`output`）。

### 5.4 通用

- 所有响应 `Content-Type: application/json`；错误体 `{ "code": "...", "message": "..." }`（见 events.md §7）。
- 不接受 `text/plain` 隐式转换；缺 `Content-Type` 视为 400。

## 6. 生命周期时序

**冷启动**：Java 起 → 选端口 → 生成 token → 打印就绪行 → 壳读端口/token → 建窗口加载 URL → 前端建 SSE → `connected` → 拉 `/sessions`。

**生成中刷新页面**：SSE 断 → 页面重建 → `GET /events?lastEventId=<最后 seq>`（或浏览器自动带）→ 补发 → 渲染恢复；审批 pending 通过 `GET /approvals` 补列。

**拔网线 5s**：SSE 自动重连（`retry` 间隔）→ 带 `Last-Event-ID` → 补发 → 前端去重；期间上行指令失败则提示重试，不静默丢。

**进程退出**：壳监听子进程退出 → 显示错误页（不静默白屏）；下次启动重来。

## 7. 幂等、重试、背压

- 下行帧天然按 `seq` 幂等（重复帧丢弃）。
- 上行：`cancel`/`ping` 幂等；`user_message` 用客户端生成的 `clientId` 去重（**新增字段，待定**）。
- 背压：事件队列有界，满时**丢弃 `stream_text` 中间帧**（可合并），**保留** `tool_use`/`tool_result`/`permission_request`/`turn_complete` 等结构事件。
- 超时：REST 默认 10s；SSE/WS 不设单次超时，靠心跳判活。

## 8. 与选型清单 D4 的差异（需确认）

| D4 原说法 | 本文细化 | 原因 |
|---|---|---|
| "事件流走 SSE，带 id + seq" | id 即 seq；帧体含完整 JSON | 前端一次解析即可得到 seq |
| "WS 负责上行" | WS 仅指令，且对无效指令有 `command_error` 回包 | 否则前端无法区分"断开"与"被拒" |
| "REST 做审批答复" | 补 `GET /approvals` 与幂等语义 | F12 刷新恢复必须有查询端点 |
| 无 | 新增 `/sessions`、`/healthz` | F1、壳就绪探测 |

## 9. 待定项

- [ ] 缓冲区容量与是否落盘
- [ ] `resync_required` 是否引入
- [ ] `user_message` 是否带 `clientId` 去重
- [ ] 生成中重复提交：排队 / 409
- [ ] 历史消息走 `/sessions/{id}/messages` 还是 SSE 重放
- [ ] token 走 cookie 还是 `Authorization` 头
- [ ] `pong` 走 WS 还是 SSE

## 10. 终端 WebSocket（`/terminal`，v1.1 新增）

### 10.1 为什么单独一条 WS

终端是**任意字节流 + 高频按键 + 大块输出**（构建日志可能一次几十 KB），
塞进 `/ws` 的 JSON 指令主干会拖慢事件通道。因此：独立连接、独立帧、互不影响
（spec C5：终端不可用不影响聊天）。

### 10.2 上行帧（前端 → 服务端）

全部是文本 JSON；字节数据一律 **base64**（不假设 UTF-8，ANSI 转义照原样）。

```json
{"type":"terminal_open","sessionId":"2026-12-13-1430-ab12","cols":120,"rows":30}
{"type":"terminal_input","data":"ZWNobyBoaQ0K"}
{"type":"terminal_resize","cols":100,"rows":40}
{"type":"terminal_close"}
```

| 帧 | 必填 | 说明 |
|---|---|---|
| `terminal_open` | `sessionId`；`cols`/`rows` 可选（默认 120×30，夹取 2–1000） | 首次打开或切回该会话：复用已有进程，但**不回放历史输出**（C4 由用户 2026-12-14 定：重开呈现新终端） |
| `terminal_input` | `data`（base64，解码后 ≤ 256KB） | 按键/粘贴；写入 PTY |
| `terminal_resize` | `cols`/`rows` | 窗口尺寸变化 |
| `terminal_close` | — | 只停止跟随（进程保留）；关应用才回收 |

### 10.3 下行帧（服务端 → 前端）

```json
{"type":"terminal_ready","sessionId":"…","shell":"pwsh.exe","cols":120,"rows":30,"buffered":"<base64>"}
{"type":"terminal_output","data":"<base64>"}
{"type":"terminal_exit","code":-1}
{"type":"terminal_error","message":"终端不可用：ConPTY 不可用"}
```

| 帧 | 触发 |
|---|---|
| `terminal_ready` | `terminal_open` 成功的确认；`buffered` 恒为空串（不回放，见 `terminal_open`） |
| `terminal_output` | PTY 有新输出（大小不定，前端追加到 xterm） |
| `terminal_exit` | 进程退出（`code` 未知时为 -1）；前端标"进程已退出"，可重开 |
| `terminal_error` | 打不开/写失败；**只影响终端面板**，事件流与聊天继续（C6） |

### 10.4 鉴权与边界

- 与 `/ws` 相同：仅回环监听；`onConnect` 校验 `Origin` 与 `?token=`，失败 `closeSession(1008)`。
- 同一连接同时只跟随一个会话；对未 open 的连接发 input/resize → 回 `terminal_error`，不崩连接。
- 断开连接（关面板/断网）只解除跟随，PTY 存活；重新 open 复用进程（C3 的核心验收点）。
- 不做逐帧 `seq`：终端语义是"字节流"，增量即可；**不做重放**（`buffered` 字段保留但恒为空串，见 10.2/10.3）。

### 10.5 版本记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v1.0 | 2026-12-07 | 初版（SSE/WS/REST/鉴权） |
| v1.1 | 2026-12-13 | 新增 `/terminal` 终端帧（§10）；端点表补一行 |
| v1.2 | 2026-12-13 | 新增观察模式（§11）：`/events?session=` 路由、只读规则 |
| v1.3 | 2026-12-14 | 终审对齐：`connected` 删 `serverVersion`；`POST /messages` 实际只回 `{accepted:true}`；终端 open 不再回放历史（`buffered` 恒空） |

## 11. 观察模式（`?session=`，v1.2 新增）

### 11.1 约定

- 主窗口：`GET /events`（无 `session`）——沿用原语义。
- 观察窗：`GET /events?session=<id>`——服务端路由到该会话自己的 `SseHub`（§7.2），未知会话回 `404`。
- 观察窗是**只读视图**：前端不发 `POST /messages`、`POST /approvals/{id}`、`/ws` 写帧；审批/提问卡片置灰并显示"观察窗只读"。
- 观察窗不发 `POST /sessions/{id}/activate`，不切换主窗口会话。
- 打开方式：桌面壳右键会话 → `observe:open`（preload `openObserve`）；无桌面壳时回退 `window.open(...?observe=1&session=<id>)`。

### 11.2 URL 参数

| 参数 | 必填 | 说明 |
|---|---|---|
| `observe=1` | 是 | 标识观察模式 |
| `session` | 是 | 目标会话 id；与 `observe=1` 同时缺失/非法 → 前端不进入观察模式 |
| `token` | 是 | 与主窗口相同；前端消费后从地址栏剥离 |

### 11.3 版本记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v1.2 | 2026-12-13 | 新增观察模式（§11）：`/events?session=` 路由、只读规则 |
