# MewCode TUI 使用说明书

> 适用版本：当前 `main`（Java 21 构建）。终端版 = `com.mewcode.MewCode` 默认入口；
> 同一份后端还带一个 Web 前端（`--remote`）。
> 本文按源码逐条核对过，涉及行为的行号随时可能漂移，以源码为准。

---

## 0. 一句话结论（怎么开）

在 **PowerShell / Windows Terminal** 里：

```powershell
cd D:\develop\mewcode-java
.\dev.ps1                # 先 gradlew shadowJar，再在“当前控制台”里启动 TUI
.\dev.ps1 -SkipBuild     # 已有最新 jar，秒开
.\dev.ps1 -BuildOnly     # 只构建不启动
.\dev.ps1 -Test          # 只跑测试
```

IDEA 里用**底部的 Terminal 标签**执行同样命令即可；用 Run 窗口（Gradle 的 `mewcode-java [run]`）不行，见 §9.2。

---

## 1. 启动方式与命令行参数

`src/main/java/com/mewcode/MewCode.java:50-99` 解析参数：

| 参数 | 作用 |
| --- | --- |
| `-p "<prompt>"` / `-p=<prompt>` | 非交互打印模式（跑一轮就退出），不进入 TUI |
| `--output-format text\|stream-json` | 配合 `-p`；`stream-json` 每事件一行 JSON |
| `--remote[=addr]` | 启动 Web 服务（前端 + 后端），默认 `:18888` |
| `--teammate <id>` | 内部用：以 teammate 身份加入团队会话 |
| 其他任意参数 | 被当作**配置文件路径**，不是命令行选项 |

**没有 `--help`。** 传了会得到 `Configuration error: Config file not found: --help`。

`dev.ps1` 的开关：

| 开关 | 含义 |
| --- | --- |
| `-Test` | 只执行 `gradlew test` |
| `-BuildOnly` | 只执行 `gradlew shadowJar` |
| `-SkipBuild` | 跳过构建直接 `java -jar` |
| `-Java <path>` | 指定 JDK（等价于 `MEWCODE_JAVA`） |
| 其余参数 | 原样透传给程序，如 `.\dev.ps1 --remote` |

### 1.1 Java 要求

必须是 **JDK 21**（toolchain 21）。`dev.ps1` 的搜索顺序：

1. `-Java <path>` / `$env:MEWCODE_JAVA`
2. `$env:JAVA_HOME`
3. `PATH` 里的 `java`
4. 常见安装目录（`~\.jdks`、`Program Files` 各厂商、`D:\develop` 等）

优先挑**正好 21** 的；同层没有 21 才取最接近的 21+。所以「`JAVA_HOME` 指向 17、`PATH` 上有 21」时仍能启动；但若 `JAVA_HOME=17` 而无 21，会报「未找到 Java 21. 请设置 JAVA_HOME 或 PATH 指向 …」。

### 1.2 配置文件的查找顺序

`src/main/java/com/mewcode/config/ConfigLoader.java:34-38`：

1. 命令行显式给的路径 → 只读这一个文件；
2. 否则**依次合并**：`~/.mewcode/config.yaml` → `<工作目录>/.mewcode/config.yaml` → `<工作目录>/.mewcode/config.local.yaml`（后者覆盖前者）。

都没有就报 `No config file found. Expected .mewcode/config.yaml in project or ~/.mewcode/config.yaml`。

`config.yaml` 关键字段：

```yaml
providers:
  - name: deepseek
    protocol: openai-compat          # anthropic | openai | openai-compat
    base_url: https://.../compatible-mode/v1
    api_key: "sk-..."
    model: deepseek-v4.1-flash-1017
    max_output_tokens: 32768
    context_window: 1048576
permission_mode: default             # default | accept-edits | plan | bypass
mcp_servers:
  - name: context7
    command: npx
    args: ["-y", "@upstash/context7-mcp"]
enable_coordinator_mode: false       # true 时 Team 的 Lead 只能调度、不能写代码
```

> `.mewcode/` 整个目录都在 `.gitignore` 里（里面是明文 key），不要提交。

---

## 2. 界面构成

```
 /\_/\            VERSION 1.0.0
( o.o )           deepseek-v4.1-flash-1017
 > ^ <            D:\develop\mewcode-java
                                                  ← banner（模型 + 工作目录）
 ┌ 对话区（可滚动） ────────────────────────────┐
 │ ⏺ 你好                                       │
 └──────────────────────────────────────────────┘
 ┌ Send a message... ───────────────────────────┐   ← 输入框
 └──────────────────────────────────────────────┘
  default                              deepseek-v4.1-flash-1017   ← 底栏
```

- **底栏左侧**：权限模式 `default` / `accept-edits` / `plan` / `YOLO`；非 default 时带 `(shift+tab)` 提示；有 teammate 在跑时追加 `· N teammates`。
- **底栏右侧**：当前模型；MCP 连接中显示 `MCP connecting…`。
- 命令/文件菜单展开时，输入框上方最多再挤出 8 行候选项。

---

## 3. 键盘

| 按键 | 行为 |
| --- | --- |
| `Enter` | 发送 |
| `Ctrl+J` | 换行而不发送（多行输入） |
| `Tab` | 插入 4 个空格 |
| `↑` / `↓` | 提示历史（`~/.mewcode/prompt_history.jsonl`） |
| `PgUp` / `PgDn`、鼠标滚轮 | 滚动对话区（滚轮每次 3 行） |
| `Ctrl+O` | 折叠 / 展开工具调用块、子代理输出 |
| `Shift+Tab` | 循环切换权限模式：default → accept-edits → plan → YOLO → default（仅空闲时） |
| `Esc` | 流式输出中：把进行中的 agent 移到后台（"Agent moved to background…"），你可以继续输入 |
| `Ctrl+C` | 空闲时：退出（先保存半截回答）；流式/弹窗中：当作拒绝 |
| `/` | 打开斜杠命令菜单（边打边过滤，`↑↓` 选择，`Enter` 执行，`Tab` 补全，`Esc` 关闭） |
| `@` | 打开文件提及菜单（`↑↓` 选择，`Enter`/`Tab` 补全为 `@path `，`Esc` 关闭） |

---

## 4. 斜杠命令

内建 13 个（`src/main/java/com/mewcode/command/CommandRegistry.java`）：

| 命令 | 别名 | 作用 |
| --- | --- | --- |
| `/help [cmd]` | `/h` `/ ?` | 列出命令；带参数看单条详情 |
| `/status` | `/s` | 模式、token 进/出、启用工具数、记忆数、模型、工作目录 |
| `/plan` | `/p` | 进入计划模式（见 §6） |
| `/compact` | `/c` | 立即压缩上下文，腾出窗口 |
| `/clear` | | 清空对话并开新会话（屏幕重置、token 计数归零） |
| `/resume` | `/r` | 打开会话选择器（见 §7.1） |
| `/rewind` | | 回到某个文件快照（见 §7.3） |
| `/session [list\|info]` | | 当前会话信息 / 会话列表 |
| `/memory [list\|clear]` | | 查看或清空自动记忆 |
| `/mcp` | | MCP 服务器状态 |
| `/skills [reload]` | | 列出技能；`reload` 重新扫描 |
| `/review [附加关注点]` | | 生成「审查当前 git diff（逻辑/安全/性能/风格）」的提示并发送 |
| `/sandbox` | | 沙箱状态；`1` 沙箱+自动放行，`2` 沙箱+常规权限，`3` 关闭。平台不支持时提示「沙箱功能不可用（当前平台不支持或 bwrap/sandbox-exec 未安装）」 |

**自定义命令**：`~/.mewcode/commands/` 与 `<工作目录>/.mewcode/commands/` 下的 `.md`，
文件名即命令名，子目录用 `:` 连接（`commands/git/log.md` → `/git:log`）。
frontmatter 支持 `description` / `argument-hint` / `aliases`，正文即注入的提示，`$ARGUMENTS` 之类由正文自行处理。

退出没有 `/exit`，用 `Ctrl+C`。

---

## 5. 权限系统

`src/main/java/com/mewcode/permission/PermissionMode.java`：

| 模式 | 读 | 写文件 | 执行命令 |
| --- | --- | --- | --- |
| `default` | 自动 | 询问 | 询问 |
| `accept-edits` | 自动 | 自动 | 询问 |
| `plan` | 自动 | 只允许写计划文件 | 询问 |
| `bypass`（底栏显示 `YOLO`） | 自动 | 自动 | 自动 |

每次询问弹出三选项（`MewCodeModel.java:146`）：

```
  Yes
  Yes, and don't ask again for this pattern
  No
```

- `↑↓` 移动，`Enter` 确认，`Esc` 直接拒绝；
- 光标停在 **No** 上时**直接打字**，输入的内容会作为反馈交给模型（"不要用 rm，改用删除前先备份"），这比单纯拒绝有用得多。

---

## 6. 计划模式（Plan）

1. `/plan`（或 `Shift+Tab` 切到 plan）→ 提示 `Entered Plan mode. Plan file: <工作目录>/.mewcode/plans/<slug>.md`。
2. 此模式下模型只能读代码、只能改那份计划文件，其它写入/命令都要你点头。
3. 计划写完，模型调用 `exit_plan_mode` → 弹出审批框（`PlanApprovalDialog`）：

   | 选项 | 后续 |
   | --- | --- |
   | Yes, enter YOLO mode (auto-approve all) | 按计划执行，全程不打断（bypass） |
   | Yes, manually approve edits | 按计划执行，但每次写文件仍询问 |
   | Tell MewCode what to change | 拒绝并把你写的意见发回去，继续改计划 |

4. 计划文件是普通 Markdown，可以自己开编辑器改，也可以事后当文档留档。

---

## 7. 会话、上下文、回滚

### 7.1 会话

- 会话落在 `<工作目录>/.mewcode/sessions/<时间戳>-<hex>.jsonl`，一轮一轮追加。
- `/resume` → 会话选择器：**直接打字即搜索**，`j/k` 移动，`Enter` 恢复，`Esc` 取消；没结果显示 `No sessions found.`。
- `/clear` 开新会话（旧文件仍在，随时可 `/resume` 回来）。

### 7.2 上下文压缩

- 接近 `context_window` 时自动压缩（保留最近若干轮 + 摘要）；`/compact` 可手动触发。
- 压缩失败会打印 `Compact failed: …`，通常意味着当时网络/模型不可用，重试即可。

### 7.3 回滚（rewind）

- 每轮写文件前都会打文件快照；`/rewind` 列出快照 → 选择要回到的那一步 → 选择恢复哪些文件。
- 没有快照时提示 `No checkpoints to rewind to.`。
- 它只回滚**文件**，不回滚对话历史；要连对话一起退，用 `/resume` 回到早先会话。

---

## 8. 扩展点

| 能力 | 放哪里 | 说明 |
| --- | --- | --- |
| 技能 Skill | `~/.mewcode/skills/<name>/SKILL.md`、`<工作目录>/.mewcode/skills/<name>/SKILL.md` | 带 frontmatter（name/description）；启动时注册成 `/<name>` 命令，`/skills reload` 重扫 |
| 自定义命令 | `~/.mewcode/commands/**.md`、`<工作目录>/.mewcode/commands/**.md` | 见 §4 |
| MCP | `config.yaml` 的 `mcp_servers` | stdio（`command`+`args`）或 HTTP（`url`，可配 `transport: sse`）。启动时并行连接，失败只警告不阻塞 |
| 自动记忆 | `/memory` | 会话中沉淀的偏好/事实，`clear` 清空 |
| 权限白名单 | `config.yaml` | 配合 `accept-edits` 使用 |

MCP 服务器超时（默认 60s）常见于 `npx` 首次下载包：表现为
`MCP error: MCP server 'xxx': TimeoutException: Did not observe any item or terminal signal within 60000ms`，
不影响 TUI 使用，装好包后重启即可。

---

## 9. 故障排查

### 9.1 `HTTP 403 … access_denied`

```
⏺ Network error: HTTP 403: {"error":{"message":"Workspace endpoint access denied.",
   "type":"access_denied","code":"access_denied"}}
```

403 是**端点拒绝了这把 key**，不是网络问题、也不是模型名写错。排查顺序：

1. `api_key` 与 `base_url` 是否属于同一套账号？
   - 工作空间版 key（`sk-ws-…`，117 位）配 `https://ws-xxxx.cn-beijing.maas.aliyuncs.com/compatible-mode/v1`；
   - 个人版 token-plan key（115 位）配 `https://maas.qianwenaiapi.com/compatible-mode/v1`。
   - 两者混用必然 403。用长度/前缀先做粗判，再用下面的 401 vs 403 自检。
2. 换 `/v1/models` 或 `-p "hi"` 打一枪：
   - **401** → key 本身无效/过期；
   - **403 access_denied** → key 有效但无权访问这个端点（端点和 key 不配套，或该工作空间未开通此模型）；
   - **404 / 400 model not found** → 端点对了，模型 id 不对。
3. 403 之后 TUI 会打印 `Cooldown for 0.6s` 并允许重试，不会崩。

### 9.2 TUI 一进去就花屏 / 什么都按不动

`Program` 用 JLine `TerminalBuilder.system(true)` + `enterRawMode()`，必须有真 tty：

- IDEA **Run** 窗口、Gradle run 配置、CI 日志、重定向输出 → 都不是 tty，会退化为 dumb terminal；
- 用 IDEA 的 **Terminal** 标签（ConPTY）、Windows Terminal、或 `dev.ps1`（它会检测 stdout 是否被重定向并警告；`-BuildOnly` 建完后手动跑 `java -jar` 时若忘了用控制台同样会出问题）。

### 9.3 `未找到 Java 21`

`dev.ps1` 打印候选路径清单。设 `MEWCODE_JAVA`/`-Java` 指向一个 JDK 21 的**根目录**（不是 `bin`），或改 `JAVA_HOME`。`JAVA_HOME` 指向 17 时会被静默跳过，注意别误判。

### 9.4 构建卡住 / `gradle-8.13-bin.zip.lck` 拒绝访问

同一 `GRADLE_USER_HOME` 下已有别的 Gradle 在跑（或被杀进程留了锁）。等其结束，或
`.\dev.ps1 -SkipBuild` 绕过构建；必要时删 `~/.gradle/wrapper/dists/gradle-8.13-bin/*/gradle-8.13-bin.zip.lck`。

### 9.5 崩溃后现场

`~/.mewcode/crash.log`（`CrashLog`）记录 `start pid…` / `exit pid…`，配合
`.mewcode/sessions/*.jsonl` 能还原最后一轮。异常退出后残留的会话可在 `/resume` 里找到。

---

## 10. 与 Web / 桌面版的关系

- `--remote` 启动 `RemoteServer`，从 classpath 的 `/web`（构建时由 `frontend/dist` 打包进来）提供前端，浏览器打开 `http://127.0.0.1:18888`。
- 两个入口共用同一套 agent、工具、权限、会话格式；区别只在渲染层：TUI 不画待办面板（`TodoUpdateEvent` 在 TUI 侧被忽略），前端有。
- 改前端后 `dev.ps1` 会重新打包进 jar，所以「TUI 里看到的 Web」永远是构建那一刻的前端。
