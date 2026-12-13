# 阶段 3 计划（plan-m3-experience）

> 状态：**完成**（2026-12-13，`release29`；验收见 `checklist-m3.md`）
> 上游：`spec-visual-v1.md`（F8 工具输出流式、F1/F2 会话、N2 断线恢复）、`frontend-selection-checklist.md` §5
> 范围决定（用户 2026-12-11 拍板）：只做「体验补全四件套」——**历史持久化、工具输出流式、启动器沙箱降级、会话导出**。
> PTY 终端（F19）、待办/计划面板（F20）、多窗口/多项目并行**不在本里程碑**，留 m4，理由见 §7。

## 0. 决策（本计划新增，改动须写 ADR）

| # | 决策 | 理由 | 备选（弃） |
|---|---|---|---|
| D1 | 历史直接用现有 `.mewcode/sessions/<id>.jsonl`，不新建存储 | `SessionManager.saveMessage/loadSession/listSessions` 已在 TUI 路径使用，格式稳定；远端只做"读" | 新建 SQLite/索引（重复实现，且迁移风险） |
| D2 | 工具输出流式复用已有 `tool_output_chunk` 契约，不加协议字段 | 契约与前端 `reduce.ts` 的 `appendToolOutput` 已就绪，缺的只是产生端 | 新增 `tool_stream_*` 事件（破坏兼容） |
| D3 | 工具通过线程内上下文（`ToolOutput`）上报增量，不改 `Tool` 接口签名 | 40+ 个工具实现不动；并发批次天然按线程隔离 | 给每个工具加 `execute(args, sink)` 重载（改动面大） |
| D4 | 启动器用 `.cmd` + 退出码判定降级，不做原生 launcher | 崩溃发生在 JS 之前（`0x80000003`），只有外部进程能接住；`.cmd` 无需编译链 | 提交预编译 exe（不可复现）；VBS（杀软误报） |
| D5 | 导出走浏览器 `Blob` 下载，两端同一路径 | 壳与浏览器行为一致（N1），不新增 IPC 白名单 | Electron `showSaveDialog`（多一条 IPC + preload 改动） |

## 1. 目标与验收摘要

- **G1 重启不丢**：关掉应用再打开，侧栏仍能看到历史会话，点开能读回消息与工具结果。
- **G2 长工具不"假死"**：执行超过 10 秒的工具，卡片里持续出现输出；超时能真正中断（当前 `readAllBytes` 在 `waitFor` 之前，挂死命令会把线程永久占住）。
- **G3 沙箱按需降级**：能开沙箱的机器正常开；`0x80000003` 的机器自动重试 `--no-sandbox`，不再让用户手工加参数。
- **G4 可带走**：任意会话一键导出 Markdown（含工具调用与审批结论），便于归档/贴 issue。

## 2. 现状与差距

| 能力 | 现状 | 差距 |
|---|---|---|
| 会话列表 | `GET /sessions` 已走 `SessionManager.listSessions(workDir)`（磁盘） | 未做跨重启验收；空会话不应出现；标题/时间口径无测试锁 |
| 打开历史 | `POST /sessions/{id}/activate` 从磁盘重建对话并回放进 `SseHub` | 重启后前端默认开新会话，需验收"列表→点开→回放"整链 |
| 工具输出流式 | 契约 `tool_output_chunk` + `reduce.ts` 落块已就绪 | **无产生端**：`BashTool` 全量读完才返回；`StreamingExecutor` 不接 sink |
| 启动器 | `启动-mewcode.cmd` 固定带 `--no-sandbox` | 正常机器也被迫关沙箱；崩溃码无人接 |
| 导出 | 无 | 纯函数 + 按钮 |

## 3. 接口与模块

### 3.1 `ToolOutput`（新增，`src/main/java/com/mewcode/tool/ToolOutput.java`）

```java
public final class ToolOutput {
    public interface Sink { void chunk(String text, String stream); }
    private static final ThreadLocal<Sink> CURRENT = new ThreadLocal<>();
    public static void install(Sink sink);   // 执行前由 executor 安装
    public static void clear();              // finally 清除
    public static void emit(String text, String stream); // 无 sink 时静默丢弃
}
```

- 约定：`stream` 取 `"stdout"`（合并流）或 `"stderr"`；单块 ≤4 KB；总增量上限 256 KB（超出后丢弃并只保留最终 `tool_result`，避免刷爆 SSE 缓冲）。

### 3.2 `StreamingExecutor`（改）

在 `tool.execute(call.args())` 周围：

```java
ToolOutput.install((text, stream) -> putSafe(new AgentEvent.ToolOutputChunkEvent(call.toolId(), text, stream)));
try { result = tool.execute(call.args()); }
finally { ToolOutput.clear(); }
```

- 顺序保证：chunk 由执行线程与泵线程写入 `eventQueue`，`tool_result` 在该线程 join 之后写入 → 前端先见增量、后见终态。
- 权限拒绝/hook 拒绝/未知工具路径不产生 chunk。

### 3.3 `BashTool`（改）

- 用泵线程读 `process.getInputStream()`：每 ≥100 ms 或 ≥4 KB flush 一次到 `ToolOutput.emit`，同时拼进 `StringBuilder` 作为最终输出（截断/exit code 行为不变）。
- **修超时 bug**：先 `waitFor(timeout)`，超时 `destroyForcibly()` 后再 join 泵线程（最多 2 s）；泵线程异常不影响最终结果。
- 沙箱/`ShellResolver`/UTF-8 包装逻辑不动。

### 3.4 启动器（改 `desktop/scripts/双击这里启动-mewcode.cmd`）

```
@echo off
cd /d "%~dp0"
if /i "%MEWCODE_FORCE_SANDBOX_FAIL%"=="1" goto fallback
start "" /wait "%~dp0mewcode.exe"
set CODE=%ERRORLEVEL%
if "%CODE%"=="0" exit /b 0
if "%CODE%"=="-2147483645" goto fallback
if "%CODE%"=="2147483651" goto fallback
if "%CODE%"=="-1073741819" goto fallback
if "%CODE%"=="3221225477" goto fallback
exit /b %CODE%
:fallback
start "" "%~dp0mewcode.exe" --no-sandbox
exit /b 0
```

- 覆盖 `0x80000003`（-2147483645 / 2147483651）与 `0xC0000005`（-1073741819 / 3221225477）。
- `MEWCODE_FORCE_SANDBOX_FAIL=1` 是测试钩子：跳过首次尝试直接走降级，便于在正常机器上验证。
- `installer.nsh` 的快捷方式**保持** `--no-sandbox`（安装版不闪控制台）；自动降级只承诺便携版/`win-unpacked`，checklist 写明口径。

### 3.5 导出（新增 `frontend/src/export/markdown.ts`）

```ts
export interface ExportMeta { title?: string; exportedAt: Date; }
export function sessionToMarkdown(blocks: Block[], meta: ExportMeta): string
```

- 结构：`# 标题` → 每块按角色输出；工具卡输出 `### 工具 <name>（<status>）` + 参数/输出（单段截 10 KB，注明省略）；审批输出结论；代码围栏用 4 个反引号包裹，避免内容里的 ``` 截断。
- `Shell` 标题栏加「导出」按钮：`Blob` + `a.download`，文件名 `<title|mewcode>-yyyyMMdd-HHmm.md`。

## 4. 文件与模块

| 动作 | 文件 |
|---|---|
| 建 | `src/main/java/com/mewcode/tool/ToolOutput.java`、`src/test/java/com/mewcode/tool/ToolOutputTest.java` |
| 改 | `src/main/java/com/mewcode/agent/StreamingExecutor.java`、`src/main/java/com/mewcode/tool/impl/BashTool.java`、`src/test/java/com/mewcode/agent/StreamingExecutorTest.java`、`BashToolTest.java` |
| 改 | `desktop/scripts/双击这里启动-mewcode.cmd`、`desktop/test/launcher.test.ts` |
| 建 | `frontend/src/export/markdown.ts`、`frontend/src/export/markdown.test.ts` |
| 改 | `frontend/src/components/Shell.tsx`（导出按钮）、`src/main/java/com/mewcode/session/SessionManager.java`（仅在需要补标题/时间时） |
| 建/改 | `scripts/accept-m3.ps1`、`docs/03-frontend/checklist-m3.md`、`tasks-m3.md`、`00-progress.md`、`02-protocol/transport.md`（chunk 语义） |

## 5. 任务概览（详见 tasks-m3）

- P1 历史持久化：T1–T3（列表口径单测、跨重启回放验收、前端旧会话打开）
- P2 工具流式：T4–T7（`ToolOutput`、executor 接线、Bash 泵+超时、前端补测）
- P3 启动器：T8–T9（脚本与测试、打包产物更新）
- P4 导出：T10–T11（纯函数、按钮）
- P5 收尾：T12–T14（`accept-m3`、checklist 回填、文档/进度/提交）

## 6. 风险与回退

| 风险 | 影响 | 处置 |
|---|---|---|
| 泵线程与主线程事件交错 | 前端 chunk 出现在 `tool_result` 后 | 单测锁"chunk 先于 result"；join 后再发终态 |
| 大输出把 SSE 缓冲打满 | 重连变慢/内存涨 | 增量上限 256 KB；`EventRingBuffer` 4096 帧不变 |
| `.cmd` 退出码在不同 shell 有符号差异 | 降级不触发 | 同时匹配有/无符号两种；`MEWCODE_FORCE_SANDBOX_FAIL` 覆盖验证 |
| 导出超大输出 | 浏览器卡顿/文件巨大 | 单段截 10 KB；整份上限 5 MB，超出提示 |
| 历史文件损坏 | 打开会话失败 | `loadSession` 已有逐行容错；坏行跳过，空会话回 404 |

## 7. 不做的事（阶段 3）

- PTY 终端（F19）：需要 `pty4j`/ConPTY 原生依赖，Windows 兼容与打包成本最高，留 m4 单独立项。
- 待办/计划面板（F20）：仓库里**没有** todo 工具与计划事件，需先定工具契约，留 m4。
- 多窗口/多项目并行：Electron 多窗 + 后端多会话并行，牵动单实例/锁/端口模型，留 m4。
- 自动更新、代码签名、多平台发布、A2UI、主题编辑器、国际化。

## 8. 验收映射

| 计划项 | checklist 条目 | 验证方式 |
|---|---|---|
| 历史持久化 | AC-M3-1 | `accept-m3` 步骤 2 + 手工重启 |
| 工具流式 + 超时 | AC-M3-2 / AC-M3-3 | gradle 单测 + 手工慢命令 |
| 启动器降级 | AC-M3-4 | `launcher.test.ts` + 手工 `MEWCODE_FORCE_SANDBOX_FAIL=1` |
| 导出 | AC-M3-5 | `markdown.test.ts` + 手工下载 |
| 回归 | AC-M3-6 | 阶段 1/2 自动验收全绿（`accept-m1`/`accept-m2`） |