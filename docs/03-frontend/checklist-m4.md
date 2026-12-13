# 阶段 4 验收清单（checklist-m4）

> 上位：`spec-m4.md`（AC-M4-A1…D5）、`plan-m4-signing-todo-terminal-windows.md`
> 自动验收：`scripts/accept-m4.ps1`（6 步）。手工项按"操作 → 发给 AI 的话 → 期望"逐条复验。
> 用法：在仓库根目录 `pwsh -NoProfile -File scripts/accept-m4.ps1`；有证书机器加 `-Signature valid`。
>
> 2026-12-13 补：B1 之前"右侧是个空框"其实待办面板的空态（模型还没规划任务）；现在空态不占位，模型规划后侧栏才出现。复验时**必须以"收到真实回复"为前提**——只看到发送气泡不代表链路通（曾因 `TodoWriteTool` schema 缺外壳触发 NPE，消息被静默丢弃，SSE 只回 `LoopComplete(0)`）。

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

准备：`java -jar build\libs\mewcode.jar --remote=19060`，浏览器打开日志里的 `http://127.0.0.1:PORT/?token=…`；
并准备好后端已配置的模型（`~/.mewcode/config.yaml` 的 `api_key`）。

### A 段：签名
| AC | 操作 | 发给 AI 的话 | 期望 |
|---|---|---|---|
| A1 | 无证书打包 | （脚本步 6 已覆盖） | 产物含 `signing-skipped.txt`，签名检查 `NotSigned` |
| A2 | 可选：自签证书后 `-Signature valid` | （见 signing.md） | 主程序/安装包 `Valid`（不被系统信任属预期） |
| A3 | 复跑脚本 | — | 两种模式各自 PASS |

### B 段：待办面板
| AC | 操作 | 发给 AI 的话 | 期望 |
|---|---|---|---|
| B1 | 新会话发送 | `列 3 步计划，第一步开始做` | 右侧面板 3 项，第 1 项"进行中"，其余"待办" |
| B2 | 同一会话继续 | `把第一项标记为已完成` | 面板实时变"已完成"，计数 1/3，不刷新 |
| B3 | 刷新页面；重启应用 | — | 清单恢复，内容/状态一致 |
| B4 | 切到另一会话再切回 | — | 两个会话各自清单正确，不串 |
| B5 | 切"只读观察"模式后 | `更新一下清单，标记第二项完成` | 更新成功，且不弹审批 |

### C 段：终端
| AC | 操作 | 发给 AI 的话 | 期望 |
|---|---|---|---|
| C1 | 点"终端" | （在终端里）`echo mewcode-ok` | 输出 mewcode-ok，光标正常 |
| C2 | 终端里 | `git status` / `dir` | 彩色输出正常；拉宽换行跟随 |
| C3 | 终端里 | `vim`（或 `less`）后 `:q` | 全屏接管与退出正常 |
| C4 | 关面板再打开；退出应用 | — | 重开见上次输出；任务管理器无残留 shell |
| C5 | 重启后端后开终端 | — | 提示断开，可重连，不卡死 |
| C6 | 终端执行 | `echo x > t.txt` | 项目目录出现 t.txt；AI 会话里没有这条命令记录 |

### D 段：多窗口观察
| AC | 操作 | 发给 AI 的话 | 期望 |
|---|---|---|---|
| D1 | 会话 A 右键 → "在新窗口打开" | — | 新窗口显示 A 历史；输入框/审批置灰并标"只读观察" |
| D2 | 主窗口（A 活动）发送 | `你好` | 观察窗实时滚动出现新消息 |
| D3 | 主窗口切到 B | — | 观察窗仍显示 A 并标"未活动"；切回 A 恢复实时 |
| D4 | 同时开 A、B 观察窗 | — | 两窗内容各自正确；后端日志两条 SSE |
| D5 | 先关观察窗，再关主窗口 | — | 关观察窗后端不断；关主窗口后端退出、无残留 |

## 3. 已知限制 / 说明
- A2 需要本机证书，默认走 A1 跳过路径（与阶段 2 一致）。
- 终端 C3 的 `vim` 依赖系统安装；没有则用 `less` 代替（同样验证全屏）。
- 观察窗"未活动"提示：目标会话不是主窗口当前会话时显示静态提示，不自动重连主窗口总线。

## 4. 执行记录（待填）
| 日期 | 执行人 | 结果 | 备注 |
|---|---|---|---|
| 2026-12-13 | lead | **6/6 PASS** | `accept-m4.ps1`（无证书路径）：jar 85MB / 后端测试绿 / 前端 121 绿 + tsc 0 错 / 桌面 50 绿 / SSE 主路+观察路+404 OK / 安装包 208MB + `signing-skipped.txt` |
| 2026-12-13 | lead | 观察窗证据 | 浏览器 `?observe=1&session=…`：显示历史、右上"只读观察"、无"＋ 新会话"/终端按钮、底部"只读观察：不能发送消息、审批或回答提问" |

> 打包说明：本机首次失败于 `app-builder` 重新下载 Electron（卡 20+ 分钟）与 NSIS `!tempfile` 失败；
> 已改为 `electronDist: node_modules/electron/dist` 离线复用 + `TEMP`/`TMP` 同时指向可写目录，详见 `signing.md`。
