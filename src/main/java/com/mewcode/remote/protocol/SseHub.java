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