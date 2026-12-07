# MewCode 可视化界面选型清单

> 依据：你提供的三条路径参考资料 + `DeepSeek-Reasonix-main-v2`（下称 **v2**）+ `DeepSeek-Reasonix-studio`（下称 **Studio**）+ 现有 `mewcode-java` 源码。
> 结论口径：所有评分以「你已有 Java TUI 内核」为前提，不从零评估。
>
> **2026-12-07 定稿**：D1 = Electron；D4 = SSE 下行 + WS 上行（v1 双通道）；D7 = 方案 A（全 CodeMirror）；D10-b = 观察项。详见 §1.5。

---

## 0. 先看清起点（这决定了清单怎么选）

你的项目不是"纯 TUI"，已经有一层可用的 Web 化底座：

| 已有资产 | 位置 | 对选型的意义 |
|---|---|---|
| Javalin 6.6.0 HTTP 服务 | `src/main/java/com/mewcode/remote/RemoteServer.java`（966 行） | REST/SSE/WS 全都已有依赖，不需要引新框架 |
| WebSocket `/ws` 广播 + 连接池 | 同上 | 双向通道已通，中断/追加输入可复用 |
| 事件模型 `AgentEvent`（sealed interface + record） | `src/main/java/com/mewcode/agent/AgentEvent.java` | 已天然是"UI 无关事件流"，只差序列化契约 |
| 单文件网页（26 KB，vanilla JS） | `src/main/resources/com/mewcode/remote/index.html` | 证明"浏览器直连 Java"这条路是通的 |
| SSE 能力 | Javalin 6.6 自带 `config.routes.sse()` + `SseClient.sendEvent(name, data, id)` | 想要带 `id`、可断线重放的事件流，不用引第三方 |

两个参考项目的壳**都是 Electron**（v2 走 `window.reasonixDesktop` preload IPC，Studio 走同源 SSE + REST）。既然 D1 定为 Electron，这层就从"不能抄"变成"可以照着搭骨架"——但有一个关键差异：**它们的壳把数据面也放进了 IPC，我们的数据面必须留在本地 HTTP**，壳只管窗口/托盘/更新/文件对话框/baseUrl 注入。

> **边界一句话：壳管"操作系统能力"，HTTP 管"Agent 数据"。** 这样同一个前端在浏览器里也能跑，Mock 开发与 Electron 分发共用一套代码。

---

## 1. 决策总览

| 维度 | 结论 | 备选 | 触发改选的条件 |
|---|---|---|---|
| D1 承载形态 | **Electron + 内置 JRE** | 纯浏览器（阶段 1 同源跑） | 只做 Windows 且包体必须 <60 MB |
| D2 前端框架 | React 19 + TS + Vite | — | — |
| D3 UI 体系 | Mantine 9 + v2 的 token 映射进 theme | — | — |
| D4 桥接协议 | SSE 下行 + WS 上行（v1 双通道） | 纯 REST + SSE | 上行延迟不可接受时 |
| D5 消息渲染 | react-markdown + 增量批渲染 | 自研增量解析 | 长会话实测掉帧 |
| D6 工具/审批卡 | schema 驱动通用卡 + 少量特例 | 每工具一卡；A2UI（后加） | 工具种类爆炸 |
| D7 代码与 Diff | CodeMirror 6 全栈（方案 A） | shiki 静态高亮（降级） | 长会话性能实测不足 |
| D8 终端 | xterm.js + PTY（后加） | 只读镜像 | 首版延后 |
| D9 状态层 | Zustand 切片 | — | — |
| D10 分发 | jlink + jpackage | GraalVM（观察项） | 体积/启动被抱怨 |

---

## 1.5 决策记录（含依据）

| 决策 | 结论 | 依据 |
|---|---|---|
| 壳 | Electron + 内置 JRE | 需要托盘、自动更新、单实例、原生文件对话框；不引入 Rust 工具链 |
| 数据面 | 本地 HTTP：Javalin 托管前端静态资源，Electron 直接 `loadURL` | 同源，SSE/REST 免 CORS；浏览器调试与打包后行为一致 |
| 下行事件 | SSE，带 `id` + `seq`，支持 `Last-Event-ID` 重放 | 自动重连、实现最省、天然可补发 |
| 上行指令 | WebSocket，**只上行** | 中断/追加输入/（后期）终端按键需要低延迟与顺序 |
| 双发规则 | **Agent 事件只走 SSE；WS 不回显事件** | 从结构上消除双发、去重与乱序问题 |
| 审批/追问回答 | REST（`POST /approvals/{id}`） | 幂等、可重试、可查询未决项 |
| 代码/Diff | 全 CodeMirror（方案 A） | 一套主题、一套字体、零额外依赖 |
| 设计 token | v2 的 token 映射进 Mantine `createTheme` | 单一真相，不做两套 CSS 变量 |
| 分发 | jlink + jpackage | 用户免装 Java |
| GraalVM | 观察项，不排期 | 当前收益不抵反射配置与构建维护成本 |

---

## 2. 逐维度清单

### D1 桌面承载形态（影响最大的一项） 我：我先不用学习新语言，tauri还在再学一门rust → **已定 Electron**（语言成本为 0，因为你本来就要写 TS；Tauri 的 Rust 面其实很小，但要装整套工具链）

**D1-a　Tauri 2 壳 + Java 本地服务（HTTP/SSE）** ✘ 已放弃
放弃理由：需要装 Rust 工具链（约 1 GB、首次编译数分钟）；包体优势又被 45 MB 的 JRE 稀释（50 MB vs 165 MB，对桌面工具不构成决定性差异）；而参考代码用不上、示例更少。

简介：Rust 壳只负责窗口、托盘、拉起 Java 进程与注入端口，UI 仍是 WebView 里的前端，连 `127.0.0.1:<随机端口>`。

- ✅ 壳体积极小（几 MB 级），内存占用低；前端可脱离壳在浏览器里开发；Java 进程可单独重启/调试
- ✅ 与你的资料里 SolonCode / ButvanAgent 的架构一致，是 Java Agent 桌面化案例最密集的方向
- ⚠️ 多一条 Rust 构建链；Windows 依赖 WebView2；sidecar 生命周期（崩溃重启、孤儿进程、端口冲突）要自己写
- ⚠️ 参考的两版源码**不能直接抄壳层**，只能抄前端

**D1-b　Electron + Java 后端** ✅ 采纳（2026-12-07）
简介：Node 主进程用 `child_process` 拉起 JAR，等健康检查通过后 `loadURL`。

- ✅ 进程管理、文件对话框、系统集成最"开箱即用"；和 v2/Studio 的工程结构一致，壳层代码可直接读
- ✅ 前端团队若熟 Node，上手最快
- ⚠️ 安装包 100 MB+、常驻内存高；Node + JVM 双运行时，崩溃面翻倍
- ⚠️ 对"一个 Java Agent"来说，Electron 的 Node 能力大部分用不上，属于付费买不需要的东西

> **落地要点（Electron 侧）**
>
> - **窗口加载本地服务**：Javalin 托管前端产物（`/` 返回 `index.html` + assets），主进程 `loadURL('http://127.0.0.1:<port>/')`。同源，SSE/REST 免 CORS，浏览器调试与安装后完全一致。
> - **主进程职责**：选空闲端口 → `spawn('java', ['-jar', ...])` 注入端口与一次性 token → 轮询 `/healthz` 就绪 → 开窗；退出时 `SIGTERM` → 超时 `kill` 兜底。
> - **四项系统能力**：单实例 `app.requestSingleInstanceLock()`；托盘 `new Tray(icon)` + 菜单（显示/退出）；自动更新 `autoUpdater`（内置）或 `electron-updater`（electron-builder 生态）；文件对话框 `dialog.showOpenDialog` 经 `contextBridge` 暴露。
> - **安全基线**：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、CSP 白名单；服务只绑 `127.0.0.1`，校验一次性 token 与 `Origin`。
> - **preload 只暴露壳能力**（选目录、更新状态、打开外链），**不代理 Agent 数据**——那是 HTTP 的事。

**D1-c　纯浏览器 / 本地 Web（无壳）** → 阶段 1 形态，与 Electron 并存（不是二选一）
简介：`mewcode web` 起 Javalin，浏览器打开 `http://127.0.0.1:port`（你现在的 `RemoteServer` 已经是这个形态）。

- ✅ 零壳成本，当天就能有可用界面；跨平台、可远程、手机也能看
- ✅ 前后端彻底解耦，是验证 UI 的最快路径，也是 Electron 版同源的开发形态
- ⚠️ 不像"桌面软件"：无托盘/无全局快捷键/文件选择受限/端口与防火墙会烦人
- ⚠️ 本地服务安全要自己兜（绑定 127.0.0.1、一次性 token、Origin 校验）

**D1-d　JavaFX 原生 GUI（Jimi 路线）** ✘ 已放弃
简介：纯 JVM，TUI 与 Desktop 共用同一入口与运行时，不引入 JS/Rust。

- ✅ 单一技术栈、单进程、`jpackage` 打包路径最短；可直接复用 Java 侧的 session/事件对象
- ⚠️ 表达力弱：CodeMirror 级编辑器、精细 Diff、虚拟滚动长列表、Markdown 渲染都要自研或找冷门库
- ⚠️ 公开的 coding-agent 桌面参考远少于 Web 路线；UI 迭代速度大概是 Web 的 1/3
- 放弃理由：已选 React + Mantine + CodeMirror，JavaFX 等于把这些全部重写一遍

**D1-e　JCEF / Swing 嵌 WebView** ✘ 已放弃
简介：在 JVM 进程内嵌 Chromium，直接加载你现有的 Web 前端。

- ✅ 单进程、无需本地端口、Web UI 全部复用
- ⚠️ JCEF 运行时 100 MB+，各平台产物差异大，启动慢、调试链路差；等于把 Electron 的缺点搬进 JVM
- 放弃理由：Electron 已经把"Web UI + 原生能力"做得更省事，JCEF 只剩"不开端口"这一个优势

> 不推荐但存在：Compose Multiplatform Desktop（Kotlin 声明式）。要重写 UI 且生态小，对纯 Java 团队性价比低。

---

### D2 前端框架

**D2-a　React 19 + TypeScript + Vite** ★推荐  tick

- ✅ 生态最全：Markdown、CodeMirror、xterm、虚拟列表、Diff 全有成熟件；两版参考都是 React，组件逻辑可直接翻译
- ✅ 招人/求助成本最低，AI 生成代码质量最高
- ⚠️ 需要状态管理纪律，否则流式高频更新会全树重渲染

---

### D3 UI 组件与样式体系

**D3-a　Mantine 9（Studio 路线）** ★推荐  tick

- ✅ 开箱即用：暗色主题、表单、弹层、通知、Tabs、图表；省掉 60% 基础组件工时
- ✅ 可访问性与键盘操作免费拿到，对"coder 工具"很重要
- ⚠️ 视觉容易"很 Mantine"，需要一层 token 覆盖才能有辨识度；包体比裸 CSS 大

**D3-b　自研 CSS + design tokens（v2 路线）**    pass

- ✅ 完全控制、零组件库依赖、主题切换精细
- ⚠️ 代价被 v2 量化了：单文件 `styles.css` 约 **1 MB**、`SettingsPanel.tsx` 约 **338 KB**、`Composer.tsx` 约 **222 KB**——可维护性已经亮红灯
- 定位：可抄它的 **token 命名与配色**，不要抄它的组织方式 —— ✅ 已定：token 作为 **Mantine theme 的变量来源**（`createTheme()` 里映射），不另起一层 CSS 变量  tick

---

### D4 前后端桥接协议（第二重要）

**D4-a　REST + SSE（事件带 id，可断线重放）** ★推荐  tick
简介：`GET /events` 走 SSE 推 Agent 事件，`POST /messages`、`POST /approvals/{id}` 走 REST。Javalin 6.6 原生支持：`config.routes.sse("/events", c -> { c.sendEvent("agent", json, eventId); c.keepAlive(); })`。

- ✅ 单向流用 SSE 最省事：浏览器自动重连、天然支持 `Last-Event-ID` 补发，正好治 Agent 长任务的断线丢事件
- ✅ 审批/追问本来就是"请求-响应"，用 REST 比在 WS 里塞 requestId 更清晰
- ⚠️ 上行要另开 POST；多路复用不如 WS（浏览器同域 6 连接上限，Studio 就是靠**一条 EventSource 复用到所有 pane** 绕开的，见 `src/port/muxclient.ts`）
- ⚠️ 中文/大 payload 没问题，但超长工具输出要分片

**D4-b　沿用现有 WebSocket `/ws`**  tick
简介：保留现有 `/ws`，但**只承担上行**——中断、追加输入、后期的终端按键。

- ✅ 代码已存在，双向、低延迟，中断/追加输入一帧发出、服务端可立即 ack
- ⚠️ 要自己实现：消息序号、断线重放、心跳、多客户端广播、背压（这些只对**下行**才是问题，而我们把下行交给了 SSE）
- 定位：✅ 已定：**下行 SSE + 上行 WS，v1 即双通道**。规则一句话：**Agent 事件只走 SSE，WS 永不回显事件**——双发、去重、乱序的问题从结构上就不存在；SSE 的 `seq` 是全局唯一顺序源  tick

---

### D5 消息流渲染

**D5-a　react-markdown + remark/rehype 插件链** ★推荐  tick

- ✅ GFM、数学公式（katex）、代码高亮、Mermaid 全有现成插件；两版参考都这么做
- ⚠️ 每个 token 全量 parse 会卡，必须做批处理：v2 用 `markdown.worker.ts` + RAF 合并，这个细节值得直接照搬
- ⚠️ 流式未闭合的 ``` 代码块要兜底，否则整段闪烁

---

### D6 工具调用 / 审批 / 计划卡片

**D6-a　schema 驱动通用卡 + 少量特例** ★推荐  tick
简介：`toolName` → 卡片渲染器注册表；默认渲染器吃 `{name, args, status, output}`，只为 Bash/Edit/Read/Write/MCP 写特例。

- ✅ 新增工具零前端改动；工具多起来不会失控
- ⚠️ 通用卡的信息密度不如专用卡，需要"展开/原始 JSON"兜底

> 审批与追问的关键不在样式而在**状态机**：`PermissionRequestEvent` / `AskUserRequestEvent` 里是 `CompletableFuture`，前端必须有 pending / answered / expired / cancelled 四态，并且断线重连后能把 pending 项恢复出来（服务端要能按 id 查询）。

---

### D7 代码查看与 Diff

**D7-a　CodeMirror 6（只读 + 可编辑两种模式）** ★推荐 tick  ✅ 采纳（方案 A）
方案 A：transcript 里的代码块也用**只读 CodeMirror 实例**，与文件查看、编辑、Diff 共用同一套主题与字体。

- ✅ 体积可控（几百 KB 级）、移动端友好、语言包全（Studio 已装 java/go/rust/sql 等）
- ✅ 可做"点击行号引用到文件""内联编辑后提交"
- ⚠️ 没有开箱的 diff 视图，要基于 `@codemirror/merge` 或自研
- ⚠️ 长会话里实例数会变多，必须配虚拟化（`@tanstack/react-virtual`），否则内存与首屏会退化

**D7-c　只读高亮（shiki / highlight.js）+ 自研 unified diff** ✘ 降级为备选
降级理由：与 CodeMirror 并存会出现两套高亮栈（主题/字体/选中行为不一致），包体也翻倍。只在方案 A 实测掉帧时作为降级路径。

- ✅ 最轻，SSR 友好，diff 只渲染片段（Studio 的 `src/ui/UnifiedDiff.tsx` 就是这条路）
- ⚠️ 大 diff（数千行）要自己做虚拟化与折叠

> 已定组合（A）：**transcript 代码块 + 文件查看 + Diff 全部 CodeMirror**，Diff 用 `@codemirror/merge`。Monaco 不引入（体积与 worker 成本对"看 diff"不值）。

---

### D8 终端(后加)

**D8-a　xterm.js + PTY 后端（pty4j）** ★（第二阶段） tick

- ✅ 事实标准；v2/Studio 都用 `@xterm/xterm` 6 + fit/web-links；能跑交互式命令、能显示进度条
- ⚠️ Java 侧要接 PTY（`pty4j` 或 JNA），Windows 上 ConPTY 有坑；输出走 SSE 要分片 + 背压
- 与 D4 的衔接：**PTY 输出=下行事件（SSE），键盘输入=上行指令（WS）**，不需要为终端另开通道

---

### D9 状态与数据层

**D9-a　Zustand 切片** ★推荐  tick

- ✅ 轻、无样板、适合高频流式更新；两版参考都在用
- ⚠️ 切片边界要提前定（session / stream / ui / approval），否则会变成全局大对象

---

### D10 打包与分发

**D10-a　jlink + jpackage（内置裁剪 JRE）** ★推荐 tick

- ✅ 用户无需装 Java；`jlink` 可把 ~300 MB JDK 裁到 ~45 MB，`jpackage` 直接出 exe/msi
- ⚠️ 每个平台各自构建；模块列表要按实际依赖试（`java.base`、`java.net.http`、`java.naming`、`jdk.crypto.ec`、Jackson/SnakeYAML 反射）；安装包需签名
- ⚠️ 与 Electron 组合时，JRE 目录作为 extraResource 一起塞进安装包，主进程按相对路径找 `java.exe`

**D10-b　GraalVM native-image** ✘ 观察项（不排期）
定位：**不写进任何里程碑**。只在以下任一条件出现时重开评估——（1）安装包体积或启动速度被用户抱怨；（2）需要"单文件绿色版"或 CLI+GUI 同一二进制。

- ✅ 启动毫秒级、体积更小、内存更低
- ⚠️ Jackson/MCP SDK/Jetty 的反射与动态代理要大量 `--initialize-at-build-time` 配置；构建慢；WebSocket 需实测
- ⚠️ 每次升级依赖都要重跑 tracing agent，属持续性维护成本，而非一次性投入

---

## 3. 两个参考项目：抄什么、别抄什么

### 直接可用  tick
| 能力 | 抄哪里 | 说明 |
|---|---|---|
| 传输分层 | Studio `src/port/` | 每个后端能力一个模块（`sse_http.ts`、`sse_subscribe.ts`、`sse_terminal.ts`、`hub.ts`），传输可替换 |
| 断线重放 | Studio `src/port/sse_subscribe.ts` + `/events/replay?lastEventId=` | 事件带 id + 服务端按游标补发，长任务必备 |
| 单连接多路复用 | Studio `src/port/muxclient.ts` | 浏览器同域 6 连接上限的解法：一条 EventSource 管所有面板 |
| Mock 层 | Studio `src/port/mock*.ts`、`fixture` | 无后端也能开发 UI，`mewcode` 侧对应"录制一份事件流回放" |
| 纯投影的装配层 | v2 `src/AppRuntime.tsx` | 210 行只做 wiring，注释明写 "no domain logic lives here" |
| 交互资产清单 | v2 `src/components` | ToolCard / ApprovalModal / AskCard / DiffView / ContextWindowRing / CommandPalette / SubagentsPanel 的功能边界可直接当需求表 |
| 终端与编辑器 | 两版都用 `@xterm/xterm` 6、Studio 用 CodeMirror 6 | 版本与插件组合已被验证 |
| 壳层组织 | v2 `desktop\electron` | 窗口/托盘/更新的目录划分可对照；**数据面不要学它的 IPC** |

### 只借鉴、别照抄
- **v2 的组件粒度**：`Composer.tsx` 222 KB、`SettingsPanel.tsx` 338 KB、`styles.css` 1 MB —— 功能表可抄，文件组织必须拆。
- **v2 的桥接层**：`src/lib/desktopHost.ts` 走 `window.reasonixDesktop` preload IPC，和 Java 后端无关，整层替换（只保留"壳能力"那一小部分）。
- **Studio 的 A2UI / 地图 / 文档预览**：能力很好，但属于"第二阶段之后"的差异化功能，首版接进来只会拖慢闭环。

### 明确不要做
- 首版就上 JavaFX 重写全部 UI；
- 首版就钻 Tauri sidecar 的 stdin/stdout；
- 把业务逻辑（会话状态机、权限判定）写进 React 组件；
- 把 1 MB 的 CSS 单文件当模板；
- 让 preload 代理 Agent 数据（数据面必须留在 HTTP，否则浏览器模式就废了）。

---

## 4. 接口缺口清单（写前端前必须先补）

对照 `AgentEvent` 与真实 UI 需求，现状缺这些事件/字段，建议一并纳入协议设计：   tick

| 缺口 | 现状 | 影响 | 建议 |
|---|---|---|---|
| 事件序号与重放 | 无 seq / 无 replay | 断线丢消息、刷新后丢上下文 | 每帧带 `seq` + `sessionId`，服务端保留环形缓冲 |
| 会话标识 | 事件里无 sessionId | 多会话/多标签 UI 无法路由 | 所有事件带 `conversationId` |
| 文件变更 | 只有 `ToolResultEvent.output` 字符串 | 无法渲染结构化 Diff | 新增 `FileChangeEvent(path, before, after, kind)` |
| 计划/待办 | 无事件 | 无法做任务清单面板 | `PlanUpdateEvent(items[])` |
| 子 Agent | 无 parent 关联 | 无法做嵌套进度 | 工具事件加 `parentToolId` |
| 工具流式输出 | 只有最终 `ToolResult` | 长命令看起来"卡住" | `ToolOutputChunkEvent(toolId, chunk)` |
| 审批生命周期 | `CompletableFuture` 无超时 | 断线后永远 pending | 服务端加超时 + `GET /approvals` 查询未决项 |
| Token 统计 | `UsageEvent` 只有 in/out；缓存命中只在 `StreamEvent.StreamEnd` | 无法做上下文环 | 合并为统一 `UsageEvent` 并下发 cache 字段 |

---

## 5. 建议落地路线

**阶段 0（3–5 天）· 协议先行**(把协议都写清楚)

1. 抽 `AgentEvent` → JSON 编码器（`type` 判别字段，避免 sealed 类型名泄漏到前端）。
2. Javalin 加 `GET /events`（SSE，带 `id`、`keepAlive`）、`POST /messages`、`POST /approvals/{id}`、`GET /approvals`，并把现有 `/ws` 收敛为"只上行"。
3. 补 §4 的会话字段与 `seq`，写一个"事件契约"快照测试（JSON 不变即通过）。

**阶段 1（2–4 周）· 浏览器跑通闭环**
会话列表 → 消息流（Markdown 增量）→ 工具卡 → 审批卡 → 追问卡 → Diff 抽屉 → 中断/重试 → 上下文用量。全程可 Mock（回放录制的 SSE），前端不需要 Java 在跑。

**阶段 2（1–2 周）· 套 Electron 壳**
主进程：选空闲端口 → `spawn` JAR（或 jpackage 产物）→ 注入端口 + 一次性 token → `/healthz` 就绪 → `loadURL('http://127.0.0.1:<port>/')`；`requestSingleInstanceLock`、托盘菜单、自动更新、原生文件对话框；退出时 SIGTERM → kill 兜底。渲染进程不需要知道壳存在。

**阶段 3 · 差异化**
真实终端（PTY）（后加）、多会话并行、子 Agent 面板、计划/待办、代码内联编辑、A2UI 富结果（后加）。

**验收口径（每阶段同一套）**：刷新页面不丢正在跑的任务；拔网线 5 秒恢复不丢事件；审批在断线后仍可在新页面批准；1000 条消息滚动 60 fps。

---

## 6. 一句话记住

> 你已经有一个"能推事件的 Java 服务"，缺的不是壳，是**协议（seq/replay/结构化 Diff）+ 一层可维护的前端**。壳选 Electron：语言成本为零、四项系统能力开箱即用；数据面留给本地 HTTP，浏览器与桌面共用同一套前端。