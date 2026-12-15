package com.mewcode.remote.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

import com.mewcode.agent.AgentEvent;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** 契约：docs/02-protocol/events.md §3.2（阶段 0 新增事件）。 */
class NewEventMappingTest {

    @Test
    void toolOutputChunkCarriesToolStreamAndChunk() {
        var p = EventCodec.from(new AgentEvent.ToolOutputChunkEvent("t1", "line\n", "stderr"));
        assertEquals("tool_output_chunk", p.type());
        assertEquals(Map.of("toolId", "t1", "chunk", "line\n", "stream", "stderr"), p.data());
    }

    @Test
    void toolOutputChunkDefaultsToStdoutAndEmptyChunk() {
        var p = EventCodec.from(new AgentEvent.ToolOutputChunkEvent("t1", null, null));
        assertEquals(Map.of("toolId", "t1", "chunk", "", "stream", "stdout"), p.data());
    }

    @Test
    void fileChangeCarriesPathKindAndBothSides() {
        var p = EventCodec.from(new AgentEvent.FileChangeEvent(
                "src/a.txt", "modify", "old", "new", "t1"));
        assertEquals("file_change", p.type());
        assertEquals(Map.of("path", "src/a.txt", "kind", "modify",
                "before", "old", "after", "new", "toolId", "t1"), p.data());
    }

    @Test
    void fileChangeToleratesNullSidesForCreateAndDelete() {
        var created = EventCodec.from(new AgentEvent.FileChangeEvent("b.txt", "create", null, "x", "t2"));
        assertEquals("", ((Map<?, ?>) created.data()).get("before"));

        var deleted = EventCodec.from(new AgentEvent.FileChangeEvent("c.txt", "delete", "x", null, "t3"));
        assertEquals("", ((Map<?, ?>) deleted.data()).get("after"));
    }

    @Test
    void checkpointEventMapsToWirePayload() {
        var payload = EventCodec.from(new AgentEvent.CheckpointEvent(
                3L, 42, "实现回滚", 1734_000_000_000L, List.of("src/a.ts")));
        assertNotNull(payload);
        assertEquals("checkpoint", payload.type());
        // EventPayload.data() 是 Object（见 EventPayload），断言前先收窄成 Map
        var data = (Map<?, ?>) payload.data();
        assertEquals(3L, data.get("id"));
        assertEquals(42, data.get("recordCount"));
        assertEquals(List.of("src/a.ts"), data.get("files"));
    }
}
