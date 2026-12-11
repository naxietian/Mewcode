# 阶段 1 任务表（tasks-m1）

> 配套 [plan-m1-frontend.md](plan-m1-frontend.md)。只勾这张表，细节回查 plan。
> 规则：一个任务 = 一次提交（git 已初始化，基线提交 `3a871a8`）；验证没过不许勾。
> 编号在 2026-12-07 执行时微调过一次：连接层（SSE+WS+重连）从原 Task 12 提前为 Task 6，后续顺延。

| # | 任务 | 文件（建/改） | 验证 | 状态 |
|---|---|---|---|---|
| 1 | 脚手架与主题 | `frontend/package.json`、`vite.config.ts`、`tsconfig.json`、`index.html`、`src/main.tsx`、`src/theme.ts` | `npx tsc --noEmit` + `npx vitest run` | ✅（9fe9b86） |
| 2 | 协议类型 + API 客户端 | `src/types/protocol.ts`、`src/lib/api.ts` | api 5/5 | ✅（e890fc7） |
| 3 | SSE 解析器 | `src/lib/sse.ts` | sse 8/8 | ✅（07565c8） |
| 4 | seq 去重/缺口/Last-Event-ID | `src/lib/seq.ts` | seq 5/5 | ✅（0c5240c） |
| 5 | session/stream store（块归并） | `src/stores/session.ts`、`src/stores/stream.ts`、`src/stores/reduce.ts` | reduce 7/7 + store 3/3 | ✅（dd931b0） |
| 6 | 连接层（SSE+WS+退避重连+缺口重放） | `src/lib/connection.ts` | connection 6/6 | ✅（9a385b8） |
| 7 | Shell + 侧栏 + 状态徽章 | `src/components/Shell.tsx` | Shell 4/4 | ✅（6885c58） |
| 8 | 时间线基础渲染 | `src/components/Timeline.tsx`、`UserMessage.tsx`、`AssistantMessage.tsx`、`ThinkingBlock.tsx`、`ErrorCard.tsx`、`CompactCard.tsx`、`RetryBadge.tsx` | `npm test -- timeline` | ✅（77f2253） |
| 9 | ToolCard（schema 驱动 + file_change） | `src/components/ToolCard.tsx` | `npm test -- toolcard` | ✅（4d39263） |
| 10 | DiffView（CodeMirror merge） | `src/components/DiffView.tsx` | `npm test -- diffview` | ✅（04def17） |
| 11 | 审批卡（权限/问题两型） | `src/components/ApprovalCard.tsx`、`QuestionCard.tsx`、`src/stores/approval.ts` | `npm test -- approval` | ✅（6144f4b，与 12 同提交） |
| 12 | Composer + 命令提示 | `src/components/Composer.tsx`、`CommandHint.tsx`、`src/stores/ui.ts` | `npm test -- composer` | ✅（6144f4b） |
| 13 | 构建产物与 Java 托管交接 | `frontend/dist`、`vite.config.ts`（`base:'/'`）、`build.gradle.kts`（shadowJar 打 `web/`）、`RemoteServer` 静态托管 | `npm run build` + `accept-m1.ps1` 步骤 4 | ✅（b2445b6） |
| 14 | AC1–AC9 验收 | `scripts/accept-m1.ps1`、`docs/03-frontend/checklist-v1.md` | 脚本 7 步全绿 + 手工清单待用户执行 | ✅ 自动 7/7 通过（72 tests / 777ms / port 5223）；手工 AC 待填 |
| 15 | 多会话：列表 / 新建 / 切换 | `RemoteServer`（`GET/POST /sessions`、`activate`、`switchToSession`）、`Shell.tsx`（＋新会话）、`App.tsx`（切会话先 activate 再回放） | `accept-m1` 5–7 + 手工 AC1 第 4 步 | ✅（待手工复测） |
| 16 | 审批等待期不再误报 `Stream timeout` | `RemoteServer.consumeAgentEvents`（`pendingIds` 非空则继续等） | `gradlew test` | ✅ |
| 17 | `ask_user` options 改发字符串（AC5 黑屏根因） | `RemoteServer` 事件组装 | 手工 AC5 | ✅ |
| 18 | 验收话术表 + `?seed=1000` 压测入口 + ErrorBoundary + 工具错误红色 | `checklist-v1.md`、`App.tsx`、`ToolCard.tsx`、`ErrorBoundary.tsx` | 手工 AC3/AC8/AC5 | ✅（本提交） |
| 19 | 审批/追问结算状态随历史回放（刷新后旧卡置灰） | `ApprovalRegistry`、`RemoteServer` 历史接口、`App.tsx` | `ApprovalRegistryTest` + 手工 AC4-4/AC5 | ✅（2026-12-09） |
| 20 | WS 断线自动重连 + 上行失败提示 | `lib/connection.ts`、`App.tsx` | `connection.test.ts`（WS 重连用例） | ✅ |
| 21 | 状态栏与真实用量 | `components/StatusBar.tsx`、`stores/ui.ts`、`App.tsx` | `ToolCard.test.tsx` 等 + 手工 AC6 | ✅ |
| 22 | 停止按钮（WS `cancel`） | `Composer.tsx`、`App.tsx` | `Composer.test.tsx` + 手工 AC7 | ✅ |
| 23 | 未连接可输入、仅禁用发送 | `Composer.tsx` | `Composer.test.tsx` | ✅ |
| 24 | `Exit code N` 判失败标红 + PowerShell UTF-8 | `ToolCard.tsx`、`BashTool.java` | `ToolCard.test.tsx` + 手工 AC3 | ✅ |
| 25 | 切会话保留完整事件缓冲（工具/追问/审批卡） | `RemoteServer.switchToSession` / `sessionBuffers` | 手工 AC3 切会话 | ✅（2026-12-09） |
| 26 | 重启后从磁盘回放工具链 | `RemoteServer.replayMessages` | 手工 AC3 | ✅ |
| 27 | `ask_user_response` 发 `{问题:答案}` 对象 | `App.tsx` | 手工 AC5 | ✅ |
| 28 | 用户消息入事件流（`replay_user`）+ 生成中 409 | `RemoteServer`、`App.tsx` | `accept-m1` 步骤 6（frames 含 `replay_user`） | ✅ |
| 29 | 历史回放恢复 usage；`offline/online` 立即改徽章并重连 | `App.tsx`、`lib/connection.ts`（`reconnect`） | 手工 AC6/AC7 | ✅ |
| 30 | 删除侧栏压测按钮 | `Shell.tsx` | `Shell.test.tsx` | ✅ |
| 31 | WS 上行帧补 `data` 层（修 `ask_user_response` 从未到达后端） | `App.tsx` | 真实服务冒烟：`tool_result` 含答案、模型继续 | ✅（2026-12-09） |
| 32 | usage-only chunk 不再被 0 值 `StreamEnd` 截断 | `OpenAiCompatClient.StopState`、`Agent` | 真实服务冒烟 `inputTokens=6295 / outputTokens=3` | ✅ |

## 每任务固定动作

1. 写失败测试 → 跑（红）→ 实现 → 跑（绿）
2. `npm test`（全量）+ `npx tsc --noEmit`（防类型回归）
3. 提交 `feat(web): <任务名>`
4. 勾本表 + 更新 `00-progress.md`

## 阶段收尾（手工，写进 checklist-v1）

1. 开任务 → 刷新页面 → 进度还在（AC1）
2. 拔网线 5 秒 → 恢复后自动接上、无重复块（AC2）
3. 审批中刷新 → 仍可批；结果与 TUI 一致（AC3）
4. 加载 1000 条 → 滚动 60fps（AC8）
5. `curl` 三连（healthz / events / approvals）仍绿

## 不许做的事（同 plan §4）

- 不改协议字段；不在前端重建业务真相；不引 Redux/MobX/tRPC
- 不做多会话并行执行；SSE 只有 `id:` + `data:`

## 打包注意

`shadowJar` 只 `from("frontend/dist")`，**不依赖** `npm run build`。改前端后必须先 `cd frontend; npm run build` 再 `gradlew shadowJar`，否则 jar 里是旧包（验收脚本步骤 4 只查 `web/` 存在，查不出新旧）。