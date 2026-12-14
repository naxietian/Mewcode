# 阶段 5 · D 方向（会话与记忆）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 Web/远程端支持三档回滚（代码+对话 / 只对话 / 只代码）、跨会话全文搜索、token 用量累计与压缩可视化。

**Architecture:** 快照元数据落盘到 `.mewcode/file-history/<sid>/snapshots.jsonl` 换取跨重启回滚；回滚以会话 jsonl 为权威（截断记录 → `rebuildConversation` 重建 → 回滚文件 → 丢弃后续快照）；协议 v1.4 新增 `checkpoint` / `rewind` / `context_usage` 三个事件和 3 个 REST 端点；用量写独立 sidecar，不污染会话 jsonl。

**Tech Stack:** Java 21（Javalin + Jackson + JUnit 5，Gradle）、React 18 + TypeScript + Zustand + Mantine（Vite + Vitest）。

**Spec:** `docs/03-frontend/spec-m5.md`（本计划实现该设计；双方冲突时以 spec 为准）

## Global Constraints

- 不新增任何第三方依赖（后端零新 jar，前端零新 npm 包）。
- 既有协议字段只增不改；`compact` 事件只追加字段。
- TUI 的三档回滚行为与布局不变；`FileHistory.rewind(int)` 必须继续可用。
- 会话 jsonl 保持 append-only；唯一的重写点是新增的 `SessionManager.truncateTo`，且必须 tmp + `ATOMIC_MOVE`。
- 所有会写文件的新代码路径在 `workDir == null || sessionId == null` 时必须安全 no-op（沿用 `SessionManager.saveCompactBoundary` 的约定）。
- 中文注释/文案，与现有代码风格一致；不引入 Lombok。
- 测试命令：后端 `.\gradlew.bat test --tests "<pattern>"`；前端 `cd frontend; npm test -- <pattern>`。

## Review Focus

- **并发回滚**：生成中（`streaming==true`）调 rewind 必须 409 且零副作用；回滚与 jsonl 追加不得交错。
- **压缩后回滚**：压缩会把内存对话变短，回滚必须走 jsonl 重建，不能依赖 `messageIndex` 或旧 `conv.size()`。
- **重启后回滚**：重启后快照 id/recordCount/备份版本必须与关闭前一致，否则回滚会还原错版本或丢文件。
- **老会话兼容**：没有 `snapshots.jsonl` / `usage.jsonl` 的旧会话，`/checkpoints`、`/usage`、搜索都不得 500。
- **sidecar 污染**：`.usage.jsonl` 不得出现在会话列表、搜索结果、`recordCount`、`rebuildConversation` 里。

---

### Task 1: FileHistory 快照持久化（稳定 id + 备份版本）

**Files:**
- Modify: `src/main/java/com/mewcode/filehistory/FileHistory.java`
- Test: `src/test/java/com/mewcode/filehistory/FileHistoryPersistenceTest.java`（新建）

**Interfaces:**
- Consumes: 现有 `FileHistory(String baseDir, String sessionId)`、`trackEdit(String)`、`rewind(int)`。
- Produces:
  - `public record Backup(String backupName, int version)`（`backupName` 相对 sessionDir，形如 `3f2a...@v1`）
  - `public record Snapshot(long id, int messageIndex, int recordCount, String userText, Map<String, Backup> backups, Instant timestamp)`
  - `public synchronized Snapshot makeSnapshot(int messageIndex, int recordCount, String userText)`（返回新快照）
  - `public Snapshot findSnapshot(long id)`（不存在返回 `null`）
  - `public synchronized List<String> rewind(long id)`（不存在返回 `List.of()`）
  - `public synchronized void discardAfter(long id)`（内存 + 文件同时丢弃 `id` 之后（不含）的快照）
  - `public int size()`
  - 保留 `public synchronized List<String> rewind(int position)`（TUI 用；内部委托 `snapshots.get(position)` 的 `id`）
  - 持久化文件：`<baseDir>/.mewcode/file-history/<sessionId>/snapshots.jsonl`，每行一个快照 JSON，字段 `id,messageIndex,recordCount,userText,ts,backups`。

- [ ] **Step 1: 写失败的测试**

`FileHistoryPersistenceTest`，`@TempDir Path tempDir`：

```java
@Test
void snapshotsSurviveReopenWithSameIdsAndVersions() throws Exception {
    Path f = tempDir.resolve("a.txt");
    Files.writeString(f, "v1");
    var fh = new FileHistory(tempDir.toString(), "s1");
    fh.trackEdit(f.toString());                 // 备份 a.txt@v1
    var snap = fh.makeSnapshot(2, 5, "第一条用户消息");
    assertEquals(0L, snap.id());
    assertEquals(5, snap.recordCount());

    var reopened = new FileHistory(tempDir.toString(), "s1");
    var restored = reopened.findSnapshot(snap.id());
    assertNotNull(restored);
    assertEquals("第一条用户消息", restored.userText());
    assertEquals(5, restored.recordCount());
    assertTrue(restored.backups().containsKey(f.toAbsolutePath().toString()));
}

@Test
void rewindAfterReopenRestoresFileContent() throws Exception {
    Path f = tempDir.resolve("b.txt");
    Files.writeString(f, "before");
    var fh = new FileHistory(tempDir.toString(), "s2");
    fh.trackEdit(f.toString());
    var snap = fh.makeSnapshot(1, 3, "u");
    Files.writeString(f, "after");

    var reopened = new FileHistory(tempDir.toString(), "s2");
    var changed = reopened.rewind(snap.id());
    assertEquals(List.of(f.toAbsolutePath().toString()), changed);
    assertEquals("before", Files.readString(f));
}

@Test
void discardAfterRemovesLaterSnapshotsFromMemoryAndDisk() throws Exception {
    var fh = new FileHistory(tempDir.toString(), "s3");
    long a = fh.makeSnapshot(1, 2, "a").id();
    fh.makeSnapshot(2, 4, "b");
    fh.discardAfter(a);
    assertEquals(1, fh.size());
    assertNull(fh.findSnapshot(1L));

    var reopened = new FileHistory(tempDir.toString(), "s3");
    assertEquals(1, reopened.size());
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `.\gradlew.bat test --tests "com.mewcode.filehistory.FileHistoryPersistenceTest"`
Expected: 编译失败（找不到 `findSnapshot` / `discardAfter` / `recordCount`）。

- [ ] **Step 3: 实现**

要点（不要逐字照抄，按现有代码风格补齐）：
- `Backup` 从「绝对路径」改为「备份名 + 版本」；所有 `Files.readAllBytes(Path.of(backup.backupPath()))` 改为 `sessionDir.resolve(backup.backupName())`。
- `snapshots` 仍是 `CopyOnWriteArrayList<Snapshot>`；新增 `private long nextId`，构造时 = 持久化最大 id + 1（无文件则 0）。
- 构造时读 `snapshots.jsonl`（逐行 Jackson `readValue`，坏行跳过）；用**最新快照的 `backups`** 重建 `trackedFiles`（`path → version`），否则重启后编辑会从 `@v1` 重来、覆盖旧快照仍在引用的备份。
- `makeSnapshot` 生成 `Snapshot(nextId++, ...)`，加入列表、`trim` 到 `MAX_SNAPSHOTS` 后 `persist()`。
- `reward(long id)` 内部先 `snapshots.indexOf` 找目标，复用现有文件回滚逻辑。
- `discardAfter(id)` 移除 `id > 目标` 的快照并 `persist()`；同时 `nextId = id + 1`（避免 id 空洞/复用）。
- `persist()`：`Files.writeString(tmp)` → `Files.move(tmp, file, ATOMIC_MOVE, REPLACE_EXISTING)`；异常静默（best-effort，与现有备份写入一致）。
- 删除文件不再引用备份时不做清理（YAGNI；备份目录随会话目录删除）。

- [ ] **Step 4: 跑测试确认通过**

Run: `.\gradlew.bat test --tests "com.mewcode.filehistory.*"`
Expected: `FileHistoryRewindTest` 与 `FileHistoryPersistenceTest` 全绿。

- [ ] **Step 5: 提交**

```bash
git add src/main/java/com/mewcode/filehistory/FileHistory.java src/test/java/com/mewcode/filehistory/FileHistoryPersistenceTest.java
git commit -m "feat(filehistory): persist snapshots with stable ids and backup versions"
```

---

### Task 2: SessionManager 截断与用量 sidecar

**Files:**
- Modify: `src/main/java/com/mewcode/session/SessionManager.java`
- Test: `src/test/java/com/mewcode/session/SessionTruncateTest.java`（新建）、`src/test/java/com/mewcode/session/SessionUsageTest.java`（新建）

**Interfaces:**
- Consumes: 现有 `sessionsDir(workDir)`、`loadSession`、`rebuildConversation`、`listSessions`。
- Produces:
  - `public static int recordCount(String workDir, String sessionId)` —— `<sid>.jsonl` 行数，文件不存在返回 0
  - `public static int truncateTo(String workDir, String sessionId, int keepRecords)` —— 保留前 N 行，返回实际保留行数；`keepRecords < 0` 抛 `IllegalArgumentException`，`>= 当前行数` no-op
  - `public record UsageRecord(int turn, int input, int output, long ts)`
  - `public static void saveUsage(String workDir, String sessionId, int turn, int input, int output)`
  - `public static List<UsageRecord> loadUsage(String workDir, String sessionId)`
  - sidecar 路径：`<workDir>/.mewcode/sessions/<sid>.usage.jsonl`

- [ ] **Step 1: 写失败的测试**

```java
@Test
void truncateToKeepsFirstNRecordsAtomically() throws Exception {
    String wd = tempDir.toString();
    SessionManager.saveMessage(wd, "s1", "user", "one");
    SessionManager.saveMessage(wd, "s1", "assistant", "two");
    SessionManager.saveMessage(wd, "s1", "user", "three");
    assertEquals(3, SessionManager.recordCount(wd, "s1"));

    assertEquals(2, SessionManager.truncateTo(wd, "s1", 2));
    assertEquals(2, SessionManager.recordCount(wd, "s1"));
    var msgs = SessionManager.loadSession(wd, "s1");
    assertEquals(2, msgs.size());
    assertEquals("two", msgs.get(1).content());
}

@Test
void truncateToBeyondLengthIsNoOpAndNegativeRejected() throws Exception {
    String wd = tempDir.toString();
    SessionManager.saveMessage(wd, "s2", "user", "only");
    assertEquals(1, SessionManager.truncateTo(wd, "s2", 99));
    assertThrows(IllegalArgumentException.class, () -> SessionManager.truncateTo(wd, "s2", -1));
}

@Test
void usageSidecarIsSeparateFromSessionList() throws Exception {
    String wd = tempDir.toString();
    SessionManager.saveMessage(wd, "s3", "user", "hi");
    SessionManager.saveUsage(wd, "s3", 1, 100, 20);
    SessionManager.saveUsage(wd, "s3", 2, 50, 10);

    var usage = SessionManager.loadUsage(wd, "s3");
    assertEquals(2, usage.size());
    assertEquals(150, usage.stream().mapToInt(UsageRecord::input).sum());
    // sidecar 不能出现在会话列表里
    assertTrue(SessionManager.listSessions(wd).stream().allMatch(s -> s.id().equals("s3")));
    assertEquals(1, SessionManager.listSessions(wd).size());
    // 也不能进对话重建
    assertEquals(1, SessionManager.rebuildConversation(SessionManager.loadSession(wd, "s3")).size());
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `.\gradlew.bat test --tests "com.mewcode.session.SessionTruncateTest" --tests "com.mewcode.session.SessionUsageTest"`
Expected: 编译失败（方法不存在）。

- [ ] **Step 3: 实现**

- `recordCount`：`Files.exists` → `Files.readAllLines(...).size()`（空行不计，用 `filter(!isBlank)`）。
- `truncateTo`：读全部行、取前 N、写 `<sid>.jsonl.tmp`、`Files.move(tmp, file, ATOMIC_MOVE, REPLACE_EXISTING)`；目标文件不存在时按 0 行处理（写空文件）。返回 `Math.min(N, lines)`。
- `saveUsage`：确保目录存在，追加一行 Jackson JSON `{"turn":3,"input":123,"output":45,"ts":<epochSecond>}` 到 `<sid>.usage.jsonl`。
- `loadUsage`：逐行解析，坏行跳过；文件不存在返回 `List.of()`。
- `listSessions`：`paths.filter(p -> p.toString().endsWith(".jsonl"))` 后追加 `.filter(p -> !p.getFileName().toString().endsWith(".usage.jsonl"))`。
- `saveUsage`/`loadUsage` 在 `workDir`/`sessionId` 为空时安全 no-op / 空列表。

- [ ] **Step 4: 跑测试确认通过**

Run: `.\gradlew.bat test --tests "com.mewcode.session.*"`
Expected: 全绿（含既有 `SessionManagerTest`、`SessionManagerTodosTest`）。

- [ ] **Step 5: 提交**

```bash
git add src/main/java/com/mewcode/session/SessionManager.java src/test/java/com/mewcode/session/SessionTruncateTest.java src/test/java/com/mewcode/session/SessionUsageTest.java
git commit -m "feat(session): add atomic truncate and usage sidecar"
```

---

### Task 3: `checkpoint` 事件与快照时机

**Files:**
- Modify: `src/main/java/com/mewcode/agent/AgentEvent.java`
- Modify: `src/main/java/com/mewcode/agent/Agent.java`
- Modify: `src/main/java/com/mewcode/remote/protocol/EventCodec.java`
- Modify: `src/main/java/com/mewcode/remote/RemoteServer.java`（事件泵新增一个 case）
- Modify: `src/main/java/com/mewcode/PrintMode.java`、`src/main/java/com/mewcode/tool/impl/AgentTool.java`、`src/main/java/com/mewcode/subagent/SubAgentTaskManager.java`（穷尽 switch 补 case，可 no-op）
- Test: `src/test/java/com/mewcode/agent/CheckpointEmissionTest.java`（新建）、`src/test/java/com/mewcode/remote/protocol/NewEventMappingTest.java`（追加用例）

**Interfaces:**
- Consumes: Task 1 `makeSnapshot(int, int, String)`、`Snapshot`；Task 2 `SessionManager.recordCount`。
- Produces:
  - `record AgentEvent.CheckpointEvent(long id, int recordCount, String userText, long ts, List<String> files) implements AgentEvent`
  - `Agent` 私有方法 `ensureCheckpoint(ConversationManager conv, BlockingQueue<AgentEvent> queue, int iteration)`、`String lastUserText(ConversationManager conv)`
  - 线上事件 `checkpoint`，data `{id,recordCount,userText,ts,files}`（`ts` 为 epoch millis）

- [ ] **Step 1: 写失败的测试**

`CheckpointEmissionTest`（不跑真实模型：直接构造 `Agent` 太贵，改为测 `lastUserText` 可测性——把它做成 `static` 包级可见 `static String lastUserText(List<Message> history)`，测试由此入口验证；事件映射由 `NewEventMappingTest` 覆盖）：

```java
@Test
void lastUserTextSkipsSystemReminders() {
    var history = List.of(
        new Message("user", "实现回滚"),
        new Message("assistant", "好的"),
        new Message("user", "<system-reminder>\nnote\n</system-reminder>"));
    assertEquals("实现回滚", Agent.lastUserText(history));
}

@Test
void lastUserTextTruncatesTo200Chars() {
    String longText = "x".repeat(500);
    assertEquals(200, Agent.lastUserText(List.of(new Message("user", longText))).length());
}

@Test
void checkpointEventMapsToWirePayload() {
    var payload = EventCodec.from(new AgentEvent.CheckpointEvent(
            3L, 42, "实现回滚", 1734_000_000_000L, List.of("src/a.ts")));
    assertNotNull(payload);
    assertEquals("checkpoint", payload.type());
    assertEquals(3L, payload.data().get("id"));
    assertEquals(42, payload.data().get("recordCount"));
    assertEquals(List.of("src/a.ts"), payload.data().get("files"));
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `.\gradlew.bat test --tests "com.mewcode.agent.CheckpointEmissionTest"`
Expected: 编译失败（`CheckpointEvent`、`lastUserText` 不存在）。

- [ ] **Step 3: 实现**

- `AgentEvent` 追加 record（注意：sealed 接口新增实现会让所有穷尽 switch 编译报错，这正是要修的地方）。
- `Agent.lastUserText(List<Message> history)`：倒序找第一条 `"user".equals(role)` 且 content 不以 `"<system-reminder>"` 开头的消息；截断 200 字符；找不到返回 `"（无用户消息）"`。做成 `static`（包级或 public static，测试同包）。
- `Agent.ensureCheckpoint(conv, queue, iteration)`：
  - `if (iteration == checkpointIteration) return;`（同回合去重）
  - `if (fileHistory == null) return;`
  - `int records = (workDir == null || sessionId == null) ? 0 : SessionManager.recordCount(workDir, sessionId);`
  - `var snap = fileHistory.makeSnapshot(conv.size(), records, lastUserText(conv.getMessages()));`
  - `checkpointIteration = iteration;`
  - `putSafe(queue, new AgentEvent.CheckpointEvent(snap.id(), snap.recordCount(), snap.userText(), snap.timestamp().toEpochMilli(), List.copyOf(snap.backups().keySet())));`
- 调用点：① no-tool 分支（`Agent.java:431-435`，替换原来的 `makeSnapshot` 调用）；② `exitPlanSucceeded` 分支（`Agent.java:504-509`，在 `TurnComplete` 之前）；③ `finally` 块（`Agent.java:519-523`，在 `LoopComplete` 之前；`iteration` 用 finally 可见的变量——把循环变量提到 try 外或用 `Math.max(1, iteration)`，实现时取最后一个已用值）。
- `EventCodec.from` 增 case；`RemoteServer.consumeAgentEvents` 增 `case AgentEvent.CheckpointEvent e -> broadcast(Map.of("type","checkpoint","data", Map.of(...)))`；`PrintMode`/`AgentTool`/`SubAgentTaskManager` 补 no-op case（`MewCodeModel` 已有 default，可只补日志）。
- `NewEventMappingTest` 追加断言（如上第三步测试的第三个用例）。

- [ ] **Step 4: 跑测试确认通过**

Run: `.\gradlew.bat test --tests "com.mewcode.agent.*" --tests "com.mewcode.remote.protocol.*"`
Expected: 全绿。

- [ ] **Step 5: 提交**

```bash
git add src/main/java/com/mewcode/agent src/main/java/com/mewcode/remote src/main/java/com/mewcode/PrintMode.java src/main/java/com/mewcode/tool/impl/AgentTool.java src/main/java/com/mewcode/subagent/SubAgentTaskManager.java src/test/java/com/mewcode/agent src/test/java/com/mewcode/remote/protocol
git commit -m "feat(agent): emit checkpoint events on every completed turn"
```

---

### Task 4: 回滚执行器、REST 端点、回放锚点与 `context_usage`

**Files:**
- Create: `src/main/java/com/mewcode/remote/RewindService.java`
- Modify: `src/main/java/com/mewcode/remote/RemoteServer.java`
- Test: `src/test/java/com/mewcode/remote/RewindServiceTest.java`（新建）

**Interfaces:**
- Consumes: Task 1 `findSnapshot/rewind(long)/discardAfter`、Task 2 `recordCount/truncateTo/loadSession/rebuildConversation`、Task 3 `checkpoint` 事件；`ContextCompactor.currentTokens(List<Message>, UsageAnchor)`。
- Produces:
  - `public enum RewindMode { CODE_AND_CONVERSATION, CONVERSATION_ONLY, CODE_ONLY }`，`public static RewindMode fromWire(String wire)`（非法值抛 `IllegalArgumentException`）
  - `public record FilePreview(String path, String status)`（`status ∈ modified|deleted|created`）
  - `public record CheckpointPreview(String userText, int recordCount, List<FilePreview> files)`
  - `public record RewindResult(List<String> changedFiles, int truncatedRecords, RewindMode mode, List<String> warnings, ConversationManager conversation)`
  - `RewindService(String workDir, String sessionId, ConversationManager conv, FileHistory fh)`
  - `public List<FileHistory.Snapshot> checkpoints()`
  - `public Optional<CheckpointPreview> preview(long id)`
  - `public RewindResult rewind(long id, RewindMode mode)`（快照失效抛 `NoSuchElementException`）
  - REST：`GET /sessions/{id}/checkpoints`、`GET /sessions/{id}/checkpoints/{cid}/preview`、`POST /sessions/{id}/rewind`

- [ ] **Step 1: 写失败的测试**

```java
@Test
void rewindCodeAndConversationTruncatesJsonlAndRestoresFile() throws Exception {
    String wd = tempDir.toString();
    Path file = tempDir.resolve("a.txt");
    Files.writeString(file, "v1");
    var fh = new FileHistory(wd, "s1");
    fh.trackEdit(file.toString());
    var snap = fh.makeSnapshot(1, 2, "第一轮");
    Files.writeString(file, "v2");
    SessionManager.saveMessage(wd, "s1", "user", "第一轮");
    SessionManager.saveMessage(wd, "s1", "assistant", "回答");
    sessionSave(wd, "s1", "user", "第二轮", 3);
    sessionSave(wd, "s1", "assistant", "回答2", 4);

    var conv = SessionManager.rebuildConversation(SessionManager.loadSession(wd, "s1"));
    var svc = new RewindService(wd, "s1", conv, fh);
    var result = svc.rewind(snap.id(), RewindService.RewindMode.CODE_AND_CONVERSATION);

    assertEquals(2, result.truncatedRecords());
    assertEquals("v1", Files.readString(file));
    assertEquals(2, SessionManager.recordCount(wd, "s1"));
    assertEquals(1, fh.size());                 // 后续快照被丢弃
    assertNotNull(result.conversation());
}

@Test
void conversationOnlyKeepsFilesAndCodeOnlyKeepsJsonl() throws Exception { /* 两条断言 */ }

@Test
void previewReportsModifiedAndDeleted() throws Exception { /* 改一个、删一个，断言 status */ }
```

- [ ] **Step 2: 跑测试确认失败**

Run: `.\gradlew.bat test --tests "com.mewcode.remote.RewindServiceTest"`
Expected: 编译失败。

- [ ] **Step 3: 实现 `RewindService`**

`rewind(id, mode)` 按 spec §3.2 顺序：
1. `Snapshot snap = fh.findSnapshot(id)`；null → `throw new NoSuchElementException("snapshot_expired")`。
2. `if (mode != CODE_ONLY)`：`SessionManager.truncateTo(workDir, sessionId, snap.recordCount())` → `conv = SessionManager.rebuildConversation(SessionManager.loadSession(workDir, sessionId))` → `conv.clearUsageAnchor()`。
3. `if (mode != CONVERSATION_ONLY)`：`changed = fh.rewind(id)`。
4. `fh.discardAfter(id)`（三档都丢弃后续快照，避免 recordCount 与新文件长度错位）。
5. 返回 `RewindResult(changed, truncated, mode, warnings, conv)`；文件回滚异常已在 `FileHistory` 内吞掉，缺失备份时 `changed` 里不含它（warnings 暂留空列表，由 `FileHistory` 未来扩展）。

`preview(id)`：`snap.backups` 逐项比对——当前文件不存在 → `deleted`；备份内容 == 当前内容 → 跳过；否则 `modified`；备份文件缺失但当前存在 → `created`。

- [ ] **Step 4: 实现 REST 与回放锚点**

- `RemoteServer` 注册三个路由（放在 `/sessions/{id}/messages` 之后）：
  - `GET /sessions/{id}/checkpoints`：对 `ctx.pathParam("id")` 新建 `new FileHistory(workDir, targetId)`，返回 `{"checkpoints":[{id,recordCount,userText,ts,files:[...]}]}`（无 → `[]`）。
  - `GET /sessions/{id}/checkpoints/{cid}/preview`：`cid` 解析失败 → 400；`preview` 为空 → 410 `{"error":"snapshot_expired"}`。
  - `POST /sessions/{id}/rewind`：`streaming` → 409 `{"error":"busy"}`；`id != sessionId` → 409 `{"error":"wrong_session"}`；body `{"id":<long>,"mode":"code_and_conversation"}`；`NoSuchElementException` → 410；成功后 `conversation = result.conversation()`，`publish("rewind", {id,mode,userText,recordCount})`，`emitContextUsage()`，返回 `{changedFiles,truncatedRecords,mode}`。
- 把 `LOCAL_UI` 的 `case "rewind"` 桩改成 `system` 消息：「回滚请在时间线的检查点上操作」。
- 回放锚点：`replayMessages(List<SessionMessage>)` 改为按下标循环，`replay_user`/`replay_assistant`/`tool_use`/`tool_result` 的 data 追加 `"record", index`；并在**处理 record i 之前**，先 `publish` 所有 `recordCount == i` 的 checkpoint（快照列表来自 `new FileHistory(workDir, targetId).getSnapshots()`，按 `recordCount` 升序）；剩余 `recordCount > messages.size()` 的在循环后补发。
- `emitContextUsage()`：`int used = ContextCompactor.currentTokens(conversation.getMessages(), null); int window = providers.get(0).resolvedContextWindow(); publish("context_usage", Map.of("used", used, "window", window));`；在 `consumeAgentEvents` 返回后（run 结束）与 rewind 成功后各调一次。

- [ ] **Step 5: 跑测试确认通过**

Run: `.\gradlew.bat test --tests "com.mewcode.remote.*"`
Expected: 全绿（新增 `RewindServiceTest` + 既有 remote 测试）。

- [ ] **Step 6: 提交**

```bash
git add src/main/java/com/mewcode/remote src/test/java/com/mewcode/remote/RewindServiceTest.java
git commit -m "feat(remote): three-mode rewind endpoints, replay anchors, context usage"
```

---

### Task 5: 跨会话全文搜索

**Files:**
- Create: `src/main/java/com/mewcode/session/SessionSearch.java`
- Modify: `src/main/java/com/mewcode/remote/RemoteServer.java`（`GET /search`）
- Test: `src/test/java/com/mewcode/session/SessionSearchTest.java`（新建）

**Interfaces:**
- Consumes: Task 2 `loadSession`、`sessionsDir`；`SessionManager.SessionMessage`。
- Produces:
  - `public record Match(String role, String snippet, int record)`
  - `public record Hit(String sessionId, String title, long mtime, List<Match> matches)`
  - `public static List<Hit> search(String workDir, String query, int limit)`
  - REST：`GET /search?q=<kw>&limit=<n>` → `{"results":[Hit...]}`

- [ ] **Step 1: 写失败的测试**

```java
@Test
void findsMatchesAcrossSessionsAndSkipsSidecars() throws Exception {
    String wd = tempDir.toString();
    SessionManager.saveMessage(wd, "s1", "user", "帮我把回滚做出来");
    SessionManager.saveMessage(wd, "s1", "assistant", "好的，先做快照");
    SessionManager.saveMessage(wd, "s2", "user", "搜索命中回滚关键字");
    SessionManager.saveUsage(wd, "s2", 1, 10, 5);

    var hits = SessionSearch.search(wd, "回滚", 50);
    assertEquals(2, hits.size());
    assertTrue(hits.stream().anyMatch(h -> h.sessionId().equals("s1")));
    assertEquals(1, hits.get(0).matches().size());
    assertEquals(0, SessionSearch.search(wd, "不存在的词", 50).size());
    assertEquals(List.of(), SessionSearch.search(wd, "", 50));
}

@Test
void snippetContainsQueryAndRecordIndex() {
    // 用 120 字长文本，断言 snippet 含关键词且长度 < 120，record 为行号
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `.\gradlew.bat test --tests "com.mewcode.session.SessionSearchTest"`
Expected: 编译失败。

- [ ] **Step 3: 实现**

- 遍历 `sessionsDir(workDir)` 下 `*.jsonl`，排除 `.usage.jsonl`；按 mtime 倒序，最多 200 个文件；单文件 > 8MB 跳过。
- 逐行 `MAPPER.readValue`（复用 `SessionManager` 的 MAPPER 或新建私有实例），下标即 `record`；`role` 与 `content` 都参与匹配（`toLowerCase(Locale.ROOT).contains(query)`），`content == null` 跳过；命中裁剪前后各 40 字，命中片段用 `【】` 包裹。
- 每个会话最多 3 条 `Match`；标题 = 第一条 user 记录内容前 60 字；`mtime` = 文件修改时间毫秒。
- query 为空/空白返回 `List.of()`；`limit` clamp 到 1..100。
- REST 路由：`q` 空 → 返回 `{"results":[]}`；`limit` 解析失败用 50。

- [ ] **Step 4: 跑测试确认通过**

Run: `.\gradlew.bat test --tests "com.mewcode.session.SessionSearchTest"`
Expected: 全绿。

- [ ] **Step 5: 提交**

```bash
git add src/main/java/com/mewcode/session/SessionSearch.java src/test/java/com/mewcode/session/SessionSearchTest.java src/main/java/com/mewcode/remote/RemoteServer.java
git commit -m "feat(session): cross-session full-text search"
```

---

### Task 6: 用量落盘与 `/usage`

**Files:**
- Modify: `src/main/java/com/mewcode/remote/RemoteServer.java`
- Test: `src/test/java/com/mewcode/remote/UsageWiringTest.java`（新建，仿 `TodoWiringTest` 的链路测法）

**Interfaces:**
- Consumes: Task 2 `saveUsage/loadUsage/UsageRecord`；现有 `AgentEvent.UsageEvent(int input, int output)`（**累计**值）。
- Produces:
  - RemoteServer 私有字段 `int usageRunInput/usageRunOutput/usageTurn`，方法 `resetUsageRun()`
  - REST：`GET /sessions/{id}/usage` → `{"turns":[{turn,input,output}],"totals":{"input":..,"output":..}}`

- [ ] **Step 1: 写失败的测试**

```java
@Test
void cumulativeUsageEventsBecomePerTurnDeltas() throws Exception {
    String wd = tempDir.toString();
    // 两次累计值：100/20 与 160/35 → 落盘应为 (100,20) 与 (60,15)
    SessionManager.saveUsage(wd, "s1", 1, 100, 20);
    SessionManager.saveUsage(wd, "s1", 2, 60, 15);
    var rows = SessionManager.loadUsage(wd, "s1");
    assertEquals(2, rows.size());
    assertEquals(160, rows.stream().mapToInt(UsageRecord::input).sum());
}
```

（delta 计算逻辑抽成 `static int usageDelta(int cumulative, int previous)` 放在 RemoteServer 包级可见，测试直接断言：`usageDelta(160,100)==60`、`usageDelta(100,0)==100`。）

- [ ] **Step 2: 跑测试确认失败**

Run: `.\gradlew.bat test --tests "com.mewcode.remote.UsageWiringTest"`
Expected: 编译失败。

- [ ] **Step 3: 实现**

- `static int usageDelta(int cumulative, int previous)` → `Math.max(0, cumulative - previous)`。
- 每处 `agentQueue = agent.run(conversation)` 之前调 `resetUsageRun()`（`RemoteServer` 内有 2 处：`/messages` 主路径与 `PROMPT` 命令路径；grep `agent.run(` 确认）。
- `consumeAgentEvents` 的 `case AgentEvent.UsageEvent e`：广播照旧；另外 `int in = usageDelta(e.inputTokens(), usageRunInput)`、`int out = usageDelta(e.outputTokens(), usageRunOutput)`；更新 `usageRunInput/usageRunOutput`，`usageTurn++`，`SessionManager.saveUsage(workDir, sessionId, usageTurn, in, out)`。
- `GET /sessions/{id}/usage`：`tp = SessionManager.loadUsage(workDir, targetId)`；返回 turns（逐条）+ totals（求和）。

- [ ] **Step 4: 跑测试确认通过**

Run: `.\gradlew.bat test --tests "com.mewcode.remote.UsageWiringTest"`
Expected: 全绿。

- [ ] **Step 5: 提交**

```bash
git add src/main/java/com/mewcode/remote/RemoteServer.java src/test/java/com/mewcode/remote/UsageWiringTest.java
git commit -m "feat(remote): persist per-turn token usage and expose totals"
```

---

### Task 7: 前端协议类型、reduce 与 API 封装

**Files:**
- Modify: `frontend/src/types/protocol.ts`
- Modify: `frontend/src/stores/reduce.ts`
- Modify: `frontend/src/lib/api.ts`
- Test: `frontend/src/stores/reduce.test.ts`（追加）、`frontend/src/lib/api.test.ts`（追加）

**Interfaces:**
- Consumes: Task 3/4/6 的线上格式。
- Produces:
  - `protocol.ts`：`EventType` 追加 `'checkpoint' | 'rewind' | 'context_usage'`；新增
    ```ts
    export interface CheckpointPayload { id: number; recordCount: number; userText: string; ts: number; files: string[] }
    export interface RewindPayload { id: number; mode: string; userText: string; recordCount: number }
    export interface ContextUsagePayload { used: number; window: number }
    export interface Checkpoint { id: number; recordCount: number; userText: string; ts: number; files: string[] }
    export interface FilePreview { path: string; status: 'modified' | 'deleted' | 'created' }
    export interface CheckpointPreview { userText: string; recordCount: number; files: FilePreview[] }
    export interface RewindResult { changedFiles: string[]; truncatedRecords: number; mode: string }
    export interface SearchMatch { role: string; snippet: string; record: number }
    export interface SearchHit { sessionId: string; title: string; mtime: number; matches: SearchMatch[] }
    export interface UsageReport { turns: { turn: number; input: number; output: number }[]; totals: { input: number; output: number } }
    ```
  - `reduce.ts`：`BlockKind` 追加 `'checkpoint'`；`Block` 追加 `checkpoint?: Checkpoint`、`record?: number`
  - `api.ts`：`listCheckpoints(sessionId)`, `previewCheckpoint(sessionId, id)`, `rewindSession(sessionId, id, mode)`, `search(q, limit?)`, `usage(sessionId)`

- [ ] **Step 1: 写失败的测试（reduce）**

```ts
it('checkpoint 事件生成检查点块并保留 id', () => {
  const s = reduceEvent(emptyStream(), env('checkpoint', { id: 3, recordCount: 7, userText: 'u', ts: 1, files: [] }));
  expect(s.blocks).toHaveLength(1);
  expect(s.blocks[0].kind).toBe('checkpoint');
  expect(s.blocks[0].checkpoint?.id).toBe(3);
});

it('rewind 丢弃该检查点之后的所有块', () => {
  let s = emptyStream();
  s = reduceEvent(s, env('checkpoint', { id: 0, recordCount: 2, userText: 'a', ts: 1, files: [] }));
  s = reduceEvent(s, env('replay_user', { text: '第二轮', record: 2 }));
  s = reduceEvent(s, env('replay_assistant', { text: '回答' }));
  s = reduceEvent(s, env('rewind', { id: 0, mode: 'code_and_conversation', userText: 'a', recordCount: 2 }));
  expect(s.blocks.filter((b) => b.kind === 'checkpoint')).toHaveLength(1);
  expect(s.blocks.some((b) => b.kind === 'user')).toBe(false);
  expect(s.blocks[s.blocks.length - 1].kind).toBe('system');
});

it('replay 帧保留 record 锚点，context_usage 不产生块', () => {
  let s = reduceEvent(emptyStream(), env('replay_user', { text: 'x', record: 5 }));
  expect(s.blocks[0].record).toBe(5);
  const before = s.blocks.length;
  s = reduceEvent(s, env('context_usage', { used: 1, window: 2 }));
  expect(s.blocks).toHaveLength(before);
});
```

- [ ] **Step 2: 写失败的测试（api）**

```ts
it('listCheckpoints / rewindSession / search 走对应路径', async () => {
  // fetch mock 断言 URL + method + body
  await api.rewindSession('s 1', 0, 'code_only');
  expect(fetchMock).toHaveBeenCalledWith('/sessions/s%201/rewind', expect.objectContaining({ method: 'POST' }));
});
```

- [ ] **Step 3: 跑测试确认失败**

Run: `cd frontend; npm test -- reduce api`
Expected: 失败（类型/分支不存在）。

- [ ] **Step 4: 实现**

- `reduce.ts`：`checkpoint` → `push(state, { kind:'checkpoint', checkpoint: { id:Number(d.id), recordCount:Number(d.recordCount), userText:String(d.userText ?? ''), ts:Number(d.ts), files:Array.isArray(d.files) ? d.files.map(String) : [] } })`。
- `rewind` → 找到 `kind==='checkpoint' && checkpoint.id === Number(d.id)` 的最后一块，截断到它（含），再 `push` 一个 `system` 块，文本 `已回退到此检查点（${modeLabel(d.mode)}）`；找不到 id → 原样返回（服务端已重放时前端可能先收到 rewind，容错）。
- `record` 锚点：`replay_user`/`replay_assistant` 的块上写 `record: typeof d.record === 'number' ? d.record : undefined`。
- `api.ts`：新增五个方法，路径用 `encodeURIComponent`，`rewindSession` 用 `POST` + JSON body `{id, mode}`。

- [ ] **Step 5: 跑测试确认通过**

Run: `cd frontend; npm test -- reduce api`
Expected: 全绿。

- [ ] **Step 6: 提交**

```bash
git add frontend/src/types/protocol.ts frontend/src/stores/reduce.ts frontend/src/lib/api.ts frontend/src/stores/reduce.test.ts frontend/src/lib/api.test.ts
git commit -m "feat(web): checkpoint/rewind/context-usage protocol, reducer and API"
```

---

### Task 8: 时间线检查点 UI（三档 + 预览确认）

**Files:**
- Create: `frontend/src/components/CheckpointMarker.tsx`、`frontend/src/components/CheckpointMarker.test.tsx`
- Modify: `frontend/src/components/Timeline.tsx`、`frontend/src/App.tsx`

**Interfaces:**
- Consumes: Task 7 的 `Checkpoint` 类型与 `api.listCheckpoints/previewCheckpoint/rewindSession`；`Timeline` 现有 props。
- Produces:
  - `CheckpointMarker({ checkpoint, onRewind, disabled })`，`onRewind(mode: 'code_and_conversation' | 'conversation_only' | 'code_only')`
  - `Timeline` 新 prop：`onRewind?: (checkpoint: Checkpoint, mode: string) => void`（默认 no-op）

- [ ] **Step 1: 写失败的测试**

```tsx
it('点击"回滚到此"展开三档', async () => {
  render(<CheckpointMarker checkpoint={cp} onRewind={fn} />);
  await user.click(screen.getByRole('button', { name: /回滚到此/ }));
  expect(screen.getByText('恢复代码和对话')).toBeInTheDocument();
  expect(screen.getByText('只恢复对话')).toBeInTheDocument();
  expect(screen.getByText('只恢复代码')).toBeInTheDocument();
});

it('选档后弹确认，确认才回调', async () => {
  const onRewind = vi.fn();
  render(<CheckpointMarker checkpoint={cp} onRewind={onRewind} />);
  await user.click(screen.getByRole('button', { name: /回滚到此/ }));
  await user.click(screen.getByText('只恢复对话'));
  expect(screen.getByText(/确认回滚/)).toBeInTheDocument();
  expect(onRewind).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: '确认' }));
  expect(onRewind).toHaveBeenCalledWith('conversation_only');
});

it('disabled 时按钮不可点', () => { /* ... */ });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd frontend; npm test -- CheckpointMarker`
Expected: 模块不存在。

- [ ] **Step 3: 实现 `CheckpointMarker`**

Mantine `Popover`（或 `Menu`）：触发器为居中细线 + `检查点 {time} · 回滚到此`；展开后四个选项（三档 + "取消"）；选档 → 内部 `confirm` 状态渲染确认区（文案含 `checkpoint.userText` 前 40 字与"文件将被还原/对话将被截断"说明）→ 确认后 `onRewind(mode)`。`disabled` 时触发器 `aria-disabled` 且不展开。

- [ ] **Step 4: 接入 Timeline 与 App**

- `Timeline`：`case 'checkpoint'` → `<CheckpointMarker checkpoint={block.checkpoint!} onRewind={props.onRewind ?? noop} disabled={props.readOnly} />`；`onRewind` 透传到 `BlockView`。
- `App.tsx`：
  - state：`const [checkpoints, setCheckpoints] = useState<Record<number, Checkpoint>>({})`。
  - `onEvent` 里 `checkpoint` → 存 map（同时 `ingestEvent`）；`context_usage` → `setContextUsage`；`rewind` → 清空 `checkpoints` 中 `id > rewind.id` 的项并 `void refreshCheckpoints()`。
  - 会话加载（history 分支）后：`const cps = await api.listCheckpoints(currentId)`；`setCheckpoints(Object.fromEntries(cps.map(c => [c.id, c])))`。若历史回放里没有 checkpoint 帧（老会话/重启后无快照），不渲染任何标记。
  - `handleRewind(cp, mode)`：先 `previewCheckpoint` 拿文件清单（失败不阻塞，确认文案降级为"文件明细不可用"）；确认后 `await api.rewindSession(currentId, cp.id, mode)`；成功后 `useStreamStore.getState().reset()` + 重新走 history 加载逻辑（抽出现有 IIFE 里的加载段为 `loadHistory(sessionId)`，供初始化和 rewind 复用）；失败 409 → `setBanner('正在生成，稍后再回滚')`，410 → `setBanner('该检查点已过期')`。

- [ ] **Step 5: 跑测试确认通过**

Run: `cd frontend; npm test -- CheckpointMarker Timeline`
Expected: 全绿。

- [ ] **Step 6: 提交**

```bash
git add frontend/src/components frontend/src/App.tsx
git commit -m "feat(web): inline checkpoint markers with three rewind modes"
```

---

### Task 9: 会话搜索 UI

**Files:**
- Create: `frontend/src/components/SearchPanel.tsx`、`frontend/src/components/SearchPanel.test.tsx`
- Modify: `frontend/src/components/Shell.tsx`、`frontend/src/App.tsx`

**Interfaces:**
- Consumes: Task 7 `api.search`、`SearchHit`。
- Produces: `SearchPanel({ onOpen }: { onOpen: (hit: SearchHit, match: SearchMatch) => void })`

- [ ] **Step 1: 写失败的测试**

```tsx
it('输入防抖后展示结果，点击回调命中', async () => {
  vi.useFakeTimers();
  const onOpen = vi.fn();
  render(<SearchPanel onOpen={onOpen} search={fakeSearch} />);
  await user.type(screen.getByPlaceholderText('搜索历史消息'), '回滚');
  await act(async () => { vi.advanceTimersByTime(300); });
  expect(await screen.findByText(/s1/)).toBeInTheDocument();
  await user.click(screen.getByText(/回滚/));
  expect(onOpen).toHaveBeenCalled();
});

it('空关键词不请求，无结果给空态', async () => { /* ... */ });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd frontend; npm test -- SearchPanel`

- [ ] **Step 3: 实现**

- 搜索框（Mantine `TextInput`，`placeholder="搜索历史消息"`），输入停顿 300ms 后调 `api.search`；请求序号 ref 防竞态（复用 `lib/seq.ts` 若合适）。
- 结果按会话分组：标题 + 会话 id 前 8 位 + 每条 match 的 `snippet`（关键词用 `<mark>` 高亮）；空态文案「没有匹配的消息」；请求失败显示错误文案，不清空已有结果。
- `onOpen(hit, match)`：`App` 里 `setCurrent(hit.sessionId)`（触发现有切会话 effect），并在切换完成后滚动到 `record` 锚点：简化实现——切换后遍历 `blocks` 找第一个 `record >= match.record` 的块，`scrollIntoView({block:'center'})` 并加 1.5s 高亮 class；找不到则只切会话并 `setBanner('已打开会话；该消息较早，请向上翻阅')`。
- `Shell.tsx`：左侧会话栏顶部渲染 `SearchPanel`。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd frontend; npm test -- SearchPanel Shell`
Expected: 全绿。

- [ ] **Step 5: 提交**

```bash
git add frontend/src/components/SearchPanel.tsx frontend/src/components/SearchPanel.test.tsx frontend/src/components/Shell.tsx frontend/src/App.tsx
git commit -m "feat(web): cross-session search panel"
```

---

### Task 10: 用量累计、上下文占用条与压缩分隔条

**Files:**
- Modify: `frontend/src/stores/ui.ts`、`frontend/src/App.tsx`、`frontend/src/components/StatusBar.tsx`、`frontend/src/components/Timeline.tsx`
- Test: `frontend/src/components/StatusBar.test.tsx`（新建）、`frontend/src/components/Timeline.test.tsx`（追加）

**Interfaces:**
- Consumes: Task 4 `context_usage`、Task 6 `GET /usage`、现有 `usage` 事件、`compact` 事件。
- Produces:
  - `ui.ts`：`usageTotals: Usage`（默认 `{input:0,output:0}`）、`contextUsage: {used:number;window:number} | null`、`setUsageTotals`、`setContextUsage`
  - `StatusBar` props 追加 `totals?: Usage`、`context?: {used:number;window:number} | null`

- [ ] **Step 1: 写失败的测试**

```tsx
it('状态栏显示本轮与累计用量', () => {
  render(<StatusBar sessionId="abcdef12" blocks={3} usage={{input:100,output:20}}
                    totals={{input:1000,output:200}} context={{used:50000,window:200000}} />);
  expect(screen.getByTestId('usage')).toHaveTextContent('本轮 ↑100 ↓20');
  expect(screen.getByText(/累计 ↑1.0k ↓200/)).toBeInTheDocument();
  expect(screen.getByTestId('context-bar')).toBeInTheDocument();
});

it('占用 ≥80% 用 warning、≥95% 用 error 色', () => { /* 断言 style/attribute */ });

it('compact 块渲染保留条数与摘要规模', () => {
  const b: Block = { id: 'b1', kind: 'compact', text: '上下文已压缩', compact: { keepCount: 6, summaryChars: 2100 } };
  render(<Timeline blocks={[b]} />);
  expect(screen.getByText(/保留 6 条/)).toBeInTheDocument();
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd frontend; npm test -- StatusBar Timeline`
Expected: props/类型不存在。

- [ ] **Step 3: 实现**

- `ui.ts` 新增字段与 setter；`App.tsx`：连接回调里 `context_usage` → `setContextUsage({used,window})`；`usage` 事件继续 `setUsage`；会话加载时 `await api.usage(currentId)` → `setUsageTotals(totals)`（404 降级为 0）；`usage` 事件到达时也把本轮值累加进 totals 的展示（以服务端 totals 为准：仅在 totals 尚未加载时用增量估算，加载后不再叠加，避免重复计数）。
- `StatusBar`：本轮文案 `本轮 ↑{in} ↓{out}`；累计 `累计 ↑{fmt} ↓{fmt}`（`fmt`：≥1e6 → `x.xM`，≥1e3 → `x.xk`，实现为模块内函数并导出供测试）。
- 占用条：Mantine `Progress`，`value = used/window*100`，`data-testid="context-bar"`，颜色 `teal/warning/error` 按 <80 / 80–95 / ≥95；`used` 或 `window` 为 0/缺省时不渲染。
- `CompactEvent` 扩展：`AgentEvent.CompactEvent` 增加字段前先看 Task 4 是否改动——若无，则本任务后端补 `summaryChars/keepCount/beforeTokens/afterTokens`（`Agent.java:274-281` 压缩调用处已能拿到 `ContextCompactor` 的返回值或前后 token 数），`EventCodec` 把新字段并入 `compact` data；`reduce.ts` 的 compact 分支把 `keepCount/summaryChars` 存进 `block.compact`；`Timeline` 的 `case 'compact'` 显示「上下文已压缩 · 保留 {n} 条 · 摘要 {m} 字」（字段缺失时退回原文案）。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd frontend; npm test -- StatusBar Timeline reduce`
Expected: 全绿。

- [ ] **Step 5: 提交**

```bash
git add frontend/src/stores/ui.ts frontend/src/App.tsx frontend/src/components/StatusBar.tsx frontend/src/components/Timeline.tsx frontend/src/components/StatusBar.test.tsx frontend/src/components/Timeline.test.tsx frontend/src/stores/reduce.ts
git commit -m "feat(web): usage totals, context pressure bar and compaction divider"
```

---

### Task 11: 文档同步与验收脚本

**Files:**
- Modify: `docs/02-protocol/events.md`、`docs/02-protocol/transport.md`、`docs/00-progress.md`
- Create: `scripts/accept-m5.ps1`

**Interfaces:**
- Consumes: 前 10 个任务的最终行为。
- Produces: 可执行验收脚本 + 协议文档与实现一致。

- [ ] **Step 1: 更新文档**

- `events.md`：新增 §「v1.4 新增事件」——`checkpoint`、`rewind`、`context_usage` 的 data 字段表；`compact` 追加字段；`replay_user/replay_assistant` 追加 `record`；协议版本号 `v1.4`。
- `transport.md`：新增 4 条 REST（checkpoints / preview / rewind / search / usage），标注 409/410 语义。
- `00-progress.md`：阶段 5 D 方向勾选 + 一行结论。

- [ ] **Step 2: 写验收脚本 `scripts/accept-m5.ps1`**

仿现有 `scripts/accept-m4.ps1`：启动 `java -jar build/libs/*.jar`（或 `dev.ps1` 同款命令）→ 取 token → HTTP 造一个临时 workDir 会话（发 2 条消息前先建快照需真实模型，脚本改为**跳过模型**部分，只验：`GET /checkpoints` 200、`GET /usage` 200、`GET /search?q=` 200、`POST /rewind` 对不存在 id 返回 410）。

- [ ] **Step 3: 跑全量测试**

Run: `.\gradlew.bat test`；`cd frontend; npm test`
Expected: 全绿。

- [ ] **Step 4: 提交**

```bash
git add docs/02-protocol docs/00-progress.md scripts/accept-m5.ps1
git commit -m "docs(protocol): v1.4 checkpoint/rewind/context_usage + accept-m5"
```

---

## 自检记录

- **Spec 覆盖**：§3.1→Task 1；§3.2→Task 2+4；§3.3→Task 3+4+7+8；§3.4→Task 5+9；§3.5→Task 2+6+7+10；§3.6→Task 10；§4→Task 11；§5 验收项 D1-1..D1-8 / D2 / D3 / D4 / C-1 分别落在 Task 8（D1）、Task 9（D2）、Task 6+10（D3）、Task 10（D4）、Task 11（C-1）。
- **类型一致性**：`Snapshot.id` 为 `long`，前端 `Checkpoint.id` 为 `number`（JSON 数字，快照量级远小于 2^53，安全）；`RewindMode.fromWire` 的线上字符串与前端 `onRewind` 传入值一致（`code_and_conversation`/`conversation_only`/`code_only`）。
- **Review Focus 对应测试**：并发回滚→Task 4 路由 409（脚本 + 手工）；压缩后回滚→AC D1-8（脚本手工步骤写在 Task 11）；重启后回滚→Task 1 持久化测试 + Task 8 手工；老会话兼容→Task 5/6 的「文件不存在返回空」断言；sidecar 污染→Task 2 `usageSidecarIsSeparateFromSessionList`。