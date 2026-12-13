package com.mewcode.remote.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNotSame;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * 契约：docs/02-protocol/transport.md §11（每会话事件总线；观察窗挂目标会话、
 * Last-Event-ID 只在所属总线内解释）、plan-m4 D 段风险项 3。
 */
class SessionHubsTest {

    private static final class FakeSink implements SseSink {
        final List<String> names = new ArrayList<>();
        final List<String> ids = new ArrayList<>();

        @Override
        public void sendEvent(String eventName, String message, String id) {
            names.add(eventName);
            ids.add(id);
        }

        @Override
        public boolean terminated() {
            return false;
        }
    }

    @Test
    void sameSessionReturnsSameHub() {
        var hubs = new SessionHubs(8, 16);
        assertNotSame(hubs.forSession("s_1"), hubs.forSession("s_2"));
        assertEquals(hubs.forSession("s_1"), hubs.forSession("s_1"));
    }

    @Test
    void publishOnlyReachesItsOwnSession() {
        var hubs = new SessionHubs(8, 16);
        var main = new FakeSink();
        var observer = new FakeSink();
        hubs.forSession("s_1").attach(main, null);
        hubs.forSession("s_2").attach(observer, null);

        hubs.forSession("s_1").publish("stream_text", Map.of("text", "only-1"));

        assertEquals(List.of("stream_text"), main.names);
        assertTrue(observer.names.isEmpty(), "别的会话的观察窗不能收到这个会话的事件");
    }

    @Test
    void observeReplaysOnlyTargetSessionFrames() {
        var hubs = new SessionHubs(8, 16);
        hubs.forSession("s_1").publish("a", Map.of());
        hubs.forSession("s_2").publish("b", Map.of());
        hubs.forSession("s_2").publish("c", Map.of());

        var observer = new FakeSink();
        hubs.forSession("s_2").attach(observer, "1");

        assertEquals(List.of("c"), observer.names, "Last-Event-ID=1 只补 s_2 总线里 seq>1 的帧（b 是 seq=1）");
        assertEquals(List.of("2"), observer.ids);
    }

    @Test
    void unknownSessionHasNoHubUntilAskedFor() {
        var hubs = new SessionHubs(8, 16);
        assertNull(hubs.existing("nope"));
        assertNotNull(hubs.forSession("nope"));
        assertNotNull(hubs.existing("nope"));
    }

    @Test
    void oldestHubIsEvictedBeyondCapacity() {
        var hubs = new SessionHubs(2, 16);
        hubs.forSession("s_1").publish("a", Map.of());
        hubs.forSession("s_2").publish("b", Map.of());
        hubs.forSession("s_3").publish("c", Map.of());

        assertEquals(2, hubs.size());
        assertNull(hubs.existing("s_1"), "超出容量的旧会话总线被淘汰（补发退化为 resync）");
        assertNotNull(hubs.existing("s_3"));
    }
}
