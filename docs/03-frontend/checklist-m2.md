# 阶段 2 验收清单（checklist-m2）

> 对应 `plan-m2-electron.md` AC-E1–E10。自动项尽量落到 `desktop` 单测与 `accept-m1.ps1`；其余手工填结果。
> 阶段 1 的四条口径（刷新不丢、断网 5 秒恢复、审批断线可批、1000 条滚动）在壳里**回归一遍**，不新造指标。

## 自动部分

| # | 检查 | 命令 |
|---|---|---|
| 1 | 主进程纯函数单测 | `npm --prefix desktop test` |
| 2 | 后端全量回归 | `gradlew test --offline` |
| 3 | 前端全量回归 | `cd frontend; npx vitest run; npx tsc --noEmit` |
| 4 | 打包产物含 jre + jar + web | 检查 `desktop/release/win-unpacked/resources/{jre,mewcode.jar}` |
| 5 | 回环/鉴权/Origin/CSP | `accept-m1.ps1` 步骤 5 + 新增 Origin 用例 |

## 手工部分

### AC-E1 冷启动（≤5s）

1. 双击安装后的 exe（或 `win-unpacked/mewcode.exe`）。
2. 计时到"已连接"且能输入。
3. 结果：☐ 通过（____ 秒）/ ☐ 失败

### AC-E2 单实例

1. 已开一个窗口时再双击一次。
2. 预期：不新增窗口，已有窗口置前。
3. 结果：☐ 通过 / ☐ 失败

### AC-E3 退出干净

1. 关闭窗口 → 任务管理器看 `java.exe`。
2. 预期：5 秒内退出；无 `mewcode.jar` 残留。
3. 结果：☐ 通过 / ☐ 失败

### AC-E4 崩溃恢复

1. 任务管理器结束 java 进程。
2. 预期：弹窗"后端已退出"，点重启后恢复；打开一个历史会话可见消息。
3. 结果：☐ 通过 / ☐ 失败

### AC-E5 免装 Java

1. 临时把 `JAVA_HOME`/`PATH` 中的 Java 去掉（或改名 `D:\develop\jdk`）。
2. 启动壳。
3. 预期：仍能启动（使用 `resources/jre`）。
4. 结果：☐ 通过 / ☐ 失败

### AC-E6 壳能力

1. 托盘菜单：打开项目、重新加载、打开日志、退出。
2. 原生目录选择器切换到一个已有会话的项目；重启壳后记住上次项目。
3. 结果：☐ 通过 / ☐ 失败

### AC-E7 同一产物（浏览器回归）

1. 直接起 `java -jar build/libs/mewcode.jar --remote`，浏览器打开完整地址。
2. 跑一遍发消息/工具/审批/追问/Diff/停止/刷新。
3. 预期：与阶段 1 一致。
4. 结果：☐ 通过 / ☐ 失败

### AC-E8 安全基线

1. DevTools：`window.require` 为 undefined；`process` 不可见。
2. `fetch('http://<本机IP>:<port>/healthz')` 连接失败（只监听回环）。
3. 用非回环 `Origin` 手动发 `/events`、`/ws`，应被拒。
4. 页面响应头含 CSP。
5. 结果：☐ 通过 / ☐ 失败

### AC-E9 未知事件不崩

1. 用脚本向 `/events` 注入一条未知 `type`（可在测试里 mock）。
2. 预期：页面忽略，不白屏。
3. 结果：☐ 通过 / ☐ 失败

### AC-E10 安装包

1. NSIS 安装 → 启动 → 卸载。
2. 预期：安装目录含 `resources/jre` 与 `mewcode.jar`；卸载后无残留服务。
3. 结果：☐ 通过 / ☐ 失败

## 阶段 1 口径回归（壳内）

| 口径 | 结果 |
|---|---|
| 刷新不丢正在跑的任务 | ☐ |
| 拔网线 5 秒恢复、不重复块 | ☐ |
| 审批断线后可批、刷新后不可再点 | ☐ |
| 1000 条滚动 ≥55fps、输入框可打字 | ☐ |

## 结论

- 自动项：☐ 全绿
- 手工项：通过 ___ / 10
- 阶段 2 判定：☐ 完成 / ☐ 未完成（原因：__________）