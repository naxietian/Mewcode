# 阶段 2 计划（plan-m2-electron）

> 上游：`spec-visual-v1.md` 的 N1/N5/N7 与 AC9（Electron 部分）；`frontend-selection-checklist.md` §5 阶段 2、D1（Electron + 内置 JRE）、D10（jlink + jpackage）。
> 本阶段**只做壳**：进程管理、窗口、托盘、单实例、原生对话框、打包。不改前端组件，不改 `events.md` 的字段。
> 阶段 1 已通过：手工 AC1–AC9 全绿；`accept-m1.ps1` 7/7；前端 79 passed。
> 执行方式：主进程纯函数先写测试（Vitest + mock Electron），窗口/安装包用手工清单；每个任务一次提交。

## 0. 决策（本计划新增，改动须写 ADR）

| 决策 | 结论 | 理由 | 错了的代价 |
|---|---|---|---|
| 目录 | 仓库根新增 `desktop/`（独立 `package.json`） | 不把 Electron 依赖混进 `frontend/`；打包只取 `frontend/dist` | 无 |
| 后端形态 | spawn 现有 fat jar（`build/libs/mewcode.jar`），不嵌 JVM 进程内 | 与浏览器模式完全同一套后端；壳不碰数据面 | 无 |
| 端口 | 主进程 `net.listen(0)` 取空闲端口，再 `--remote=:port` | 避免 18888 被占；无需后端改端口逻辑 | 端口竞态极小，失败重试一次 |
| 令牌 | 后端新增 `MEWCODE_REMOTE_TOKEN` 环境变量；主进程生成 32 hex 注入 | 不靠解析 stdout；日志里仍打印完整 URL 便于排障 | 低（保留 stdout 解析作兜底） |
| 就绪判定 | 轮询 `GET /healthz`（200 即就绪），总超时 15s；同时监听子进程退出 | 比 sleep 稳；失败能立刻弹错误 | 无 |
| 工作目录 | 壳启动时选择/记住项目目录，后端 `cwd=项目目录`；会话文件按 cwd 落盘 | 与 TUI 同一套"当前项目"语义 | 不做多项目并行窗口 |
| 退出 | 窗口关闭默认**退出应用**；先 `taskkill /T`（Windows）再兜底 `kill`，5s 未退强杀 | 避免残留 java 进程占端口 | 无 |
| 托盘 | 有托盘图标与菜单（打开、重新加载、日志、退出）；关闭窗口=退出（非最小化） | 满足"托盘/单实例"要求，不引入"关闭到托盘"的歧义 | 用户若想最小化到托盘，后续加开关 |
| 单实例 | `app.requestSingleInstanceLock()`，第二实例聚焦已有窗口 | 防止两个壳抢同一项目目录 | 无 |
| 打包 | `electron-builder` 出 Windows NSIS；JRE 用 `jlink` 裁剪后作为 `extraResources` | D10 指定 jlink；`jpackage` 对 Electron 壳不再单独使用（见 §4 说明） | 包体偏大（JRE ~45–60 MB） |
| 开发模式 | `npm run dev` 用系统 Java + 现有 jar；生产用 `resources/jre/bin/java.exe` | 开发不每次打包 | 无 |
| 壳能力边界 | preload 只暴露"选目录 / 打开日志 / 后端状态 / 版本"；数据一律走 HTTP | spec N1/N5；浏览器模式必须仍可用 | 越界会把数据面拖进 IPC |

> `jpackage` 说明：D10 原意是"免装 Java"。Electron 壳下用 `jlink` 出运行时镜像即可满足；`jpackage` 面向纯 Java 桌面程序，和 Electron 二选一。此事在 `tasks-m2` Task 13 的提交信息里注明，必要时补 ADR。

## 1. 文件与接口

```
desktop/
  package.json                 # main: dist/main.js；scripts: dev/build/dist/test
  tsconfig.json
  electron-builder.yml         # appId、nsis、extraResources（jre + mewcode.jar）
  scripts/build-jre.ps1        # jdeps → jlink 裁剪运行时
  src/
    main.ts                    # app 生命周期、单实例、启动后端、开窗、退出回收
    backend.ts                 # pickPort / buildArgs / start / waitHealthy / stop
    config.ts                  # userData/config.json：最近项目、窗口几何
    window.ts                  # BrowserWindow 创建、外链拦截、window.open 处理
    tray.ts  menu.ts           # 托盘与菜单
    ipc.ts                     # 壳能力（选目录、打开日志、后端状态）
    paths.ts                   # dev/prod 资源路径（java、jar、log）
  src/preload.ts               # contextBridge：window.mewcode = { version, openProject, revealLogs, onBackendState }
  test/
    backend.test.ts            # pickPort/buildArgs/waitHealthy/stop 的纯逻辑（注入 mock child/fetch）
    config.test.ts             # 最近项目去重、上限、窗口几何默认值
```

壳与页面的唯一契约：

```ts
// 页面只多知道"自己在壳里"，数据面仍用 fetch/SSE
interface MewcodeBridge {
  version: string;
  platform: 'win32' | 'darwin' | 'linux';
  openProject(): Promise<string | null>;   // 原生目录选择器；选中后重启后端并重载窗口
  revealLogs(): void;                       // 打开后端日志所在目录
  onBackendState(cb: (s: 'starting' | 'ready' | 'crashed') => void): () => void;
}
```

页面加载：`loadURL('http://127.0.0.1:<port>/?token=<token>')`；前端已有逻辑会立即 `replaceState` 去掉 URL 里的令牌。

## 2. 任务（每任务一次提交；主进程逻辑有单测）

| # | 任务 | 失败测试先行 | 验证 |
|---|---|---|---|
| 1 | `desktop/` 脚手架 | `config.test.ts` 空壳跑通 | `npm --prefix desktop test` 绿 |
| 2 | 端口选择器 | `pickPort` 返回 1–65535，失败重试一次 | 单测 |
| 3 | 令牌生成 + 后端 env 支持 | `MEWCODE_REMOTE_TOKEN` 生效（Java 测试/手工） | `gradlew test` + 手工启动看日志 |
| 4 | 后端启动器 | `buildArgs` 含 `--remote=:port`、cwd、env；stdout/stderr 落日志 | 单测 |
| 5 | 就绪等待 | healthz 200 → ready；子进程提前退出 → 抛错；15s 超时 | 单测（mock fetch/child） |
| 6 | 退出回收 | SIGTERM → 5s → kill；Windows 走 `taskkill /T` | 单测 + 手工看无残留 java |
| 7 | 主窗口 | 尺寸/最小尺寸/标题含项目名；外链走系统浏览器；`window.open` 被拦截 | 手工 |
| 8 | 单实例 | 第二次启动聚焦第一窗口并退出 | 手工 |
| 9 | 菜单与托盘 | 打开项目、重新加载、打开日志、退出 | 手工 |
| 10 | 项目选择与记忆 | 原生目录对话框；最近 5 个项目；重启记住上次 | 单测 + 手工 |
| 11 | preload 与安全开关 | preload 暴露面仅 4 项；`contextIsolation:true`、`sandbox:true`、`nodeIntegration:false` | 单测（preload 形状）+ 手工 DevTools 检查 |
| 12 | 崩溃恢复 | java 退出 → 弹窗"后端已退出"+ 重启按钮；重启后历史会话可打开 | 手工 |
| 13 | jlink 运行时 + 打包 | `build-jre.ps1` 产出 `desktop/build/jre`；electron-builder 打包含 `jre/` 与 `mewcode.jar` | 产物检查 |
| 14 | 安装包与冷启动 | NSIS 安装→双击→首屏可交互 ≤5s；卸载无残留 | 手工计时 |
| 15 | 安全面 | 服务仍只监听 127.0.0.1；非回环 Origin 的 `/events`、`/ws` 被拒；`/` 带 CSP；未知事件类型不崩 | `accept-m1` + 新增 Origin 检查 |
| 16 | 阶段 2 验收 | `checklist-m2.md` 逐条打勾；jar+壳产物留档 | 手工清单 |

## 3. 与后端的接口约定（阶段 2 开始前确认）

1. `MEWCODE_REMOTE_TOKEN=<32hex>` → 服务端使用该令牌，不再随机生成（新增）。
2. `GET /healthz` → 200 `{ "ok": true }`（已有；就绪判定用）。
3. `--remote=:port` → 监听指定端口（已有；端口由壳选）。
4. 静态资源 `/`、`/assets/*` 与现有鉴权不变（已有）。
5. `/events`、`/ws` 增加 Origin 白名单：仅 `http://127.0.0.1:<port>` 或空 Origin（新增，N5）。
6. `/` 响应加 CSP 头（`default-src 'self'; connect-src 'self'`，允许 `data:` 图片；新增，N5）。

> 第 5/6 项是安全基线，若实现成本超预期，可先留 `Origin` 校验，CSP 作为 AC-E10 的观察项。

## 4. 不许做的事（阶段 2）

- 不把 Agent 数据（事件、会话、审批）搬进 IPC；preload 只做壳能力
- 不在壳里重写前端路由/状态；页面仍是 `frontend/dist` 的同一份产物
- 不做自动更新、代码签名、多平台安装包（Windows 优先；mac/linux 只留脚本位）
- 不做多项目并行窗口、不做终端
- 不改 `events.md` 字段；安全头/Origin 属于传输层，改 `transport.md` 即可

## 5. 验收映射（阶段 2）

| 验收 | 任务 | 口径 |
|---|---|---|
| AC-E1 冷启动 | 4,5,7,14 | 双击到首屏可交互 ≤5s（N7，目标值） |
| AC-E2 单实例 | 8 | 第二次启动不出现第二个窗口，聚焦已有窗口 |
| AC-E3 退出干净 | 6,9 | 关闭窗口后 5s 内无残留 `java.exe`/端口占用 |
| AC-E4 崩溃可恢复 | 12 | 杀后端 → 弹窗 → 一键重启 → 历史会话可打开 |
| AC-E5 免装 Java | 13,14 | 临时清空 `PATH` 中的 Java 后仍能启动（用内置 jre） |
| AC-E6 壳能力 | 9,10 | 托盘菜单四项可用；目录选择器切换项目；最近项目记忆 |
| AC-E7 同一产物 | 7,15 | 浏览器打开同一 jar 的页面仍完整可用（N1） |
| AC-E8 安全基线 | 11,15 | 回环监听、Origin 校验、CSP、`nodeIntegration:false`、`contextIsolation:true`、`sandbox:true`（N5） |
| AC-E9 未知事件 | 15 | 注入未知类型事件，页面不崩、不误渲染 |
| AC-E10 安装包 | 13,14 | NSIS 安装/卸载正常，产物内含 `jre/` 与 `mewcode.jar` |

> 与阶段 1 同一套验收口径（刷新不丢、拔网线 5 秒恢复、审批断线可批、1000 条 60fps）在壳里**回归一遍**，不新造指标。
>
> 顺便给出验收时，开发人员该怎么做，方便验收