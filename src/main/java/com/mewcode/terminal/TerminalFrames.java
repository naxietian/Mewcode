package com.mewcode.terminal;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * `/terminal` WebSocket 的帧编解码（transport.md §10）。
 *
 * <p>终端流量是任意字节（含 ANSI 控制序列），不适合塞 JSON 字符串，所以统一 base64；
 * 帧是文本 JSON，便于抓包和浏览器侧调试。这里只做"语法/大小/类型"校验，
 * 进程是否存在、能否启动由 {@link TerminalRegistry} 与桥接层处理。
 */
public final class TerminalFrames {

    /** 单帧允许的最大解码字节数：内存按键一次远小于这个值，超了说明客户端有问题。 */
    public static final int MAX_DATA_BYTES = 256 * 1024;

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private TerminalFrames() {}

    /** 解析出来的上行帧。 */
    public record Incoming(Type type, String sessionId, byte[] data, Integer cols, Integer rows) {
        public enum Type { OPEN, INPUT, RESIZE, CLOSE }
    }

    public static Incoming parse(String text) {
        JsonNode root;
        try {
            root = MAPPER.readTree(text == null ? "" : text);
        } catch (Exception error) {
            throw new IllegalArgumentException("帧不是合法 JSON：" + error.getMessage());
        }
        String type = root.path("type").asText("");
        switch (type) {
            case "terminal_open" -> {
                String sessionId = root.path("sessionId").asText("").strip();
                if (sessionId.isBlank()) throw new IllegalArgumentException("terminal_open 缺少 sessionId");
                return new Incoming(Incoming.Type.OPEN, sessionId, null,
                        cols(root), rows(root));
            }
            case "terminal_input" -> {
                byte[] data = decode(root.path("data").asText(""));
                return new Incoming(Incoming.Type.INPUT, null, data, null, null);
            }
            case "terminal_resize" -> {
                return new Incoming(Incoming.Type.RESIZE, null, null, cols(root), rows(root));
            }
            case "terminal_close" -> {
                return new Incoming(Incoming.Type.CLOSE, null, null, null, null);
            }
            default -> throw new IllegalArgumentException("未知终端帧类型：" + type);
        }
    }

    public static String ready(String sessionId, String shell, int cols, int rows, byte[] buffered) {
        Map<String, Object> frame = new LinkedHashMap<>();
        frame.put("type", "terminal_ready");
        frame.put("sessionId", sessionId);
        frame.put("shell", shell);
        frame.put("cols", cols);
        frame.put("rows", rows);
        frame.put("buffered", Base64.getEncoder().encodeToString(buffered == null ? new byte[0] : buffered));
        return write(frame);
    }

    public static String output(byte[] data) {
        Map<String, Object> frame = new LinkedHashMap<>();
        frame.put("type", "terminal_output");
        frame.put("data", Base64.getEncoder().encodeToString(data == null ? new byte[0] : data));
        return write(frame);
    }

    public static String exit(int code) {
        return write(Map.of("type", "terminal_exit", "code", code));
    }

    /** C6：后端不可用/启动失败时给前端的可读说明，前端显示但不影响其他功能。 */
    public static String unavailable(String reason) {
        return write(Map.of("type", "terminal_error", "message", "终端不可用：" + reason));
    }

    public static byte[] decode(String base64) {
        if (base64 == null || base64.isEmpty()) return new byte[0];
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(base64);
        } catch (IllegalArgumentException error) {
            throw new IllegalArgumentException("终端帧 data 必须是 base64");
        }
        if (bytes.length > MAX_DATA_BYTES) {
            throw new IllegalArgumentException("终端帧过大：" + bytes.length + " 字节");
        }
        return bytes;
    }

    public static String text(byte[] bytes) {
        return new String(bytes, StandardCharsets.UTF_8);
    }

    private static Integer cols(JsonNode root) {
        return root.has("cols") ? clamp(root.path("cols").asInt(80)) : null;
    }

    private static Integer rows(JsonNode root) {
        return root.has("rows") ? clamp(root.path("rows").asInt(24)) : null;
    }

    private static Integer clamp(int value) {
        return Math.min(1000, Math.max(2, value));
    }

    private static String write(Object frame) {
        try {
            return MAPPER.writeValueAsString(frame);
        } catch (Exception error) {
            throw new IllegalStateException("终端帧序列化失败", error);
        }
    }
}
