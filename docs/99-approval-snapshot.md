# 审批快照：阶段 1 计划（给用户看的摘要，不是文档）

> 审批对象：[plan-m1-frontend.md](03-frontend/plan-m1-frontend.md)、[tasks-m1.md](03-frontend/tasks-m1.md)

## 一句话

git 已初始化（基线 `3a871a8`，工作区干净）。阶段 1 只做**浏览器闭环**：`frontend/` 一套 Vite + React 19 + Mantine 9 + Zustand，14 个任务，每个先写失败测试，两条链跑通——「事件流 → 时间线」和「审批卡 → 提交 → 结果回显」。

## 四个关键选择（已按推荐值写进计划）

1. **SSE 用手写 fetch 解析，不用 `EventSource`**：`EventSource` 不能带 `Authorization` 头；手写 80 行解析器，顺便自己控重连与 `Last-Event-ID`。
2. **历史回放先靠 SSE 环形缓冲**：AC1（刷新不丢进度）最干净的解法是后端加 `GET /sessions/{id}/messages`；现在没有，先用缓冲重放顶住，端点列为加强项，不阻塞开工。
3. **Diff 用 `@codemirror/merge` 双栏只读**（spec D7）；`file_change` 是全量文本，超 64 KB 两侧截断。
4. **重放/重连策略**：seq 去重 + 缺口检测 → 缺口就重连补发，不猜、不合并缺失帧。

## 任务分四段

- **地基（1–5）**：脚手架、类型/API、SSE 解析、seq、两个 store → 单测能跑通"事件进、块出来"
- **渲染（6–11）**：Shell/侧栏/状态栏、时间线、ToolCard、DiffView、审批卡、Composer
- **韧性（12）**：断线重连 + 重放 + 顶部横幅
- **交接与验收（13–14）**：产物给 Java 托管、`accept-m1.ps1` + AC1–AC9 手工清单

## 两个我会在开工时验证的风险

1. Mantine 9 的 `createTheme` token 映射是否覆盖 spec 里那套色/字号（不对就改 CSS 变量层，不改设计 token 名）。
2. 1000 条消息是否真 60fps——第 7 个任务里加"虚拟化开关"，超阈值才开，不提前复杂化。

## 我要你做的

回 `计划过`（我按 tasks-m1 从 Task 1 开始写代码，每任务一次提交），或指出哪条要改：
- 任务拆得太细/太粗
- 某个组件不该存在（比如先不做 DiffView）
- 范围想缩到"先跑通一条消息 + 一张审批卡"（最小闭环，2 天出可看页面）
- 想先让我补后端 `GET /sessions/{id}/messages` 再开工