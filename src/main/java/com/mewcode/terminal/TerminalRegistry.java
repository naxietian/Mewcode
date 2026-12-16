package com.mewcode.terminal;

import java.io.IOException;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 每会话至多一个终端（spec C3）。注册表负责创建、复用、跟随与回收；
 * 进程创建藏在 {@link PtyFactory} 后面，Windows/mac/Linux 共用一套逻辑。
 */
public final class TerminalRegistry {

    /**
     * 一次 open 的结果。
     *
     * @param session 会话句柄
     * @param reused  true 表示面板是"重开"到一个仍存活的 PTY 上（而非新建），
     *                调用方应按需触发一次屏幕重绘，否则新观察者看到的是空屏（C3 + AC-M4-C4 的补充）
     */
    public record Opened(TerminalSession session, boolean reused) {}

    private final PtyFactory factory;
    private final Map<String, TerminalSession> sessions = new ConcurrentHashMap<>();

    public TerminalRegistry(PtyFactory factory) {
        this.factory = factory;
    }

    /** 生产入口：pty4j。 */
    public static TerminalRegistry withPty4j() {
        return new TerminalRegistry(new Pty4jFactory());
    }

    /** 取已有会话；没有就按默认 shell + 项目目录新建。 */
    public TerminalSession getOrCreate(String sessionId, String cwd, int cols, int rows) {
        return openOrCreate(sessionId, cwd, cols, rows).session();
    }

    /**
     * 打开会话：已有且仍存活就复用（C3：进程保留），进程已退出则回收后按新会话启动。
     * 用 {@link Opened#reused()} 区分"重开活会话"与"第一次打开"，前者需要触发重绘。
     */
    public Opened openOrCreate(String sessionId, String cwd, int cols, int rows) {
        TerminalSession previous = sessions.get(sessionId);
        if (previous != null && !previous.isAlive()) {
            // 进程已退出（用户 exit / 崩溃）：旧句柄不能复用，回收后按新会话启动。
            // 条件删除只移除自己看到的那个，避免并发 open 时误杀别人刚建的新会话。
            if (sessions.remove(sessionId, previous)) previous.close();
        }
        AtomicBoolean created = new AtomicBoolean();
        TerminalSession session = sessions.computeIfAbsent(sessionId, id -> {
            created.set(true);
            try {
                PtyProcessHandle process = factory.spawn(defaultShell(), cwd, cols, rows);
                return new TerminalSession(id, process);
            } catch (IOException error) {
                throw new IllegalStateException("终端启动失败：" + error.getMessage(), error);
            }
        });
        return new Opened(session, !created.get());
    }

    public Optional<TerminalSession> get(String sessionId) {
        return Optional.ofNullable(sessions.get(sessionId));
    }

    public List<String> activeSessions() {
        List<String> ids = new ArrayList<>();
        for (Map.Entry<String, TerminalSession> entry : sessions.entrySet()) {
            if (entry.getValue().isAlive()) ids.add(entry.getKey());
        }
        return ids;
    }

    /** 关闭并移除（C3：切换会话不关，只有显式关闭/退出才回收）。 */
    public void close(String sessionId) {
        TerminalSession session = sessions.remove(sessionId);
        if (session != null) session.close();
    }

    /** 应用退出时回收所有 PTY（C3：不留孤儿进程）。 */
    public void closeAll() {
        for (String id : new ArrayList<>(sessions.keySet())) close(id);
    }

    /** 默认 shell：Windows 优先 pwsh，其次 powershell，最后 cmd；Unix 用 $SHELL 或 /bin/sh。 */
    public static String defaultShell() {
        boolean windows = System.getProperty("os.name", "").toLowerCase().contains("win");
        if (!windows) {
            String shell = System.getenv("SHELL");
            return shell == null || shell.isBlank() ? "/bin/sh" : shell;
        }
        for (String candidate : List.of("pwsh.exe", "powershell.exe")) {
            String resolved = resolveOnPath(candidate);
            if (resolved != null) return resolved;
        }
        String comspec = System.getenv("ComSpec");
        return comspec == null || comspec.isBlank() ? "cmd.exe" : comspec;
    }

    private static String resolveOnPath(String executable) {
        String path = System.getenv("PATH");
        if (path == null) return null;
        for (String dir : path.split(";")) {
            if (dir.isBlank()) continue;
            var candidate = java.nio.file.Path.of(dir, executable);
            if (Files.isRegularFile(candidate)) return candidate.toString();
        }
        return null;
    }
}
