package com.mewcode.session;

import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.BufferedReader;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Stream;

/**
 * 跨会话全文搜索（Session Memory Task 5）。
 *
 * <p>直接扫描 {@code <workDir>/.mewcode/sessions/*.jsonl}：用量侧车
 * ({@code *.usage.jsonl}) 不是对话记录，必须排除。会话文件按修改时间倒序，
 * 最多查 {@value #MAX_FILES} 个；单文件超过 {@value #MAX_FILE_BYTES} 字节跳过，
 * 避免一次搜索把大会话全读进内存。
 *
 * <p>匹配口径：{@code role}/{@code content} 都参与，大小写不敏感
 * ({@link Locale#ROOT})；{@code content} 为 null 的记录跳过。每条记录最多
 * {@value #MAX_MATCHES_PER_SESSION} 个命中。{@code record} 与
 * {@link SessionManager#loadSession(String, String)} 的下标对齐：只统计它也会产出的
 * 记录（跳过空行、坏行，以及既无文本又无工具块的记录），不是 JSONL 物理行号。
 */
public final class SessionSearch {

    /** 一条命中：角色、带高亮的片段、0 基记录下标。 */
    public record Match(String role, String snippet, int record) {}

    /** 一个会话的命中集合；{@code title} 为第一条 user 记录前 60 字。 */
    public record Hit(String sessionId, String title, long mtime, List<Match> matches) {
        public Hit {
            matches = matches == null ? List.of() : List.copyOf(matches);
        }
    }

    /** 与 SessionManager 同一套落盘格式（{@code {role, content}} 两字段足够）。 */
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private static final String SESSION_SUFFIX = ".jsonl";
    /** 用量侧车后缀：以 .jsonl 结尾但不是会话记录，列表/搜索都必须排除。 */
    private static final String USAGE_SUFFIX = ".usage.jsonl";
    private static final long MAX_FILE_BYTES = 8L * 1024 * 1024;
    private static final int MAX_FILES = 200;
    private static final int MAX_MATCHES_PER_SESSION = 3;
    private static final int SNIPPET_RADIUS = 40;
    private static final int TITLE_CHARS = 60;

    private SessionSearch() {}

    /**
     * 搜索工作目录下的全部会话。
     *
     * @param workDir 项目工作目录（会话落在 {@code workDir/.mewcode/sessions}）
     * @param query   关键词；null/空白返回空列表
     * @param limit   返回会话数上限，clamp 到 1..100
     * @return 按会话修改时间倒序的命中；无命中返回空列表
     */
    public static List<Hit> search(String workDir, String query, int limit) {
        if (workDir == null || workDir.isBlank() || query == null || query.isBlank()) {
            return List.of();
        }
        Path dir = Path.of(workDir, ".mewcode", "sessions");
        if (!Files.isDirectory(dir)) {
            return List.of();
        }
        int maxHits = Math.max(1, Math.min(100, limit));
        String needle = query.toLowerCase(Locale.ROOT);

        List<Path> files;
        try (Stream<Path> paths = Files.list(dir)) {
            files = paths
                    .filter(Files::isRegularFile)
                    .filter(SessionSearch::isSessionLog)
                    .filter(SessionSearch::withinSizeLimit)
                    .sorted(Comparator.comparingLong(SessionSearch::mtimeOrZero).reversed()
                            .thenComparing(file -> file.getFileName().toString()))
                    .limit(MAX_FILES)
                    .toList();
        } catch (IOException e) {
            return List.of();
        }

        List<Hit> hits = new ArrayList<>();
        for (Path file : files) {
            if (hits.size() >= maxHits) break;
            Hit hit = searchFile(file, needle);
            if (hit != null) hits.add(hit);
        }
        return hits;
    }

    private static boolean isSessionLog(Path file) {
        String name = file.getFileName().toString();
        return name.endsWith(SESSION_SUFFIX) && !name.endsWith(USAGE_SUFFIX);
    }

    private static boolean withinSizeLimit(Path file) {
        try {
            return Files.size(file) <= MAX_FILE_BYTES;
        } catch (IOException e) {
            return false;
        }
    }

    private static long mtimeOrZero(Path file) {
        try {
            return Files.getLastModifiedTime(file).toMillis();
        } catch (IOException e) {
            return 0L;
        }
    }

    /**
     * 与 {@code SessionManager.loadSession} 同口径：工具数组只有含 {@code Map} 元素时
     * 才产出工具块（非列表、空列表、全非 Map 元素都当作没有工具块）。
     */
    private static boolean hasToolItems(Object raw) {
        if (!(raw instanceof List<?> list)) return false;
        for (Object item : list) {
            if (item instanceof Map<?, ?>) return true;
        }
        return false;
    }

    /** 扫描单个会话文件；没有任何命中返回 null。 */
    private static Hit searchFile(Path file, String needle) {
        List<Match> matches = new ArrayList<>();
        String firstUserContent = null;
        boolean firstUserSeen = false;
        int record = 0;
        try (BufferedReader reader = Files.newBufferedReader(file, StandardCharsets.UTF_8)) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (line.isBlank()) continue;
                Map<?, ?> map;
                try {
                    map = MAPPER.readValue(line, Map.class);
                } catch (IOException e) {
                    continue; // 跳过坏行，与 SessionManager.loadSession 一致
                }
                // JSON 字面量 null 会解析出 null（loadSession 会在这里 NPE，搜索不能跟着挂）
                if (map == null) continue;
                String role = map.get("role") instanceof String r ? r : "";
                String content = map.get("content") instanceof String c ? c : null;
                // 与 loadSession 一致：既无文本又无工具块的记录不产出，也不占下标
                boolean hasTools = hasToolItems(map.get("tool_uses"))
                        || hasToolItems(map.get("tool_results"));
                if ((content == null || content.isEmpty()) && !hasTools) continue;
                int index = record++;
                if (!firstUserSeen && "user".equals(role)) {
                    firstUserSeen = true;
                    firstUserContent = content;
                }
                // 命中数已满且标题已取到就不用再往下读了
                if (matches.size() >= MAX_MATCHES_PER_SESSION) {
                    if (firstUserSeen) break;
                    continue;
                }
                if (content == null) continue;

                String lowerContent = content.toLowerCase(Locale.ROOT);
                int hitIndex = lowerContent.indexOf(needle);
                boolean roleHit = !role.isEmpty() && role.toLowerCase(Locale.ROOT).contains(needle);
                if (hitIndex < 0 && !roleHit) continue;
                String snippet = hitIndex >= 0
                        ? snippet(content, hitIndex, needle.length())
                        : clip(content);
                matches.add(new Match(role, snippet, index));
            }
        } catch (IOException e) {
            return null;
        }
        if (matches.isEmpty()) return null;
        String sessionId = sessionId(file);
        String title = firstUserContent == null || firstUserContent.isBlank()
                ? sessionId
                : truncateTitle(firstUserContent);
        return new Hit(sessionId, title, mtimeOrZero(file), matches);
    }

    /** 文件名去掉 {@code .jsonl} 后缀即会话 ID。 */
    private static String sessionId(Path file) {
        String name = file.getFileName().toString();
        return name.substring(0, name.length() - SESSION_SUFFIX.length());
    }

    private static String truncateTitle(String content) {
        return content.length() <= TITLE_CHARS ? content : content.substring(0, TITLE_CHARS);
    }

    /**
     * 命中前后各取 {@value #SNIPPET_RADIUS} 字；命中文本用 {@code 【】} 包裹，
     * 两端截断处补省略号。源文本不足半径时片段自然短于源文本。
     *
     * <p>{@code hitIndex} 来自 {@code content.toLowerCase(Locale.ROOT)}，而
     * {@code toLowerCase} 不保证长度不变（如 {@code U+0130} 会展开成两个字符），
     * 所以所有下标都要先夹回 {@code [0, content.length()]}，避免抛
     * {@link StringIndexOutOfBoundsException} 把整个请求打成 500。
     */
    private static String snippet(String content, int hitIndex, int hitLength) {
        int length = content.length();
        int hitStart = Math.max(0, Math.min(hitIndex, length));
        int highlightEnd = Math.min(length, hitStart + Math.max(1, hitLength));
        int start = Math.max(0, hitStart - SNIPPET_RADIUS);
        int end = Math.min(length, highlightEnd + SNIPPET_RADIUS);
        StringBuilder sb = new StringBuilder(end - start + 8);
        if (start > 0) sb.append('…');
        sb.append(content, start, hitStart);
        sb.append('【').append(content, hitStart, highlightEnd).append('】');
        sb.append(content, highlightEnd, end);
        if (end < length) sb.append('…');
        return sb.toString();
    }

    /** 只在 role 命中时用的兜底片段：取开头，不包高亮。 */
    private static String clip(String content) {
        int limit = SNIPPET_RADIUS * 2;
        return content.length() <= limit ? content : content.substring(0, limit) + '…';
    }
}
