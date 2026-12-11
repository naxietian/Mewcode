# 阶段 3 任务表（tasks-m3）

> 配套 [plan-m3-experience.md](plan-m3-experience.md)。只勾这张表，细节回查 plan。
> 规则：一个任务 = 一次提交；验证没过不许勾。验收在 [checklist-m3.md](checklist-m3.md)。
> 范围：历史持久化、工具输出流式、启动器沙箱降级、会话导出。PTY/看板/多窗口留 m4。
> 状态：**待批准**（2026-12-11）。批准后从 T1 开始。

| # | 任务 | 文件（建/改） | 验证 | 状态 |
|---|---|---|---|---|
| 1 | 会话列表口径：标题/更新时间/消息数来自磁盘 | `SessionManager.listSessions`、`src/test/java/com/mewcode/session/SessionManagerTest.java` | 单测：两条会话按 mtime 倒序；标题取首条 user；空文件不出现 | ☑（`3d27be14`；空文件已排除） |
| 2 | 跨重启回放链路（自动） | `scripts/accept-m3.ps1`（步骤 2）、临时项目 `.mewcode/sessions/*.jsonl` | 脚本：seed 2 条消息 → 起 jar → `GET /sessions` 含该 id → `POST activate` 200 → `GET .../messages` 事件数 ≥2 | ☑（步骤 1 PASS：列表 `sessionId/title/messageCount`、activate、回放 events=2） |
| 3 | 前端：重启后点开旧会话 | `frontend/src/components/Shell.test.tsx`（如缺）、手工 | 单测：sessions 列表渲染旧会话并可点；手工见 AC-M3-1 | ☐ |
| 4 | `ToolOutput` 线程上下文 | `src/main/java/com/mewcode/tool/ToolOutput.java`、`ToolOutputTest` | 单测：install 后 emit 收到；clear 后丢弃；无 sink 不抛 | ☐ |
| 5 | Executor 接线 `tool_output_chunk` | `StreamingExecutor.java`、`StreamingExecutorTest` | 单测：假工具 emit 2 块 → 事件序列 chunk,chunk,result；拒绝路径无 chunk | ☐ |
| 6 | `BashTool` 流式泵 + 超时修复 | `BashTool.java`、`BashToolTest` | 单测：`echo a; sleep 1; echo b` 在结束前收到 ≥2 块；`sleep 30` + timeout=1 → 1–3s 返回超时且进程被杀 | ☐ |
| 7 | 前端 chunk 渲染补测 | `frontend/src/stores/reduce.test.ts`、`ToolCard`（如需） | 单测：两块 chunk 追加到同一工具卡；终态 `tool_result` 覆盖为完整输出 | ☐ |
| 8 | 启动器：正常启动 + 退出码降级 | `desktop/scripts/双击这里启动-mewcode.cmd`、`desktop/test/launcher.test.ts` | 单测：ASCII/CRLF、含 4 个退出码、`MEWCODE_FORCE_SANDBOX_FAIL` 分支；手工见 AC-M3-4 | ☐ |
| 9 | 重打包并核对启动器进包 | `desktop/electron-builder.yml`（extraFiles）、`desktop/release24/` | `7za l`/`tar -tf` 看到 `启动-mewcode.cmd`；双击启动 OK | ☐ |
| 10 | 导出 Markdown 纯函数 | `frontend/src/export/markdown.ts`、`markdown.test.ts` | 单测：用户/助手/工具/审批齐全；内容含 ``` 时不破版；空会话有标题 | ☐ |
| 11 | 导出按钮与下载 | `frontend/src/components/Shell.tsx` | 单测：点按钮触发 download（mock）；手工下载文件可读 | ☐ |
| 12 | `accept-m3.ps1` | `scripts/accept-m3.ps1` | 4 步全 PASS（历史/流式单测/启动器/导出+回归） | ☐ |
| 13 | `checklist-m3.md` 回填 | `docs/03-frontend/checklist-m3.md` | 自动项全绿；手工项结果已写 | ☐ |
| 14 | 文档与进度收口 | `02-protocol/transport.md`（chunk 语义/历史来源）、`00-progress.md`、本表 | `git status` 干净；进度「下一步」指向 m4 或合并 | ☐ |

## 每任务固定动作

1. 先写失败测试（红）→ 最小实现（绿），后端用 `gradlew.bat test --offline --tests "<类名>"`，前端 `npx vitest run <file>`。
2. 全量回归：`gradlew.bat test --offline`、`npm --prefix frontend run build`、`npm --prefix desktop test`。
3. 提交：后端 `feat(agent):` / `feat(tool):`，前端 `feat(web):`，壳 `feat(desktop):`，验收 `test(accept):`。
4. 勾本表 + 更新 `docs/00-progress.md` 的「当前阶段」。

## 关键实现提醒

- **T6 顺序**：先 `waitFor(timeout)` 再收尾，泵线程 join ≤2s；`readAllBytes` 必须删掉（它是挂死根因）。
- **T6 上限**：增量累计 256 KB 后停止 `emit`，但最终 `ToolResult` 仍是完整（按现有截断规则）。
- **T8 退出码**：`.cmd` 里 `%ERRORLEVEL%` 是有符号 32 位，必须同时匹配 `-2147483645/2147483651` 与 `-1073741819/3221225477`。
- **T9 打包**：先 `npm --prefix frontend run build` → `gradlew.bat shadowJar` → 再 `electron-builder`；asar 里 dist 必须是最新（阶段 2 踩过）。
- **T11 导出**：Electron 与浏览器都用 `Blob` + `a.download`，不新增 preload/IPC。
- **T12 脚本**：用 `pwsh -File`；不要用 Windows PowerShell 5.1（中文/UTF-8 会解析错）。

## 执行偏差（执行时填）

- （待填）