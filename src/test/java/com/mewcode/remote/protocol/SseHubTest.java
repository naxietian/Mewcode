package com.mewcode.remote.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** 契约：docs/02-protocol/events.md §5（重放）、docs/02-protocol/transport.md §2.3（补发）。 */
class SseHubTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    /** 记录每一次下发，用来断言顺序与内容，不需要真实 HTTP 连接。 */
    private static final class FakeSink implements SseSink {
        final List<String[]> sent = new ArrayList<>();
        boolean closed;

        @Override
        public void sendEvent(String eventName, String message, String id) {
            sent.add(new String[]{eventName, message, id});
        }

        @Override
        public boolean terminated() {
            return closed;
        }

        List<String> eventNames() {
            return sent.stream().map(s -> s[0]).toList();
        }

        List<String> ids() {
            return sent.stream().map(s -> s[2]).toList();
        }
    }

    @Test
    void publishEncodesFrameAndUsesSeqAsId() throws Exception {
        var hub = new SseHub(10, "s_1");
        var sink = new FakeSink();
        hub.attach(sink, null);

        hub.publish("stream_text", Map.of("text", "hi"));

        assertEquals(1, sink.sent.size());
        assertEquals("stream_text", sink.sent.get(0)[0]);
        assertEquals("1", sink.sent.get(0)[2]);
        var frame = MAPPER.readTree(sink.sent.get(0)[1]);
        assertEquals(1L, frame.get("seq").asLong());
        assertEquals("hi", frame.get("data").get("text").asText());
        assertEquals("s_1", frame.get("sessionId").asText());
    }

    @Test
    void seqIncrementsPerPublishedFrame() throws Exception {
        var hub = new SseHub(10, "s_1");
        var sink = new FakeSink();
        hub.attach(sink, null);

        hub.publish("a", Map.of());
        hub.publish("b", Map.of());
        hub.publish("c", Map.of());

        assertEquals(List.of("1", "2", "3"), sink.ids());
        assertEquals(3L, hub.latestSeq());
    }

    @Test
    void lateAttachReplaysMissedFramesThenGoesLive() {
        var hub = new SseHub(10, "s_1");
        for (int i = 1; i <= 5; i++) {
            hub.publish("stream_text", Map.of("n", i));
        }

        var sink = new FakeSink();
        hub.attach(sink, "3");
        hub.publish("turn_complete", Map.of());

        assertEquals(List.of("4", "5", "6"), sink.ids());
        assertEquals("stream_text", sink.sent.get(0)[0]);
        assertEquals("turn_complete", sink.sent.get(2)[0]);
    }

    @Test
    void attachWithoutLastEventIdDoesNotReplay() {
        var hub = new SseHub(10, "s_1");
        hub.publish("stream_text", Map.of("n", 1));

        var sink = new FakeSink();
        hub.attach(sink, null);

        assertTrue(sink.sent.isEmpty(), "没有 Last-Event-ID 时只接实时帧");
        hub.publish("stream_text", Map.of("n", 2));
        assertEquals(List.of("2"), sink.ids());
    }

    @Test
    void gapAsksClientToResync() {
        var hub = new SseHub(3, "s_1");
        for (int i = 1; i <= 5; i++) {
            hub.publish("stream_text", Map.of("n", i));
        }

        var sink = new FakeSink();
        hub.attach(sink, "1");

        assertEquals(1, sink.sent.size(), "有缺口时只发 resync_required，不补残缺区间");
        assertEquals("resync_required", sink.sent.get(0)[0]);
    }

    @Test
    void clientAheadOfServerAsksResync() {
        var hub = new SseHub(10, "s_1");
        hub.publish("stream_text", Map.of("n", 1));

        var sink = new FakeSink();
        hub.attach(sink, "999999");

        assertEquals(1, sink.sent.size(), "客户端 seq 比服务端新，说明服务端重置过，必须重同步");
        assertEquals("resync_required", sink.sent.get(0)[0]);
    }

    @Test
    void closedSinkIsDroppedSilently() {
        var hub = new SseHub(10, "s_1");
        var sink = new FakeSink();
        hub.attach(sink, null);
        assertEquals(1, hub.clientCount());

        sink.closed = true;
        hub.publish("stream_text", Map.of());   // 不得抛异常
        assertEquals(0, hub.clientCount());
    }

    @Test
    void broadcastsToAllAttachedSinks() {
        var hub = new SseHub(10, "s_1");
        var a = new FakeSink();
        var b = new FakeSink();
        hub.attach(a, null);
        hub.attach(b, null);

        hub.publish("usage", Map.of("inputTokens", 1));

        assertEquals(List.of("1"), a.ids());
        assertEquals(List.of("1"), b.ids());
        assertEquals(2, hub.clientCount());
    }

    @Test
    void badLastEventIdIsTreatedAsNoReplay() {
        var hub = new SseHub(10, "s_1");
        hub.publish("stream_text", Map.of());
        var sink = new FakeSink();

        hub.attach(sink, "not-a-number");

        assertTrue(sink.sent.isEmpty());
    }
}