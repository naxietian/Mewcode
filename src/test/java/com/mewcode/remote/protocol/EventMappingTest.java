package com.mewcode.remote.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import com.mewcode.agent.AgentEvent;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;

/** 契约：docs/02-protocol/events.md §3.1 下行事件表（type 与 data 字段逐字一致）。 */
class EventMappingTest {

    @Test
    void streamTextMapsToStreamText() {
        var p = EventCodec.from(new AgentEvent.StreamText("hello"));
        assertEquals("stream_text", p.type());
        assertEquals(Map.of("text", "hello"), p.data());
    }

    @Test
    void thinkingTextMapsToThinkingText() {
        var p = EventCodec.from(new AgentEvent.ThinkingText("hmm"));
        assertEquals("thinking_text", p.type());
        assertEquals(Map.of("text", "hmm"), p.data());
    }

    @Test
    void thinkingCompleteIsNotDownstream() {
        assertNull(EventCodec.from(new AgentEvent.ThinkingComplete("t", "sig")),
                "ThinkingComplete 不下发（前端不需要签名）");
    }

    @Test
    void toolUseCarriesIdNameAndArgs() {
        var p = EventCodec.from(new AgentEvent.ToolUseEvent("t1", "Bash", Map.of("cmd", "ls")));
        assertEquals("tool_use", p.type());
        assertEquals(Map.of("toolId", "t1", "toolName", "Bash", "args", Map.of("cmd", "ls")), p.data());
    }

    @Test
    void toolUseWithNullArgsBecomesEmptyObject() {
        var p = EventCodec.from(new AgentEvent.ToolUseEvent("t1", "Bash", null));
        assertEquals(Map.of("toolId", "t1", "toolName", "Bash", "args", Map.of()), p.data());
    }

    @Test
    void toolResultCarriesStatusAndElapsed() {
        var p = EventCodec.from(new AgentEvent.ToolResultEvent("t1", "Bash", "out", false, 12.5));
        assertEquals("tool_result", p.type());
        assertEquals(Map.of("toolId", "t1", "toolName", "Bash", "output", "out",
                "isError", false, "elapsed", 12.5), p.data());
    }

    @Test
    void toolResultWithNullOutputBecomesEmptyString() {
        var p = EventCodec.from(new AgentEvent.ToolResultEvent("t1", "Bash", null, true, 1.0));
        assertEquals("", ((Map<?, ?>) p.data()).get("output"));
    }

    @Test
    void turnAndLoopComplete() {
        assertEquals("turn_complete", EventCodec.from(new AgentEvent.TurnComplete(3)).type());
        assertEquals(Map.of("turn", 3), EventCodec.from(new AgentEvent.TurnComplete(3)).data());
        assertEquals(Map.of("totalTurns", 2), EventCodec.from(new AgentEvent.LoopComplete(2)).data());
    }

    @Test
    void usageCarriesBothTokenCounts() {
        var p = EventCodec.from(new AgentEvent.UsageEvent(100, 20));
        assertEquals("usage", p.type());
        assertEquals(Map.of("inputTokens", 100, "outputTokens", 20), p.data());
    }

    @Test
    void errorCompactRetry() {
        assertEquals(Map.of("message", "boom"), EventCodec.from(new AgentEvent.ErrorEvent("boom")).data());
        assertEquals("compact", EventCodec.from(new AgentEvent.CompactEvent("c")).type());
        assertEquals(Map.of("reason", "429", "waitMs", 2000L),
                EventCodec.from(new AgentEvent.RetryEvent("429", 2000L)).data());
    }

    @Test
    void permissionAndAskAreOwnedByApprovalRegistry() {
        var perm = new AgentEvent.PermissionRequestEvent("Bash", "run ls", new CompletableFuture<>());
        var ask = new AgentEvent.AskUserRequestEvent(
                List.of(new com.mewcode.tui.dialog.AskUserDialog.Question("继续?", "确认",
                        List.of(new com.mewcode.tui.dialog.AskUserDialog.Option("是", "继续执行")), false)),
                new CompletableFuture<>());

        assertNull(EventCodec.from(perm), "审批 id 由 ApprovalRegistry 生成，codec 不负责");
        assertNull(EventCodec.from(ask), "追问 id 由 ApprovalRegistry 生成，codec 不负责");
    }

    @Test
    void todoUpdateMapsItems() {
        var items = List.of(
                new com.mewcode.todo.TodoStore.Item("t1", "写测试", "in_progress", 1),
                new com.mewcode.todo.TodoStore.Item("t2", "实现", "pending", null));
        var p = EventCodec.from(new AgentEvent.TodoUpdateEvent(items));
        assertEquals("todo_update", p.type());
        @SuppressWarnings("unchecked")
        List<com.mewcode.todo.TodoStore.Item> out =
                (List<com.mewcode.todo.TodoStore.Item>) ((Map<?, ?>) p.data()).get("items");
        assertEquals(2, out.size());
        assertEquals("in_progress", out.get(0).status());
        assertNull(out.get(1).priority());
    }
}
