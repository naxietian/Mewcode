# 阶段 1 计划（plan-m1-frontend）

> 上游：`spec-visual-v1.md`（F1–F18，N1–N7，AC1–AC9）→ `02-protocol/events.md` + `transport.md`（已冻结）。
> 本计划只做**浏览器端闭环**，不含 Electron 壳（阶段 2）与终端（阶段 3）。
> 执行方式：TDD（每个任务先写失败测试）。组件多且独立，可切 subagent-driven-development。

## 0. 决策（本计划新增，写进 ADR 时可改）

| 决策 | 结论 | 理由 | 错了的代价 |
|---|---|---|---|
| 前端目录 | 仓库根 `frontend/`，与 Java 同级 | 阶段 2 Electron 直接打 `frontend/dist`，不跨仓库 | 无 |
| 开发期联调 | Vite dev server :5173 代理 `/events`、`/messages`、`/approvals`、`/sessions`、`/healthz` 到 Java 端口 | 免 CORS、免改后端 | 无 |
| SSE 客户端 | **手写** `fetch` + `ReadableStream` 解析，不用 `EventSource` | `EventSource` 不能带 `Authorization` 头；重连与 `Last-Event-ID` 也要自己控 | 多 80 行解析代码 |
| 鉴权传递 | 一律 `Authorization: Bearer <token>` 头（SSE 也是 fetch，可带头） | 令牌不进 URL、不进日志 | 无 |
| 状态管理 | Zustand 四切片：`session` / `stream` / `ui` / `approval`，切片间只通过显式 action 通信 | spec D9 | 循环依赖 → 拆 action |
| 重放策略 | 启动/重连先 `GET /sessions/{id}/messages` 拿历史（阶段 1 后端补该端点），再连 SSE 从 `Last-Event-ID` 补发 | 刷新不丢任务（AC1） | 若后端暂缺，退化为"SSE 缓冲区重放" |
| Markdown | `react-markdown` + `remark-gfm`，增量 100ms 批渲染；代码块用 CodeMirror 只读 | spec D5/D7 | 大段流式掉帧 |
| Diff | `@codemirror/merge` 双栏只读视图 | spec D7 | 只给纯文本 diff 时可降级 |

> 后端唯一要补的：`GET /sessions/{id}/messages`（历史回放）。若阶段 1 开始前后端未补，先用 SSE 环形缓冲重放，端点作为 AC1 的加强项后补。

## 1. 文件与接口

```
frontend/
  package.json  vite.config.ts  tsconfig.json  index.html
  src/
    main.tsx  App.tsx  theme.ts
    types/protocol.ts          # 全部事件/请求/响应类型
    lib/api.ts                 # healthz / sessions / approvals / messages
    lib/sse.ts                 # fetch SSE 解析器（onEvent/onError/重连钩子）
    lib/seq.ts                 # seq 去重、缺口检测、Last-Event-ID 计算
    stores/session.ts          # 会话列表、当前会话、会话切换
    stores/stream.ts           # 时间线块列表（块级归并规则）
    stores/approval.ts         # 审批卡 + 已结算集合
    stores/ui.ts               # 侧栏开合、主题、滚动锁、横幅
    components/Shell.tsx  SessionSidebar.tsx  StatusBar.tsx  Timeline.tsx
    components/UserMessage.tsx  AssistantMessage.tsx  ThinkingBlock.tsx
    components/ToolCard.tsx  DiffView.tsx  ApprovalCard.tsx  QuestionCard.tsx
    components/PlanCard.tsx  CompactCard.tsx  RetryBadge.tsx  ErrorCard.tsx
    components/Composer.tsx  CommandHint.tsx  Banner.tsx
  src/**/*.test.ts / *.test.tsx   # Vitest
```

TS 契约（与 events.md 一字不差，前端只读不改）：

```ts
export type EventType =
  | 'connected' | 'commands' | 'session' | 'stream_text' | 'thinking_text'
  | 'stream_end' | 'tool_use' | 'tool_result' | 'tool_output_chunk' | 'file_change'
  | 'turn_complete' | 'loop_complete' | 'usage' | 'error' | 'compact' | 'retry'
  | 'permission_request' | 'ask_user' | 'system' | 'command_done' | 'clear'
  | 'replay_user' | 'replay_assistant' | 'command_error' | 'resync_required' | 'pong';

export interface Envelope<T = Record<string, unknown>> {
  type: EventType; seq: number; sessionId: string; ts: number; data: T;
}
export interface Block { id: string; kind: 'user'|'assistant'|'thinking'|'tool'|'plan'|'error'|'compact'|'retry'|'system'; /* ... */ }
```

## 2. 任务（每任务一次提交；验证含 Vitest 或手工）

| # | 任务 | 失败测试先行 | 验证 |
|---|---|---|---|
| 1 | 脚手架与主题 | `theme.test.ts`：Mantine 主题含 primaryColor/mono 字体 | `npm ci && npm run build` 绿 |
| 2 | 协议类型 + `api.ts` | `api.test.ts`（mock fetch）：Bearer 头、非 2xx 抛错、409 转 already_settled | `npm run test` 绿 |
| 3 | `sse.ts` 解析器 | `sse.test.ts`：多行 data、注释 `:`、`id:`、块间空行、abort 清理 | 同上 |
| 4 | `seq.ts` 去重与缺口 | `seq.test.ts`：乱序、重复、缺口→返回 resync、Last-Event-ID=最大连续 | 同上 |
| 5 | session + stream store | `stream.test.ts`：assistant 增量合并、tool_use/result 配对、user 回车块 | 同上 |
| 6 | Shell + 侧栏 + 状态栏 | `shell.test.tsx`：连接态/会话项/断线横幅 | `npm run test` + 手动看 |
| 7 | 时间线基础渲染 | `timeline.test.tsx`：user/assistant/thinking/error/compact/retry 各一块；`aria` 列表 | 同上 |
| 8 | ToolCard schema 驱动 | `toolcard.test.tsx`：通用参数/输出、isError 红边、展开折叠 | 同上 |
| 9 | DiffView（CodeMirror merge） | `diffview.test.tsx`：before/after 双栏、空侧显示 create/delete | 同上 |
| 10 | 审批卡（D6 变体） | `approval.test.tsx`：权限卡四按钮、问题卡选项+自定义、已结算置灰 | 同上 |
| 11 | Composer | `composer.test.tsx`：Enter 发送/Shift+Enter 换行、发送中禁用、`/` 命令补全 | 同上 |
| 12 | 断线重连 + 重放 | `reconnect.test.ts`：指数退避、`resync_required` 触发重放、恢复后 seq 接续 | `npm run test` + 手动拔网线 |
| 13 | 打包交接 | `artifacts.test.ts`：`dist/index.html` 存在且 `assets/` 有 js/css | `npm run build`；Java `GET /` 能打开新页面（临时指向 dist） |
| 14 | AC 手工验收 | 无（用 `scripts/accept-m1.ps1` 跑接口三连 + 打印清单） | AC1–AC9 逐条打勾写进 `checklist-v1.md` |

## 3. 与后端的接口约定（阶段 1 开始前确认）

1. `GET /sessions/{id}/messages` → `{ blocks: [...] }`（历史回放，AC1 需要）
2. `POST /messages` 已存在（202）
3. `POST /approvals/{id}` 已存在（200/409）
4. `GET /approvals` 已存在（pending 列表）
5. `GET /sessions` 已存在（v1 单会话）

> 若第 1 项来不及，接受"SSE 环形缓冲重放"作为过渡，AC1 记为"刷新后可见最近 4096 帧"。

## 4. 不许做的事（阶段 1）

- 不改 `events.md` 的字段名/语义（要改先改文档 + 加 ADR）
- 不在前端重建业务真相（时间线由事件归并，不缓存后端另一份 JSON）
- 不引入 Redux/MobX/tRPC；不引 UI 框架之外的组件库
- 不做多会话并行执行（v1 单会话执行）
- 不在 SSE 里塞 JSON 以外的自定义分帧（协议只有 `id:` + `data:`）

## 5. 验收映射（AC1–AC9 → 任务）

| AC | 任务 |
|---|---|
| AC1 刷新不丢正在跑的进度 | 5, 12 |
| AC2 断线 5 秒内自动恢复 | 3, 12 |
| AC3 审批断线可继续 / 结果与 TUI 一致 | 10 |
| AC4 还原昨晚会话 | 5, 12 |
| AC5 工具卡无专卡也能读 | 8 |
| AC6 长任务不卡 | 7, 12 |
| AC7 中文/markdown 排版正确 | 7 |
| AC8 1000 条消息滚动流畅 | 7（+ 虚拟化开关） |
| AC9 主题颜色/令牌一致 | 1, 6 |