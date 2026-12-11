package com.mewcode.remote.protocol;

import java.util.ArrayDeque;
import java.util.List;

/**
 * 最近 N 帧的环形缓冲，用于 {@code Last-Event-ID} 补发。契约见 docs/02-protocol/events.md §5。
 *
 * <p>线程安全：读写都加同一把锁，缓冲容量小（默认 2000），不引入无锁结构。
 */
public final class EventRingBuffer {

    private final int capacity;
    private final ArrayDeque<EventEnvelope> frames = new ArrayDeque<>();

    public EventRingBuffer(int capacity) {
        if (capacity <= 0) {
            throw new IllegalArgumentException("capacity must be > 0, got " + capacity);
        }
        this.capacity = capacity;
    }

    public synchronized void add(EventEnvelope frame) {
        if (frames.size() == capacity) {
            frames.removeFirst();
        }
        frames.addLast(frame);
    }

    /** {@code seq > lastSeq} 的帧，升序。 */
    public synchronized List<EventEnvelope> since(long lastSeq) {
        return frames.stream().filter(f -> f.seq() > lastSeq).toList();
    }

    /**
     * 判断从 {@code lastSeq} 起补发是否没有缺口。
     *
     * <p>缓冲中最旧一帧的 seq <= lastSeq + 1（中间没有被淘汰的帧）才算可补发。
     * 客户端 seq 领先服务端说明服务端状态重置过（重启/换会话），也必须重同步。
     * 空缓冲只有 {@code lastSeq == 0} 视为可补发。
     */
    public synchronized boolean covers(long lastSeq) {
        long latest = latestSeq();
        if (lastSeq > latest) {
            return false;
        }
        EventEnvelope first = frames.peekFirst();
        if (first == null) {
            return lastSeq == 0L;
        }
        return first.seq() <= lastSeq + 1;
    }

    public synchronized long latestSeq() {
        EventEnvelope last = frames.peekLast();
        return last == null ? 0L : last.seq();
    }

    public synchronized int size() {
        return frames.size();
    }
}