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
| 8 | 时间线基础渲染 | `src/components/Timeline.tsx`、`UserMessage.tsx`、`AssistantMessage.tsx`、`ThinkingBlock.tsx`、`ErrorCard.tsx`、`CompactCard.tsx`、`RetryBadge.tsx` | `npm test -- timeline` | ☐ |
| 9 | ToolCard（schema 驱动 + file_change） | `src/components/ToolCard.tsx` | `npm test -- toolcard` | ☐ |
| 10 | DiffView（CodeMirror merge） | `src/components/DiffView.tsx` | `npm test -- diffview` | ☐ |
| 11 | 审批卡（权限/问题两型） | `src/components/ApprovalCard.tsx`、`QuestionCard.tsx`、`src/stores/approval.ts` | `npm test -- approval` | ☐ |
| 12 | Composer + 命令提示 | `src/components/Composer.tsx`、`CommandHint.tsx`、`src/stores/ui.ts` | `npm test -- composer` | ☐ |
| 13 | 构建产物与 Java 托管交接 | `frontend/dist`、`vite.config.ts`（`base:'/'`）、临时 `RemoteServer` 静态目录开关 | `npm run build` + 浏览器打开 | ☐ |
| 14 | AC1–AC9 手工验收 | `scripts/accept-m1.ps1`、`docs/03-frontend/checklist-v1.md` | 脚本 5 项 + 手工清单 | ☐ |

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