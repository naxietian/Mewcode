# 阶段 4 验收清单（checklist-m4）

> 上位：`spec-m4.md`（AC-M4-A1…D5）、`plan-m4-signing-todo-terminal-windows.md`
> 自动验收：`scripts/accept-m4.ps1`（6 步）。手工项按"操作 → 发给 AI 的话 → 期望"逐条复验。
> 用法：在仓库根目录 `pwsh -NoProfile -File scripts/accept-m4.ps1`；有证书机器加 `-Signature valid`。
>
> 2026-12-13 补：B1 之前"右侧是个空框"其实待办面板的空态（模型还没规划任务）；现在空态不占位，模型规划后侧栏才出现。复验时**必须以"收到真实回复"为前提**——只看到发送气泡不代表链路通（曾因 `TodoWriteTool` schema 缺外壳触发 NPE，消息被静默丢弃，SSE 只回 `LoopComplete(0)`）。
>
> 2026-12-13 第二轮补（`bd7269a6`）：① B1 真根因是系统提示只教了 `TaskCreate`、从没提 `TodoWrite`，已新增 Planning 段并写成机械条款（"列 N 步计划"⇒同一轮先调 TodoWrite、N 项）；小模型可能仍不服从，**判断方法是看该会话 jsonl 里有没有 `TodoWrite` 的 tool_call**——有 call 但面板不出现才是前端 bug；② 新增 E 段：设置窗口的 API Key 掩码。（当时的可复验产物是 `release-m4b`；**当前最终归档见 `desktop\release30\`**，打包时 app.asar 被句柄锁住 EBUSY 的处置经验见 `00-progress.md`。）

## 1. 自动验收（脚本）

| # | 检查 | 命令 | 通过标准 |
|---|---|---|---|
| 1 | 后端构建 | `gradlew.bat shadowJar` | `build/libs/mewcode.jar` ≥ 60MB |
| 2 | 后端测试 | `gradlew.bat test` | 全绿 |
| 3 | 前端质量 | `npx tsc --noEmit` + `npx vitest run` | tsc 0 错；vitest 全绿 |
| 4 | 桌面壳测试 | `cd desktop; npm test` | signing/observe/ipc 全绿 |
| 5 | 真机 SSE | 脚本自动起 jar | `/healthz` 200、`/` 200、`/events?session=未知` 404、观察路收到 `connected` 且 `sessionId` 一致 |
| 6 | 打包 | 脚本内置 env 后 `npm run dist` | 安装包 ≥ 100MB；`signing-skipped.txt` 存在（`-Signature valid` 时签名 `Valid`） |

结论：脚本最后一行 `6/6 PASS` 即自动项通过。

## 2. 手工验收（每项先准备）

准备（二选一）：
- 桌面壳（最终归档版）：解压 `desktop\release30\mewcode-0.1.0-win-unpacked.zip` 后双击 `启动-mewcode.cmd`，或安装 `desktop\release30\mewcode-0.1.0-setup.exe`（说明见 `release30\README-release30.md`）；脚本刚打出的最新构建在 `desktop\release\`；
- 纯后端：`java -jar build\libs\mewcode.jar --remote=19060`，浏览器打开日志里的 `http://127.0.0.1:PORT/?token=…`。

并准备好后端已配置的模型（`~/.mewcode/config.yaml` 的 `api_key`）。

### A 段：签名
| AC | 操作 | 发给 AI 的话 | 期望 |
|---|---|---|---|
| A1 | 无证书打包 | （脚本步 6 已覆盖） | 产物含 `signing-skipped.txt`，签名检查 `NotSigned` |
| A2 | 可选：自签证书后 `-Signature valid` | （见 signing.md） | 主程序/安装包 `Valid`（不被系统信任属预期） |
| A3 | 复跑脚本 | — | 两种模式各自 PASS |

### B 段：待办面板(过)
| AC | 操作 | 发给 AI 的话 | 期望 |
|---|---|---|---|
| B1 | 新会话发送 | `列 3 步计划，第一步开始做` | 右侧面板 3 项，第 1 项"进行中"，其余"待办"；若仍只有文字计划，先查会话 jsonl 有无 `TodoWrite` tool_call 再判 bug |
| B2 | 同一会话继续 | `把第一项标记为已完成` | 面板实时变"已完成"，计数 1/3，不刷新 |
| B3 | 刷新页面；重启应用 | — | 清单恢复，内容/状态一致 |
| B4 | 切到另一会话再切回 | — | 两个会话各自清单正确，不串 |
| B5 | 输入 `/plan` 进入**计划模式（只读）**后（不是观察窗）；输入框上方出现「计划模式（只读）」徽章 | `更新一下清单，标记第二项完成`；再让模型写计划文件并 `ExitPlanMode` | 更新成功且不弹审批；写计划文件**不再弹审批**；`ExitPlanMode` 成功后面板徽章消失、退出计划模式（release-m4d 起） |

### C 段：终端（过）

> 怎么操作：点应用右上角 **「终端」** 按钮 → 面板里出现提示符（形如 `PS D:\develop\mewcode-java> `）。
> 下面的命令都**在终端面板里输入**（不是在聊天框给 AI 发），每行敲完按 **回车**。

| AC | 你要做的（照着敲） | 应该看到 |
|---|---|---|
| C1 | 终端里输入 `echo mewcode-ok` 回车 | 下一行输出 `mewcode-ok`，光标回来等下一次输入 |
| C2 | 依次输入 `git status` 回车、`dir` 回车 | 输出有颜色；把面板横向拉宽/拉窄，长行换行跟手、不乱码 |
| C3 | **全屏程序接管测试**，二选一：<br>① 装了 vim：输入 `vim` 回车 → 屏幕变成编辑器界面 → 然后**在编辑器里**依次按 `:`、`q`、**回车** 退出（注意 `:q` 不是和 `vim` 敲在同一行）<br>② 没装 vim/less（会看到 `'vim' is not recognized`）：依次输入 `1..200 > big.txt` 回车、`cmd /c more big.txt` 回车 → 进入分页 → 按 **空格** 翻页 → 按 **q** 退出 | 全屏画面铺满面板、按键有响应（翻页/退出）；退出后提示符恢复，面板没卡死 |
| C4 | 点面板上的 **「收起」** 再点「终端」重新打开；然后正常退出应用 | 重开后**立刻看到提示符**（不再是黑屏等按键，2026-12-16 修）、看不到上次的输出；任务管理器里没有残留的 `pwsh.exe`/`powershell.exe` |
| C5 | 任务管理器结束 java 后端进程（或重启应用后端）→ 再点「终端」 | 面板提示已断开，点 **「重连」** 能恢复，不卡死 |
| C6 | 输入 `echo x > t.txt` 回车，再输入 `dir t.txt` 回车 | 工作区出现 `t.txt`；AI 会话消息里**没有**这条命令的记录（人机通道分开） |

### D 段：多窗口观察(过)
| AC | 操作 | 发给 AI 的话 | 期望 |
|---|---|---|---|
| D1 | 侧栏会话 A **右键 → 「在新窗口打开（只读）」** | 再右键另一个会话 B → 同样入口 | 新窗口显示 A 历史；输入框/审批置灰并标"只读观察" |
| D2 | 主窗口（A 活动）发送 | `你好` | 观察窗实时滚动出现新消息 |
| D3 | 主窗口切到 B | — | 观察窗仍显示 A 并标"未活动"；切回 A 恢复实时 |
| D4 | 同时开 A、B 观察窗 | — | 两窗内容各自正确；后端日志两条 SSE |
| D5 | 先关观察窗，再关主窗口 | — | 关观察窗后端不断；关主窗口后端退出、无残留 |

### E 段：设置窗口 API Key 掩码（过）
| AC | 操作 | 期望 |
|---|---|---|
| E1 | 点"设置" | `API Key` 输入框里预填 `sk-ws-****xxxx` 形态（前后明文、中间 `****`），不是空框、也不是全黑点 |
| E2 | 不改 Key 直接保存 | 不写配置，旧 Key 仍生效（发一句话能正常收到回复） |
| E3 | 在输入框里粘贴新 Key 保存 | 覆写成功；重开设置显示新 Key 的掩码；旧 Key 失效 |

## 3. 已知限制 / 说明
- A2 需要本机证书，默认走 A1 跳过路径（与阶段 2 一致）。
- **C3 的 `vim`/`less` 依赖系统安装**：这两个是交互式全屏程序，`vim` 要单独回车进入，`:q` 是在编辑器**里面**按的（`vim:q`、`less:q` 写在一行会被当成不存在的命令，报 `not recognized`）。本机没装的话按 C3 的 ② 用 `cmd /c more README.md` 验证全屏接管（空格翻页、`q` 退出）。
- 观察窗"未活动"提示：目标会话不是主窗口当前会话时显示静态提示，不自动重连主窗口总线。
- **观察窗「未活动」怎么来的**（2026-12-14）：主窗口把当前会话写进同源 `localStorage`（`mewcode.activeSession`），观察窗监听 `storage` 事件；主窗口切到别的会话就出现橙色「未活动」，切回本会话自动消失。观察窗里点会话项不再切换目标（固定在被观察会话）。
- **C4 口径**（2026-12-14，2026-12-16 补充）：收起/重开终端后看不到上次的输出是**预期行为**——面板重开等于新终端，不重放历史输出。但重开**必须立刻看到当前提示符**：服务端在复用仍存活的 PTY 时会发一次重绘触发（行数抖动 + Ctrl+L），只重绘当前屏幕，不是把历史缓冲倒回去。若重开仍是黑屏、按键后才出现提示符，说明该修复回归。
- **计划模式 ≠ 观察窗**：`/plan` 是模型侧只读模式（`CommandRegistry` 里 "Switch to plan mode (read-only)"），模型照样能调 `TodoWrite` 改清单；观察窗是**人**只读，连消息都发不出去。B5 指的是前者。
- ~~**观察窗入口发现性差**~~（2026-12-14 已补）：侧栏会话项右键现在会弹菜单，唯一菜单项是「在新窗口打开（只读）」，点它才开窗；右键本身不再直接开窗（避免误触）。
- **斜杠命令以任意文字开头/紧贴参数都可用**（2026-12-14）：`/plan更新…` 这类没空格的写法会按最长命令名前缀解析；命令文本和报错本身现在也会作为用户气泡回显，报红之后的下一条消息不再消失。
- **终端需要可写的 `%TEMP%`**：pty4j/JNA 启动时要把 `jnidispatch.dll` 解到临时目录；在受限/沙箱环境里会显示「终端 · 不可用 · Failed to create temporary file … 拒绝访问」。正常双击 `启动-mewcode.cmd` 或安装包快捷方式启动不受影响。

## 4. 执行记录（待填）
| 日期 | 执行人 | 结果 | 备注 |
|---|---|---|---|
| 2026-12-13 | lead | **6/6 PASS** | `accept-m4.ps1`（无证书路径）：jar 85MB / 后端测试绿 / 前端 121 绿 + tsc 0 错 / 桌面 50 绿 / SSE 主路+观察路+404 OK / 安装包 208MB + `signing-skipped.txt` |
| 2026-12-13 | lead | 观察窗证据 | 浏览器 `?observe=1&session=…`：显示历史、右上"只读观察"、无"＋ 新会话"/终端按钮、底部"只读观察：不能发送消息、审批或回答提问" |
| 2026-12-13 | lead | 修复轮（`bd7269a6`） | 自动项：后端测试绿（+`PromptSectionsTest` 2 项）、前端 121 绿、桌面 53 绿（+`setup-window` 3 项）、tsc 0 错、jar 89,114,440B、`release-m4b` 安装包 218,090,463B @21:04；探针确认真实提示词下首个工具调用为 `TodoWrite`。**B1–B5、C 段、D 段、E 段仍待用户手工复验**（需桌面壳实际点击/发消息） |
| 2026-12-14 | lead | B1–B4 用户 PASS（`fb081af9`） | 用户原话「B1-B4 均符合期望」；顺手补齐侧栏右键菜单（D1 入口）、更新清单措辞 |
| 2026-12-14 | lead | `/plan` 卡死修复（`release-m4d`） | 用户报 `/plan` 无反应且 ExitPlanMode 卡「执行中」。修 3 个根因：Windows 反斜杠计划路径未豁免导致写计划弹审批、ExitPlanMode 失败仍结束回合、远程模式从不恢复权限；前端另修重复工具卡与徽章。API 全链路：`permission_request=0`、计划文件 778B、`mode` plan→default、`LoopComplete turns=2`。**B5 待用户复验** |
| 2026-12-14 | lead | B1–B5 用户 PASS；命令回显修复（`release-m4e`） | 用户原话「B1-5 功能测试全部通过」。随后报 `/plan` 必须打空格、报红后下一条消息被吞：命令分支补 `replay_user` 回显 + 未知命令按最长前缀回退。打包版实测：`/plan更新…` 无 error、`mode=plan`；`/xyz` 报红后 `你好` 正常回显。**C1–C6、D1–D5、E1–E3 待复验** |
| 2026-12-14 | lead | **C 段用户 PASS**；D1/D3 修复（`release-m4i`） | 用户原话「c段都测试通过了」。D1：菜单改用 Mantine 9.9 的 `Menu.ContextMenu`（`Menu.Target` 默认 `trigger=click` 导致左键也弹菜单），现在左键只切会话、右键才弹；观察窗里会话项不可点。D3：观察窗"未活动"原来根本没实现，补 `localStorage` 会话同步 + `storage` 监听 + 橙色提示。浏览器双标签实测：右键弹菜单 ✓、左键不弹且切会话 ✓、主窗口切 B 后观察窗出现"未活动"、切回 A 消失 ✓；前端 23 文件 123 项绿、tsc 0 错。**D2/D4/D5、E1–E3 待复验** |
| 2026-12-14 | 用户 | **阶段 4 手工验收 B/C/D/E 全 PASS** | 用户原话「BCDE我均已测试完成并通过了」。D1–D5、E1–E3 全部通过；A1/A3 由 `accept-m4.ps1` 6/6 PASS 覆盖，A2 自签为可选项未做。最终产物 `desktop\release-m4i`（setup.exe 218,119,014B @17:21:20）。**阶段 4 关账** |
| 2026-12-14 | lead | **终审修复 + 验收复现 + release30 归档** | reviewer 只读终审指出「6/6 不可复现」及 6 处高优先契约漂移（connected.sessionId 断言、CSC_LINK 变量名、verify-signature 路径/参数、system 载荷字段、C4 口径与实现相反、`Ctrl+`` ` `` 无实现）+ 中低优先若干。已逐条修复并补测试。**自动验收重跑 6/6 PASS**：jar 89,143,643B、后端 415 项绿（`TerminalSmokeTest` 在无控制台环境按假设跳过）、前端 23 文件 125 项、桌面壳 54 项、真机 SSE 主路/观察路/404、安装包 218,119,812B @19:41:39。归档 `desktop\release30\`：setup.exe + win-unpacked.zip（256.41MB，272 项，含内置 JRE）+ `SHA256SUMS.txt` + `README-release30.md` |

> 打包说明：本机首次失败于 `app-builder` 重新下载 Electron（卡 20+ 分钟）与 NSIS `!tempfile` 失败；
> 已改为 `electronDist: node_modules/electron/dist` 离线复用 + `TEMP`/`TMP` 同时指向可写目录，详见 `signing.md`。
