package com.mewcode.remote;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mewcode.agent.Agent;
import com.mewcode.agent.AgentEvent;
import com.mewcode.command.Command;
import com.mewcode.command.CommandContext;
import com.mewcode.command.CommandRegistry;
import com.mewcode.compact.ContextCompactor;
import com.mewcode.config.HookConfig;
import com.mewcode.config.McpServerConfig;
import com.mewcode.config.ProviderConfig;
import com.mewcode.conversation.ConversationManager;
import com.mewcode.filehistory.FileHistory;
import com.mewcode.hook.HookEngine;
import com.mewcode.llm.LlmClient;
import com.mewcode.mcp.McpManager;
import com.mewcode.memory.MemoryManager;
import com.mewcode.permission.PermissionChecker;
import com.mewcode.permission.PermissionMode;
import com.mewcode.permission.PermissionReply;
import com.mewcode.permission.PermissionResponse;
import com.mewcode.plan.PlanFile;
import com.mewcode.prompt.PromptBuilder;
import com.mewcode.session.SessionManager;
import com.mewcode.session.SessionSearch;
import com.mewcode.skill.SkillCatalog;
import com.mewcode.subagent.AgentTool;
import com.mewcode.subagent.SubAgentTaskManager;
import com.mewcode.task.TaskList;
import com.mewcode.task.TaskTools;
import com.mewcode.teams.TeamManager;
import com.mewcode.terminal.TerminalFrames;
import com.mewcode.terminal.TerminalRegistry;
import com.mewcode.terminal.TerminalSession;
import com.mewcode.tool.ToolRegistry;
import com.mewcode.tool.impl.AskUserTool;
import com.mewcode.tool.impl.ToolSearchTool;
import com.mewcode.tui.dialog.AskUserDialog;
import com.mewcode.worktree.WorktreeManager;

import io.javalin.Javalin;
import io.javalin.http.Context;
import io.javalin.http.HttpResponseException;
import io.javalin.http.staticfiles.Location;
import io.javalin.websocket.WsContext;

import com.mewcode.remote.protocol.ApprovalRegistry;
import com.mewcode.remote.protocol.EventCodec;
import com.mewcode.remote.protocol.EventEnvelope;
import com.mewcode.remote.protocol.JavalinSseSink;
import com.mewcode.remote.protocol.OriginPolicy;
import com.mewcode.remote.protocol.ServletSseSink;
import com.mewcode.remote.protocol.ServerToken;
import com.mewcode.remote.protocol.SessionHubs;
import com.mewcode.remote.protocol.SseHub;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.BiConsumer;

/**
 * Remote Control 服务器，桥接 Agent 事件和 WebSocket 客户端。
 * Remote Control 服务：桥接 Agent 事件到 WebSocket，广播状态、传递用户消息。
 */
public class RemoteServer {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    // ── 控制台日志 ────────────────────────────────────────────────────
    // 项目依赖 slf4j-nop，Javalin/Jetty 的日志全被丢掉；这里自己打关键事件。
    private static final java.time.format.DateTimeFormatter LOG_TIME =
            java.time.format.DateTimeFormatter.ofPattern("HH:mm:ss");

    private static void log(String fmt, Object... args) {
        System.out.printf("[%s] %s%n",
                java.time.LocalTime.now().format(LOG_TIME),
                args.length == 0 ? fmt : String.format(fmt, args));
    }

    // ── 配置 ──────────────────────────────────────────────────────────
    private final List<ProviderConfig> providers;
    private final List<McpServerConfig> mcpConfigs;
    private final List<HookConfig> hookConfigs;
    private final String addr;

    // ── 下行事件（SSE）与审批归属 ──────────────────────────────────────
    /** 每会话一个事件总线：活动会话唯一接收 publish，观察窗挂到指定会话。 */
    private final SessionHubs hubs = new SessionHubs(32, 4096);
    private SseHub hub = hubs.forSession("pending");
    private final ApprovalRegistry approvals = new ApprovalRegistry();
    /**
     * 切走的会话保留一份事件缓冲：切回来时原样重放，工具卡/追问卡/审批卡都还在。
     * 只在进程内有效；重启后回退到磁盘消息回放。
     */
    private final Map<String, List<EventEnvelope>> sessionBuffers = new ConcurrentHashMap<>();
    private final ServerToken serverToken = ServerToken.fromEnvironment();
    /** 每会话一个终端进程；只有应用退出或显式关闭才回收（spec C3/C6）。 */
    private final TerminalRegistry terminals = TerminalRegistry.withPty4j();

    // ── Agent 核心组件 ────────────────────────────────────────────────
    private Agent agent;
    private ConversationManager conversation;
    private ToolRegistry registry;
    private LlmClient client;
    private String sessionId;
    private FileHistory fileHistory;
    /** {@code fileHistory} 当前绑定的会话 id；sessionId 切换后两者必须同步（回滚靠它校验）。 */
    private String fileHistorySessionId;
    private PermissionChecker permChecker;
    /** 进入计划模式前的权限模式，ExitPlanMode 成功后恢复；远程模式此前从不落这个账，/plan 会永久困住会话。 */
    private PermissionMode prePlanMode = PermissionMode.DEFAULT;

    // ── 流式状态 ──────────────────────────────────────────────────────
    private volatile boolean streaming;
    private volatile Thread streamThread;
    private BlockingQueue<AgentEvent> agentQueue;
    /**
     * 事件总线连续静默多久才判定这一轮卡死。
     * <p>要盖住"等首字"（大上下文几十秒）和"自动压缩先跑摘要调用"这两种正常静默；
     * 真正的死锁没有事件，10 分钟足够暴露，也不会把正常长回合误杀。
     */
    private static final long STREAM_SILENCE_LIMIT_MS = 10 * 60_000L;

    // ── 用量落账（Session Memory Task 6）──────────────────────────────
    // UsageEvent 的 input/output 是**本 run 累计值**（Agent.totalInput/totalOutput），
    // 落盘要折算成每轮增量，所以每次 agent.run 前把基线清零（见 resetUsageRun）。
    /** 本 run 已见到的累计输入 token；每次 agent.run 前清零。 */
    private int usageRunInput;
    /** 本 run 已见到的累计输出 token；每次 agent.run 前清零。 */
    private int usageRunOutput;
    /** 会话级用量采样序号：跨 run 单调递增，切换/恢复会话时从磁盘续号（见 resetSession）。 */
    private int usageTurn;

    // ── 权限和 ask_user 的待决响应：全部归 ApprovalRegistry ───────────

    // ── 命令和功能模块 ────────────────────────────────────────────────
    private CommandRegistry cmdRegistry;
    private SkillCatalog skillCatalog;
    private MemoryManager memoryManager;
    private McpManager mcpManager;
    private TaskList taskList;
    private SubAgentTaskManager subAgentTaskManager;
    private TeamManager teamManager;
    private AskUserTool askUserTool;
    private final com.mewcode.todo.TodoStore todoStore = new com.mewcode.todo.TodoStore();
    private HookEngine hookEngine;

    private String instructionsContent = "";
    private String memoryContent = "";
    private volatile String mcpInstructions = "";
    /**
     * MCP 指令提醒的原文：提醒是内存消息、不写 JSONL，任何重建对话的路径（回滚 / resume / 切换会话）
     * 之后都要用它补注入一次；{@link #rearmMcpInstructionsIfMissing()} 负责按需排队。
     */
    private volatile String mcpInstructionSeed = "";
    private final boolean enableCoordinatorMode;
    private final boolean forkDisabled;

    public RemoteServer(List<ProviderConfig> providers, List<McpServerConfig> mcpConfigs,
                        List<HookConfig> hookConfigs, String addr, boolean enableCoordinatorMode,
                        boolean forkDisabled) {
        this.providers = providers;
        this.mcpConfigs = mcpConfigs;
        this.hookConfigs = hookConfigs;
        this.addr = addr;
        this.enableCoordinatorMode = enableCoordinatorMode;
        this.forkDisabled = forkDisabled;
    }

    /**
     * 启动 HTTP + WebSocket 服务器。
     * 初始化 Agent 后监听指定地址，阻塞直到服务器关闭。
     */
    public void run() throws Exception {
        // 初始化 Agent（复刻 TUI 的 initializeProvider 流程）
        initAgent();
        // MCP 服务器后台连接：npx 冷启动常要几十秒，不能挡住端口绑定（桌面端要求 5 秒内出窗口）。
        // 连上后工具增量注册，事件走 SSE 缓冲区重放，不丢。
        Thread.startVirtualThread(() -> {
            try {
                initMcpServers();
            } catch (Throwable e) {
                System.err.println("MCP init failed: " + e);
            }
        });

        // 解析监听地址（格式 ":18888" 或 "0.0.0.0:18888"）
        int port = parsePort(addr);

        // 下行只走 SSE；WebSocket 只保留上行指令（见 docs/02-protocol/transport.md §3）
        hub = hubs.forSession(sessionId);

        // 启动不自动新建会话：工作目录里有历史就打开最近一个；一个都没有才用 initAgent 建的
        // 空会话（它在第一条消息落盘前不会出现在列表里）。新建只能由 POST /sessions 触发。
        String startDir = System.getProperty("user.dir");
        var existingSessions = SessionManager.listSessions(startDir);
        if (!existingSessions.isEmpty()) {
            String latestId = existingSessions.get(0).id();
            var history = SessionManager.loadSession(startDir, latestId);
            if (!history.isEmpty()) {
                switchToSession(latestId, history);
            }
        }
        if (hub.latestSeq() == 0) {
            publish("commands", buildCommandList());
        }

        // 打包后的前端在 classpath:/web（见 build.gradle.kts 的 shadowJar）：
        // 有就交给静态文件处理器，没有则退回内置说明页，开发模式用 Vite 代理。
        boolean hasBundledWeb = getClass().getResource("/web/index.html") != null;

        Javalin app = Javalin.create(cfg -> {
            // 访问日志：Javalin 自带的 http 请求日志（响应完成时回调，含耗时）
            cfg.requestLogger.http((ctx, ms) ->
                    log("%s %s -> %s (%sms)", ctx.method(), ctx.path(), ctx.status(), ms == null ? "?" : String.format("%.0f", ms)));
            if (hasBundledWeb) {
                cfg.staticFiles.add(s -> {
                    s.directory = "/web";
                    s.location = Location.CLASSPATH;
                    s.hostedPath = "/";
                });
            }
        })
                // 除静态页与健康检查外，一律要 Bearer 令牌（transport.md §7）
                .before(ctx -> {
                    // 只接受本机页面：浏览器扩展/远程网页即使拿到令牌也会被 Origin 拦下
                    if (!OriginPolicy.isAllowed(ctx.header("Origin"), ctx.header("Host"))) {
                        throw new HttpResponseException(403, "forbidden origin");
                    }
                    ctx.header("Content-Security-Policy",
                            "default-src 'self'; img-src 'self' data:; "
                                    + "style-src 'self' 'unsafe-inline'; font-src 'self' data:; "
                                    + "connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*");
                    String path = ctx.path();
                    if (path.equals("/") || path.equals("/index.html") || path.equals("/healthz")
                            || path.startsWith("/assets/")) {
                        return;
                    }
                    if (!authorized(ctx)) {
                        throw new HttpResponseException(401, "unauthorized");
                    }
                })
                .get("/", ctx -> {
                    if (hasBundledWeb) {
                        // 直接吐出 index.html：302 会丢掉 ?token=，前端就拿不到令牌
                        try (var in = getClass().getResourceAsStream("/web/index.html")) {
                            ctx.contentType("text/html; charset=utf-8");
                            ctx.result(new String(in.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8));
                        }
                        return;
                    }
                    ctx.contentType("text/html; charset=utf-8");
                    ctx.result(WebContent.INDEX_HTML);
                })
                .get("/healthz", ctx -> ctx.json(Map.of("ok", true)))
                .get("/events", ctx -> {
                    // 观察窗挂到指定会话总线：?session=<id>；不传就是当前活动会话。
                    String requested = ctx.queryParam("session");
                    SseHub target = hub;
                    if (requested != null && !requested.isBlank() && !requested.equals(sessionId)) {
                        if (!SessionManager.listSessions(System.getProperty("user.dir")).stream()
                                .anyMatch(s -> s.id().equals(requested))) {
                            ctx.status(404).result("unknown_session");
                            return;
                        }
                        target = hubs.forSession(requested);
                    }
                    // 路由线程守住连接：Javalin 在路由返回时会结束请求，异步上下文也活不下来；
                    // 本机只有 1–2 个客户端，占一个工作线程换"连接不关"是划算的。
                    var resp = ctx.res();
                    resp.setStatus(200);
                    resp.setCharacterEncoding("UTF-8");
                    resp.setContentType("text/event-stream");
                    resp.setHeader("Cache-Control", "no-cache");
                    resp.setHeader("X-Accel-Buffering", "no");
                    resp.flushBuffer();

                    var sink = new ServletSseSink(null, resp.getOutputStream());
                    target.attach(sink, ctx.header("Last-Event-ID"));
                    target.publish("connected", Map.of(
                            "session", target.sessionId(),
                            "cwd", System.getProperty("user.dir")
                    ));
                    log("SSE 连接建立 session=%s lastEventId=%s", target.sessionId(), ctx.header("Last-Event-ID"));

                    // 15 秒一次心跳；写失败即视为客户端断开
                    try {
                        while (!sink.terminated()) {
                            Thread.sleep(15_000);
                            sink.keepAlive();
                        }
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    }
                    log("SSE 连接断开 session=%s", sessionId);
                })
                .get("/sessions", ctx -> ctx.json(sessionList()))
                // 跨会话全文搜索（Session Memory Task 5）：q 空/空白直接空结果，limit 缺省或非法用 50
                .get("/search", ctx -> {
                    String q = ctx.queryParam("q");
                    if (q == null || q.isBlank()) {
                        ctx.json(Map.of("results", List.of()));
                        return;
                    }
                    int limit = 50;
                    String rawLimit = ctx.queryParam("limit");
                    if (rawLimit != null && !rawLimit.isBlank()) {
                        try {
                            limit = Integer.parseInt(rawLimit.trim());
                        } catch (NumberFormatException ignored) {
                            limit = 50;
                        }
                    }
                    try {
                        ctx.json(Map.of("results",
                                SessionSearch.search(System.getProperty("user.dir"), q, limit)));
                    } catch (RuntimeException e) {
                        log("搜索失败: %s", e.getMessage());
                        ctx.status(500).json(Map.of("error", "search_failed"));
                    }
                })
                // 新建会话：清空对话，换新的 sessionId 与事件总线（尚未落盘，发第一条消息后才有文件）
                .post("/sessions", ctx -> {
                    if (streaming) {
                        ctx.status(409).json(Map.of("error", "busy"));
                        return;
                    }
                    resetSession(SessionManager.newId(), null);
                    log("新建会话 %s", sessionId);
                    ctx.json(Map.of("sessionId", sessionId, "seq", hub.latestSeq()));
                })
                // 切换/恢复历史会话：从磁盘重建对话，并把历史消息灌进新总线供前端回放
                .post("/sessions/{id}/activate", ctx -> {
                    if (streaming) {
                        ctx.status(409).json(Map.of("error", "busy"));
                        return;
                    }
                    String target = ctx.pathParam("id");
                    if (!target.equals(sessionId)) {
                        var messages = SessionManager.loadSession(System.getProperty("user.dir"), target);
                        if (messages.isEmpty()) {
                            // 空会话还没落盘（新建后没发消息就切走/重启）：当成新建同 id 的空会话，
                            // 而不是 404 让前端卡在"重连中"
                            var previous = sessionId;
                            switchToSession(target, List.of());
                            log("切换会话 %s -> %s（空会话，新建）", previous, sessionId);
                        } else {
                            String previous = sessionId;
                            switchToSession(target, messages);
                            log("切换会话 %s -> %s（回放 %d 条）", previous, sessionId, messages.size());
                        }
                    }
                    ctx.json(Map.of("sessionId", sessionId, "seq", hub.latestSeq()));
                })
                // 刷新/重开页面时恢复可见历史：返回本进程环形缓冲内的全部帧（含 seq）
                .get("/sessions/{id}/messages", ctx -> {
                    String targetId = ctx.pathParam("id");
                    boolean known = sessionId.equals(targetId)
                            || SessionManager.listSessions(System.getProperty("user.dir")).stream()
                                    .anyMatch(s -> s.id().equals(targetId));
                    if (!known) {
                        ctx.status(404).json(Map.of("error", "unknown_session"));
                        return;
                    }
                    SseHub targetHub = hubs.forSession(targetId);
                    List<Map<String, Object>> frames = targetHub.buffered().stream()
                            .map(EventCodec::frame)
                            .toList();
                    ctx.json(Map.of(
                            "sessionId", targetId,
                            "seq", targetHub.latestSeq(),
                            "events", frames,
                            // 刷新后旧审批卡/追问卡要显示"已处理"，否则按钮会重新出现
                            "settledPermissions", approvals.settledPermissionVerdicts(),
                            "settledQuestions", approvals.settledQuestionIds()));
                })
                // 时间线检查点（Session Memory Task 4）：列表 / 预览 / 回滚
                .get("/sessions/{id}/checkpoints", ctx -> {
                    String targetId = ctx.pathParam("id");
                    String workDir = System.getProperty("user.dir");
                    var fh = new FileHistory(workDir, targetId);
                    var items = new ArrayList<Map<String, Object>>();
                    for (var snap : fh.getSnapshots()) {
                        items.add(Map.of(
                                "id", snap.id(),
                                "recordCount", snap.recordCount(),
                                "userText", snap.userText() != null ? snap.userText() : "",
                                "ts", snap.timestamp() != null ? snap.timestamp().toEpochMilli() : 0L,
                                "files", List.copyOf(snap.backups().keySet())));
                    }
                    ctx.json(Map.of("checkpoints", items));
                })
                .get("/sessions/{id}/checkpoints/{cid}/preview", ctx -> {
                    String targetId = ctx.pathParam("id");
                    long checkpointId;
                    try {
                        checkpointId = Long.parseLong(ctx.pathParam("cid"));
                    } catch (NumberFormatException e) {
                        ctx.status(400).json(Map.of("error", "invalid_checkpoint_id"));
                        return;
                    }
                    String workDir = System.getProperty("user.dir");
                    var service = new RewindService(workDir, targetId,
                            targetId.equals(sessionId) ? conversation : new ConversationManager(),
                            new FileHistory(workDir, targetId));
                    var preview = service.preview(checkpointId);
                    if (preview.isEmpty()) {
                        // 快照已被丢弃/会话重建过：前端按「检查点过期」处理（410）
                        ctx.status(410).json(Map.of("error", "snapshot_expired"));
                        return;
                    }
                    var files = preview.get().files().stream()
                            .map(f -> Map.of("path", f.path(), "status", f.status()))
                            .toList();
                    ctx.json(Map.of(
                            "userText", preview.get().userText(),
                            "recordCount", preview.get().recordCount(),
                            "files", files));
                })
                .post("/sessions/{id}/rewind", ctx -> {
                    if (streaming) {
                        ctx.status(409).json(Map.of("error", "busy"));
                        return;
                    }
                    String targetId = ctx.pathParam("id");
                    if (!targetId.equals(sessionId)) {
                        ctx.status(409).json(Map.of("error", "wrong_session"));
                        return;
                    }
                    Map<?, ?> body = ctx.bodyAsClass(Map.class);
                    long checkpointId;
                    try {
                        Object rawId = body.get("id");
                        checkpointId = rawId instanceof Number n ? n.longValue()
                                : Long.parseLong(String.valueOf(rawId));
                    } catch (RuntimeException e) {
                        ctx.status(400).json(Map.of("error", "invalid_checkpoint_id"));
                        return;
                    }
                    RewindService.RewindMode mode;
                    try {
                        mode = RewindService.RewindMode.fromWire(
                                body.get("mode") instanceof String s ? s : "");
                    } catch (IllegalArgumentException e) {
                        ctx.status(400).json(Map.of("error", "invalid_mode"));
                        return;
                    }
                    String workDir = System.getProperty("user.dir");
                    // 回滚必须作用在活动会话的 FileHistory 实例上：discardAfter 会同步内存列表，
                    // 否则之后 Agent 的 makeSnapshot 会把已丢弃的「未来」快照又写回磁盘。
                    // 但只认「绑定到当前会话」的实例：sessionId 曾漂移过，宁可另建也不能跨会话回滚。
                    FileHistory activeHistory = fileHistory != null && targetId.equals(fileHistorySessionId)
                            ? fileHistory : new FileHistory(workDir, targetId);
                    var service = new RewindService(workDir, targetId, conversation, activeHistory);
                    var snapshot = service.checkpoints().stream()
                            .filter(s -> s.id() == checkpointId)
                            .findFirst()
                            .orElse(null);
                    if (snapshot == null) {
                        ctx.status(410).json(Map.of("error", "snapshot_expired"));
                        return;
                    }
                    String userText = snapshot.userText() != null ? snapshot.userText() : "";
                    RewindService.RewindResult result;
                    try {
                        result = service.rewind(checkpointId, mode);
                    } catch (NoSuchElementException e) {
                        ctx.status(410).json(Map.of("error", "snapshot_expired"));
                        return;
                    }
                    conversation = result.conversation();
                    publish("rewind", Map.of(
                            "id", checkpointId,
                            "mode", result.mode().wire(),
                            "userText", userText,
                            // 检查点所属记录数（CODE_ONLY 时 truncatedRecords 恒为 0，不能当中继字段）
                            "recordCount", snapshot.recordCount()));
                    emitContextUsage();
                    // 对话已按 JSONL 重建，MCP 指令提醒不在 JSONL 里 → 下一轮重新注入；
                    // CODE_ONLY 不动对话，提醒仍在历史里，重复 arm 会让下一轮追加第二份
                    rearmMcpInstructionsIfMissing();
                    log("回滚检查点 %s session=%s mode=%s 文件=%d 删除记录=%d",
                            checkpointId, targetId, result.mode().wire(),
                            result.changedFiles().size(), result.truncatedRecords());
                    ctx.json(Map.of(
                            "changedFiles", result.changedFiles(),
                            "truncatedRecords", result.truncatedRecords(),
                            "mode", result.mode().wire()));
                })
                // 用量（Session Memory Task 6）：turns 逐轮采样，totals 该会话累计；
                // 文件缺失/未知会话返回 200 + 空 turns + 0 totals，前端可安全降级。
                .get("/sessions/{id}/usage", ctx -> ctx.json(
                        usageReport(System.getProperty("user.dir"), ctx.pathParam("id"))))
                .get("/approvals", ctx -> ctx.json(Map.of("pending", approvals.pendingIds())))
                // 上行指令走 REST（SSE 是单向的，WebSocket 只留兼容的实时指令通道）
                .post("/messages", ctx -> {
                    if (streaming) {
                        ctx.status(409).json(Map.of("error", "busy"));
                        return;
                    }
                    Map<?, ?> body = ctx.bodyAsClass(Map.class);
                    Object content = body.get("content");
                    if (!(content instanceof String text) || text.isBlank()) {
                        ctx.status(400).json(Map.of("error", "content_required"));
                        return;
                    }
                    Thread.startVirtualThread(() -> handleUserMessage(text));
                    ctx.status(202).json(Map.of("accepted", true));
                })
                .post("/approvals/{id}", ctx -> {
                    String id = ctx.pathParam("id");
                    Map<?, ?> body = ctx.bodyAsClass(Map.class);
                    String response = body.get("response") instanceof String s ? s : "";
                    String feedback = body.get("feedback") instanceof String f ? f : "";
                    boolean settled = approvals.settlePermission(id, toReply(response, feedback));
                    log("审批答复 %s -> %s（%s）", id, response, settled ? "已生效" : "已结算过");
                    if (!settled) {
                        // 契约：重复/迟到的判定返回 409，不重新弹审批
                        ctx.status(409).json(Map.of("error", "already_settled"));
                        return;
                    }
                    ctx.json(Map.of("ok", true));
                })
                .ws("/ws", ws -> {
                    // 浏览器 WebSocket 不能带 Authorization 头：令牌走 query（仅回环监听）。
                    // WS 升级不会走上面的 before 链（Javalin 只跑 WEBSOCKET_BEFORE_UPGRADE），
                    // 所以 Origin 必须在这里自己查一遍（transport.md §3 的 WS 行）。
                    ws.onConnect(ctx -> {
                        if (!OriginPolicy.isAllowed(ctx.header("Origin"))) {
                            ctx.closeSession(1008, "forbidden origin");
                            return;
                        }
                        if (!serverToken.matches(ctx.queryParam("token"))) {
                            ctx.closeSession(1008, "unauthorized");
                        }
                    });
                    ws.onMessage(ctx -> handleWsMessage(ctx, ctx.message()));
                })
                // 终端（spec C2）：独立 WS，与事件流分开——大流量/高频输入不占 /ws 的主干
                .ws("/terminal", ws -> {
                    Map<WsContext, String> attached = new ConcurrentHashMap<>();
                    ws.onConnect(ctx -> {
                        if (!OriginPolicy.isAllowed(ctx.header("Origin"))) {
                            ctx.closeSession(1008, "forbidden origin");
                            return;
                        }
                        if (!serverToken.matches(ctx.queryParam("token"))) {
                            ctx.closeSession(1008, "unauthorized");
                        }
                    });
                    ws.onMessage(ctx -> {
                        var frame = TerminalFrames.parse(ctx.message());
                        switch (frame.type()) {
                            case OPEN -> {
                                int cols = frame.cols() == null ? 120 : frame.cols();
                                int rows = frame.rows() == null ? 30 : frame.rows();
                                try {
                                    TerminalRegistry.Opened opened = terminals.openOrCreate(
                                            frame.sessionId(), System.getProperty("user.dir"), cols, rows);
                                    TerminalSession session = opened.session();
                                    attached.put(ctx, frame.sessionId());
                                    // 用户 2026-12-14 定：面板重开呈现"新终端"，不回放历史输出（AC-M4-C4）。
                                    // PTY 进程本身保留，只是不再把旧缓冲塞回 xterm。
                                    session.start(bytes -> sendQuiet(ctx, TerminalFrames.output(bytes)),
                                            () -> sendQuiet(ctx, TerminalFrames.exit(-1)));
                                    sendQuiet(ctx, TerminalFrames.ready(frame.sessionId(),
                                            TerminalRegistry.defaultShell(), cols, rows, new byte[0]));
                                    log("终端打开 session=%s cols=%s rows=%s reused=%s",
                                            frame.sessionId(), cols, rows, opened.reused());
                                    if (opened.reused()) {
                                        // 重开一个仍存活的会话：进程和 ConPTY 屏幕都还在，PowerShell 不会
                                        // 因为"换了观察者"再打印提示符，而 ready 帧按 AC-M4-C4 不带缓冲，
                                        // 不触发重绘就是黑屏、直到用户按键才回显（2026-12-16 修）。
                                        // 服务端只重绘当前屏幕/提示符，历史缓冲仍不回放；失败也不影响会话。
                                        try {
                                            session.requestRepaint(cols, rows);
                                        } catch (Exception error) {
                                            log("终端重绘失败 session=%s: %s", frame.sessionId(), error);
                                        }
                                    }
                                } catch (Throwable error) {
                                    // C6：启动失败只影响终端面板，事件流/聊天照常。
                                    // 必须 catch Throwable：PTY 原生库初始化失败抛的是
                                    // NoClassDefFoundError("Could not initialize class …")，
                                    // 原先只接 RuntimeException，错误直接冒到 WS 层变成
                                    // InternalServerError 关闭，前端只能显示"连接断开"。
                                    log("终端打开失败 session=%s: %s", frame.sessionId(), error);
                                    sendQuiet(ctx, TerminalFrames.unavailable(describeTerminalError(error)));
                                }
                            }
                            case INPUT -> withAttached(ctx, attached, session -> {
                                try {
                                    session.write(frame.data());
                                } catch (Exception error) {
                                    sendQuiet(ctx, TerminalFrames.unavailable(error.getMessage()));
                                }
                            });
                            case RESIZE -> withAttached(ctx, attached, session -> {
                                if (frame.cols() != null && frame.rows() != null) {
                                    session.resize(frame.cols(), frame.rows());
                                }
                            });
                            case CLOSE -> {
                                String sessionId = attached.remove(ctx);
                                if (sessionId != null) {
                                    terminals.get(sessionId).ifPresent(s -> s.setDataListener(null));
                                }
                            }
                        }
                    });
                    ws.onClose(ctx -> {
                        // 关面板/断线只解除跟随，进程继续跑（C3）
                        String sessionId = attached.remove(ctx);
                        if (sessionId != null) {
                            terminals.get(sessionId).ifPresent(s -> s.setDataListener(null));
                        }
                    });
                })
                // 只监听回环地址：这是"没有第二台机器能连"这一前提的根
                .start("127.0.0.1", port);

        // 退出时回收所有 PTY，不留孤儿 shell（C3）。taskkill /F 走不到这里由 pty4j 句柄兜底。
        Runtime.getRuntime().addShutdownHook(new Thread(terminals::closeAll, "terminal-reaper"));

        // 带令牌的完整地址：复制到浏览器即可，避免把令牌粘进路径导致 401 重连
        System.out.printf("%n  Remote UI: http://127.0.0.1:%d/?token=%s%n", port, serverToken.value());
        System.out.printf("  Access token (Authorization: Bearer ...): %s%n%n", serverToken.value());

        // 阻塞主线程，让服务器持续运行
        Thread.currentThread().join();
    }

    // ────────────────────────────────────────────────────────────────────
    // Agent 初始化（镜像 MewCodeModel.initializeProvider）
    // ────────────────────────────────────────────────────────────────────

    private void initAgent() {
        String workDir = System.getProperty("user.dir");
        ProviderConfig providerCfg = providers.get(0);

        // 记忆管理
        memoryManager = new MemoryManager(workDir);
        instructionsContent = MemoryManager.loadInstructions(workDir);

        // 构建系统提示词
        var env = PromptBuilder.detectEnvironment(providerCfg.getModel());
        var options = new PromptBuilder.BuildOptions();
        String systemPrompt = PromptBuilder.buildSystemPrompt(env, options);

        // 创建 LLM 客户端
        client = LlmClient.create(providerCfg, systemPrompt);
        String protocol = providerCfg.getProtocol();

        // 工具注册
        registry = ToolRegistry.createDefault();
        registry.register(new ToolSearchTool(registry, protocol));
        // mcp_call 必须在连 MCP 之前就注册好：连上之后再往 tools[] 里加，
        // 就是一次中途改动工具数组，缓存前缀照样断
        registry.register(new com.mewcode.tool.impl.McpCallTool(registry));

        var exitPlanTool = new com.mewcode.tool.impl.ExitPlanModeTool();
        exitPlanTool.setIsPlanMode(() -> permChecker != null && permChecker.getMode() == PermissionMode.PLAN);
        exitPlanTool.setPlanExists(() -> PlanFile.planExists());
        exitPlanTool.setOnExit(() -> {
            if (permChecker != null) {
                permChecker.setMode(prePlanMode);
            }
            broadcast(Map.of("type", "mode", "data", Map.of("mode", "default")));
            broadcast(Map.of("type", "system", "data",
                    Map.of("message", "已退出计划模式，可以开始执行；如需重新规划，输入 /plan。")));
        });
        registry.register(exitPlanTool);

        // AskUser 工具：Remote 模式通过事件队列桥接到 WebSocket
        askUserTool = new AskUserTool();
        registry.register(askUserTool);

        // 待办工具：变更即推 todo_update（事件循环里再落盘，见 consumeAgentEvents）
        registry.register(new com.mewcode.tool.impl.TodoWriteTool(todoStore, items -> {
            if (agentQueue != null) agentQueue.offer(new AgentEvent.TodoUpdateEvent(items));
        }));

        // 子 Agent 工具
        var agentToolRef = new AgentTool(client, registry, protocol, providerCfg);
        agentToolRef.setForkDisabled(forkDisabled);
        subAgentTaskManager = new SubAgentTaskManager();
        agentToolRef.setTaskManager(subAgentTaskManager);
        registry.register(agentToolRef);

        // Worktree 工具
        var worktreeManager = new WorktreeManager(workDir, List.of(), 720);
        agentToolRef.setWorktreeManager(worktreeManager);
        sessionId = SessionManager.newId();
        registry.register(new com.mewcode.tool.impl.EnterWorktreeTool(worktreeManager, sessionId));
        registry.register(new com.mewcode.tool.impl.ExitWorktreeTool(worktreeManager));

        // 任务工具
        taskList = new TaskList("default", workDir);
        registry.register(new TaskTools.TaskCreateTool(taskList));
        registry.register(new TaskTools.TaskGetTool(taskList));
        registry.register(new TaskTools.TaskListTool(taskList));
        registry.register(new TaskTools.TaskUpdateTool(taskList));

        // 团队工具
        teamManager = new TeamManager();
        agentToolRef.setTeamManager(teamManager);
        registry.register(new com.mewcode.teams.TeamTools.TeamCreateTool(teamManager));
        registry.register(new com.mewcode.teams.TeamTools.TeamDeleteTool(teamManager));
        registry.register(new com.mewcode.teams.TaskStopTool(teamManager));
        registry.register(new com.mewcode.tool.SyntheticOutputTool());
        registry.register(new com.mewcode.teams.TeamTools.SendMessageTool(teamManager, "lead"));

        // 权限检查器
        permChecker = new PermissionChecker(PermissionMode.DEFAULT, Path.of(workDir));

        // 会话和文件历史
        fileHistory = new FileHistory(workDir, sessionId);
        fileHistorySessionId = sessionId;
        var fileStateCache = new com.mewcode.tool.FileStateCache();
        for (var tool : registry.listTools()) {
            if (tool instanceof com.mewcode.tool.impl.EditFileTool ef) {
                ef.setFileHistory(fileHistory);
                ef.setFileStateCache(fileStateCache);
            }
            if (tool instanceof com.mewcode.tool.impl.WriteFileTool wf) {
                wf.setFileHistory(fileHistory);
                wf.setFileStateCache(fileStateCache);
            }
            if (tool instanceof com.mewcode.tool.impl.ReadFileTool rf) {
                rf.setFileStateCache(fileStateCache);
            }
        }

        // 构建 Agent
        conversation = new ConversationManager();
        agent = new Agent(client, registry, protocol, providerCfg);
        agent.setFileHistory(fileHistory);
        agent.setInstructions(instructionsContent);
        agent.setMemoryContent(memoryContent);
        agent.setChecker(permChecker);
        agent.setWorkDir(workDir);
        agent.setSessionId(sessionId);

        // 通知函数：排空团队邮箱和任务通知
        agent.setNotificationFn(() -> {
            var notes = new ArrayList<String>();
            notes.addAll(com.mewcode.teams.TeammateRunner.drainLeadMailbox(teamManager));
            if (subAgentTaskManager != null) {
                for (var n : subAgentTaskManager.drainNotifications()) {
                    notes.add("<task-notification>Task %s: %s (%s)</task-notification>"
                            .formatted(n.taskId(), n.name(), n.status()));
                }
            }
            return notes;
        });

        // 工具名过滤器（团队协调模式）
        agent.setToolNameFilter(name -> {
            if (!enableCoordinatorMode) return true;
            return com.mewcode.teams.Coordinator.isCoordinatorTool(name);
        });
        agent.setCoordinatorActiveFn(() ->
                com.mewcode.teams.Coordinator.isActive(enableCoordinatorMode));

        // 子 Agent 关联
        if (registry.get("Agent") instanceof AgentTool at) {
            at.setProgressListener(progress -> {}); // remote 模式不需要 TUI 进度回调
        }

        // Hook 引擎
        hookEngine = new HookEngine();
        if (hookConfigs != null && !hookConfigs.isEmpty()) {
            List<HookEngine.Hook> hooks = hookConfigs.stream().map(hc -> {
                HookEngine.EventName event = parseEventName(hc.getEvent());
                HookEngine.ActionType actionType = parseActionType(hc.getType());
                Duration timeout = hc.getTimeout() > 0
                        ? Duration.ofSeconds(hc.getTimeout()) : Duration.ZERO;
                var action = new HookEngine.Action(actionType, hc.getCommand(), hc.getMessage(),
                        hc.getUrl(), hc.getMethod(), hc.getHeaders(), hc.getBody(), timeout);
                return new HookEngine.Hook(hc.getId(), event, hc.getCondition(), action,
                        hc.isReject(), hc.isOnce(), hc.isAsync(), hc.getOnError());
            }).toList();
            hookEngine.loadHooks(hooks);
        }
        agent.setHookEngine(hookEngine);

        // Skill 加载
        skillCatalog = new SkillCatalog();
        var skillDir = Path.of(workDir, ".mewcode", "skills");
        if (Files.isDirectory(skillDir)) {
            skillCatalog.loadFromDirectory(skillDir);
        }
        // Skill 清单跟着项目走，随首条 system-reminder 注入对话，不进系统提示词
        agent.setSkillSection(skillCatalog.buildSection(workDir));

        // 命令注册
        cmdRegistry = new CommandRegistry();
    }

    // ────────────────────────────────────────────────────────────────────
    // MCP 服务器连接
    // ────────────────────────────────────────────────────────────────────

    private void initMcpServers() {
        if (mcpConfigs == null || mcpConfigs.isEmpty()) return;

        try {
            mcpManager = new McpManager(mcpConfigs);
            var result = mcpManager.connectAll();
            for (var t : result.tools()) registry.register(t);
            for (var e : result.errors()) System.err.println("MCP error: " + e);

            // 构建 MCP 指令（首次用户消息时注入到对话）
            if (!result.servers().isEmpty()) {
                var mcpParts = new ArrayList<String>();
                for (var s : result.servers()) {
                    var sb = new StringBuilder();
                    sb.append("## ").append(s.name()).append("\n");
                    if (s.instructions() != null && !s.instructions().isBlank()) {
                        sb.append(s.instructions()).append("\n");
                    }
                    var toolNames = registry.listTools().stream()
                            .filter(t -> t.name().startsWith(McpManager.mcpToolNamePrefix(s.name())))
                            .map(com.mewcode.tool.Tool::name)
                            .toList();
                    if (!toolNames.isEmpty()) {
                        sb.append("\nAvailable tools: ").append(String.join(", ", toolNames));
                    }
                    mcpParts.add(sb.toString());
                }
                mcpInstructions = "# MCP Server Instructions\n\n"
                        + "The following MCP servers are connected. Use their tools when the user asks.\n\n"
                        + String.join("\n\n", mcpParts);
                mcpInstructionSeed = mcpInstructions;
            }

            // 工具都在位了才算得准 schema 总量跟上下文窗口的比例
            var providerCfg = providers.get(0);
            com.mewcode.mcp.McpLoadingStrategy.decideAndApply(
                    registry, providerCfg.getBaseUrl(), providerCfg.resolvedContextWindow());
        } catch (Exception e) {
            System.err.println("MCP init failed: " + e.getMessage());
        }
    }

    // ────────────────────────────────────────────────────────────────────
    // WebSocket 消息处理
    // ────────────────────────────────────────────────────────────────────

    @SuppressWarnings("unchecked")
    private void handleWsMessage(WsContext ctx, String raw) {
        try {
            var msg = MAPPER.readValue(raw, Map.class);
            String type = (String) msg.get("type");
            Object data = msg.get("data");

            switch (type) {
                case "user_message" -> {
                    if (data instanceof Map<?, ?> d) {
                        String content = (String) d.get("content");
                        // 用虚拟线程处理用户消息，避免阻塞 WS 读循环
                        Thread.startVirtualThread(() -> handleUserMessage(content));
                    }
                }
                case "permission_response" -> {
                    if (data instanceof Map<?, ?> d) {
                        String id = (String) d.get("id");
                        String response = (String) d.get("response");
                        String feedback = d.get("feedback") instanceof String s ? s : "";
                        handlePermissionResponse(id, response, feedback);
                    }
                }
                case "ask_user_response" -> {
                    if (data instanceof Map<?, ?> d) {
                        String id = (String) d.get("id");
                        @SuppressWarnings("unchecked")
                        Map<String, String> answers = (Map<String, String>) d.get("answers");
                        handleAskUserResponse(id, answers);
                    }
                }
                case "cancel" -> {
                    // 中断当前流式响应
                    Thread t = streamThread;
                    if (t != null) t.interrupt();
                }
                case "ping" -> {
                    // 应用层保活：回复 pong
                    broadcast(Map.of("type", "pong"));
                }
            }
        } catch (Exception e) {
            System.err.println("WebSocket message parse error: " + e.getMessage());
        }
    }

    // ────────────────────────────────────────────────────────────────────
    // 用户消息处理
    // ────────────────────────────────────────────────────────────────────

    private void handleUserMessage(String content) {
        if (streaming) return;

        content = content != null ? content.strip() : "";
        if (content.isEmpty()) return;

        // 斜杠命令处理
        if (content.startsWith("/")) {
            // 命令也回显成用户气泡：否则命令报错（Unknown command）后，用户看不到自己刚发的那句话，
            // 界面只剩一条红字，像是消息被吞了。
            publish("replay_user", Map.of("text", content));
            handleSlashCommand(content);
            return;
        }

        streaming = true;
        streamThread = Thread.currentThread();
        long startedAt = System.currentTimeMillis();
        log("用户消息 session=%s 长度=%d", sessionId, content.length());
        // 让用户消息也进事件流：刷新页面时才能从缓冲里恢复用户气泡
        publish("replay_user", Map.of("text", content));
        String workDir = System.getProperty("user.dir");
        SessionManager.saveMessage(workDir, sessionId, "user", content);
        conversation.addUserMessage(content);

        // 首次消息时注入 MCP 指令
        if (!mcpInstructions.isEmpty()) {
            conversation.addSystemReminder(mcpInstructions);
            mcpInstructions = "";
        }

        // 启动 Agent 并消费事件
        resetUsageRun();
        agentQueue = agent.run(conversation);
        if (askUserTool != null) askUserTool.setEventQueue(agentQueue);

        try {
            consumeAgentEvents();
        } finally {
            streaming = false;
            streamThread = null;
            agentQueue = null;
            log("回合结束 session=%s 用时=%.1fs", sessionId,
                    (System.currentTimeMillis() - startedAt) / 1000.0);
        }
        // 回合结束下发一次上下文占用（Task 4），前端据此画进度条
        emitContextUsage();
    }

    // ────────────────────────────────────────────────────────────────────
    // 斜杠命令处理
    // ────────────────────────────────────────────────────────────────────

    private void handleSlashCommand(String input) {
        try {
            // 解析命令名和参数
            String trimmed = input.substring(1).strip();
            String name, args;
            int spaceIdx = trimmed.indexOf(' ');
            if (spaceIdx < 0) {
                name = trimmed;
                args = "";
            } else {
                name = trimmed.substring(0, spaceIdx);
                args = trimmed.substring(spaceIdx + 1).strip();
            }

            if (name.isEmpty()) return;

            var cmd = cmdRegistry.find(name);
            if (cmd.isEmpty()) {
                // 容错：`/plan更新一下清单` 这种命令名后不跟空格、直接接中文的情况，
                // 按最长前缀匹配到命令，把剩下的当参数（只接受非 ASCII 字母接续，避免误判 /planx）。
                String prefix = cmdRegistry.listAll().stream()
                        .flatMap(c -> java.util.stream.Stream.concat(
                                java.util.stream.Stream.of(c.name()),
                                java.util.Arrays.stream(c.aliases())))
                        .filter(n -> trimmed.length() > n.length() && trimmed.startsWith(n))
                        .filter(n -> {
                            char next = trimmed.charAt(n.length());
                            return !((next >= 'a' && next <= 'z') || (next >= 'A' && next <= 'Z'));
                        })
                        .max(java.util.Comparator.comparingInt(String::length))
                        .orElse(null);
                if (prefix != null) {
                    name = prefix;
                    args = trimmed.substring(prefix.length()).strip();
                    cmd = cmdRegistry.find(name);
                }
            }
            if (cmd.isEmpty()) {
                broadcast(Map.of("type", "error", "data",
                        Map.of("message", "Unknown command: /" + name + " -- type /help to see available commands")));
                broadcast(Map.of("type", "command_done"));
                return;
            }

            Command c = cmd.get();
            var ctx = buildCommandContext(args);

            switch (c.type()) {
                case LOCAL -> {
                    String result = cmdRegistry.execute(name, ctx);
                    if (result != null && !result.isEmpty()) {
                        broadcast(Map.of("type", "system", "data", Map.of("message", result)));
                    }
                    broadcast(Map.of("type", "command_done"));
                }
                case LOCAL_UI -> {
                    switch (name) {
                        case "clear" -> {
                            // 与 TUI 一致（MewCodeModel 的 /clear）：开一个真正的新会话，而不是
                            // 只清内存对话。沿用旧 sessionId 继续写同一个 JSONL 会把 pre-clear
                            // 记录留在记录空间里——clear 之后创建的检查点按含旧记录的物理行数
                            // 定位，回滚到它时 truncateTo(N) 是 no-op、rebuildConversation 又把
                            // 清空的对话复活。旧会话文件原样保留，仍可 /resume 回来。
                            String workDir = System.getProperty("user.dir");
                            SseHub previousHub = hub;
                            resetSession(SessionManager.newId(), null);
                            // 仍挂在旧总线上的客户端：先清屏，再把新会话 id 告诉它。前端收到
                            // connected 后切 currentId → 拉新会话历史并重连到新总线。
                            previousHub.publish("clear", Map.of());
                            // clear 会清空前端时间线：旧总线的缓冲从这一刻起不再能整段重放，
                            // 之后切回该会话时必须重灌历史，否则回放到 clear 处会清成空时间线。
                            previousHub.markHistoryStale();
                            previousHub.publish("connected",
                                    Map.of("session", sessionId, "cwd", workDir));
                        }
                        case "compact" -> {
                            handleCompact();
                            return; // compact 自己管 command_done
                        }
                        case "plan" -> handlePlan(args);
                        case "resume" -> {
                            handleResume(args);
                            return; // resume 自己管 command_done
                        }
                        // 回滚入口在时间线的检查点上，斜杠命令只做引导（Task 4）
                        case "rewind" -> broadcast(Map.of("type", "system", "data",
                                Map.of("message", "回滚请在时间线的检查点上操作")));
                    }
                    broadcast(Map.of("type", "command_done"));
                }
                case PROMPT -> {
                    String prompt = cmdRegistry.execute(name, ctx);
                    if (prompt == null || prompt.isBlank()) return;

                    String displayText = "/" + name;
                    if (!args.isEmpty()) displayText += " " + args;

                    // PROMPT 命令生成 prompt 注入给 Agent
                    streaming = true;
                    streamThread = Thread.currentThread();
                    String workDir = System.getProperty("user.dir");
                    SessionManager.saveMessage(workDir, sessionId, "user", displayText);
                    conversation.addUserMessage(prompt);

                    if (!mcpInstructions.isEmpty()) {
                        conversation.addSystemReminder(mcpInstructions);
                        mcpInstructions = "";
                    }

                    resetUsageRun();
                    agentQueue = agent.run(conversation);
                    if (askUserTool != null) askUserTool.setEventQueue(agentQueue);

                    try {
                        consumeAgentEvents();
                    } finally {
                        streaming = false;
                        streamThread = null;
                        agentQueue = null;
                    }
                    emitContextUsage();
                }
            }
        } catch (Exception e) {
            broadcast(Map.of("type", "error", "data",
                    Map.of("message", "Command error: " + e.getMessage())));
        }
    }

    private CommandContext buildCommandContext(String args) {
        String workDir = System.getProperty("user.dir");
        String model = providers.get(0).getModel();
        return new CommandContext(
                args,
                workDir,
                model,
                () -> permChecker != null ? permChecker.getMode().name().toLowerCase() : "default",
                () -> registry != null ? registry.listTools().size() : 0,
                () -> new int[]{0, 0},
                () -> memoryManager != null ? memoryManager.getMemories() : List.of(),
                () -> { if (memoryManager != null) memoryManager.clear(); },
                () -> sessionId != null ? "Session: " + sessionId : "No active session",
                () -> skillCatalog != null
                        ? skillCatalog.list().stream().map(s -> s.name()).toList()
                        : List.of(),
                () -> 0,
                () -> mcpManager != null ? "MCP connected" : "",
                () -> "不可用",
                null
        );
    }

    // ────────────────────────────────────────────────────────────────────
    // 特殊命令处理
    // ────────────────────────────────────────────────────────────────────

    /** /compact 命令：强制压缩对话上下文 */
    private void handleCompact() {
        if (client == null || conversation == null) {
            broadcast(Map.of("type", "error", "data",
                    Map.of("message", "Compact requires an active provider.")));
            broadcast(Map.of("type", "command_done"));
            return;
        }
        broadcast(Map.of("type", "system", "data", Map.of("message", "Compacting conversation...")));
        try {
            String workDir = System.getProperty("user.dir");
            int contextWindow = providers.get(0).resolvedContextWindow();
            var schemas = registry.getAllSchemas(providers.get(0).getProtocol());
            var result = ContextCompactor.forceCompactDetailed(
                    conversation, client, contextWindow, workDir, sessionId,
                    agent.getRecoveryState(), schemas);
            if (result.compacted()) {
                broadcast(Map.of("type", "compact", "data", EventCodec.compactData(
                        result.message(), result.summaryChars(), result.keepCount(),
                        result.beforeTokens(), result.afterTokens())));
            } else {
                broadcast(Map.of("type", "system", "data",
                        Map.of("message", "Compaction skipped: conversation already within budget.")));
            }
        } catch (Exception e) {
            broadcast(Map.of("type", "error", "data",
                    Map.of("message", "Compact failed: " + e.getMessage())));
        }
        broadcast(Map.of("type", "command_done"));
    }

    /** /plan 命令：进入计划模式 */
    private void handlePlan(String args) {
        if (permChecker == null) {
            broadcast(Map.of("type", "error", "data",
                    Map.of("message", "Agent not initialized.")));
            return;
        }
        String workDir = System.getProperty("user.dir");
        if (permChecker.getMode() != PermissionMode.PLAN) {
            prePlanMode = permChecker.getMode();
        }
        permChecker.setMode(PermissionMode.PLAN);
        String planPath = PlanFile.getOrCreatePlanPath(workDir);
        permChecker.setPlanFilePath(planPath);
        broadcast(Map.of("type", "mode", "data", Map.of("mode", "plan")));
        broadcast(Map.of("type", "system", "data",
                Map.of("message", "Entered Plan mode. Plan file: " + planPath
                        + "\nExplore the codebase and design your approach.")));

        // 带参数直接发给 Agent
        if (args != null && !args.isEmpty()) {
            streaming = true;
            streamThread = Thread.currentThread();
            SessionManager.saveMessage(workDir, sessionId, "user", "/plan " + args);
            conversation.addUserMessage(args);

            resetUsageRun();
            agentQueue = agent.run(conversation);
            if (askUserTool != null) askUserTool.setEventQueue(agentQueue);

            try {
                consumeAgentEvents();
            } finally {
                streaming = false;
                streamThread = null;
                agentQueue = null;
            }
            emitContextUsage();
        }
    }

    /** /resume 命令：恢复历史会话 */
    private void handleResume(String args) {
        String workDir = System.getProperty("user.dir");
        var sessions = SessionManager.listSessions(workDir);

        if (args == null || args.isEmpty()) {
            // 列出可选会话
            if (sessions.isEmpty()) {
                broadcast(Map.of("type", "system", "data", Map.of("message", "No previous sessions found.")));
                broadcast(Map.of("type", "command_done"));
                return;
            }
            var sb = new StringBuilder("Available sessions (%d):\n\n".formatted(sessions.size()));
            int limit = Math.min(sessions.size(), 20);
            for (int i = 0; i < limit; i++) {
                var sess = sessions.get(i);
                String first = sess.firstMessage();
                if (first.length() > 60) first = first.substring(0, 60) + "...";
                sb.append("  %d. [%s] %s (%d msgs)\n".formatted(i + 1, sess.id(), first, sess.messageCount()));
            }
            if (sessions.size() > 20) {
                sb.append("  ... and %d more\n".formatted(sessions.size() - 20));
            }
            sb.append("\nUsage: /resume <number> or /resume <session-id>");
            broadcast(Map.of("type", "system", "data", Map.of("message", sb.toString())));
            broadcast(Map.of("type", "command_done"));
            return;
        }

        // 恢复指定会话
        String targetId = args.strip();
        try {
            int idx = Integer.parseInt(targetId);
            if (idx >= 1 && idx <= sessions.size()) {
                targetId = sessions.get(idx - 1).id();
            }
        } catch (NumberFormatException ignored) {}

        var messages = SessionManager.loadSession(workDir, targetId);
        if (messages.isEmpty()) {
            broadcast(Map.of("type", "error", "data",
                    Map.of("message", "Session '%s' not found or empty.".formatted(targetId))));
            broadcast(Map.of("type", "command_done"));
            return;
        }

        // 回放必须与 activate / 重启恢复完全同一条路径：switchToSession 先给当前会话的事件
        // 流留档，再换 sessionId/对话/文件历史/事件总线，最后把目标会话历史以 replay_*
        // （text 键 + 0-based record 锚点）、tool_use/tool_result 与 checkpoint 帧灌进新总线。
        // 旧实现自己 broadcast 一版 {"content": ...} 且不换 hub：前端 reduce 只读 text，
        // Web UI 的 /resume 因此显示空块；GET /messages 与之后的实时 SSE 也还指向上一个会话。
        SseHub previousHub = hub;
        if (!targetId.equals(sessionId)) {
            switchToSession(targetId, messages);
        }
        if (previousHub != hub) {
            // 仍挂在旧总线上的客户端：先清屏，再告知当前会话已变成 targetId。前端收到
            // connected 后 setCurrent → 重新 activate（已是当前会话，no-op）+ 拉
            // /messages 重放 + 连新总线，不需要自己理解重放帧。
            previousHub.publish("clear", Map.of());
            // 同 /clear：缓冲从 clear 起才有效，切回旧会话时得重灌历史。
            previousHub.markHistoryStale();
            previousHub.publish("connected",
                    Map.of("session", sessionId, "cwd", workDir));
        }

        var scan = SessionManager.findLastCompactBoundary(messages);
        String restored;
        if (scan.found()) {
            restored = "Session %s restored from compacted state (summary + %d kept + %d newer)."
                    .formatted(targetId, scan.boundary().keep().size(), scan.after().size());
        } else {
            restored = "Session %s restored (%d messages).".formatted(targetId, messages.size());
        }
        // 提示帧与 command_done 进新总线：前端重拉历史时会一并收到
        publish("system", Map.of("message", restored));
        publish("command_done", Map.of());
    }

    // ────────────────────────────────────────────────────────────────────
    // 用量落账（Session Memory Task 6）
    // ────────────────────────────────────────────────────────────────────

    /**
     * 每个 {@code agent.run} 之前重置累计基线。{@link AgentEvent.UsageEvent} 的
     * input/output 是**本 run 累计值**，不重置的话下一 run 的首个事件会把上一 run 的总量
     * 再算一遍增量。会话级序号 {@link #usageTurn} 不在这里清零（它跨 run 单调递增）。
     */
    void resetUsageRun() {
        usageRunInput = 0;
        usageRunOutput = 0;
    }

    /**
     * 累计值 → 当轮增量。累计值回退（例如重试或意外换了基线）时钳到 0：
     * 宁可少记一次用量，也不能把负数/倒扣写进 sidecar。
     */
    static int usageDelta(int cumulative, int previous) {
        return Math.max(0, cumulative - previous);
    }

    /**
     * 把一条 {@link AgentEvent.UsageEvent}（累计值）折算成当轮增量并落盘。
     *
     * <p>包级可见：{@code UsageWiringTest} 不启动 Javalin 也能量到这条链路。
     * 累计值回退时增量记 0，但采样行照写（序号仍 +1），保持事件条数与行数一致。
     */
    void recordUsage(String workDir, String sessionId, int cumulativeInput, int cumulativeOutput) {
        int in = usageDelta(cumulativeInput, usageRunInput);
        int out = usageDelta(cumulativeOutput, usageRunOutput);
        usageRunInput = cumulativeInput;
        usageRunOutput = cumulativeOutput;
        usageTurn++;
        SessionManager.saveUsage(workDir, sessionId, usageTurn, in, out);
    }

    /**
     * {@code GET /sessions/{id}/usage} 的响应体：逐轮采样 + 会话累计。
     * 文件缺失/未知会话由 {@link SessionManager#loadUsage} 返回空列表兜底（200 + 零值）。
     */
    static Map<String, Object> usageReport(String workDir, String sessionId) {
        var rows = SessionManager.loadUsage(workDir, sessionId);
        var turns = new ArrayList<Map<String, Object>>(rows.size());
        int totalIn = 0;
        int totalOut = 0;
        for (var row : rows) {
            turns.add(Map.of("turn", row.turn(), "input", row.input(), "output", row.output()));
            totalIn += row.input();
            totalOut += row.output();
        }
        return Map.of(
                "turns", turns,
                "totals", Map.of("input", totalIn, "output", totalOut));
    }

    // ────────────────────────────────────────────────────────────────────
    // Agent 事件消费
    // ────────────────────────────────────────────────────────────────────

    /** 从 Agent 事件队列中消费所有事件，推送到 WebSocket 客户端 */
    private void consumeAgentEvents() {
        var streamBuf = new StringBuilder();
        long startTime = System.currentTimeMillis();
        // 事件队列空不代表卡死：大上下文的首字可能要等几十秒，自动压缩还要先跑一次
        // 摘要调用（同样走 LLM）。以前 30 秒一次空轮询就判 "Stream timeout"，
        // 压测里明明在正常生成也会被判死。现在改成累计静默超时才报。
        long silenceMs = 0;

        while (true) {
            AgentEvent event;
            try {
                event = agentQueue.poll(30, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }

            if (event == null) {
                // 审批/追问等待期间队列本来就是空的：继续等，别把挂着审批的回合误报成超时
                if (!approvals.pendingIds().isEmpty()) {
                    continue;
                }
                silenceMs += 30_000;
                if (silenceMs < STREAM_SILENCE_LIMIT_MS) {
                    continue;
                }
                broadcast(Map.of("type", "error", "data", Map.of("message", "Stream timeout")));
                break;
            }
            silenceMs = 0;

            switch (event) {
                case AgentEvent.StreamText e -> {
                    streamBuf.append(e.text());
                    broadcast(Map.of("type", "stream_text", "data", Map.of("text", e.text())));
                }
                case AgentEvent.ThinkingText e -> {
                    broadcast(Map.of("type", "thinking_text", "data", Map.of("text", e.text())));
                }
                case AgentEvent.ThinkingComplete e -> {
                    // 前端自行处理 thinking 完成状态
                }
                case AgentEvent.ToolUseEvent e -> {
                    log("工具调用 %s id=%s", e.toolName(), e.toolId());
                    broadcast(Map.of("type", "tool_use", "data", Map.of(
                            "toolId", e.toolId(),
                            "toolName", e.toolName(),
                            "args", e.args() != null ? e.args() : Map.of()
                    )));
                }
                case AgentEvent.ToolResultEvent e -> {
                    // 工具结果前先结束当前流式文本
                    if (!streamBuf.isEmpty()) {
                        broadcast(Map.of("type", "stream_end", "data",
                                Map.of("text", streamBuf.toString())));
                        streamBuf.setLength(0);
                    }
                    log("工具%s %s 用时=%.2fs", e.isError() ? "失败" : "完成", e.toolName(), e.elapsed());
                    broadcast(Map.of("type", "tool_result", "data", Map.of(
                            "toolId", e.toolId(),
                            "toolName", e.toolName(),
                            "output", e.output() != null ? e.output() : "",
                            "isError", e.isError(),
                            "elapsed", e.elapsed()
                    )));
                }
                case AgentEvent.PermissionRequestEvent e -> {
                    // opt-in 才广播：id 生命周期归 ApprovalRegistry（events.md §6）
                    String id = approvals.registerPermission(e.toolName(), e.description(), e.future());
                    log("审批请求 %s 工具=%s 说明=%s", id, e.toolName(), e.description());
                    broadcast(Map.of("type", "permission_request", "data", Map.of(
                            "id", id,
                            "toolName", e.toolName(),
                            "description", e.description()
                    )));
                }
                case AgentEvent.AskUserRequestEvent e -> {
                    String id = approvals.registerQuestion(e.questions(), e.future());
                    log("追问请求 %s 问题数=%d", id, e.questions().size());
                    // 将 Question 转换为前端可解析的 JSON 结构
                    var questions = e.questions().stream().map(q -> Map.of(
                            "question", q.text() != null ? q.text() : "",
                            "options", q.options() == null ? List.of()
                                    : q.options().stream()
                                    .map(o -> o.label() != null ? o.label() : "")
                                    .toList()
                    )).toList();
                    broadcast(Map.of("type", "ask_user", "data", Map.of(
                            "id", id,
                            "questions", questions
                    )));
                }
                case AgentEvent.ToolOutputChunkEvent e -> {
                    broadcast(Map.of("type", "tool_output_chunk", "data", Map.of(
                            "toolId", e.toolId(),
                            "chunk", e.chunk() != null ? e.chunk() : "",
                            "stream", e.stream() != null ? e.stream() : "stdout"
                    )));
                }
                case AgentEvent.FileChangeEvent e -> {
                    broadcast(Map.of("type", "file_change", "data", Map.of(
                            "path", e.path(),
                            "kind", e.kind(),
                            "before", e.before() != null ? e.before() : "",
                            "after", e.after() != null ? e.after() : "",
                            "toolId", e.toolId() != null ? e.toolId() : ""
                    )));
                }
                case AgentEvent.TodoUpdateEvent e -> {
                    SessionManager.saveTodos(System.getProperty("user.dir"), sessionId,
                            e.items() != null ? e.items() : List.of());
                    broadcast(Map.of("type", "todo_update", "data", Map.of(
                            "items", e.items() != null ? e.items() : List.of()
                    )));
                }
                case AgentEvent.TurnComplete e -> {
                    if (!streamBuf.isEmpty()) {
                        broadcast(Map.of("type", "stream_end", "data",
                                Map.of("text", streamBuf.toString())));
                        streamBuf.setLength(0);
                    }
                    broadcast(Map.of("type", "turn_complete", "data", Map.of("turn", e.turn())));
                }
                case AgentEvent.LoopComplete e -> {
                    // 最后一段流式文本持久化到 session
                    if (!streamBuf.isEmpty()) {
                        String workDir = System.getProperty("user.dir");
                        // 助手消息由主循环在进入对话历史时落盘
                        broadcast(Map.of("type", "stream_end", "data",
                                Map.of("text", streamBuf.toString())));
                        streamBuf.setLength(0);
                    }
                    double elapsed = (System.currentTimeMillis() - startTime) / 1000.0;
                    log("LoopComplete turns=%d 用时=%.1fs", e.totalTurns(), elapsed);
                    broadcast(Map.of("type", "loop_complete", "data", Map.of(
                            "totalTurns", e.totalTurns(),
                            "elapsed", elapsed
                    )));
                    return; // Agent 循环结束
                }
                case AgentEvent.UsageEvent e -> {
                    broadcast(Map.of("type", "usage", "data", Map.of(
                            "inputTokens", e.inputTokens(),
                            "outputTokens", e.outputTokens()
                    )));
                    // 广播的是 run 累计值（前端显示「本轮」）；落盘要折算成每轮增量
                    recordUsage(System.getProperty("user.dir"), sessionId,
                            e.inputTokens(), e.outputTokens());
                }
                case AgentEvent.ErrorEvent e -> {
                    log("Agent 错误：%s", e.message());
                    broadcast(Map.of("type", "error", "data", Map.of("message", e.message())));
                }
                case AgentEvent.CompactEvent e -> {
                    broadcast(Map.of("type", "compact", "data", EventCodec.compactData(
                            e.message(), e.summaryChars(), e.keepCount(),
                            e.beforeTokens(), e.afterTokens())));
                }
                case AgentEvent.RetryEvent e -> {
                    broadcast(Map.of("type", "retry", "data", Map.of(
                            "reason", e.reason(),
                            "waitMs", e.waitMs()
                    )));
                }
                case AgentEvent.CheckpointEvent e -> {
                    broadcast(Map.of("type", "checkpoint", "data", Map.of(
                            "id", e.id(),
                            "recordCount", e.recordCount(),
                            "userText", e.userText() != null ? e.userText() : "",
                            "ts", e.ts(),
                            "files", e.files() != null ? e.files() : List.of()
                    )));
                }
            }
        }
    }

    // ────────────────────────────────────────────────────────────────────
    // 权限和 AskUser 响应处理
    // ────────────────────────────────────────────────────────────────────

    /** 处理前端权限按钮的回复 */
    private void handlePermissionResponse(String id, String response, String feedback) {
        // 反馈只在拒绝时有意义，允许时忽略；未知/重复 id 静默忽略
        boolean settled = approvals.settlePermission(id, toReply(response, feedback));
        log("审批答复(WS) %s -> %s（%s）", id, response, settled ? "已生效" : "已结算过");
    }

    /** 把线上响应字符串映射成 {@link PermissionReply}。 */
    private static PermissionReply toReply(String response, String feedback) {
        PermissionResponse resp = switch (response == null ? "" : response) {
            case "allow" -> PermissionResponse.ALLOW;
            case "allowAlways" -> PermissionResponse.ALLOW_ALWAYS;
            default -> PermissionResponse.DENY;
        };
        return new PermissionReply(resp, resp == PermissionResponse.DENY ? feedback : "");
    }

    /** {@code Authorization: Bearer <token>} 校验。 */
    private boolean authorized(Context ctx) {
        String header = ctx.header("Authorization");
        if (header == null || !header.startsWith("Bearer ")) {
            return false;
        }
        return serverToken.matches(header.substring("Bearer ".length()).trim());
    }

    /** 处理前端 AskUser 对话框的回复 */
    private void handleAskUserResponse(String id, Map<String, String> answers) {
        approvals.settleQuestion(id, answers);
    }

    // ────────────────────────────────────────────────────────────────────
    // 命令列表
    // ────────────────────────────────────────────────────────────────────

    /** 构建命令列表供前端斜杠菜单使用 */
    private List<Map<String, String>> buildCommandList() {
        var list = new ArrayList<Map<String, String>>();
        for (var cmd : cmdRegistry.listVisible()) {
            list.add(Map.of(
                    "name", cmd.name(),
                    "description", cmd.description()
            ));
        }
        return list;
    }

    // ────────────────────────────────────────────────────────────────────
    // 会话管理（浏览器多会话）
    // ────────────────────────────────────────────────────────────────────

    /** 会话列表：磁盘上的历史会话 + 当前会话（新会话尚未落盘时也要出现）。 */
    private List<Map<String, Object>> sessionList() {
        String workDir = System.getProperty("user.dir");
        var list = new ArrayList<Map<String, Object>>();
        for (var s : SessionManager.listSessions(workDir)) {
            list.add(Map.of(
                    "sessionId", s.id(),
                    "title", s.firstMessage() == null ? "新会话" : s.firstMessage(),
                    "messageCount", s.messageCount(),
                    "updatedAt", s.modTime() == null ? 0L : s.modTime().toEpochMilli(),
                    "current", s.id().equals(sessionId)));
        }
        if (list.stream().noneMatch(m -> Boolean.TRUE.equals(m.get("current")))) {
            list.add(0, Map.of(
                    "sessionId", sessionId,
                    "title", "新会话",
                    "messageCount", 0,
                    "updatedAt", 0L,
                    "current", true));
        }
        return list;
    }

    /** 切到某个会话：重建对话、换 sessionId/文件历史/事件总线，再把历史灌进新总线。 */
    private void switchToSession(String targetId, List<SessionManager.SessionMessage> messages) {
        // 先把当前会话的完整事件流留档：切回来时工具卡/追问卡/审批卡才不丢
        List<EventEnvelope> previous = hub.buffered();
        if (!previous.isEmpty()) {
            sessionBuffers.put(sessionId, previous);
            trimSessionBuffers();
        }

        resetSession(targetId, SessionManager.rebuildConversation(messages));
        // 切到目标会话自己的总线：观察窗/重连的 Last-Event-ID 只在这条总线内解释
        hub = hubs.forSession(targetId);
        publishHistory(hub, sessionBuffers.get(targetId), () -> replayMessages(messages), this::publish);
    }

    /**
     * 把目标会话的历史灌进它的总线：仅当该总线还没持有完整历史时才写。
     *
     * <p>服务端启动/首次激活时目标总线是空的，历史必须灌；而观察窗或此前切换留下的 hub
     * 可能已经持有同一批 {@code replay_*} 帧（{@link SessionHubs} 只按容量淘汰、不清空），
     * 再灌一遍就会让 {@code GET /messages} 与前端时间线重复。此时直接跳过——保留下来的
     * 帧本身就是正确的历史，客户端重连后本来就会重拉 {@code /messages}。
     *
     * <p>抽成静态方法（纯逻辑、不起 Javalin）是为了用单测锁住"只发一次"的约定。
     *
     * @return 是否真的写入：已持有完整历史返回 {@code false}
     */
    static boolean publishHistory(SseHub target, List<EventEnvelope> cached,
                                  Runnable replayFromDisk,
                                  BiConsumer<String, Object> sink) {
        if (target.hasCompleteHistory()) {
            return false;
        }
        if (cached != null && !cached.isEmpty()) {
            for (EventEnvelope frame : cached) {
                sink.accept(frame.type(), frame.data());
            }
        } else {
            replayFromDisk.run();
        }
        target.markHistoryComplete();
        return true;
    }

    /** 进程内没留档（如重启后）时，从磁盘消息重建：文本 + 工具调用链。 */
    private void replayMessages(List<SessionManager.SessionMessage> messages) {
        String workDir = System.getProperty("user.dir");
        replayFrames(messages, new FileHistory(workDir, sessionId).getSnapshots(), this::publish);
    }

    /**
     * 回放帧生成（纯逻辑、无 IO）：按记录顺序产出 {@code replay_*} / {@code tool_use} /
     * {@code tool_result} / {@code checkpoint} 帧。activate、重启恢复与 {@code /resume}
     * 共用这一条路径，抽成静态方法是为了用单测锁住跨端契约。
     *
     * <p>回放锚点（Task 4/T11）：每条消息带 record 序号，检查点按 recordCount 插在对应
     * 消息之前，前端时间线才能把检查点挂到正确的那一轮上。record 从 0 开始，是
     * {@link SessionManager#loadSession} 的记录下标（跳过空行/坏行/空记录），不是 JSONL
     * 物理行号；搜索命中的 record 同口径。
     */
    static void replayFrames(List<SessionManager.SessionMessage> messages,
                             List<FileHistory.Snapshot> snapshots,
                             BiConsumer<String, Map<String, Object>> sink) {
        var checkpoints = new ArrayList<>(snapshots);
        checkpoints.sort(Comparator.comparingInt(FileHistory.Snapshot::recordCount));
        int checkpointCursor = 0;
        for (int index = 0; index < messages.size(); index++) {
            while (checkpointCursor < checkpoints.size()
                    && checkpoints.get(checkpointCursor).recordCount() == index) {
                sink.accept("checkpoint", checkpointFrame(checkpoints.get(checkpointCursor)));
                checkpointCursor++;
            }
            var m = messages.get(index);
            String text = m.content() == null ? "" : m.content();
            switch (m.role()) {
                case "user" -> sink.accept("replay_user", Map.of("text", text, "record", index));
                case "assistant" -> sink.accept("replay_assistant", Map.of("text", text, "record", index));
                default -> { /* 工具/系统消息在下面按块回放 */ }
            }
            for (var tu : m.toolUses()) {
                sink.accept("tool_use", Map.of(
                        "toolId", tu.toolUseId() == null ? "" : tu.toolUseId(),
                        "toolName", tu.toolName() == null ? "" : tu.toolName(),
                        "args", tu.arguments() == null ? Map.of() : tu.arguments(),
                        "record", index));
            }
            for (var tr : m.toolResults()) {
                Map<String, Object> data = new LinkedHashMap<>();
                data.put("toolId", tr.toolUseId() == null ? "" : tr.toolUseId());
                data.put("output", tr.content() == null ? "" : tr.content());
                data.put("isError", tr.isError());
                data.put("record", index);
                sink.accept("tool_result", data);
            }
        }
        // 压缩后记录数与回放条数可能对不上，剩下的检查点统一补发
        while (checkpointCursor < checkpoints.size()) {
            sink.accept("checkpoint", checkpointFrame(checkpoints.get(checkpointCursor)));
            checkpointCursor++;
        }
    }

    /** 回放一条检查点帧：字段与实时 checkpoint 事件保持一致。 */
    private void publishCheckpoint(FileHistory.Snapshot snapshot) {
        publish("checkpoint", checkpointFrame(snapshot));
    }

    /** 检查点帧 payload；实时 checkpoint 事件与回放共用，字段不能分叉。 */
    static Map<String, Object> checkpointFrame(FileHistory.Snapshot snapshot) {
        return Map.of(
                "id", snapshot.id(),
                "recordCount", snapshot.recordCount(),
                "userText", snapshot.userText() != null ? snapshot.userText() : "",
                "ts", snapshot.timestamp() != null ? snapshot.timestamp().toEpochMilli() : 0L,
                "files", List.copyOf(snapshot.backups().keySet()));
    }

    private void trimSessionBuffers() {
        if (sessionBuffers.size() <= 32) {
            return;
        }
        var it = sessionBuffers.keySet().iterator();
        if (it.hasNext()) {
            it.next();
            it.remove();
        }
    }

    /** 重置会话相关状态；{@code conv} 为 null 表示新会话（空对话）。 */
    private void resetSession(String id, ConversationManager conv) {
        // 被换下的旧总线的缓冲已是一段完整历史（可能之后还会被 publish 一条 clear 标脏），
        // 之后切回该会话就不该再重灌同一批帧。
        if (hub != null && !id.equals(hub.sessionId())) {
            hub.markHistoryComplete();
        }
        sessionId = id;
        conversation = conv != null ? conv : new ConversationManager();
        if (agent != null) agent.setSessionId(id);
        String workDir = System.getProperty("user.dir");
        todoStore.replace(SessionManager.loadTodos(workDir, id));
        resetUsageRun();
        reseedUsageTurn(workDir, id);
        rebindFileHistory(id);
        // 切换/新建会话后对话是新的（或由 JSONL 重建），MCP 指令提醒需要在新会话里再注入一次
        rearmMcpInstructionsIfMissing();
        hub = hubs.forSession(id);
        publish("commands", buildCommandList());
        publish("connected", Map.of("session", id, "cwd", workDir));
        publish("todo_update", Map.of("items", todoStore.items()));
    }

    /**
     * 按会话 sidecar 已有最大 turn 续号（无 sidecar → 0，下一次落盘即 turn 1）。
     *
     * <p>用量序号是会话级的：{@link #resetSession}（启动恢复/切换/新建）与
     * {@code /resume}（只换 {@code sessionId}、不走 resetSession 的路径）必须共用这里；
     * 少一处续号就会沿用上一个会话的计数器，与目标会话历史行重号，{@code /usage} 出现重复 turn。
     *
     * <p>{@code workDir} 显式传入（而不是取 {@code user.dir}）让测试能把实例指向临时目录，
     * 不用改 JVM 全局属性。
     */
    void reseedUsageTurn(String workDir, String id) {
        usageTurn = SessionManager.loadUsage(workDir, id).stream()
                .mapToInt(SessionManager.UsageRecord::turn).max().orElse(0);
    }

    /**
     * 把文件历史重新绑定到会话：{@code sessionId} 一旦切换，{@link FileHistory} 与 Agent、
     * 编辑/写入工具必须一起换，否则回滚会截断和恢复错误会话的文件（两个实例的 snapshot id 都从 0 开始）。
     */
    private void rebindFileHistory(String id) {
        String workDir = System.getProperty("user.dir");
        fileHistory = new FileHistory(workDir, id);
        fileHistorySessionId = id;
        if (agent != null) agent.setFileHistory(fileHistory);
        if (registry != null) {
            for (var tool : registry.listTools()) {
                if (tool instanceof com.mewcode.tool.impl.EditFileTool ef) ef.setFileHistory(fileHistory);
                if (tool instanceof com.mewcode.tool.impl.WriteFileTool wf) wf.setFileHistory(fileHistory);
            }
        }
    }

    /**
     * 对话被重建（回滚 / resume / 切换会话）后按需重新排队 MCP 指令提醒：它只是内存消息、
     * 不写 JSONL，重建后自然丢失；但如果历史里还留着（例如 CODE_ONLY 回滚），再排队会让下一轮
     * 追加重复的一份。所以以「历史里没有该提醒」为准，重复注入比提示缺失更难排查。
     */
    private void rearmMcpInstructionsIfMissing() {
        String seed = mcpInstructionSeed;
        if (seed.isEmpty()) return;
        if (conversation.hasReminderContaining("# MCP Server Instructions")) return;
        mcpInstructions = seed;
    }

    // ────────────────────────────────────────────────────────────────────
    // WebSocket 广播
    // ────────────────────────────────────────────────────────────────────

    /**
     * 兼容旧调用点的下行出口：统一走 SSE 总线。
     *
     * <p>{@code msg} 形如 {@code {type, data}}；{@code data} 缺省为空对象。
     * 新代码请直接调用 {@link #publish(String, Object)}。
     */
    private void broadcast(Map<String, Object> msg) {
        if (hub == null) return;
        Object data = msg.getOrDefault("data", Map.of());
        hub.publish((String) msg.get("type"), data);
    }

    /** 下发一个事件：桥层分配 seq、入补发缓冲、广播给所有 SSE 订阅者。 */
    private void publish(String type, Object data) {
        if (hub != null) hub.publish(type, data);
    }

    /**
     * 下发当前上下文占用量（Task 4）：{@code used} 是按消息估算的当前 token 数，
     * {@code window} 是模型解析出的上下文窗口。统计失败不能影响正常回合。
     */
    private void emitContextUsage() {
        try {
            int used = ContextCompactor.currentTokens(conversation.getMessages(), null);
            int window = providers.get(0).resolvedContextWindow();
            publish("context_usage", Map.of("used", used, "window", window));
        } catch (RuntimeException e) {
            log("context_usage 计算失败：%s", e.getMessage());
        }
    }

    // ────────────────────────────────────────────────────────────────────
    // 工具方法
    // ────────────────────────────────────────────────────────────────────

    /** 从地址字符串解析端口号（支持 ":18888" 和 "0.0.0.0:18888" 格式） */
    private static int parsePort(String addr) {
        if (addr == null || addr.isEmpty()) return 18888;
        int colonIdx = addr.lastIndexOf(':');
        if (colonIdx >= 0) {
            try {
                return Integer.parseInt(addr.substring(colonIdx + 1));
            } catch (NumberFormatException e) {
                return 18888;
            }
        }
        try {
            return Integer.parseInt(addr);
        } catch (NumberFormatException e) {
            return 18888;
        }
    }

    // ── Hook 事件名 / 动作类型解析（复刻 MewCodeModel） ──────────────
    private static HookEngine.EventName parseEventName(String s) {
        if (s == null) return HookEngine.EventName.SESSION_START;
        return switch (s.toLowerCase()) {
            case "session_start" -> HookEngine.EventName.SESSION_START;
            case "session_end" -> HookEngine.EventName.SESSION_END;
            case "turn_start" -> HookEngine.EventName.TURN_START;
            case "turn_end" -> HookEngine.EventName.TURN_END;
            case "pre_send" -> HookEngine.EventName.PRE_SEND;
            case "post_receive" -> HookEngine.EventName.POST_RECEIVE;
            case "pre_tool_use" -> HookEngine.EventName.PRE_TOOL_USE;
            case "post_tool_use" -> HookEngine.EventName.POST_TOOL_USE;
            case "shutdown" -> HookEngine.EventName.SHUTDOWN;
            default -> HookEngine.EventName.SESSION_START;
        };
    }

    private static HookEngine.ActionType parseActionType(String s) {
        if (s == null) return HookEngine.ActionType.COMMAND;
        return switch (s.toLowerCase()) {
            case "command" -> HookEngine.ActionType.COMMAND;
            case "prompt" -> HookEngine.ActionType.PROMPT;
            case "http" -> HookEngine.ActionType.HTTP;
            case "agent" -> HookEngine.ActionType.AGENT;
            default -> HookEngine.ActionType.COMMAND;
        };
    }

    // ────────────────────────────────────────────────────────────────────
    // 终端 WS 辅助（spec C2）
    // ────────────────────────────────────────────────────────────────────

    /**
     * 终端读线程 / WS 回调里发帧：连接已断时静默丢弃，不能把泵线程带崩。
     *
     * <p>Jetty 的 RemoteEndpoint 不允许并发 send：ready 由 WS 线程发、output 由泵线程发，
     * 不加锁会触发"并发写"导致连接被关（实测就是 close 1011）。同一 WsContext 串行化即可。
     */
    private static void sendQuiet(WsContext ctx, String text) {
        synchronized (ctx) {
            try {
                ctx.send(text);
            } catch (Exception ignored) {
                // 客户端已断开
            }
        }
    }

    /**
     * 终端启动失败时给前端的可读原因：原生库静态初始化失败只有类名，必须补上类型，
     * 否则 UI 上只剩一句"连接断开"，看不出到底是 PTY 起来了没。
     */
    private static String describeTerminalError(Throwable error) {
        Throwable root = error;
        while (root.getCause() != null && root.getCause() != root) {
            root = root.getCause();
        }
        String message = root.getMessage();
        if (message == null || message.isBlank()) {
            message = error.getClass().getSimpleName();
        }
        if (root.getClass() == error.getClass()) {
            return message;
        }
        return message + " (" + error.getClass().getSimpleName() + " → "
                + root.getClass().getSimpleName() + ")";
    }

    /** 对"当前连接已打开终端"的行帧执行动作；没开就回一条可读错误。 */
    private void withAttached(WsContext ctx, Map<WsContext, String> attached,
                              java.util.function.Consumer<TerminalSession> action) {
        String sessionId = attached.get(ctx);
        if (sessionId == null) {
            sendQuiet(ctx, TerminalFrames.unavailable("尚未打开终端，先发 terminal_open"));
            return;
        }
        terminals.get(sessionId).ifPresentOrElse(action,
                () -> sendQuiet(ctx, TerminalFrames.unavailable("会话终端已回收")));
    }
}
