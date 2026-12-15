# mewcode

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Java](https://img.shields.io/badge/Java-21-orange.svg)](https://adoptium.net/)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-lightgrey.svg)](#快速开始)

用 **Java 21** 从零实现的 AI 编码助手：终端 TUI、浏览器 Web 界面、Windows 桌面应用三种形态共用同一套内核（Agent 循环、工具调用、权限与沙箱、上下文压缩、子代理、技能、MCP）。

和「套壳聊天框」的区别在于，shell / 文件编辑 / 搜索这些动作都由内核里的工具完成，模型只负责决策；每一步是否放行由权限层决定，而不是靠用户盯着屏幕。

## 三种形态

| 形态 | 入口 | 说明 |
| --- | --- | --- |
| 终端 TUI | `java -jar mewcode.jar` | JLine raw mode + mordant Markdown 渲染，纯终端可用 |
| Web 界面 | `java -jar mewcode.jar --remote` | 内置 Javalin 服务监听 `:18888`，浏览器打开 `http://127.0.0.1:18888` |
| 桌面应用 | `mewcode-<版本>-setup.exe` | Electron 壳 + 内置 jlink 精简 JRE + 同一个 fat jar，双击即用、无需装 Java |

## 功能

- **工具集**：`ReadFile` / `WriteFile` / `EditFile` / `Glob` / `Grep` / `Bash` / `TodoWrite` / `AskUser` / `ToolSearch` / `EnterWorktree` / `ExitWorktree` / `ExitPlanMode` / `InstallSkill` / `LoadSkill` / `McpCall`
- **权限层**：按工具类别（读 / 写 / 命令）裁决，四种模式——`DEFAULT`（读放行，写与命令询问）、`ACCEPT_EDITS`（写也放行，命令仍询问）、`PLAN`（按 DEFAULT 裁决且不落盘）、`BYPASS`（全部放行）
- **沙箱**：命令执行的超时、输出上限、网络开关与临时目录隔离
- **计划模式**：`/plan` 先出方案再落盘，退出计划模式前不写文件
- **Git worktree 隔离**：长任务在独立 worktree 里跑，`EnterWorktree` / `ExitWorktree` 进出
- **子代理与团队**：`--teammate` 队友进程（tmux / iTerm 分屏拉起），主代理分派、回收结果
- **技能系统**：从 `skills.sh` / GitHub 仓库 / `SKILL.md` 安装或加载任务专用指令
- **MCP 客户端**：接任意 Model Context Protocol 服务，工具动态并入工具表
- **hooks、记忆、会话历史、文件历史**：可回放、可回溯、可撤销的编辑轨迹
- **上下文压缩**：接近窗口上限时按重要性折叠历史，压缩结果可检索、可还原
- **斜杠命令**：内置命令 + `.mewcode/commands/*.md` 自定义命令（文件名即命令名，子目录用 `:` 连接，如 `git:log`）

## 快速开始

### 一、Windows 桌面版（推荐）

1. 到 [Releases](https://github.com/naxietian/Mewcode-ev-/releases) 下载最新的 `mewcode-<版本>-setup.exe`（免安装版是 `mewcode-<版本>-win-unpacked.zip`）；
2. 双击安装。当前包**未做代码签名**，SmartScreen 会提示「未知发布者」→ 更多信息 → 仍要运行；
3. 首次启动进入设置向导，填模型提供商、通道、API Key 即可用。

安装版数据在 `%LOCALAPPDATA%\mewcode-desktop`；免安装版解压后**双击 `启动-mewcode.cmd`**（直接双击 `mewcode.exe` 会因为缺 `--no-sandbox` 在部分机器上闪退）。

### 二、从源码运行（TUI）

需要 **JDK 21+**、**Node.js 20+**。

```powershell
# 1. 前端（产物要打进 jar 的 web/）
cd frontend
npm install
npm run build

# 2. 后端 fat jar
cd ..
.\gradlew.bat shadowJar          # 产物：build\libs\mewcode.jar

# 3. 启动
.\dev.ps1                        # 增量构建并在当前终端启动 TUI
.\dev.ps1 --remote               # 启动 Web 界面
.\dev.ps1 -p "解释一下这个项目"   # 非交互模式
```

> TUI 必须有真实控制台（tty）才能进 raw mode；在 IDEA 的 Run 窗口里启动会退化成 dumb terminal，请用 IDEA 底部 Terminal 或 Windows Terminal 运行 `.\dev.ps1`。

### 三、打桌面安装包

```powershell
cd desktop
npm install
npm run dist          # = tsc 构建 + jlink 运行时 + electron-builder NSIS
```

产物落在 `desktop\release\`。**顺序不能颠倒**：`frontend\dist` → `shadowJar`（把前端塞进 jar 的 `web/`）→ `npm run dist`（把 jar 塞进安装包），否则安装包里是空前端或旧 jar。

## 配置

配置文件按 `-p` 之外的第一个位置参数 → `MEWCODE_CONFIG` → `~/.mewcode/config.yaml` → `./.mewcode/config.yaml` → `./.mewcode/config.local.yaml` 的顺序查找，后者覆盖前者。

```yaml
# .mewcode/config.yaml（字段为 snake_case）
providers:
  - name: claude
    protocol: anthropic          # anthropic | openai | openai-compat
    base_url: https://api.anthropic.com
    model: claude-sonnet-4-5
    api_key: sk-ant-xxx          # 留空则回退到 ANTHROPIC_API_KEY / OPENAI_API_KEY
    thinking: true
    context_window: 200000       # 不填则按模型名推断，再回退到 200k/128k
    max_output_tokens: 64000

permission_mode: ask             # ask | 自动放行策略见下

sandbox:
  enabled: true
  auto_allow: true
  network_enabled: false

mcp_servers: []
hooks: []
```

环境变量：`ANTHROPIC_API_KEY`、`OPENAI_API_KEY`、`MEWCODE_CONFIG`、`MEWCODE_JAVA`、`MEWCODE_HOME`。

## 命令行

```
mewcode [options] [configPath]

  -p "prompt"              单次非交互执行，输出结果后退出
  --output-format <fmt>    text | json（配合 -p）
  --remote[=addr]          启动 Web 模式，默认 :18888
  --teammate               队友进程入口（由主代理拉起，非手动使用）
```

## 目录结构

```
src/main/java/com/mewcode/
  agent/         Agent 主循环与工具调度
  tool/impl/     具体工具实现
  permission/    权限裁决
  sandbox/       沙箱与命令执行约束
  llm/           模型客户端（Anthropic / OpenAI 协议）
  remote/        Javalin 服务、SSE、前端资源
  tui/           JLine TUI（含 tea 运行时与 dialog）
  subagent/ teams/ worktree/ skill/ mcp/ hook/ memory/
  compact/       上下文压缩
  session/ history/ filehistory/ plan/ todo/ task/
frontend/        React 19 + Vite + Mantine + CodeMirror + xterm 的 Web 界面
desktop/         Electron 壳：进程管理、窗口、托盘、打包与安装脚本
docs/            架构、协议、TUI 手册、验收记录
```

## 数据与隐私

- **不会**主动上传任何数据，也**没有**遥测、统计或自动更新检查。
- 只有以下几类网络访问，且都由你显式触发或配置：① 你配置的模型提供商 `base_url`；② 你自己配置的 MCP 服务器；③ 使用 `InstallSkill` 安装技能时访问 GitHub / skills.sh。
- 对话、会话历史、文件历史、日志全部留在本机（安装版在 `%LOCALAPPDATA%\mewcode-desktop`），删除目录即彻底清除。
- API Key 只存在于本地配置文件和系统环境变量，不写入日志。

## Code signing policy

本项目的 Windows 可执行文件目前**未签名**，因此首次运行会出现 SmartScreen「未知发布者」提示。发布流程里已预留签名步骤：设置了 `WIN_CSC_LINK` 与 `CSC_KEY_PASSWORD` 时自动调用 `signtool` 签名，未设置时跳过并在产物目录写 `signing-skipped.txt`，不会阻断构建。

若后续通过 [SignPath Foundation](https://signpath.org) 获得免费签名，本节将更新为：

> Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

- **Committers / Reviewers / Approvers**：[@naxietian](https://github.com/naxietian)（单人维护，所有变更与发布签名由其本人复核）
- **隐私政策**：见上文「数据与隐私」——除用户显式请求或配置的目标外，本程序不会向任何其他联网系统传输信息。

## 已知限制

- 安装包未签名（见上节）；从源码构建的 exe 同样未签名。
- 界面为中文；回答排版依赖模型本身。
- 终端功能需要正常的桌面会话，无控制台的受限环境建不了 ConPTY（`TerminalSmokeTest` 会自动跳过）。
- 部分安全软件会拦截 `%TEMP%` 写入，已通过 `-Djava.io.tmpdir=<userData>\tmp` 规避。

## 许可证

[MIT](LICENSE) © 2026 naxietian
