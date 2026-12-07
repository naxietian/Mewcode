package com.mewcode.remote.protocol;

import java.util.concurrent.atomic.AtomicLong;

/**
 * 会话内 seq 分配器：从 1 开始，单调递增，不跳号。契约见 docs/02-protocol/events.md §2。
 */
public final class SeqAllocator {

    private final AtomicLong counter = new AtomicLong(0);

    public long next() {
        return counter.incrementAndGet();
    }

    public long latest() {
        return counter.get();
    }
}