package com.mewcode.agent;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;

/**
 * 写类工具执行前后的文件快照，用来产出 {@link AgentEvent.FileChangeEvent}。
 *
 * <p>契约见 docs/02-protocol/events.md §3.2：{@code file_change} 传全量内容，
 * 单侧超过 64 KB 截断（截断不是错误，是契约允许的降级）。
 */
public final class FileChangeProbe {

    public static final long MAX_SIDE_BYTES = 64 * 1024;
    private static final Set<String> WRITING_TOOLS = Set.of("WriteFile", "EditFile");

    private FileChangeProbe() {
    }

    /** 执行前快照：文件不存在或不可读时返回 {@code null}（= 即将是 create）。 */
    public static String snapshot(String toolName, Map<String, Object> args) {
        Path path = pathOf(toolName, args);
        if (path == null) {
            return null;
        }
        return readIfRegular(path);
    }

    /** 执行后对比：没有变化返回 {@code null}。 */
    public static AgentEvent.FileChangeEvent diff(String toolId, String toolName,
                                                 Map<String, Object> args, String before) {
        Path path = pathOf(toolName, args);
        if (path == null) {
            return null;
        }
        String after = readIfRegular(path);
        if (after == null && before == null) {
            return null;
        }
        if (after != null && after.equals(before)) {
            return null;
        }
        String kind = before == null ? "create" : (after == null ? "delete" : "modify");
        return new AgentEvent.FileChangeEvent(displayPath(args, path), kind, before, after, toolId);
    }

    private static Path pathOf(String toolName, Map<String, Object> args) {
        if (!WRITING_TOOLS.contains(toolName) || args == null) {
            return null;
        }
        Object raw = args.get("file_path");
        if (raw == null || raw.toString().isBlank()) {
            return null;
        }
        try {
            return Path.of(raw.toString()).toAbsolutePath().normalize();
        } catch (Exception e) {
            return null;
        }
    }

    private static String readIfRegular(Path path) {
        try {
            if (!Files.isRegularFile(path)) {
                return null;
            }
            String content = Files.readString(path, StandardCharsets.UTF_8);
            return truncate(content);
        } catch (Exception e) {
            return null;
        }
    }

    private static String truncate(String content) {
        return content.length() > MAX_SIDE_BYTES ? content.substring(0, (int) MAX_SIDE_BYTES) : content;
    }

    private static String displayPath(Map<String, Object> args, Path resolved) {
        Object raw = args.get("file_path");
        return raw != null ? raw.toString() : resolved.toString();
    }
}