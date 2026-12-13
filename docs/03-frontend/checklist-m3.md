# 阶段 3 验收清单（checklist-m3）

> 配套 [spec-visual-v1.md](spec-visual-v1.md) 的 F8/F1/N2 与 [plan-m3-experience.md](plan-m3-experience.md)。
> 自动项由 `scripts/accept-m3.ps1` 覆盖；手工项按下面编号逐条做，**每条都给了可直接粘贴的话术**。
> 结果直接填最后一节表格；❌ 的项附截图 + 日志。

## 0. 自动验收（过）

```powershell
cd D:\develop\mewcode-java
pwsh -NoProfile -File scripts/accept-m3.ps1 -Release release29
```

期望：`PASS 4/4`
1. 历史：seed 会话 → `GET /sessions` 含 id → activate → history 事件数正确
2. 流式：`ToolOutputTest` + `StreamingExecutorTest` + `BashToolTest` 绿
3. 启动器：`launcher.test.ts` 绿，产物 zip 内含 `启动-mewcode.cmd`
4. 回归：`gradlew test`、前端 `vitest`、desktop `vitest` 全绿

> 2026-12-12 实跑（`release29`）：`PASS 4/4`；`accept-m1` 7/7；`accept-m2` PASS；前端 92 项、desktop 40 项、后端全量绿。
> 手工项 AC-M3-1…5 需要你在打包版上做，步骤见下。

---

## AC-M3-1 重启不丢（历史持久化）(过)

**准备**：用打包版 `release29\win-unpacked\启动-mewcode.cmd` 启动，确认工作区是 `D:\develop\mewcode-test`（或任意固定目录）。

**发给 AI 的话（第 1 轮）**：
```
记住三个词：苹果、香蕉、橘子。只回复“记住了”。
```
**再发**：
```
第二个词是什么？只回答词本身。
```

**操作**： 

1. 记下左侧会话标题（应为“记住三个词…”）。
2. 完全退出应用（关窗口；托盘也退出）。
3. 重新双击 `启动-mewcode.cmd`。

**看**：
- 重启后**自动打开最近一次对话**（不会凭空多出一个“新会话”）；
- 侧栏仍列出刚才那条会话（标题、时间、条数）；
- 点开它 → 两轮问答都在，助手回答是“香蕉”；
- 新建一个会话 → 发一句话 → 再切回旧会话 → 两条不串。

**通过标准**：重启后会话可见、可打开、内容完整、互不串流；只有点「+ 新会话」才会新增会话。

---

## AC-M3-2 工具输出流式（长命令不“假死”）（过）

**发给 AI 的话**：
```
用 Bash 工具执行下面这条命令，timeout 用 30 秒：
for i in $(seq 1 10); do echo "line $i"; sleep 1; done
执行时不要做别的事。
```

**看**：
- 工具卡出现后，**执行过程中**每隔约 1 秒多出一行 `line N`（不是等 10 秒后一次性出现）；
- 卡片状态从“执行中”变“完成”，耗时约 10 秒；
- 结束后输出完整包含 `line 1`…`line 10`，没有乱码/重复。

**通过标准**：执行中途能看到增量；终态输出完整。

---

## AC-M3-3 超时能真正中断（本次修的旧 bug）（过）

**发给 AI 的话**：

```
用 Bash 工具执行：sleep 300
timeout 参数设为 3 秒。
```

**看**：
- 约 3–5 秒内工具卡变**失败**，错误文本含 `timed out after 3s`；
- 界面不卡死，可以立刻继续发下一条消息；
- 任务管理器里没有残留的 `sleep`/`bash` 子进程（可选核对）。

**通过标准**：3–5 秒返回超时错误，应用仍可交互。

---

## AC-M3-4 启动器沙箱降级(过)

**4.1 正常机器（应直接成功，不降级）**
```powershell
cd D:\develop\mewcode-java\desktop\release29\win-unpacked
.\启动-mewcode.cmd
```
**看**：窗口正常出现；`main.log` 里没有 `--no-sandbox` 相关重试。

**4.2 强制降级（模拟 0x80000003）**
```powershell
$env:MEWCODE_FORCE_SANDBOX_FAIL = "1"
cd D:\develop\mewcode-java\desktop\release29\win-unpacked
.\启动-mewcode.cmd
Remove-Item Env:MEWCODE_FORCE_SANDBOX_FAIL
```
**看**：窗口仍能出现（说明走了 `--no-sandbox` 分支）；启动器退出码为 0；控制台无中文乱码。

**4.3 正常关窗**
关闭窗口后：启动器退出码 0，不触发二次启动（任务管理器只有一个 `mewcode.exe` 实例组）。

**通过标准**：正常路径不降级；失败路径自动降级；不重复拉起。

---

## AC-M3-5 会话导出(过)

**准备**：在 AC-M3-2 的会话里点标题栏「导出」。

**看**：
1. 桌面壳弹出**保存对话框**，默认目录是「文档」（不再是浏览器下载目录）；
2. 选一个目录保存后，界面顶部出现绿字「已导出：<完整路径>」——以这行路径为准去打开文件；
3. 打开文件：有 `# 标题`、用户消息、助手回答、`### 工具 Bash（成功）` 段、输出内容；
4. 若会话含审批，含“审批：允许/拒绝”结论；
5. 用 Typora/VS Code 打开不破版（代码围栏正常）。

> 说明（2026-12-13）：此前走 `<a download>`，写入 Chromium 下载目录；部分机器 `Downloads` 的 ACL 拒绝普通用户写入，会弹「你没有权限在此位置中保存文件」。现在改为 preload IPC → 主进程 `dialog.showSaveDialog` + `fs.writeFile`，绕开下载目录，保存失败也会把具体错误显示在页面上。

**通过标准**：文件可读、结构完整、中文不乱码，界面明确给出保存路径，且提示 3 秒后自动消失。

---

## AC-M3-6 回归（阶段 1/2 不倒退）

```powershell
pwsh -NoProfile -File scripts/accept-m1.ps1
pwsh -NoProfile -File scripts/accept-m2.ps1 -Release release29
```

**看**：两个脚本都 PASS；打包版仍能冷启动 ≤5s、单实例、退出无残留。

---

## 结果记录（填完发我）

| 项 | 结果（✅/❌） | 备注（❌ 写看到什么） |
|---|---|---|
| 0 自动验收 | ✅ | `accept-m3 -Release release29` PASS 4/4；`accept-m1` 7/7；`accept-m2` PASS |
| AC-M3-1 重启不丢 | ✅ | release29；两轮对话完全退出重开，侧栏有该会话，内容在、未串流 |
| AC-M3-2 流式输出 | ✅ | release29；`for i in $(seq 1 10)` 逐行出现，非 10 秒后一次性蹦出 |
| AC-M3-3 超时中断 | ✅ | release29；`sleep 300` + timeout 3 → 3–5 秒失败并显示 `timed out after 3s` |
| AC-M3-4 启动器降级 | ✅ | release29；4.1 正常双击直起、4.2 `MEWCODE_FORCE_SANDBOX_FAIL=1` 仍起窗（`--no-sandbox`）、4.3 无残留进程 |
| AC-M3-5 导出 | ✅ | release29；保存对话框默认文档目录，顶部显示完整路径，提示 3 秒自动消失；md 中文不乱码、含工具段与审批结论 |
| AC-M3-6 回归 | ✅ | `accept-m1` 7/7 + `accept-m2 -Release release29` PASS；打包版冷启动、单实例、退出无残留均正常 |

**结论（2026-12-13 用户独立复验，release29）**：AC-M3-1…6 全部通过，阶段 3 验收闭环；无阻塞项。
**关账复核（2026-12-13，主会话）**：`accept-m3 -Release release29` 独立复跑 PASS 4/4，产物与文档一致。


**卡住时抓三样**：截图/录屏、`%LOCALAPPDATA%\mewcode-desktop\logs\backend.log` 末 30 行、`main.log` 末 30 行（userData 被重定向时在程序目录旁，见 `checklist-m2-复验步骤.md` 的说明）。



