package com.mewcode.remote.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** 契约：docs/02-protocol/events.md §2 帧格式、§2.1 SSE 帧。 */
class EventCodecTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private static List<String> keysOf(JsonNode node) {
        List<String> keys = new ArrayList<>();
        node.fieldNames().forEachRemaining(keys::add);
        return keys;
    }

    @Test
    void frameHasExactlyFiveTopLevelKeys() throws Exception {
        var env = new EventEnvelope("tool_use", 42, "s_1", 1767000000123L, Map.of("toolId", "t1"));
        JsonNode frame = MAPPER.readTree(EventCodec.toSseData(env));

        assertEquals(List.of("type", "seq", "sessionId", "ts", "data"), keysOf(frame));
        assertEquals("tool_use", frame.get("type").asText());
        assertEquals(42L, frame.get("seq").asLong());
        assertEquals("s_1", frame.get("sessionId").asText());
        assertEquals(1767000000123L, frame.get("ts").asLong());
        assertEquals("t1", frame.get("data").get("toolId").asText());
    }

    @Test
    void emptyDataEncodesAsEmptyObjectNotNull() throws Exception {
        var env = new EventEnvelope("turn_complete", 7, "s_1", 1L, Map.of());
        JsonNode frame = MAPPER.readTree(EventCodec.toSseData(env));

        assertTrue(frame.get("data").isObject(), "data 必须是 {}");
        assertEquals(0, frame.get("data").size());
        assertFalse(frame.get("data").isNull());
    }

    @Test
    void textWithNewlineQuotesAndEmojiRoundTrips() throws Exception {
        String text = "第一行\n第二行 \"引号\" 😀 \\反斜杠";
        var env = new EventEnvelope("stream_text", 3, "s_1", 1L, Map.of("text", text));
        String json = EventCodec.toSseData(env);

        assertFalse(json.contains("\n"), "帧 JSON 内不得出现裸换行");
        assertEquals(text, MAPPER.readTree(json).get("data").get("text").asText());
    }

    @Test
    void sseBlockUsesSeqAsIdAndKeepsDataOnOneLine() {
        var env = new EventEnvelope("stream_text", 9, "s_1", 1L, Map.of("text", "a\nb"));
        String block = EventCodec.sseBlock(env);

        assertTrue(block.endsWith("\n\n"), "SSE 帧必须以空行结束");
        String[] lines = block.stripTrailing().split("\n", -1);
        assertEquals("id: 9", lines[0]);
        assertEquals("event: stream_text", lines[1]);
        assertTrue(lines[2].startsWith("data: "), "第三行必须是 data:");
        // data 行内含转义后的 \n，但物理行只有一行
        assertEquals(3, block.stripTrailing().split("\n", -1).length, "id/event/data 各占一行");
    }

    @Test
    void timestampIsMilliseconds() {
        var env = new EventEnvelope("connected", 1, "s_1", 1767000000123L, Map.of("session", "s_1"));
        assertTrue(EventCodec.toSseData(env).contains("1767000000123"));
    }
}