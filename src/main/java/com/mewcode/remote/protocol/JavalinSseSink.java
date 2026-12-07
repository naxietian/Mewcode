package com.mewcode.remote.protocol;

import io.javalin.http.sse.SseClient;

/** Javalin SSE 客户端到 {@link SseSink} 的适配器；同时开启服务端心跳。 */
public final class JavalinSseSink implements SseSink {

    private final SseClient client;

    public JavalinSseSink(SseClient client) {
        this.client = client;
        this.client.keepAlive();
    }

    @Override
    public void sendEvent(String eventName, String message, String id) {
        client.sendEvent(eventName, message, id);
    }

    @Override
    public boolean terminated() {
        return client.terminated();
    }
}