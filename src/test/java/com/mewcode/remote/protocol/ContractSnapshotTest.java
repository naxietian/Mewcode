package com.mewcode.remote.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.mewcode.agent.AgentEvent;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;

/**
 * 契约锁：docs/02-protocol/events.md §3 的 15 个 type 与帧外壳形状不得漂移。
 *
 * <p>这个测试是"协议先冻"的回归闸门：任何 type 改名或外壳字段增删都会在这里红。
 */
class ContractSnapshotTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    /** §3.1 + §3.2 的完整下行 type 集合。 */
    private static final Set<String> CONTRACT_TYPES = Set.of(
            "stream_text", "thinking_text", "tool_use", "tool_output_chunk",
            "tool_result", "file_change", "turn_complete", "loop_complete",
            "usage", "error", "compact", "retry", "todo_update",
            "permission_request", "ask_user");

    @Test
    void codecCoversThirteenTypesAndApprovalOwnsTwo() {
        List<AgentEvent> codecEvents = List.of(
                new AgentEvent.StreamText("a"),
                new AgentEvent.ThinkingText("b"),
                new AgentEvent.ToolUseEvent("t", "Bash", Map.of()),
                new AgentEvent.ToolOutputChunkEvent("t", "x", "stdout"),
                new AgentEvent.ToolResultEvent("t", "Bash", "o", false, 1.0),
                new AgentEvent.FileChangeEvent("p", "modify", "a", "b", "t"),
                new AgentEvent.TodoUpdateEvent(List.of(
                        new com.mewcode.todo.TodoStore.Item("t1", "x", "pending", null))),
                new AgentEvent.TurnComplete(1),
                new AgentEvent.LoopComplete(1),
                new AgentEvent.UsageEvent(1, 1),
                new AgentEvent.ErrorEvent("e"),
                new AgentEvent.CompactEvent("c"),
                new AgentEvent.RetryEvent("r", 1L));

        var fromCodec = codecEvents.stream()
                .map(EventCodec::from)
                .map(EventPayload::type)
                .collect(java.util.stream.Collectors.toSet());

        assertEquals(13, fromCodec.size());
        assertEquals(Set.of("stream_text", "thinking_text", "tool_use", "tool_output_chunk",
                "tool_result", "file_change", "turn_complete", "loop_complete",
                "usage", "error", "compact", "retry", "todo_update"), fromCodec);
        assertTrue(CONTRACT_TYPES.containsAll(fromCodec));
    }

    @Test
    void envelopeFrameHasExactlyFiveFieldsInContractOrder() throws Exception {
        var env = EventCodec.of("stream_text", 7, "s1", Map.of("text", "hi"));
        String json = EventCodec.toSseData(env);

        int typeAt = json.indexOf("\"type\"");
        int seqAt = json.indexOf("\"seq\"");
        int sessionAt = json.indexOf("\"sessionId\"");
        int tsAt = json.indexOf("\"ts\"");
        int dataAt = json.indexOf("\"data\"");

        assertTrue(typeAt >= 0 && seqAt > typeAt && sessionAt > seqAt
                && tsAt > sessionAt && dataAt > tsAt, "字段顺序必须是 type/seq/sessionId/ts/data：" + json);

        var parsed = MAPPER.readValue(json, Map.class);
        assertEquals(Set.of("type", "seq", "sessionId", "ts", "data"), parsed.keySet());
        assertTrue(parsed.get("data") instanceof Map, "data 必须是 JSON 对象");
    }

    @Test
    void envelopeDefaultsDataToEmptyObject() throws Exception {
        var env = EventCodec.of("turn_complete", 1, "s1", null);
        var parsed = MAPPER.readValue(EventCodec.toSseData(env), Map.class);

        assertEquals(Map.of(), parsed.get("data"));
    }

    @Test
    void approvalEventsDoNotGoThroughCodec() {
        var perm = new AgentEvent.PermissionRequestEvent("Bash", "run", new CompletableFuture<>());
        var ask = new AgentEvent.AskUserRequestEvent(List.of(), new CompletableFuture<>());

        assertEquals(null, EventCodec.from(perm));
        assertEquals(null, EventCodec.from(ask));
    }
}
