# 阶段 3 任务表（tasks-m3）

> 配套 [plan-m3-experience.md](plan-m3-experience.md)。只勾这张表，细节回查 plan。
> 规则：一个任务 = 一次提交；验证没过不许勾。验收在 [checklist-m3.md](checklist-m3.md)。
> 范围：历史持久化、工具输出流式、启动器沙箱降级、会话导出。PTY/看板/多窗口留 m4。
> 状态：**完成**（2026-12-13，`release29` 用户复验 AC-M3-1…6 全过；`accept-m3` PASS 4/4）。

| # | 任务 | 文件（建/改） | 验证 | 状态 |
|---|---|---|---|---|
| 1 | 会话列表口径：标题/更新时间/消息数来自磁盘 | `SessionManager.listSessions`、`src/test/java/com/mewcode/session/SessionManagerTest.java` | 单测：两条会话按 mtime 倒序；标题取首条 user；空文件不出现 | ☑（`3d27be14`；空文件已排除） |
| 2 | 跨重启回放链路（自动） | `scripts/accept-m3.ps1`（步骤 2）、临时项目 `.mewcode/sessions/*.jsonl` | 脚本：seed 2 条消息 → 起 jar → `GET /sessions` 含该 id → `POST activate` 200 → `GET .../messages` 事件数 ≥2 | ☑（步骤 1 PASS：列表 `sessionId/title/messageCount`、activate、回放 events=2） |
| 3 | 前端：重启后点开旧会话 | `frontend/src/components/Shell.test.tsx`（如缺）、手工 | 单测：sessions 列表渲染旧会话并可点；手工见 AC-M3-1 | ☑（Shell.test：标题渲染 + 点击切 currentId） |
| 4 | `ToolOutput` 线程上下文 | `src/main/java/com/mewcode/tool/ToolOutput.java`、`ToolOutputTest` | 单测：install 后 emit 收到；clear 后丢弃；无 sink 不抛 | ☑（5 条单测绿） |
| 5 | Executor 接线 `tool_output_chunk` | `StreamingExecutor.java`、`StreamingExecutorTest` | 单测：假工具 emit 2 块 → 事件序列 chunk,chunk,result；拒绝路径无 chunk | ☑（顺序 + finally 清理均有测试） |
| 6 | `BashTool` 流式泵 + 超时修复 | `BashTool.java`、`BashToolTest` | 单测：`echo a; sleep 1; echo b` 在结束前收到 ≥2 块；`sleep 30` + timeout=1 → 1–3s 返回超时且进程被杀 | ☑（2 块增量；`sleep 30` 1s 超时，全量回归绿） |
| 7 | 前端 chunk 渲染补测 | `frontend/src/stores/reduce.test.ts`、`ToolCard`（如需） | 单测：两块 chunk 追加到同一工具卡；终态 `tool_result` 覆盖为完整输出 | ☑（原实现覆盖而非追加，已修；ToolCard 执行中显示 `outputStream`） |
| 8 | 启动器：正常启动 + 退出码降级 | `desktop/scripts/双击这里启动-mewcode.cmd`、`desktop/test/launcher.test.ts` | 单测：ASCII/CRLF、含 4 个退出码、`MEWCODE_FORCE_SANDBOX_FAIL` 分支；手工见 AC-M3-4 | ☑（5 条测试；正常路径不带 `--no-sandbox`） |
| 9 | 重打包并核对启动器进包 | `desktop/electron-builder.yml`（extraFiles）、`desktop/release24/` | `7za l`/`tar -tf` 看到 `启动-mewcode.cmd`；双击启动 OK | ☑（release24 setup 213,698,271B、zip 259,954,888B、启动器 621B） |
| 10 | 导出 Markdown 纯函数 | `frontend/src/export/markdown.ts`、`markdown.test.ts` | 单测：用户/助手/工具/审批齐全；内容含 ``` 时不破版；空会话有标题 | ☑（5 条测试） |
| 11 | 导出按钮与下载 | `frontend/src/components/Shell.tsx` | 单测：点按钮触发 download（mock）；手工下载文件可读 | ☑（按钮回调 + download/filename 测试；手工见 AC-M3-5） |
| 12 | `accept-m3.ps1` | `scripts/accept-m3.ps1` | 4 步全 PASS（历史/流式单测/启动器/导出+回归） | ☑（release24：PASS 4/4） |
| 13 | `checklist-m3.md` 回填 | `docs/03-frontend/checklist-m3.md` | 自动项全绿；手工项结果已写 | ☑（自动项已回填；手工 AC-M3-1…5 待用户） |
| 14 | 文档与进度收口 | `02-protocol/transport.md`（chunk 语义/历史来源）、`00-progress.md`、本表 | `git status` 干净；进度「下一步」指向 m4 或合并 | ☑ |

## 追加（2026-12-11 ~ 12-13 验收反馈，计划外）

| # | 事项 | 文件 | 验证 | 状态 |
|---|---|---|---|---|
| A1 | 会话名显示时间戳 / 空会话 activate 404 / 新建会话不刷新 / 发送乐观上屏 | `RemoteServer`（`sessionList`、`activate`）、`App.tsx`、`Shell.tsx` | `accept-m3` + 手工：新建会话能发消息、列表出现 | ☑（`251663c6`，release25） |
| A2 | AC-M3-1"发一次显示两次"：去掉前端本地回显，只认服务端 `replay_user` | `App.tsx` | 手工：发一次只出现一条；刷新后仍在 | ☑（`08b45b0b`，release26） |
| A3 | 每次重启自动新建会话 → 启动复用最近一条历史会话 | `RemoteServer.run()` | 手工：重启后自动打开最近对话，不产生空会话 | ☑（`d04ef268`，release27） |
| A4 | AC-M3-5 导出失败（Downloads ACL）→ 主进程 `dialog.showSaveDialog` + `fs.writeFile`，页面显示完整路径 | `desktop/src/ipc.ts`、`preload.ts`、`App.tsx`、`export/download.ts` | 手工：保存到文档目录成功并显示路径 | ☑（`ace17517`，release28） |
| A5 | 导出成功提示 3 秒自动消失 | `frontend/src/lib/flash.ts`、`App.tsx` | 手工：提示 3 秒消失；失败提示常驻 | ☑（`3b355ac5`，release29） |
| A6 | 文档：`config.yaml` 与 `config.json`、目录回退各自的作用写清楚 | `docs/` | 阅读 | ☑（`9d5f60af`） |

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

- **T6 是修 bug，不只是加流式**：旧实现先 `readAllBytes()` 再 `waitFor(timeout)`，`sleep 30` + timeout=1 会永久挂在读流上（`BashToolTest.timeoutKillsHungCommandInsteadOfBlockingForever` 锁住）。现改为泵线程 + 先 `waitFor`，超时 `destroyForcibly` 后 join ≤2s。
- **T7 前端原实现是"覆盖"不是"追加"**：`reduce.ts` 的 `tool_output_chunk` 直接把 `outputStream` 赋成当前块，执行中只看得到最后一块；已改为累加，`tool_result` 到达时清空 `outputStream` 落终态。
- **T9 重打了一次 release24**：首次打包在 T9 完成时还没有导出功能（T10/T11 在后），最终产物为 `setup 213,699,485B`、`portable zip 259,955,827B`。
- **T12 未新增验收步骤**：原定 4 步已覆盖历史/流式/启动器/回归，直接跑通，没有为凑数加步骤。
- **回归**：`accept-m1` 7/7（前端 **92** 项、1000 块 792ms）；`accept-m2 -Release release24` PASS（desktop **40** 项、单实例/启动器/产物结构全过）；后端全量绿。
- **验收管道坑**：`pwsh -File xxx.ps1 | Select-Object -Last N` 在脚本退出后可能因管道句柄挂住（本次卡了 10 分钟）；跑验收直接执行脚本、不要再接管道。
- **关账复核（2026-12-13）**：`accept-m3 -Release release29` 由主会话独立复跑 **PASS 4/4**；最终产物 `release29`：setup 213,700,145B、portable zip 259,956,566B；`tasks-m3` T1–T14 + A1–A6 全部 ☑。