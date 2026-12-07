package com.mewcode.remote.protocol;

/**
 * 线上事件信封。契约见 docs/02-protocol/events.md §2。
 *
 * <p>{@code seq} 是会话内单调递增的顺序源，{@code data} 为类型专属负载（无负载时用 {@code Map.of()}）。
 */
public record EventEnvelope(String type, long seq, String sessionId, long ts, Object data) {
}