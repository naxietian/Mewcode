package com.mewcode.terminal;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import org.junit.jupiter.api.Test;

/** C2：`/terminal` 帧契约（transport.md §9）。 */
class TerminalFramesTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private static JsonNode json(String text) throws Exception {
        return MAPPER.readTree(text);
    }

    @Test
    void outputFrameIsBase64AndKeepsUtf8Bytes() throws Exception {
        String frame = TerminalFrames.output("你好\r\n\u001b[31m红\u001b[0m".getBytes(StandardCharsets.UTF_8));
        JsonNode node = json(frame);
        assertEquals("terminal_output", node.path("type").asText());
        assertArrayEquals("你好\r\n\u001b[31m红\u001b[0m".getBytes(StandardCharsets.UTF_8),
                Base64.getDecoder().decode(node.path("data").asText()));
    }

    @Test
    void readyFrameCarriesShellSizeAndBufferedScreen() throws Exception {
        JsonNode node = json(TerminalFrames.ready("s1", "pwsh.exe", 120, 40,
                "旧输出".getBytes(StandardCharsets.UTF_8)));
        assertEquals("terminal_ready", node.path("type").asText());
        assertEquals("s1", node.path("sessionId").asText());
        assertEquals("pwsh.exe", node.path("shell").asText());
        assertEquals(120, node.path("cols").asInt());
        assertEquals(40, node.path("rows").asInt());
        assertEquals("旧输出", new String(Base64.getDecoder().decode(node.path("buffered").asText()),
                StandardCharsets.UTF_8));
    }

    @Test
    void parseOpenClampsSizeAndRequiresSession() {
        var open = TerminalFrames.parse("{\"type\":\"terminal_open\",\"sessionId\":\"s1\",\"cols\":0,\"rows\":99999}");
        assertEquals(TerminalFrames.Incoming.Type.OPEN, open.type());
        assertEquals("s1", open.sessionId());
        assertEquals(2, open.cols());
        assertEquals(1000, open.rows());
        assertThrows(IllegalArgumentException.class,
                () -> TerminalFrames.parse("{\"type\":\"terminal_open\"}"));
    }

    @Test
    void parseInputDecodesBase64RoundTrip() {
        String encoded = Base64.getEncoder().encodeToString("ls -la\r".getBytes(StandardCharsets.UTF_8));
        var input = TerminalFrames.parse("{\"type\":\"terminal_input\",\"data\":\"" + encoded + "\"}");
        assertEquals(TerminalFrames.Incoming.Type.INPUT, input.type());
        assertEquals("ls -la\r", new String(input.data(), StandardCharsets.UTF_8));
    }

    @Test
    void rejectsBadBase64OversizedAndUnknownFrames() {
        assertThrows(IllegalArgumentException.class,
                () -> TerminalFrames.parse("{\"type\":\"terminal_input\",\"data\":\"@@@\"}"));
        String huge = Base64.getEncoder().encodeToString(new byte[TerminalFrames.MAX_DATA_BYTES + 1]);
        assertThrows(IllegalArgumentException.class,
                () -> TerminalFrames.parse("{\"type\":\"terminal_input\",\"data\":\"" + huge + "\"}"));
        assertThrows(IllegalArgumentException.class, () -> TerminalFrames.parse("{\"type\":\"nope\"}"));
        assertThrows(IllegalArgumentException.class, () -> TerminalFrames.parse("not json"));
    }

    @Test
    void unavailableFrameIsReadableAndNonFatal() throws Exception {
        JsonNode node = json(TerminalFrames.unavailable("ConPTY 不可用"));
        assertEquals("terminal_error", node.path("type").asText());
        assertTrue(node.path("message").asText().startsWith("终端不可用："));
    }
}
