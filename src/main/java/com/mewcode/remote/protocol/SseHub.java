package com.mewcode.remote.protocol;

import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * SSE 集线器：分配 {@code seq}、写入环形缓冲、向所有连接广播，并负责 {@code Last-Event-ID} 补发。
 *
 * <p>契约见 docs/02-protocol/events.md §2 / §5、docs/02-protocol/transport.md §2。
 */
public final class SseHub {

    // 当前缓冲是否已是一段"从头可重放"的完整历史。切到别的会话时它会随 hub 一起被保留，
    // 切回时据此决定是否还要重灌历史——已完整则不重灌，否则缓冲里的 replay_* 会叠一份。
    private volatile boolean historyComplete;

    private final String sessionId;
    private final SeqAllocator seqs = new SeqAllocator();
    private final EventRingBuffer buffer;
    private final Set<SseSink> sinks = ConcurrentHashMap.newKeySet();

    public SseHub(int bufferCapacity, String sessionId) {
        this.buffer = new EventRingBuffer(bufferCapacity);
        this.sessionId = sessionId;
    }

    /**
     * 挂一个连接；带 {@code Last-Event-ID} 时先补发，缺口时下发 {@code resync_required}。
     *
     * @param lastEventId 客户端上报的最后一个 seq，可空/非法（此时只接实时帧）
     */
    public void attach(SseSink sink, String lastEventId) {
        sinks.add(sink);
        Long last = parseSeq(lastEventId);
        if (last == null) {
            return;
        }
        if (!buffer.covers(last)) {
            EventEnvelope resync = new EventEnvelope("resync_required", seqs.next(), sessionId,
                    System.currentTimeMillis(), Map.of("latestSeq", buffer.latestSeq()));
            buffer.add(resync);
            sink.sendEvent(resync.type(), EventCodec.toSseData(resync), String.valueOf(resync.seq()));
            return;
        }
        for (EventEnvelope frame : buffer.since(last)) {
            sink.sendEvent(frame.type(), EventCodec.toSseData(frame), String.valueOf(frame.seq()));
        }
    }

    /** 分配 seq → 入缓冲 → 广播，返回落地的帧。 */
    public EventEnvelope publish(String type, Object data) {
        EventEnvelope frame = new EventEnvelope(type, seqs.next(), sessionId,
                System.currentTimeMillis(), data);
        buffer.add(frame);
        String json = EventCodec.toSseData(frame);
        String id = String.valueOf(frame.seq());
        for (SseSink sink : sinks) {
            if (sink.terminated()) {
                sinks.remove(sink);
                continue;
            }
            try {
                sink.sendEvent(frame.type(), json, id);
            } catch (RuntimeException e) {
                // 单个连接写失败不影响其他连接
                sinks.remove(sink);
            }
        }
        return frame;
    }

    public long latestSeq() {
        return seqs.latest();
    }

    /** 缓冲内全部帧，升序；用于刷新后的历史回放（{@code GET /sessions/{id}/messages}）。 */
    public java.util.List<EventEnvelope> buffered() {
        return buffer.since(0);
    }

    public String sessionId() {
        return sessionId;
    }

    /** 缓冲是否已是一段从头可重放的完整历史（{@code GET /messages} 可直接回放）。 */
    public boolean hasCompleteHistory() {
        return historyComplete;
    }

    /** 标记缓冲已持有完整历史：切回该会话时不必再重灌，避免 replay_* 帧重复。 */
    public void markHistoryComplete() {
        historyComplete = true;
    }

    /**
     * 标记缓冲不再能整段重放（{@code clear} 会清掉前端时间线，其后的缓冲从 clear 起才有效）。
     * 切回该会话时必须重灌历史，否则前端回放后时间线为空。
     */
    public void markHistoryStale() {
        historyComplete = false;
    }

    public int clientCount() {
        return sinks.size();
    }

    private static Long parseSeq(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            long value = Long.parseLong(raw.trim());
            return value < 0 ? null : value;
        } catch (NumberFormatException e) {
            return null;
        }
    }
}