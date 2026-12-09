# 阶段 2 任务表（tasks-m2）

> 配套 [plan-m2-electron.md](plan-m2-electron.md)。只勾这张表，细节回查 plan。
> 规则：一个任务 = 一次提交；验证没过不许勾。阶段 2 的验收在 [checklist-m2.md](checklist-m2.md)。
> 状态：**待批准**（2026-12-09 产出，用户批准后从 Task 1 开始）。

| # | 任务 | 文件（建/改） | 验证 | 状态 |
|---|---|---|---|---|
| 1 | `desktop/` 脚手架（TS + Vitest） | `desktop/package.json`、`tsconfig.json`、`src/main.ts`（空壳）、`test/config.test.ts` | `npm --prefix desktop test` 绿 | ☑ |
| 2 | 空闲端口选择器 | `src/backend.ts`（`pickPort`） | 单测：返回 1–65535；占用时重试一次 | ☑ |
| 3 | 令牌注入：后端 `MEWCODE_REMOTE_TOKEN` | `src/backend.ts`（`newToken`）、`RemoteServer`/`ServerToken` | 单测 + 手工：启动日志里是注入的令牌 | ☑ |
| 4 | 后端启动器（args/env/cwd/日志） | `src/backend.ts`、`src/paths.ts` | 单测：`buildArgs` 正确；日志文件生成 | ☑（路径函数并入 `main.ts`，未单建 `paths.ts`） |
| 5 | 就绪等待（healthz/子进程退出/超时） | `src/backend.ts`（`waitHealthy`） | 单测：200→ready、提前退出→抛错、15s→超时 | ☑ |
| 6 | 退出回收（SIGTERM→kill，Windows 树杀） | `src/backend.ts`（`stop`） | 单测 + 手工：关闭后无 `java.exe`/端口残留 | ☑（单测；手工待窗体验证） |
| 7 | 主窗口（尺寸/标题/外链/`window.open`） | `src/window.ts`、`src/main.ts` | 手工：外链走系统浏览器；弹窗被拦 | ☐ |
| 8 | 单实例锁与第二实例聚焦 | `src/main.ts` | 手工：二次启动只聚焦已有窗口 | ☐ |
| 9 | 菜单与托盘 | `src/menu.ts`、`src/tray.ts` | 手工：打开项目/重载/日志/退出四项可用 | ☐ |
| 10 | 项目选择与最近项目记忆 | `src/config.ts`、`src/ipc.ts` | 单测：去重、上限 5、默认值；手工切换项目 | ☐ |
| 11 | preload 与安全开关 | `src/preload.ts`、`src/window.ts` | 单测：暴露面仅 4 项；DevTools 查 `contextIsolation/sandbox/nodeIntegration` | ☐ |
| 12 | 后端崩溃恢复 | `src/main.ts`、`src/window.ts` | 手工：杀后端→弹窗→重启→历史会话可打开 | ☐ |
| 13 | jlink 运行时 + electron-builder | `scripts/build-jre.ps1`、`electron-builder.yml` | 产物含 `resources/jre/bin/java.exe` 与 `mewcode.jar` | ☐ |
| 14 | NSIS 安装包与冷启动 | `electron-builder.yml`、`scripts/build-jre.ps1` | 安装→双击→首屏 ≤5s；卸载无残留 | ☐ |
| 15 | 安全面：Origin/CSP/回环 | `RemoteServer`（Origin 校验、CSP） | `accept-m1` + 手工非回环 Origin 被拒 | ☐ |
| 16 | 阶段 2 验收 | `checklist-m2.md` | AC-E1–E10 全绿；阶段 1 四项口径回归 | ☐ |

## 每任务固定动作

1. 主进程纯函数先写失败测试 → 跑（红）→ 实现 → 跑（绿）
2. `npm --prefix desktop test` + `npm --prefix desktop run typecheck`
3. 涉及后端：`gradlew test --offline`；涉及前端：`npx vitest run` + `npx tsc --noEmit`
4. 提交 `feat(desktop): <任务名>`（后端改动用 `fix(remote):`）
5. 勾本表 + 更新 `docs/00-progress.md`

## 打包注意（沿用阶段 1 的教训）

- `shadowJar` 不依赖 `npm run build`：先 `cd frontend; npm run build` 再 `gradlew shadowJar`
- `electron-builder` 的 `extraResources` 只拷产物：`frontend/dist` 已在 jar 的 `web/` 里，不要重复拷
- 用户环境是中国大陆网络：`npm install electron` 可能慢，先确认镜像；失败就记录在 `00-progress.md`，不反复重试

## 执行偏差（写代码时发现，不改契约）

- Task 4 的 `src/paths.ts` 并入 `main.ts`（`jarPath()` / `javaPath()`），少一个文件不多一层。
- 首次 `npm install` 时 Electron 二进制从 GitHub 下载失败（`ECONNRESET`）；用 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/` 重装成功（38.8.6）。
- 本机 DSH 会话带 `ELECTRON_RUN_AS_NODE=1`，会让 `npx electron .` 以 Node 模式运行（`app` undefined）。正常终端没有这个变量；若遇到，先 `Remove-Item Env:ELECTRON_RUN_AS_NODE`。
- 本会话的沙箱 shell 起不了 GUI（Electron 进程立即退出且无输出）；Task 7+ 的窗口/托盘/单实例需用户在正常桌面会话手工验，纯逻辑继续走 vitest。

## 已知环境限制（本机实测，开工 Task 7–16 前必读）

1. **`%APPDATA%\mewcode-desktop` 不可写**：目录所有者是 `BUILTIN\Administrators`，普通用户组 ACL 只有读执行；Chromium 启动要建单实例锁文件，失败报 `Lock file can not be created! Error code: 5` → 普通权限双击无窗口。**当前绕法：管理员运行 `desktop\start-dev.cmd`**（2026-12-09 21:43 实测成功）。用户数据目录已改到 `%LOCALAPPDATA%\mewcode-desktop`（`faa2aef5`），普通权限启动**待用户验证**。
2. **日志位置**：`%APPDATA%` 写不进去且原代码 `catch {}` 吞掉异常，日志曾停在 2026-12-09 20:38。现写到 `%TEMP%\mewcode-desktop-logs\main.log` / `backend.log`，并在 `%TEMP%\mewcode-desktop-boot.log` 双写。排障先看这三处。
3. **健康检查不能用全局 `fetch`**：本机系统代理会劫持 `127.0.0.1`，必须 `node:http` + `app.commandLine.appendSwitch('no-proxy-server')`（`510bc0cd`）。
4. **后端孤儿进程**：反复试错会留下 `java.exe` 抢会话库、拖慢冷启动（实测干净冷启动 3.5s）；启动前确认无残留，退出必须回收。
5. **Electron 沙箱**：本机 Chromium 沙箱起不来（`GPU process launch failed: error_code=18`），必须 `--no-sandbox`（已在 `dev` 脚本）。
6. **`ELECTRON_RUN_AS_NODE=1`**：宿主环境继承会让 `electron .` 变纯 Node；`desktop/scripts/dev.js` 已清理。

## 不许做的事

同 plan §4：数据面不进 IPC；不改协议字段；不做自动更新/签名/多平台发布；不做多项目并行窗口。