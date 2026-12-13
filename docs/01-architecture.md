# 架构 v1.0（已批准）

> 状态：**已批准 v1.0（2026-12-07）**。上位文件：[spec-visual-v1.md](03-frontend/spec-visual-v1.md)、[frontend-selection-checklist.md](03-frontend/frontend-selection-checklist.md)
> 本文只定**边界与不变量**；具体控件、组件树、Java 类结构留给 plan 层。

## 1. 一页图

```
┌──────────────────── Electron 壳 / 浏览器 ────────────────────┐
│                                                              │
│   React 19 + TS + Mantine 9 + Zustand                        │
│   ┌──────────────────┐   ┌───────────────────────────────┐   │
│   │ feature（消息/工具/ │   │ store（session / stream /     │   │
│   │  审批/Diff/用量）  │◄──│        approval / ui）        │   │
│   └──────────────────┘   └───────────────────────────────┘   │
│            ▲ 事件（单向）              ▼ 指令（单向）          │
│      SSE  GET /events          WS /ws + REST POST /approvals │
└────────────┬──────────────────────────────┬──────────────────┘
             │ 127.0.0.1:<动态端口> + token  │
┌────────────▼──────────────────────────────▼──────────────────┐
│ Javalin 6.6 · RemoteServer（桥，不写业务）                     │
│   ├─ SseHub        ：seq 分配、环形缓冲、Last-Event-ID 补发     │
│   ├─ WsInbound     ：上行指令分发（中断 / 追加 / 终端按键）      │
│   ├─ ApprovalReg   ：pending / answered / expired / cancelled │
│   └─ EventCodec    ：AgentEvent ⇄ 线上 JSON（唯一编解码点）     │
└────────────┬─────────────────────────────────────────────────┘
             │ 领域事件（Java record，形态不变）
┌────────────▼─────────────────────────────────────────────────┐
│ mewcode-core：Agent 循环、工具执行、会话存储、权限规则          │
│ （不感知 HTTP、不感知 UI、不感知窗口）                          │
└──────────────────────────────────────────────────────────────┘
```

## 2. 进程与连接模型

- **单 JVM 进程**（内置 JRE）+ **单窗口**：Electron 打开 `http://127.0.0.1:<port>/`，不在壳里跑第二份逻辑。
- **端口动态分配**，由 Java 启动后写入约定位置（stdout 标记行 / 临时文件 / `argv` 约定），壳读取后再建窗口；避免端口冲突导致白屏。
- **鉴权**：启动时生成一次性 token，壳通过 URL 片段或 `postMessage` 交给前端，前端每次请求带 `Authorization` 或 cookie；服务只 bind `127.0.0.1`，校验 `Origin`（见 [transport.md](02-protocol/transport.md) §4）。
- **事件泵**：Agent 循环线程产出 `AgentEvent`；桥层分配 `seq` 后入环形缓冲，再由 SSE 写出。**写事件不阻塞 Agent 循环**（异步队列，队列满时丢弃低价值事件而非阻塞）。
- **前端不依赖 Java 类型**：只依赖 `02-protocol/` 的 JSON 契约；这保证前端可离线 Mock 开发（N6）。

## 3. 三条不变量

1. **事件只下、指令只上**。SSE 永不上行；WS 永不回显事件。任何"两条通道都能改同一状态"的设计都不接受。
2. **`seq` 是唯一顺序真理**。前端判断连续性、去重、补发、断线恢复全部以 `seq` 为准，不以时间戳、不以到达顺序。
3. **长期状态在后端，前端是可丢弃的视图**。刷新页面 = 丢前端 + 按 `Last-Event-ID`/历史接口重建，不得出现"只有前端知道的状态"。

## 4. 职责边界

| 层 | 拥有 | **不**拥有 |
|---|---|---|
| Electron 壳 | 进程生命周期、窗口、文件对话框、自动更新、token 注入、关闭前确认 | 解析 Agent 事件、缓存会话、拼装消息 |
| 前端 | 渲染、视图态（滚动/折叠/选中）、乐观提示 | 权威会话状态、权限判定、工具执行 |
| 桥（RemoteServer） | 编解码、`seq`、重放、鉴权、端点路由 | 业务规则、状态机、UI 语义 |
| core | 会话、工具、权限规则、Agent 循环 | 任何 HTTP/Javalin 类型、任何前端概念 |

推论：桥层"薄"到可以用测试替身替换；core 可以在无 HTTP 的测试里跑完整流程。

## 5. 关键决定（ADR 索引，正文后续补）

| ADR | 决定 | 一句话理由 |
|---|---|---|
| ADR-0001 | Electron + 内置 JRE，弃 Tauri / JavaFX / JCEF | 唯一同时满足"零安装 JRE"与"复用现有 HTTP 栈"的组合 |
| ADR-0002 | SSE 下行 + WS 仅上行 + REST 审批 | 下行要断线重放（SSE 原生），上行要低延迟（WS），审批要幂等（REST） |
| ADR-0003 | 单进程、前端纯 HTTP 客户端 | 消除"两套状态"与打包双份运行时的复杂度 |
| ADR-0004 | schema 驱动通用工具卡 | 未知工具不至于崩；新工具零前端改动 |
| ADR-0005 | 契约以 JSON Schema + 快照测试冻结 | 协议是长期资产，靠人肉纪律守不住 |

## 6. 三条关键时序

**提问**：输入框 → `POST /messages`（或 WS `user_message`）→ core 开始循环 → 事件经 SSE 逐个下发 → 前端按 `seq` 追加。

**审批**：core 产出 `permission_request`（挂起 future）→ SSE 下发 → 前端渲染待办卡 → 用户点选 → `POST /approvals/{id}` → 桥完成 future → core 继续。超时/中断由 `ApprovalRegistry` 主动推送 `approval_expired` / `approval_cancelled`。

**断线**：`EventSource` 断 → 自动重连并带 `Last-Event-ID` → `SseHub` 补发缓冲区中 `seq > last` 的帧 → 前端按 `seq` 去重后渲染；缓冲区不足时下发 `resync_required`，前端整会话重拉。

## 7. 前端结构（模块边界）

- `transport/`：SSE 客户端、WS 客户端、REST 封装、事件类型分派。**只有这一层解析线上 JSON**。
- `store/`：`session`（列表/当前/历史）、`stream`（增量缓冲与合并）、`approval`（待办与状态）、`ui`（滚动/折叠/选中）。
- `feature/`：`message`、`tool`、`approval`、`diff`、`usage`、`composer`。
- `ui-kit/`：Mantine 主题映射、通用卡片骨架、虚拟列表。
- 规则：组件不直接 `fetch`；审批判定只在 `store/approval`；事件到 store 的映射有单测。

## 8. 前瞻落点（现在不做，留位置）

- 终端：`terminal_output` 事件 + WS `terminal_key` 指令两处接口先占位，不做 PTY。
- 子 Agent：`tool_use` 已有 `parentToolId` 字段位，前端按父子折叠即可，不新增通道。
- A2UI：作为 `tool_result` 的富负载子类型，走同一编解码点。
- 多会话查看：`sessionId` 已在帧上，前端按它分区即可，无需改协议。

## 9. 风险与未决

| 风险 | 影响 | 缓解 |
|---|---|---|
| 环形缓冲不足导致刷新后无法恢复正在跑的任务 | N2/F18 直接受损 | 容量待定；必要时关键事件落盘 |
| 大文件 Diff 走全量 `before/after` 带宽爆炸 | F14 卡顿 | 改为补丁或截断 + 按需拉取（待定项） |
| Electron 代码签名/公证 | 分发 | 阶段 2 解决，不阻塞阶段 0/1 |
| Javalin SSE 单连接上限与多标签页 | F2/F18 | 每标签页一条 SSE；`seq` 按会话分配即可 |
| Mantine + CodeMirror 体积 | 冷启动 | 路由级 code-split；阶段 2 实测 |