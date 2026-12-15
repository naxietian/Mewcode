package com.mewcode.remote.protocol;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mewcode.agent.AgentEvent;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 唯一的线上编解码点：{@code AgentEvent} / 任意负载 → 契约 JSON 与 SSE 帧。
 *
 * <p>契约：docs/02-protocol/events.md §2（帧格式）、§2.1（SSE 帧）。字段顺序固定为
 * type、seq、sessionId、ts、data，便于快照测试逐字比对。
 */
public final class EventCodec {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private EventCodec() {
    }

    /** 组装帧，字段顺序固定；{@code data} 为 null 时输出 {@code {}}。 */
    public static Map<String, Object> frame(EventEnvelope env) {
        Map<String, Object> frame = new LinkedHashMap<>();
        frame.put("type", env.type());
        frame.put("seq", env.seq());
        frame.put("sessionId", env.sessionId());
        frame.put("ts", env.ts());
        frame.put("data", env.data() != null ? env.data() : Map.of());
        return frame;
    }

    /** 完整帧 JSON（SSE 的 {@code data:} 行内容）。 */
    public static String toSseData(EventEnvelope env) {
        try {
            return MAPPER.writeValueAsString(frame(env));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("cannot encode event " + env.type(), e);
        }
    }

    /** 一个完整 SSE 帧：{@code id:}/{@code event:}/{@code data:} 三行 + 空行。 */
    public static String sseBlock(EventEnvelope env) {
        return "id: " + env.seq() + "\n"
                + "event: " + env.type() + "\n"
                + "data: " + toSseData(env) + "\n\n";
    }

    /** 便捷构造：用于桥层内部产生的事件（connected、command_done 等）。 */
    public static EventEnvelope of(String type, long seq, String sessionId, Object data) {
        return new EventEnvelope(type, seq, sessionId, System.currentTimeMillis(), data);
    }

    /**
     * {@code AgentEvent} → 线上语义。返回 {@code null} 表示该事件不下发。
     *
     * <p>不下发的两类：{@code ThinkingComplete}（前端不需要签名）与
     * {@code PermissionRequestEvent}/{@code AskUserRequestEvent}（它们的 id 生命周期归
     * {@code ApprovalRegistry}，见 events.md §3.1 与 §6）。
     */
    public static EventPayload from(AgentEvent event) {
        return switch (event) {
            case AgentEvent.StreamText e -> new EventPayload("stream_text", Map.of("text", e.text()));
            case AgentEvent.ThinkingText e -> new EventPayload("thinking_text", Map.of("text", e.text()));
            case AgentEvent.ThinkingComplete e -> null;
            case AgentEvent.ToolUseEvent e -> new EventPayload("tool_use", Map.of(
                    "toolId", e.toolId(),
                    "toolName", e.toolName(),
                    "args", e.args() != null ? e.args() : Map.of()));
            case AgentEvent.ToolResultEvent e -> new EventPayload("tool_result", Map.of(
                    "toolId", e.toolId(),
                    "toolName", e.toolName(),
                    "output", e.output() != null ? e.output() : "",
                    "isError", e.isError(),
                    "elapsed", e.elapsed()));
            case AgentEvent.TurnComplete e -> new EventPayload("turn_complete", Map.of("turn", e.turn()));
            case AgentEvent.LoopComplete e -> new EventPayload("loop_complete",
                    Map.of("totalTurns", e.totalTurns()));
            case AgentEvent.UsageEvent e -> new EventPayload("usage", Map.of(
                    "inputTokens", e.inputTokens(),
                    "outputTokens", e.outputTokens()));
            case AgentEvent.ErrorEvent e -> new EventPayload("error", Map.of("message", e.message()));
            case AgentEvent.CompactEvent e -> new EventPayload("compact", compactData(
                    e.message(), e.summaryChars(), e.keepCount(), e.beforeTokens(), e.afterTokens()));
            case AgentEvent.RetryEvent e -> new EventPayload("retry", Map.of(
                    "reason", e.reason(),
                    "waitMs", e.waitMs()));
            case AgentEvent.PermissionRequestEvent e -> null;
            case AgentEvent.AskUserRequestEvent e -> null;
            case AgentEvent.ToolOutputChunkEvent e -> new EventPayload("tool_output_chunk", Map.of(
                    "toolId", e.toolId(),
                    "chunk", e.chunk() != null ? e.chunk() : "",
                    "stream", e.stream() != null ? e.stream() : "stdout"));
            case AgentEvent.FileChangeEvent e -> new EventPayload("file_change", Map.of(
                    "path", e.path(),
                    "kind", e.kind(),
                    "before", e.before() != null ? e.before() : "",
                    "after", e.after() != null ? e.after() : "",
                    "toolId", e.toolId() != null ? e.toolId() : ""));
            case AgentEvent.TodoUpdateEvent e -> new EventPayload("todo_update", Map.of(
                    "items", e.items() != null ? e.items() : List.of()));
            case AgentEvent.CheckpointEvent e -> new EventPayload("checkpoint", Map.of(
                    "id", e.id(),
                    "recordCount", e.recordCount(),
                    "userText", e.userText() != null ? e.userText() : "",
                    "ts", e.ts(),
                    "files", e.files() != null ? e.files() : List.of()));
        };
    }

    /**
     * compact 事件的 {@code data}：{@code message} 保留给旧消费者，其余四个指标
     * 供 Web 端压缩分隔条使用。桥层（RemoteServer）也复用同一形状。
     */
    public static Map<String, Object> compactData(String message, int summaryChars,
                                                  int keepCount, int beforeTokens, int afterTokens) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("message", message != null ? message : "");
        data.put("summaryChars", summaryChars);
        data.put("keepCount", keepCount);
        data.put("beforeTokens", beforeTokens);
        data.put("afterTokens", afterTokens);
        return data;
    }
}
