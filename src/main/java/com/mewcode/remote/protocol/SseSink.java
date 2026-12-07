package com.mewcode.remote.protocol;

/**
 * SSE 下行端口：把 Javalin 的 {@code SseClient} 收窄成两个方法，使 {@link SseHub} 可脱离 HTTP 单测。
 */
public interface SseSink {

    void sendEvent(String eventName, String message, String id);

    boolean terminated();
}