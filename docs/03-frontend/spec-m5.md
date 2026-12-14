# 阶段 5 · D 方向：会话与记忆（回滚 / 搜索 / 用量 / 压缩可视化）设计

- 日期：2026-12-14
- 状态：设计文档（brainstorming 产出，待批准后转 plan-m5.md）
- 作者：lead + 用户共同确认
- 范围：远程/Web 端（`src/main/java/com/mewcode/remote/` + `frontend/`）。TUI 侧已有的能力**不改行为**。

## 0. 用户决策（2026-12-14）

| 议题 | 决定 |
|---|---|
| 回滚做法 | **A2 快照一等公民**：每次用户消息产生一个检查点，时间线上显示、可点击回滚 |
| 回滚档位 | **三档全要**：恢复代码+对话 / 只恢复对话 / 只恢复代码 |
| D2 搜索 | 后端扫 `.mewcode/sessions/*.jsonl` 全文搜索（**不引** SQLite / 向量库） |
| D3 用量 | **只统计 token，不算钱**（不做价格表） |
| D4 压缩可视化 | 压缩分隔条 + 上下文占用条 |

## 1. 目标

让 Web 端用户在不打开 TUI 的情况下，能：

1. **回滚**：把「代码 + 对话」回退到任意一条历史用户消息之前，支持三档；回退后可以继续对话（不保留被丢弃的分支，与 TUI 语义一致）。
2. **搜索**：按关键词跨会话搜索历史消息，点击结果跳到对应会话。
3. **看用量**：本轮与累计的 token 输入/输出。
4. **看压缩**：知道上下文在何时被压缩、压缩保留了什么，以及当前上下文占用比例。

### 非目标

- 不做 $ 成本估算、不做模型价格表。
- 不做 SQLite / 向量检索 / 跨设备同步。
- 不做分支树（被回退的消息不保留为可切换分支）。
- 不改 TUI 三档回滚行为、不改 TUI 布局。
- 不做"会话导出"（renderer 已有导出按钮，不在本方向）。

## 2. 现状与缺口（代码定位）

| 能力 | 现状 | 缺口 |
|---|---|---|
| 快照生成 | `FileHistory.makeSnapshot(msgIndex, userText)` 每轮结束调用（`Agent.java:432-439`；远程模式 `RemoteServer.java:566` 注入） | 快照**只在内存**（`FileHistory.java:25` `CopyOnWriteArrayList`），重启即丢，Web 端无法跨重启回滚 |
| 三档回滚 | TUI 已实现（`MewCodeModel.java:159-163` `REWIND_OPTIONS`；执行 `MewCodeModel.java:2562-2576`：`fileHistory.rewind(i)` + `conversation.truncateTo(snap.messageIndex())`） | Web 端是桩：`RemoteServer.java:848-849` "Rewind is not yet supported in remote mode" |
| 对话落盘 | append-only jsonl：`SessionManager.saveMessage/saveConversationMessage/saveCompactBoundary/loadSession/rebuildConversation` | **没有 truncate/rewrite**；回退必须新增"按记录数回写" |
| 检查点事件 | 无 | 需新增 `checkpoint` 事件，前端才能在时间线画标记 |
| 搜索 | 只有 `GET /sessions` 列表（`RemoteServer.java:278`） | 无全文搜索、前端无搜索框 |
| 用量 | 每轮 `UsageEvent(input, output)`（`Agent.java:384`）→ `usage` 事件（`EventCodec.java:80`）；前端只显示本轮（`App.tsx:500`） | 不落盘、无累计；重启即丢 |
| 压缩 | `ContextCompactor` 自动/手动压缩 + `compact` 事件（`EventCodec.java:84`）；前端 `reduce.ts:172` 只把 message 文本塞进系统消息 | 没有分隔条、没有保留条数/摘要规模、没有占用条 |
| 上下文估算 | `ContextCompactor.currentTokens(messages, anchor)`、`estimateTokens(list)`（`ContextCompactor.java:252-262`）、`provider.resolvedContextWindow()` | 后端未广播占用比例 |

## 3. 核心设计

### 3.1 快照持久化（D1 的前置条件）

`FileHistory` 增加**元数据落盘**，与备份文件同目录：

```
<workDir>/.mewcode/file-history/<sessionId>/
  <hash>@vN            # 已有：文件内容备份
  snapshots.jsonl      # 新增：每行一个快照元数据（append-only）
```

每行（示意，实际含完整 backups/tracked）：

```json
{"id":0,"recordCount":17,"userText":"给会话加回滚","ts":"2026-12-14T20:00:00Z",
 "backups":{"D:\\ws\\src\\a.ts":{"backup":"3f2a@v1","version":1}},
 "tracked":{"D:\\ws\\src\\a.ts":1}}
```

- `id`：单调递增的稳定标识（持久化在文件里，不因 100 条裁剪/回退而变或复用）。REST 与前端只认 `id`，不用列表下标——列表下标会因裁剪/回退漂移，缓存下标会回退到错误快照。
- `index`：当前列表位置（仅供 TUI 既有接口使用，不入协议）。
- `recordCount` = 生成快照时会话 jsonl 的**记录条数**（解决 `messageIndex`(conversation 下标) 与 jsonl 记录下标不一致的问题：system-reminder 等不落盘）。
- `backups`：每个被跟踪文件的备份路径与版本（备份文件名是 `hash@vN`，只存文件路径无法还原）；`tracked`：快照时刻的 `path→version` 映射，重启时用来恢复 `trackedFiles`，否则下一次编辑会从 `@v1` 重新开始、覆盖旧快照仍引用的备份。
- `messageIndex` 仅作**参考值**：压缩后内存对话会重建，`messageIndex` 会失效；回滚算法不依赖它（见 §3.2）。
- 启动（`new FileHistory`）时读 `snapshots.jsonl` 恢复列表与 `tracked`；文件损坏/缺失 → 空列表（回滚不可用，提示"该会话没有可回滚的检查点"）。
- 快照生成时机：**每个"完成"的回合一个**（正常结束、报错结束、取消、ExitPlanMode 退出）。同一回合最多一个（用回合号去重），保证"每条用户消息一个检查点"在正常流程下成立。
- 删会话时删整个 `.mewcode/file-history/<sid>/`（plan 阶段核对现有会话删除/清理逻辑并补上）。

### 3.2 对话截断落盘（D1）

`SessionManager` 新增：

```java
public static int recordCount(String workDir, String sessionId);                     // jsonl 行数
public static void truncateTo(String workDir, String sessionId, int keepRecords);    // 原子重写
```

- **回滚算法以 jsonl 为权威**（解决压缩后 `messageIndex` 失效——压缩会把内存对话变短，而旧 `messageIndex` 大于 `conv.size()`，`truncateTo` 会静默 no-op）：

  1. `truncateTo(workDir, sessionId, snapshot.recordCount)` 原子重写 jsonl；
  2. `SessionManager.rebuildConversation(loadSession(...))` 从截断后的记录重建对话（压缩边界记录也在其中，重建会如实还原）；
  3. `fileHistory.rewind(id)` 回滚文件（仅 code 档位）；
  4. `fileHistory` 丢弃 `id` 之后（含 id 更大的）快照并回写 `snapshots.jsonl`；
  5. `conversation.clearUsageAnchor()`（用量基线随截断失效），重置压缩跟踪状态。

  这样"压缩前生成的检查点"依然有效，回退到压缩之前 = 回到未压缩的对话内容（合理语义）。
- 原子性：写 `<sessionId>.jsonl.tmp` → `Files.move(..., ATOMIC_MOVE, REPLACE_EXISTING)`；失败保留原文件并抛错（调用方报 warning，内存截断不回滚）。
- `keepRecords <= 0` 或 `>= recordCount` → no-op / 清空（清空仅当显式 `clear`）。
- 压缩边界记录（`compact_boundary`）若在被截断区间之后，一并消失——与内存状态一致。

### 3.3 回滚协议（协议 v1.4）

**事件（SSE）**

| 事件 | data | 时机 |
|---|---|---|
| `checkpoint` | `{"id":0,"recordCount":17,"userText":"…","ts":"…","files":["src/a.ts"]}` | `makeSnapshot` 成功后立即广播（Agent → 事件队列 → `EventCodec`，仿 `TodoUpdateEvent`） |
| `rewind` | `{"id":0,"mode":"code_and_conversation","userText":"…","recordCount":17}` | 回滚成功后广播，前端据此截断时间线 |
| `context_usage` | `{"used":12345,"window":200000}` | 每轮结束（`UsageEvent` 之后）与回滚后 |

**时间线锚点**：`replay_user` / `replay_assistant` 事件 data 增加可选 `record`（jsonl 记录下标）与 `turn`。前端把 `CHECKPOINT.recordCount` 与历史帧的 `record` 对齐，插入标记（标记属于"record 小于 recordCount 的最后一帧"之后）。这是**加法字段**，旧客户端忽略即可；搜索命中的 `record` 也用同一锚点定位。

**REST**

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/sessions/{id}/checkpoints` | 返回 `{"checkpoints":[...]}`，按 `recordCount` 升序；无快照时 `[]` |
| GET | `/sessions/{id}/checkpoints/{cid}/preview` | `cid` 为快照 `id`；返回 `{"userText":"…","recordCount":17,"files":[{"path":"src/a.ts","status":"modified"}]}`；status ∈ `modified|deleted|created`（由备份与当前内容/存在性比对得出）；id 失效 → `{"error":"snapshot_expired"}` |
| POST | `/sessions/{id}/rewind` | body `{"id":0,"mode":"code_and_conversation"}`；成功返回 `{"changedFiles":[...],"truncatedRecords":6,"mode":"…"}` |

`mode` 枚举（与 TUI 三档一一对应）：

- `code_and_conversation` → `fileHistory.rewind(i)` + 对话截断 + jsonl 回写
- `conversation_only` → 只截断对话 + jsonl
- `code_only` → 只 `fileHistory.rewind(i)`

**执行顺序（一致性）**：先本地预检（`id` 有效、无进行中的生成）→ jsonl 截断并重建对话 → 文件回滚（code 档位）→ 丢弃后续快照 → 广播 `rewind` → `command_done`（若由命令触发）→ 广播 `context_usage`。
- 正在生成时（`streaming==true`）拒绝：`409 busy`，前端提示"生成中，稍后再回滚"。
- 文件回滚失败（备份丢失）→ 返回 `{"changedFiles":[],"warnings":["…"]}`，对话回滚仍生效；前端显示部分失败。

**前端时间线**

- 每条用户消息下方插入 `CheckpointMarker`（时间 + "回滚到此"）：点击展开 4 项（三档 + 取消）；选中后弹确认（展示 `preview` 的文件 diff 数量与消息影响），确认才发 POST。
- 收到 `rewind` → 删除该检查点之后的所有块，插入分隔条"已回退到此（模式）"，刷新文件树（复用 `file_change`/重新拉 `/files`，plan 阶段确认现有刷新通道）。
- 历史会话加载：`GET /sessions/{id}/messages`（已有）+ `GET /sessions/{id}/checkpoints` → 按 `messageIndex`/`recordCount` 合并插入标记；旧会话无 checkpoints → 不显示标记。

### 3.4 全文搜索（D2）

`GET /search?q=<keyword>&limit=50`（后端扫描，非流式）：

1. 遍历 `<workDir>/.mewcode/sessions/*.jsonl`（按 mtime 倒序，最多 200 个文件；跳过 `.todos.json`、`.usage.jsonl`、`.todos.json` 等 sidecar）。
2. 逐行解析，匹配 `role`/`content`（大小写不敏感）；压缩边界记录也参与摘要匹配。
3. 返回：`{"results":[{"sessionId":"…","title":"…","mtime":"…","matches":[{"role":"assistant","snippet":"…前 40 字【高亮片段】后 40 字…","record":17}]}]}`；单会话最多 3 条 match。
4. 限制：q 长度 1–100；`limit` 1–100；单文件 > 8MB 跳过（防御）。

前端：侧栏搜索框（会话列表上方）→ 输入停顿 300ms 发请求 → 结果列表按会话分组显示 snippet → 点击：`POST /sessions/{id}/activate` + 加载该会话，若该 `record` 在 `/messages` 缓冲区（最近 4096 帧）内则滚动定位并高亮；否则只打开会话并提示"更早的消息需翻看历史"。

**为什么后端扫描而不是前端搜**：前端只持有当前会话 + 缓冲区；跨会话必须后端做。为什么不引 SQLite：项目约束是零外部依赖、单 jar，8 万条消息量级线性扫描 <100ms，够用。

### 3.5 用量统计（D3，只 token）

- 落盘：**独立 sidecar 文件** `<sessionId>.usage.jsonl`（与 `.todos.json` 同风格），每行 `{"turn":3,"input":12345,"output":678,"ts":…}`。
  - 为什么**不进**会话 jsonl：`loadSession` 把 `content` 强转 `String`（对象会 `ClassCastException` → activate 500）；`replay()` 会把非 assistant 记录当用户消息塞进模型上下文；`listSessions.messageCount` 会被撑大；搜索会命中用量 JSON。
- REST：`GET /sessions/{id}/usage` → `{"turns":[{"turn":1,"input":…,"output":…}],"totals":{"input":…,"output":…}}`。
- 实时：`usage` 事件已存在（本轮值）；前端累计 = 已加载历史 totals + 之后收到的 `usage` 事件累加；会话切换/重连时以 `GET usage` 校准。
- 状态栏：`累计 ↑12.3k ↓4.5k`（k/M 缩写，复用现有格式函数；`App.tsx:500` 的本轮显示改为"本轮 ↑x ↓y"）。
- 旧会话无 usage 记录：totals 为 0/仅内存，不做迁移。

### 3.6 压缩可视化（D4）

- 后端：`compact` 事件扩展 data：`{"message":"…","summaryChars":2100,"keepCount":6,"beforeTokens":180000,"afterTokens":21000}`（数值缺失时为 null，向后兼容）。
- 前端：`compact` → 时间线插入分隔条"上下文已压缩 · 保留 6 条 · 摘要 2.1k 字"（不可展开）；`context_usage` → 状态栏进度条：`used/window` 百分比，≥80% 用 warning 色，≥95% error 色。
- 历史会话：加载时由 `GET /sessions/{id}/messages` 中的 compact 边界（`SessionMessage` type 已含）重建分隔条——复用已有类型，不新增 REST。

## 4. 协议兼容性

- 版本升到 `v1.4`；新增事件 `checkpoint` / `rewind` / `context_usage`，新增 REST 路由；不改既有事件字段含义（`compact` 只**增**字段）。
- 旧版 Web 客户端忽略未知事件即可，不影响既有功能；新版客户端连旧服务器：`/checkpoints` 404 → 回滚入口隐藏（降级）。
- 文档同步：`docs/02-protocol/events.md`（新事件）、`docs/02-protocol/transport.md`（v1.4、新路由）。

## 5. 验收标准（AC）

| # | 场景 | 期望 |
|---|---|---|
| D1-1 | 3 个**完成的**回合后时间线出现 3 个检查点，位置在每条用户消息下（报错/取消的回合也各一个） | 可见、可点 |
| D1-2 | 回滚到第 2 条，选"恢复代码+对话" | 第 2 条之后的块消失；被改文件回到快照内容；`GET messages` 与前端一致；继续对话正常 |
| D1-3 | 只恢复对话 | 文件不变，对话截断 |
| D1-4 | 只恢复代码 | 对话完整，文件回滚 |
| D1-5 | 重启应用后回滚 | 检查点仍在（snapshots.jsonl 恢复），回滚成功 |
| D1-6 | 生成中回滚 | 409 + 提示，不产生副作用 |
| D1-7 | 回滚后继续对话并重启 | 被丢弃的消息不再出现（jsonl 已重写） |
| D1-8 | 会话中途发生压缩后再回滚到压缩前的检查点 | 对话回到压缩前内容、文件回滚成功（jsonl 重建路径生效） |
| D2-1 | 搜一个跨会话词 | 命中多个会话，点击可打开并定位（缓冲区内外两种） |
| D2-2 | 无结果 / 空关键词 / 超长关键词 | 空态提示；不请求或报错文案正确 |
| D3-1 | 3 轮后状态栏累计 = 3 轮之和，刷新页面后不变（落盘） | 数值一致 |
| D3-2 | 旧会话（无 usage 记录） | 不崩，显示 0 或隐藏累计 |
| D4-1 | 触发压缩 | 分隔条显示保留条数/摘要字数，位置正确 |
| D4-2 | 长会话接近窗口 | 占用条百分比正确、颜色分级；压缩后回落到阈值以下 |
| C-1 | 协议版本号、事件文档、新路由 | 与实现一致 |

自动化：JUnit（FileHistory 元数据持久化/回滚、SessionManager.truncateTo 原子性、RemoteServer 三档端到端、搜索）；vitest（reduce 处理 checkpoint/rewind/compact、CheckpointMarker 渲染与三档菜单、状态栏累计）。脚本层复用 `scripts/accept-m4.ps1` 风格新增 `accept-m5.ps1`（或扩展现有脚本的 D 段）。

## 6. 工作量与拆分（供 plan 参考）

1. **后端地基**（0.5 天）：FileHistory 元数据持久化 + `Snapshot.recordCount`；SessionManager `recordCount/truncateTo/saveUsage`。
2. **D1 协议+接口**（1 天）：`checkpoint`/`rewind` 事件、3 个 REST、Agent 发检查点、回滚执行器（三档）、预览 diff。
3. **D1 前端**（1 天）：checkpoint 块、标记组件、三档菜单+确认、rewind 截断、历史合并。
4. **D2 搜索**（0.5–1 天）：后端扫描 + 前端搜索框/结果/定位。
5. **D3 用量**（0.5 天）：落盘 + REST + 状态栏累计。
6. **D4 压缩可视化**（0.5 天）：compact 字段 + 分隔条 + 占用条（`context_usage`）。
7. **测试+文档+打包**（1 天）：单测、accept-m5、events/transport/README/00-progress、打包 release。

合计约 **4–5 天**。

## 7. 风险与已定处理

| 风险 | 处理 |
|---|---|
| jsonl 重写与并发追加竞争 | 回滚只在空闲时执行（`409 busy` 守护）；tmp+ATOMIC_MOVE |
| `messageIndex` 与 jsonl 记录对不齐 | 快照时记录 `recordCount`，按记录数截断，不猜映射 |
| 100 快照上限导致老检查点失效 | 预览/回滚返回 `snapshot_expired`，前端置灰并提示 |
| 文件被用户手改后回滚覆盖 | 预览展示 diff 文件列表，确认后覆盖（与 TUI 一致，不额外备份） |
| 搜索结果里高亮位置 | 前端按 `snippet` 原文匹配关键词渲染 `<mark>`，后端不返回富文本 |
| 重启后快照元数据与备份文件不一致（备份被删） | 回滚逐文件容错，缺失的进 `warnings` |

## 8. 设计决议（builder-check 质询的答复）

| # | 质询 | 决议 |
|---|---|---|
| 1 | 压缩后 `messageIndex` 失效、`truncateTo` 静默 no-op | 回滚以 jsonl 为权威：截断记录 → `rebuildConversation` 重建 → 回滚文件 → 丢弃后续快照 → 清用量基线（§3.2） |
| 2 | 时间线/搜索命中没有可对齐的锚点 | `replay_*` 增加可选 `record`/`turn` 字段；检查点与搜索统一用 `record` 锚定（§3.3） |
| 3 | usage 记录混入会话 jsonl 会炸加载器/污染上下文/撑大计数 | usage 落**独立 sidecar** `<sid>.usage.jsonl`（§3.5） |
| 4 | 快照行只存文件路径，重启后备份版本不可还原 | 持久化 `backups`（路径+备份名+版本）与 `tracked`（路径→版本）映射（§3.1） |
| 5 | `index` 是列表位置，裁剪/回退后会漂移 | 新增稳定 `id`，协议只用 `id`；列表位置只留给 TUI（§3.1） |
| 6 | `userText` 实际是助手摘要而非用户消息 | 快照改为传真实用户消息；TUI 对话框随之显示用户消息（三档选项与行为不变） |
| 7 | 报错/取消/ExitPlanMode 回合不生成快照 | 所有"完成"的回合都生成一次（同回合去重），AC 同步更新（§3.1、§5） |
