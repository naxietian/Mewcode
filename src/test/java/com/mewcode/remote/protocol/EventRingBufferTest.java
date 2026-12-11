package com.mewcode.remote.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

/** 契约：docs/02-protocol/events.md §2（seq 规则）、§5（重放）。 */
class EventRingBufferTest {

    private static EventEnvelope env(long seq) {
        return new EventEnvelope("stream_text", seq, "s_1", 1L, java.util.Map.of("text", "t" + seq));
    }

    private static List<Long> seqs(List<EventEnvelope> frames) {
        return frames.stream().map(EventEnvelope::seq).toList();
    }

    // ── SeqAllocator ────────────────────────────────────────────────

    @Test
    void seqStartsAtOneAndIsMonotonic() {
        var alloc = new SeqAllocator();
        assertEquals(0L, alloc.latest());
        assertEquals(1L, alloc.next());
        assertEquals(2L, alloc.next());
        assertEquals(3L, alloc.next());
        assertEquals(3L, alloc.latest());
    }

    @Test
    void seqIsUniqueUnderConcurrency() throws Exception {
        var alloc = new SeqAllocator();
        int threads = 8, perThread = 1000;
        Set<Long> seen = ConcurrentHashMap.newKeySet();
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        List<java.util.concurrent.Future<?>> futures = new ArrayList<>();
        for (int t = 0; t < threads; t++) {
            futures.add(pool.submit(() -> {
                start.await();
                for (int i = 0; i < perThread; i++) {
                    seen.add(alloc.next());
                }
                return null;
            }));
        }
        start.countDown();
        for (var f : futures) {
            f.get(10, TimeUnit.SECONDS);
        }
        pool.shutdownNow();
        assertEquals(threads * perThread, seen.size(), "seq 不得重复");
        assertEquals((long) threads * perThread, alloc.latest());
    }

    // ── EventRingBuffer ─────────────────────────────────────────────

    @Test
    void sinceReturnsOnlyNewerFramesInOrder() {
        var buf = new EventRingBuffer(3);
        for (long i = 1; i <= 5; i++) {
            buf.add(env(i));
        }
        assertEquals(List.of(3L, 4L, 5L), seqs(buf.since(2)));
        assertEquals(List.of(5L), seqs(buf.since(4)));
        assertTrue(buf.since(5).isEmpty());
        assertTrue(buf.since(99).isEmpty());
        assertEquals(5L, buf.latestSeq());
    }

    @Test
    void coversTellsWhetherReplayHasNoGap() {
        var buf = new EventRingBuffer(3);
        for (long i = 1; i <= 5; i++) {
            buf.add(env(i));
        }
        assertTrue(buf.covers(5), "已是最新，无需补发");
        assertTrue(buf.covers(2), "2 之后就是 3，没有缺口");
        assertTrue(buf.covers(4));
        assertFalse(buf.covers(0), "1、2 已被淘汰，存在缺口");
        assertFalse(buf.covers(1));
        assertFalse(buf.covers(6), "客户端 seq 领先服务端：服务端状态重置过，必须重同步");
    }

    @Test
    void emptyBufferCoversOnlyZero() {
        var buf = new EventRingBuffer(3);
        assertTrue(buf.covers(0));
        assertFalse(buf.covers(7), "空缓冲不知道 7，客户端必须重同步");
        assertTrue(buf.since(0).isEmpty());
        assertEquals(0L, buf.latestSeq());
    }

    @Test
    void evictsOldestWhenFull() {
        var buf = new EventRingBuffer(2);
        buf.add(env(1));
        buf.add(env(2));
        buf.add(env(3));
        assertEquals(List.of(2L, 3L), seqs(buf.since(0)));
    }

    @Test
    void rejectsNonPositiveCapacity() {
        assertThrows(IllegalArgumentException.class, () -> new EventRingBuffer(0));
        assertThrows(IllegalArgumentException.class, () -> new EventRingBuffer(-1));
    }
}