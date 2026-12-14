# 阶段 4 实现计划：签名接入 · 待办面板 · PTY 终端 · 多窗口（plan-m4）

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在已关账的 m3 体验版上补四件用户点名要的能力：安装包签名接入、模型可维护的待办面板、项目目录内嵌 PTY 终端、主窗口可写 + 会话观察窗只读。

**Architecture:** 四段互不依赖，按 A→B→C→D 顺序实施，每段独立可交付。后端继续"单活动会话 + 一个活跃事件总线"，多窗口通过"每会话一个事件总线、观察窗挂到指定会话总线"实现；终端走独立 WebSocket 通道，不占会话 `seq`、不进环形缓冲；待办是新的内核工具 `TodoWrite` + 下行事件 `todo_update`（契约只加类型）；签名在 electron-builder 的 afterPack/afterAllArtifactBuild 里做，无凭据时跳过并留标记。

**Tech Stack:** Java 21 + Gradle（后端，JUnit 5）；React 19 + TS + Vite 8 + Mantine 9 + Zustand（前端，vitest + jsdom）；Electron 38 + TS（桌面壳，vitest）；pty4j 0.12.13（ConPTY）；PowerShell 7 验收脚本。

**Spec:** `docs/03-frontend/spec-m4.md`（已批准 v1.0，2026-12-13）

## Global Constraints

- 契约只加不改：`docs/02-protocol/events.md` 升 v1.1 只新增 `todo_update`；`transport.md` 升 v1.1 只新增 `/terminal` WS 与 `/events` 的 `session` 查询参数；已冻结字段（字段名、顺序、语义）不动。
- 终端流量不走 SSE、不占 `seq`、不入 4096 帧环形缓冲；刷新重放不含终端字节。
- 无证书必须能构建：签名缺失只写 `signing-skipped.txt`，绝不让 `npm run dist` 失败。
- 观察窗只读：不能发消息、不能审批、不能新建会话；主窗口仍是唯一写入口。
- 每会话一个终端；关闭 WS 不杀进程，退出应用必须杀干净。
- 既有环境约束不变：所有 `pwsh` 命令需 `danger-full-access`（Windows 管道沙箱）；本机无 bash；`npm`/`git`/`gradlew` 均须提权运行。
- 包管理：`frontend/`、`desktop/` 各自 `npm`；后端 `.\gradlew.bat`。测试命令见各任务。

## Review Focus

1. **终端字节完整性**：分片可能落在多字节 UTF-8 字符或 ANSI 转义序列中间；前端必须按字节写入 xterm（base64 → `Uint8Array`），任何提前 `toString()` 都会把中文和颜色弄花。
2. **终端进程回收**：关面板/关页面不能杀进程（切会话要能切回），但应用退出、后端崩溃、观察窗关闭必须不留 `pwsh`/`conhost` 孤儿。
3. **观察窗的事件路由**：`publish` 只能进当前活动会话的总线；观察窗重连携带的 `Last-Event-ID` 属于它自己的总线，不能被活动总线解释；切会话后旧总线只读不写。
4. **待办恢复的幂等性**：刷新时环形缓冲回放 `todo_update` 与磁盘 `todos.json` 会同时到达，必须"整表替换"而不是追加/合并，否则计数翻倍。
5. **签名缺席不能中断构建**：`afterPack` 抛异常会直接让 `dist` 失败；找不到 `signtool`、证书路径错、密码错都要降级成"跳过 + 可读原因"。

## 文件结构

**后端（Java）**
- 新增 `src/main/java/com/mewcode/tool/TodoItem.java`、`TodoStore.java`、`impl/TodoWriteTool.java`：待办数据、存储、工具。
- 新增 `src/main/java/com/mewcode/remote/protocol/SessionHubs.java`：会话 → 事件总线的 LRU 注册表。
- 新增 `src/main/java/com/mewcode/remote/protocol/TerminalFrames.java`、`src/main/java/com/mewcode/remote/terminal/{TerminalSpawner,PtyHandle,TerminalSession,TerminalRegistry}.java`：终端进程与帧编解码。
- 修改 `AgentEvent.java`（加 `TodoUpdateEvent`）、`EventCodec.java`（映射）、`StreamingExecutor.java`（工具后发事件）、`RemoteServer.java`（注册工具、持久化、`/terminal` WS、`/events?session=`）、`SessionManager.java`（todos 落盘与清理）、`PrintMode.java`/`MewCodeModel.java`（sealed switch 补 case）。
- 修改 `build.gradle.kts`（pty4j 依赖）。

**前端（React）**
- 新增 `src/components/TodoPanel.tsx`、`TerminalPanel.tsx`、`src/lib/base64.ts`、`src/lib/observe.ts`、`src/lib/terminalTransport.ts`。
- 修改 `types/protocol.ts`（todo 载荷）、`lib/reduce.ts`（todo_update）、`stores/ui.ts`（面板开关）、`lib/connection.ts`（sessionId 参数）、`lib/api.ts`（不变，history 已有）、`components/Shell.tsx`（面板/只读/右键观察）、`components/Timeline.tsx`+`ApprovalCard.tsx`+`QuestionCard.tsx`（只读）、`App.tsx`（观察模式、终端、待办）。

**桌面壳（Electron）**
- 新增 `desktop/src/observe.ts`（URL 与级联几何纯函数）、`scripts/signing.js`、`scripts/afterAllArtifactBuild.js`、`scripts/signing.test.js`。
- 修改 `desktop/scripts/afterPack.js`（签名主程序）、`electron-builder.yml`（afterAllArtifactBuild）、`src/ipc.ts`、`src/preload.ts`、`src/main.ts`（观察窗生命周期）、`src/types`（window.mewcodeDesktop 声明）。

**脚本与文档**
- 新增 `scripts/accept-m4.ps1`、`scripts/verify-signature.ps1`、`docs/03-frontend/signing.md`、`docs/03-frontend/checklist-m4.md`。
- 修改 `docs/02-protocol/events.md`、`docs/02-protocol/transport.md`、`docs/00-progress.md`、`tasks-m4.md`。

---

## 段 A：签名接入

### Task A1：签名决策纯函数（无副作用，可单测）

**Files:**
- Create: `desktop/scripts/signing.js`
- Test: `desktop/scripts/signing.test.js`

**Interfaces:**
- Produces:
  - `resolveSigningPlan(env): { mode: 'skip' | 'signtool', reason: string, certPath?: string, password?: string }`
  - `signCommand(plan, filePath): string[]`（`signtool sign /fd SHA256 /f <pfx> /p <pw> /tr http://timestamp.digicert.com /td SHA256 <file>`；skip 模式返回 `[]`）
  - `skippedNotice(plan): string`（写进 `signing-skipped.txt` 的一行原因）

- [ ] **Step 1: 写失败测试**

`desktop/scripts/signing.test.js`（CJS 加载，用 `createRequire`）：

```js
const { test, expect } = require('vitest');
const { createRequire } = require('node:module');
const requireScript = createRequire(__dirname + '/');
const { resolveSigningPlan, signCommand, skippedNotice } = requireScript('./signing.js');

test('no creds → skip with reason', () => {
  const plan = resolveSigningPlan({});
  expect(plan.mode).toBe('skip');
  expect(plan.reason).toMatch(/未设置/);
  expect(signCommand(plan, 'a.exe')).toEqual([]);
  expect(skippedNotice(plan)).toContain('未设置');
});

test('pfx path + password → signtool argv', () => {
  const plan = resolveSigningPlan({ WIN_CSC_LINK: 'C:/keys/a.pfx', CSC_KEY_PASSWORD: 'pw' });
  expect(plan.mode).toBe('signtool');
  expect(plan.certPath.endsWith('a.pfx')).toBe(true);
  expect(signCommand(plan, 'C:/out/a.exe')).toEqual([
    'signtool', 'sign', '/fd', 'SHA256', '/f', 'C:/keys/a.pfx',
    '/p', 'pw', '/tr', 'http://timestamp.digicert.com', '/td', 'SHA256', 'C:/out/a.exe',
  ]);
});

test('pfx path without password → skip（不猜密码）', () => {
  expect(resolveSigningPlan({ WIN_CSC_LINK: 'C:/keys/a.pfx' }).mode).toBe('skip');
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd desktop; npx vitest run scripts/signing.test.js`
Expected: FAIL（`Cannot find module './signing.js'`）

- [ ] **Step 3: 实现 `desktop/scripts/signing.js`**

只做环境变量解析与 argv 拼装：`WIN_CSC_LINK` 支持本地路径、`base64:` 前缀、`file://`（base64/URL 先落临时文件由调用方处理，纯函数只把 `certPath` 原样带出）；`CSC_KEY_PASSWORD` 必须同时存在，否则 skip。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd desktop; npx vitest run scripts/signing.test.js`
Expected: 3 passed

- [ ] **Step 5: 提交**

```bash
git add desktop/scripts/signing.js desktop/scripts/signing.test.js
git commit -m "feat(m4-a): 签名决策纯函数（有凭据签名/无凭据跳过）"
```

### Task A2：接入构建 + 验收脚本 + 文档

**Files:**
- Modify: `desktop/scripts/afterPack.js`（rcedit 之后签名 `mewcode.exe`）
- Create: `desktop/scripts/afterAllArtifactBuild.js`
- Modify: `desktop/electron-builder.yml`（加 `afterAllArtifactBuild: scripts/afterAllArtifactBuild.js`）
- Create: `scripts/verify-signature.ps1`、`docs/03-frontend/signing.md`

**Interfaces:**
- Consumes: `signing.js` 的三个纯函数。
- Produces: 构建产物旁 `signing-skipped.txt`；`scripts/verify-signature.ps1 -ReleaseDir <dir>` 输出 `文件  Valid|NotSigned`。

- [ ] **Step 1: 改 afterPack**（在既有 rcedit 逻辑之后、函数返回前）

签名失败只 `console.warn`，绝不 `throw`；成功后 `console.log` 一行。

- [ ] **Step 2: 写 afterAllArtifactBuild**

对 `context.artifactPaths` 里 `.exe` 逐个签名；`plan.mode==='skip'` 时在 `context.outDir` 写 `signing-skipped.txt`（UTF-8，含原因）。

- [ ] **Step 3: 改 electron-builder.yml**

```yaml
afterPack: scripts/afterPack.js
afterAllArtifactBuild: scripts/afterAllArtifactBuild.js
```

确认 `signAndEditExecutable: false` 保持不动（rcedit 仍由 afterPack 做）。

- [ ] **Step 4: 写 verify-signature.ps1**

```powershell
param([Parameter(Mandatory=$true)][string]$ReleaseDir, [ValidateSet('valid','skipped','any')][string]$Expect = 'any')
# 对 -Recurse *.exe 逐个 Get-AuthenticodeSignature，打印 "NAME  Status"
# Expect=valid → 任一 NotSigned 即 exit 1；Expect=skipped → 任一 Valid 即 exit 1
```

- [ ] **Step 5: 构建验证（无证书路径）**

Run: `cd desktop; npm run dist`
Expected: BUILD SUCCESSFUL；`release*/` 下有 `signing-skipped.txt`；`pwsh scripts/verify-signature.ps1 -ReleaseDir desktop/releaseXX -Expect skipped` exit 0。

- [ ] **Step 6: 写 `docs/03-frontend/signing.md`**

三种凭据来源（本地 PFX / 环境变量 / Azure Trusted Signing 配置样例）、自签证书生成命令（`New-SelfSignedCertificate` + `Export-PfxCertificate`）、验收命令、失败排查（signtool 缺失 → 安装 Windows SDK）。

- [ ] **Step 7: 提交**

```bash
git add desktop/scripts/afterPack.js desktop/scripts/afterAllArtifactBuild.js desktop/electron-builder.yml scripts/verify-signature.ps1 docs/03-frontend/signing.md
git commit -m "feat(m4-a): 构建接入签名（无证书跳过并留标记）+ 签名校验脚本"
```

---

## 段 B：待办面板

### Task B1：TodoStore + TodoWriteTool + 会话落盘

**Files:**
- Create: `src/main/java/com/mewcode/tool/TodoItem.java`、`TodoStore.java`、`impl/TodoWriteTool.java`
- Modify: `src/main/java/com/mewcode/session/SessionManager.java`（`saveTodos`/`loadTodos`/清理）
- Test: `src/test/java/com/mewcode/tool/TodoStoreTest.java`、`src/test/java/com/mewcode/tool/TodoWriteToolTest.java`、`src/test/java/com/mewcode/session/SessionManagerTodosTest.java`

**Interfaces:**
- Produces:
  - `record TodoItem(String content, String status)`；`status` ∈ `pending|in_progress|completed`
  - `TodoStore`：`void replace(List<TodoItem> items)`（非法状态直接 `IllegalArgumentException`）、`List<TodoItem> snapshot()`、`void clear()`
  - `TodoWriteTool(TodoStore store)` 实现 `Tool`：`name()="TodoWrite"`、`category()=READ`、`schema()` 见下
  - `SessionManager.saveTodos(String workDir, String sessionId, List<TodoItem>)`、`List<TodoItem> loadTodos(String workDir, String sessionId)`（文件：`sessionsDir/<sessionId>.todos.json`）

- [ ] **Step 1: 写失败测试**

`TodoWriteToolTest` 关键断言：

```java
@Test void replacesWholeListAndReturnsSummary() {
    var store = new TodoStore();
    var tool = new TodoWriteTool(store);
    var result = tool.execute(Map.of("todos", List.of(
        Map.of("content", "写测试", "status", "in_progress"),
        Map.of("content", "实现", "status", "pending"))));
    assertFalse(result.isError());
    assertEquals(2, store.snapshot().size());
    assertEquals("in_progress", store.snapshot().get(0).status());
    assertTrue(result.output().contains("2"));
}

@Test void rejectsUnknownStatus() {
    var tool = new TodoWriteTool(new TodoStore());
    var result = tool.execute(Map.of("todos", List.of(
        Map.of("content", "x", "status", "done"))));
    assertTrue(result.isError());
}
```

`SessionManagerTodosTest`：save→load 往返一致；不存在的文件返回空表；`cleanupOld` 时同步删 `.todos.json`。

- [ ] **Step 2: 跑测试确认失败**

Run: `.\gradlew.bat test --tests "com.mewcode.tool.TodoWriteToolTest" --tests "com.mewcode.session.SessionManagerTodosTest"`
Expected: 编译失败 / 测试失败（类不存在）

- [ ] **Step 3: 实现三个类与 SessionManager 方法**

`schema()`：

```json
{"type":"object","properties":{"todos":{"type":"array","items":{"type":"object","properties":{"content":{"type":"string"},"status":{"type":"string","enum":["pending","in_progress","completed"]}},"required":["content","status"]}}},"required":["todos"]}
```

持久化用 Jackson 写 `List<TodoItem>` 数组；读失败返回空表并打日志（坏文件不阻塞会话）。

- [ ] **Step 4: 跑测试确认通过**

Run: `.\gradlew.bat test --tests "com.mewcode.tool.*" --tests "com.mewcode.session.*"`
Expected: BUILD SUCCESSFUL

- [ ] **Step 5: 提交**

```bash
git add src/main/java/com/mewcode/tool/TodoItem.java src/main/java/com/mewcode/tool/TodoStore.java src/main/java/com/mewcode/tool/impl/TodoWriteTool.java src/main/java/com/mewcode/session/SessionManager.java src/test/java/com/mewcode/tool/TodoStoreTest.java src/test/java/com/mewcode/tool/TodoWriteToolTest.java src/test/java/com/mewcode/session/SessionManagerTodosTest.java
git commit -m "feat(m4-b): TodoWrite 工具与待办会话持久化"
```

### Task B2：`todo_update` 事件与契约

**Files:**
- Modify: `src/main/java/com/mewcode/agent/AgentEvent.java`、`src/main/java/com/mewcode/remote/protocol/EventCodec.java`、`src/main/java/com/mewcode/tui/PrintMode.java`、`src/main/java/com/mewcode/…/MewCodeModel.java`（sealed switch 报错处）
- Test: `src/test/java/com/mewcode/remote/protocol/EventMappingTest.java`（追加）
- Docs: `docs/02-protocol/events.md` 升 v1.1

**Interfaces:**
- Consumes: `TodoItem`。
- Produces: `record AgentEvent.TodoUpdateEvent(List<TodoItem> todos)`；线上 `{"type":"todo_update","data":{"todos":[{"content":"…","status":"pending"}]}}`。

- [ ] **Step 1: 写失败测试**——`EventMappingTest` 追加：

```java
@Test void todoUpdateMapsToWirePayload() {
    var payload = EventCodec.from(new AgentEvent.TodoUpdateEvent(
        List.of(new TodoItem("写测试", "in_progress"), new TodoItem("实现", "pending"))));
    assertEquals("todo_update", payload.type());
    assertEquals(List.of(
        Map.of("content", "写测试", "status", "in_progress"),
        Map.of("content", "实现", "status", "pending")), payload.data().get("todos"));
}
```

- [ ] **Step 2: 跑测试确认失败**（`TodoUpdateEvent` 不存在 → 编译失败）

- [ ] **Step 3: 实现事件 + 映射 + 修 sealed switch 编译点**

`EventCodec.from` 新 case 返回 `new EventPayload("todo_update", Map.of("todos", 列表))`；`PrintMode`/`MewCodeModel` 补 `case AgentEvent.TodoUpdateEvent e -> {}`（TUI 不展示）。

- [ ] **Step 4: 全量后端测试**

Run: `.\gradlew.bat test`
Expected: BUILD SUCCESSFUL（契约快照测试若因事件数变化失败，按测试里"事件类型清单"追加 `todo_update` 一行）

- [ ] **Step 5: 更新 `events.md`**

§1 事件类型表加一行、§2 载荷表加 `todo_update` 段（含两个示例帧），版本改 v1.1 并在变更记录写"新增，未改既有"。

- [ ] **Step 6: 提交**

```bash
git add src/main/java/com/mewcode/agent/AgentEvent.java src/main/java/com/mewcode/remote/protocol/EventCodec.java src/main/java/com/mewcode/tui/PrintMode.java docs/02-protocol/events.md src/test/java/com/mewcode/remote/protocol/EventMappingTest.java
git commit -m "feat(m4-b): todo_update 契约与事件映射"
```

### Task B3：执行器发事件 + 服务端注册/持久化/切换装载

**Files:**
- Modify: `src/main/java/com/mewcode/agent/StreamingExecutor.java`、`src/main/java/com/mewcode/remote/RemoteServer.java`
- Test: `src/test/java/com/mewcode/agent/StreamingExecutorTest.java`（追加）

**Interfaces:**
- Consumes: `TodoWriteTool`、`TodoStore.snapshot()`、`SessionManager.saveTodos/loadTodos`。
- Produces: 工具执行后事件顺序 `tool_result` → `todo_update`；切换会话装载该会话待办，新建会话清空。

- [ ] **Step 1: 写失败测试**（`StreamingExecutorTest` 追加）

```java
@Test void todoWriteEmitsUpdateAfterResult() {
    var registry = new ToolRegistry();
    var store = new TodoStore();
    registry.register(new TodoWriteTool(store));
    var queue = new LinkedBlockingQueue<AgentEvent>();
    var executor = new StreamingExecutor(registry, null, null, queue);
    executor.executeAll(List.of(new StreamingExecutor.ToolCallInfo("t1", "TodoWrite",
        Map.of("todos", List.of(Map.of("content", "a", "status", "pending"))))));
    List<AgentEvent> events = new ArrayList<>();
    queue.drainTo(events);
    assertEquals(2, events.size());
    assertInstanceOf(AgentEvent.ToolResultEvent.class, events.get(0));
    var update = assertInstanceOf(AgentEvent.TodoUpdateEvent.class, events.get(1));
    assertEquals(1, update.todos().size());
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `.\gradlew.bat test --tests "com.mewcode.agent.StreamingExecutorTest"`
Expected: 事件数 1≠2

- [ ] **Step 3: 实现**

`StreamingExecutor` 在 `ToolResultEvent` 之后、`FileChangeProbe` 之后加：`if (tool instanceof TodoWriteTool todo) putSafe(new AgentEvent.TodoUpdateEvent(todo.snapshot()));`。
`RemoteServer`：字段 `private final TodoStore todos = new TodoStore();`；`initAgent` 里 `registry.register(new TodoWriteTool(todos))`；`switchToSession` 成功后 `todos.replace(SessionManager.loadTodos(dir, sessionId))`；`resetSession` 里 `todos.clear()`；`consumeAgentEvents` 收到 `TodoUpdateEvent` 时先 `SessionManager.saveTodos(dir, sessionId, e.todos())` 再 `publish("todo_update", …)`（映射仍走 `EventCodec.from`）。

- [ ] **Step 4: 跑测试**

Run: `.\gradlew.bat test --tests "com.mewcode.agent.*" --tests "com.mewcode.remote.*"`
Expected: BUILD SUCCESSFUL

- [ ] **Step 5: 提交**

```bash
git add src/main/java/com/mewcode/agent/StreamingExecutor.java src/main/java/com/mewcode/remote/RemoteServer.java src/test/java/com/mewcode/agent/StreamingExecutorTest.java
git commit -m "feat(m4-b): 执行器发 todo_update，切换会话装载待办"
```

### Task B4：前端待办面板

**Files:**
- Create: `frontend/src/components/TodoPanel.tsx`、`Test: frontend/src/components/TodoPanel.test.tsx`
- Modify: `frontend/src/types/protocol.ts`、`frontend/src/lib/reduce.ts`、`frontend/src/stores/stream.ts`、`frontend/src/stores/ui.ts`、`frontend/src/components/Shell.tsx`、`frontend/src/components/Composer.tsx`（`inputRef`）、`frontend/src/App.tsx`
- Test: `frontend/src/lib/reduce.test.ts`（追加）

**Interfaces:**
- Produces:
  - `type TodoItem = { content: string; status: 'pending' | 'in_progress' | 'completed' }`
  - `useStreamStore.todos: TodoItem[]`、`setTodos(items)`（`todo_update` 整表替换）
  - `TodoPanel({ todos, onAskModel })`；`data-testid="todo-panel"`、`todo-item`、`todo-count`
  - `useUiStore.todoOpen: boolean`、`toggleTodo()`

- [ ] **Step 1: 写失败测试**

`TodoPanel.test.tsx`：3 项（进行中 1、已完成 1、待办 1）→ 计数文案 `1/3`；空表显示"暂无待办"；点击折叠按钮后列表隐藏且按钮 `aria-expanded=false`。
`reduce.test.ts`：连发两次 `todo_update`（第二次 2 项）→ store 里只剩第二次的 2 项（幂等整表替换）。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd frontend; npx vitest run src/components/TodoPanel.test.tsx src/lib/reduce.test.ts`
Expected: FAIL（组件/字段不存在）

- [ ] **Step 3: 实现**

`reduce.apply` 加 `case 'todo_update'`：`setTodos(payload.data.todos)`。`TodoPanel` 用 Mantine `Stack + ThemeIcon`（三种状态 icon/color：`IconCircle`/`IconProgress`/`IconCheck`，颜色 gray/blue/teal），顶部 `Group`：标题"待办"、`Badge` 计数、折叠 `ActionIcon`、`Button`"让 AI 更新"（`onAskModel`）。
`Shell` 用 `AppShell.Aside`（宽 280，`todoOpen` 控制），header 加 `ActionIcon data-testid="todo-toggle"`。`Composer` 增加可选 `inputRef`，`App` 传 ref，`onAskModel` 时 `flashBanner('在输入框里说：更新待办…')` 并 focus。

- [ ] **Step 4: 跑测试 + 类型检查**

Run: `cd frontend; npx vitest run; npx tsc --noEmit`
Expected: 全绿

- [ ] **Step 5: 提交**

```bash
git add frontend/src/components/TodoPanel.tsx frontend/src/components/TodoPanel.test.tsx frontend/src/types/protocol.ts frontend/src/lib/reduce.ts frontend/src/lib/reduce.test.ts frontend/src/stores/stream.ts frontend/src/stores/ui.ts frontend/src/components/Shell.tsx frontend/src/components/Composer.tsx frontend/src/App.tsx
git commit -m "feat(m4-b): 待办面板（实时、可折叠、整表替换）"
```

---

## 段 C：PTY 终端

### Task C1：终端会话与注册表（可注入进程工厂，单测不依赖 ConPTY）

**Files:**
- Create: `src/main/java/com/mewcode/remote/terminal/TerminalSpawner.java`、`PtyHandle.java`、`TerminalSession.java`、`TerminalRegistry.java`
- Modify: `build.gradle.kts`（`implementation 'org.jetbrains.pty4j:pty4j:0.12.13'`）
- Test: `src/test/java/com/mewcode/remote/terminal/TerminalSessionTest.java`

**Interfaces:**
- Produces:
  - `interface PtyHandle { OutputStream write(); InputStream read(); void resize(int cols, int rows); void close(); int waitFor(); }`
  - `interface TerminalSpawner { PtyHandle spawn(String shell, String workDir, int cols, int rows); }`
  - `TerminalSession(String sessionId, PtyHandle handle)`：`void attach(Consumer<byte[]> onOutput, Consumer<Integer> onExit)`、`void write(byte[])`、`void resize(int,int)`、`byte[] replay()`（最近 256KB）、`void close()`
  - `TerminalRegistry(TerminalSpawner spawner)`：`TerminalSession openOrAttach(String sessionId, String workDir, int cols, int rows)`、`void closeAll()`

- [ ] **Step 1: 写失败测试**——假 spawner + `PipedOutputStream` 模拟输出：写入 `"hello"` → attach 收到同字节；`replay()` 含 `"hello"`；`resize(120,40)` 记录到假 handle；`close()` 后 `waitFor()` 返回，且 `read()` 返回 -1 不死循环。

- [ ] **Step 2: 跑测试确认失败**

Run: `.\gradlew.bat test --tests "com.mewcode.remote.terminal.TerminalSessionTest"`

- [ ] **Step 3: 实现**

`TerminalSession` 用虚拟线程读 `read()`，逐块回调并写入环形缓冲（`ArrayDeque<byte[]>` 累计 256KB，超出丢最旧）。`TerminalRegistry` 用 `ConcurrentHashMap`；`openOrAttach` 已存在且存活则复用。

- [ ] **Step 4: 跑测试**

Run: `.\gradlew.bat test --tests "com.mewcode.remote.terminal.*"`
Expected: BUILD SUCCESSFUL

- [ ] **Step 5: 提交**

```bash
git add build.gradle.kts src/main/java/com/mewcode/remote/terminal src/test/java/com/mewcode/remote/terminal
git commit -m "feat(m4-c): 终端会话/注册表（可注入进程工厂）+ pty4j 依赖"
```

### Task C2：`/terminal` WebSocket 与帧协议

**Files:**
- Create: `src/main/java/com/mewcode/remote/protocol/TerminalFrames.java`、`src/main/java/com/mewcode/remote/terminal/Pty4jSpawner.java`
- Modify: `src/main/java/com/mewcode/remote/RemoteServer.java`（`app.ws("/terminal")`、`TerminalRegistry`、`stop()` 里 `closeAll()`）
- Test: `src/test/java/com/mewcode/remote/protocol/TerminalFramesTest.java`
- Docs: `docs/02-protocol/transport.md` 升 v1.1

**Interfaces:**
- Consumes: `TerminalRegistry`、`ServerToken`、`OriginPolicy`。
- Produces 帧（JSON 文本）：
  - 客→服：`{"type":"open","cols":120,"rows":30}`、`{"type":"input","data":"<base64>"}`、`{"type":"resize","cols":120,"rows":30}`
  - 服→客：`{"type":"opened","shell":"pwsh"}`、`{"type":"output","data":"<base64>"}`、`{"type":"exit","code":0}`、`{"type":"error","message":"…"}`
  - 连接：`ws://127.0.0.1:<port>/terminal?token=<t>&session=<id>`

- [ ] **Step 1: 写失败测试**（帧编解码纯逻辑）

`TerminalFramesTest`：`encodeOutput(new byte[]{0xE4,0xB8,0xAD})` → `{"type":"output","data":"5Lit"}`（"中"的 UTF-8 base64）；`decodeClient("{\"type\":\"resize\",\"cols\":120,\"rows\":30}")` → `Resize(120,30)`；非法 type → `null`/`Optional.empty()`。

- [ ] **Step 2: 跑测试确认失败**，然后实现 `TerminalFrames`（Jackson）+ `Pty4jSpawner`。

`Pty4jSpawner`：`PtyProcessBuilder(new String[]{shell})`，`setDirectory(workDir)`、`setInitialColumns/InitialRows`、`setUseWinConPty(true)`（Windows）；shell 解析复用 `ShellResolver` 的候选顺序（pwsh → powershell → cmd）。

- [ ] **Step 3: 接路由**

`ws.onConnect`：先 `OriginPolicy` 再 `TokenMatches(query token)`，失败 `closeSession(1008,…)`；`onMessage` 按帧类型分派：`open` → `registry.openOrAttach(session, dir, cols, rows)`，回 `opened` + `replay()` 的 output 帧；`input` → `write`；`resize` → `resize`。输出回调里 `synchronized(ctx)` 后 `ctx.send(帧)`（Javalin WS 发送非线程安全）。`ws.onClose` 只解绑，不杀进程。

- [ ] **Step 4: 全量测试**

Run: `.\gradlew.bat test`
Expected: BUILD SUCCESSFUL

- [ ] **Step 5: 手工冒烟（本机）**

Run: `java -jar build/libs/mewcode-all.jar --remote 18999`，浏览器打开 `http://127.0.0.1:18999/?token=…`，用 DevTools 连 `/terminal` 发 `open` + `input("echo mewcode-ok\r")`，断言收到 base64 输出含 `mewcode-ok`。

- [ ] **Step 6: 更新 `transport.md`**（新端点、鉴权、帧表、生命周期"关连接不杀进程/退出全杀"），提交。

```bash
git commit -m "feat(m4-c): /terminal WebSocket（token+origin 鉴权、字节级帧、断开不杀进程）"
```

### Task C3：前端终端面板

**Files:**
- Create: `frontend/src/lib/base64.ts`、`frontend/src/lib/terminalTransport.ts`、`frontend/src/components/TerminalPanel.tsx`
- Test: `frontend/src/lib/base64.test.ts`、`frontend/src/components/TerminalPanel.test.tsx`
- Modify: `frontend/src/components/Shell.tsx`（底部 dock）、`frontend/src/stores/ui.ts`（`terminalOpen`）、`frontend/src/App.tsx`（快捷键 `` Ctrl+` ``）

**Interfaces:**
- Produces:
  - `encodeBase64(bytes: Uint8Array): string` / `decodeBase64(s: string): Uint8Array`（纯 TS，不依赖 Buffer）
  - `createTerminalTransport({ baseUrl, token, sessionId, onOutput, onExit, onError })` → `{ send(type, payload) }`，内部 `new WebSocket()`；测试可注入 `wsFactory`
  - `TerminalPanel({ transportFactory?, termFactory? })`、`data-testid="terminal-panel"`

- [ ] **Step 1: 写失败测试**

`base64.test.ts`：`decodeBase64("5Lit")` → `[0xE4,0xB8,0xAD]`；round-trip 随机 256 字节。
`TerminalPanel.test.tsx`：假 transport 记录 send；输入 `echo hi\r` → send 调用 `{type:'input', data: base64('echo hi\r')}`；点击关闭按钮面板隐藏；`opened` 帧后显示 shell 名；`exit` 帧后显示"进程已退出"。

- [ ] **Step 2: 跑测试确认失败**，然后实现（xterm 6 + FitAddon；`term.onData` → input 帧；`ResizeObserver` → resize 帧；`onOutput` 用 `term.write(uint8)`）。

- [ ] **Step 3: 接入布局与快捷键**

`TerminalPanel` 放在 `AppShell.Main` 内 Timeline 与 StatusBar 之间（高 300px，`todoOpen`/`terminalOpen` 互不冲突，实现值 300px）；`App` 监听 keydown：`` Ctrl+` `` 切 `terminalOpen`；会话切换时 `transport.close()` 并按新 session 重建（后端进程保留，面板重开不回放历史）。

- [ ] **Step 4: 测试 + 类型检查**

Run: `cd frontend; npx vitest run; npx tsc --noEmit`
Expected: 全绿

- [ ] **Step 5: 提交**

```bash
git commit -m "feat(m4-c): 终端面板（xterm、字节级写入、会话跟随）"
```

### Task C4：打包与终端验收

**Files:**
- Modify: `src/main/java/com/mewcode/remote/RemoteServer.java`（`main` 退出钩子、桌面模式 SIGTERM 时 `closeAll`）
- Modify: `desktop/scripts/build-jre.ps1`（如需追加模块，先实测再改）
- Create: `scripts/accept-m4.ps1` 的终端步骤（Task E1 汇总，这里先写独立函数）

- [ ] **Step 1: 冒烟 jar 内终端**（`java -jar` 下 open/input 正常，证明 pty4j 原生库随 shadowJar 可用）

- [ ] **Step 2: 冒烟 jlink 运行时**（`desktop/build/jre/bin/java -jar` 同上；若报 `NoClassDefFoundError`/`UnsatisfiedLinkError`，按报错模块补进 `build-jre.ps1` 的 `--add-modules`）

- [ ] **Step 3: 进程回收测试**：开终端 → 退出应用 → `Get-Process pwsh,conhost` 无新增残留；关面板不杀进程（`Get-Process` 仍在）。

- [ ] **Step 4: 提交**

```bash
git commit -m "feat(m4-c): 终端随打包可用 + 退出回收进程"
```

---

## 段 D：多窗口

### Task D1：会话事件总线注册表

**Files:**
- Create: `src/main/java/com/mewcode/remote/protocol/SessionHubs.java`
- Modify: `src/main/java/com/mewcode/remote/RemoteServer.java`（`/events?session=`、`/sessions/{id}/messages` 走注册表、切会话保留旧 hub）
- Test: `src/test/java/com/mewcode/remote/protocol/SessionHubsTest.java`

**Interfaces:**
- Produces:
  - `SessionHubs(int capacity, int maxHubs)`：`SseHub active(String sessionId)`（不存在则建并 LRU 淘汰最久未用的非活动项）、`SseHub get(String sessionId)`（不存在返回 `null`）、`String activeId()`
  - `/events?session=<id>`：`get(id)` 为 null → `404 {"error":"unknown_session"}`；缺省 → 活动 hub
  - `/sessions/{id}/messages`：`get(id)` 的 `buffered()`；null → 404

- [ ] **Step 1: 写失败测试**：两个会话各自 publish 后 `buffered()` 不串；publish 只进 active；超过 `maxHubs` 淘汰最旧且不淘汰 active；`get(unknown)==null`。

- [ ] **Step 2: 实现**（`LinkedHashMap` accessOrder + 同步块；`active()` 与 `get()` 都刷新访问序）。

- [ ] **Step 3: 改 RemoteServer**：字段 `hub` 改为由 `SessionHubs` 提供；`switchToSession` 调 `hubs.active(id)` 并把旧 hub 留在表里；新增两个路由参数处理；`connected` 事件仍只发活动 hub。

- [ ] **Step 4: 全量测试** + 手工：主窗口连 A，另开页面 `?token=…&observe=1&session=B`（B 先激活一次）→ 两路 SSE 各自收到 B/A 的帧。

- [ ] **Step 5: 提交**

```bash
git commit -m "feat(m4-d): 每会话事件总线注册表 + /events?session 路由"
```

### Task D2：桌面壳观察窗

**Files:**
- Create: `desktop/src/observe.ts`、`Test: desktop/test/observe.test.ts`
- Modify: `desktop/src/ipc.ts`、`desktop/src/preload.ts`、`desktop/src/main.ts`
- Test: `desktop/test/ipc.test.ts`（追加）

**Interfaces:**
- Produces:
  - `observerUrl(baseUrl: string, token: string, sessionId: string): string`
  - `nextWindowBounds(index: number, workArea: {x:number;y:number;width:number;height:number}): {x:number;y:number;width:number;height:number}`
  - IPC `observer:open(sessionId)`；preload `openObserver(sessionId)`

- [ ] **Step 1: 写失败测试**：`observerUrl('http://127.0.0.1:1','t','s1')` === `'http://127.0.0.1:1/?token=t&session=s1&observe=1'`（含编码）；级联 offset 每层 +32px 且不越出 workArea。

- [ ] **Step 2: 实现 main.ts**：`const observers = new Set<BrowserWindow>()`；`openObserverWindow(id)` 复用 `createWindow(url, DEFAULT_WINDOW_STATE, {onStateChange: () => {}, …})`；`closed` 时移除；主窗口 `closed` 后照旧 `shutdown()`（观察窗随进程退出）；`observer:open` 校验 `typeof id === 'string' && id.length > 0`。

- [ ] **Step 3: 跑 desktop 测试**：`cd desktop; npx vitest run; npx tsc --noEmit` → 全绿

- [ ] **Step 4: 提交**

```bash
git commit -m "feat(m4-d): 桌面壳观察窗（级联、随主窗口退出）"
```

### Task D3：前端观察模式与只读

**Files:**
- Create: `frontend/src/lib/observe.ts`、`Test: frontend/src/lib/observe.test.ts`
- Modify: `frontend/src/lib/connection.ts`（`sessionId?` → `/events?session=`）、`frontend/src/components/Shell.tsx`（`readOnly`、右键菜单）、`frontend/src/components/ApprovalCard.tsx`、`QuestionCard.tsx`、`Timeline.tsx`、`App.tsx`
- Test: `frontend/src/components/Shell.test.tsx`（追加只读/右键项）、`frontend/src/lib/connection.test.ts`（追加 URL）

**Interfaces:**
- Produces:
  - `readObserverParams(search: string): { observe: boolean; sessionId: string | null }`
  - `Connection` 选项加 `sessionId?: string`
  - `Shell` props 加 `readOnly?: boolean`、`onObserve?: (sessionId: string) => void`；`data-testid="readonly-banner"`

- [ ] **Step 1: 写失败测试**：`?observe=1&session=s1` → `{observe:true,sessionId:'s1'}`；`?session=s1` → observe false；`Shell readOnly` 时"＋ 新会话"不渲染、banner 存在；会话项右键菜单"在新窗口打开"触发 `onObserve(id)`。

- [ ] **Step 2: 实现 App 分支**：`observe` 为真时跳过 `listSessions/createSession`，`api.history(sessionId)` 灌入 blocks + 建立 `Connection({sessionId})`；Composer 不渲染；`Timeline`/审批卡传 `readOnly`（按钮 disabled + 提示"观察窗口只读"）；`Shell onObserve` → `window.mewcodeDesktop?.openObserver?.(id)`；非桌面环境隐藏该项。

- [ ] **Step 3: 测试 + 类型检查**：`cd frontend; npx vitest run; npx tsc --noEmit` → 全绿

- [ ] **Step 4: 提交**

```bash
git commit -m "feat(m4-d): 观察模式（只读、指定会话 SSE、桌面右键开窗）"
```

### Task D4：前端类型与观察窗联调

**Files:**
- Modify: `frontend/src/types/desktop.d.ts`（`openObserver`）、`desktop/src/preload.test.ts`（如需）
- 手工联调：`npm run dev`（desktop）→ 主窗口 A → 右键"在新窗口打开" → 观察窗只读；主窗口发消息观察窗实时；切 B 观察窗不变。

- [ ] **Step 1: 类型声明 + preload 测试**
- [ ] **Step 2: 联调并记录证据（截图/日志两路 SSE 连接）**
- [ ] **Step 3: 提交**

```bash
git commit -m "feat(m4-d): 观察窗类型声明与联调"
```

---

## 段 E：验收与关账

### Task E1：accept-m4 脚本、checklist-m4、进度与关账

**Files:**
- Create: `scripts/accept-m4.ps1`、`docs/03-frontend/checklist-m4.md`
- Modify: `docs/00-progress.md`、`tasks-m4.md`（本计划执行时同步打勾）

**Interfaces:**
- Consumes: 前四段全部产物与命令。

- [ ] **Step 1: 写 `accept-m4.ps1`（6 步）**

1. 后端全量 `gradlew test`；2. 前端 `vitest run` + `tsc --noEmit`；3. `npm run build` + shadowJar；4. jar 内 `/terminal` 握手（`ClientWebSocket` 发 open/input，断言回显）；5. `verify-signature.ps1`（按 `-Signature` 期望）；6. 多总线路由（起 jar，curl `/events?session=unknown` 期望 404、`/sessions/{id}/messages` 期望 200）。

- [ ] **Step 2: 跑脚本**：`pwsh -NoProfile -File scripts/accept-m4.ps1 -Signature skipped` → 6/6 PASS（分步打印）。

- [ ] **Step 3: 写 `checklist-m4.md`**：自动项（脚本结果）+ 手工项 A1–A3、B1–B5、C1–C6、D1–D5，每项含"操作步骤 / 预期 / 证据"。

- [ ] **Step 4: 更新 `00-progress.md`**：当前阶段改为 m4 完成/待验收，记录 release 号、测试数、遗留；`tasks-m4.md` 全 ☑。

- [ ] **Step 5: 提交 + 报告**

```bash
git commit -m "feat(m4): accept-m4 验收脚本 + checklist + 进度关账"
```

---

## Self-Review 记录

- **Spec 覆盖**：A1/A2 → A；B1–B4 → B（B2 的持久化幂等由 B4 reduce 测试与 B3 装载覆盖）；C1–C4 → C；D1–D4 → D；每段验收在 E1 与 checklist-m4 落表。
- **Step 扫描**：每个实现步骤给了签名/行为/命令，未预写代码体（除测试断言与 schema 这类规格必须精确的内容）。
- **类型一致性**：`todo_update` 三处一致（EventCodec/events.md/reduce）；`TodoItem.status` 三值一致（工具 schema、TodoStore 校验、前端类型）；`observerUrl` 参数顺序与 D2/D3 调用一致。
- **Review Focus 对应测试**：字节完整性（C3 base64 测试 + C2 帧测试）、进程回收（C4 手工步骤）、总线路由（D1 测试）、待办幂等（B4 reduce 测试）、签名缺席（A1/A2 跳过路径 + dist 验证）。
- **比例**：计划 ≈ 600 行，spec ≈ 130 行；代码片段只保留测试断言与契约 schema，实现留给执行者。
