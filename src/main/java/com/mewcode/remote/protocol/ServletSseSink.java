package com.mewcode.remote.protocol;

import jakarta.servlet.AsyncContext;
import jakarta.servlet.ServletOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/**
 * 基于 Servlet 异步上下文的 SSE 端口实现。
 *
 * <p>不用 Javalin 的 {@code SseHandler}：它在 {@code ctx.async(...)} 里执行回调，回调一返回
 * 连接就被关闭，无法支撑"挂住连接持续推送"。这里自己 {@code startAsync()} 并持有输出流。
 */
public final class ServletSseSink implements SseSink {

    private final AsyncContext async;
    private final ServletOutputStream out;
    private volatile boolean closed;

    public ServletSseSink(AsyncContext async, ServletOutputStream out) {
        this.async = async;
        this.out = out;
    }

    @Override
    public synchronized void sendEvent(String eventName, String message, String id) {
        if (closed) {
            return;
        }
        StringBuilder sb = new StringBuilder(message.length() + 32);
        if (id != null) {
            sb.append("id: ").append(id).append('\n');
        }
        if (eventName != null) {
            sb.append("event: ").append(eventName).append('\n');
        }
        sb.append("data: ").append(message).append("\n\n");
        write(sb.toString());
    }

    /** 注释行心跳，保持代理/浏览器不掐连接。 */
    public synchronized void keepAlive() {
        write(": keep-alive\n\n");
    }

    private void write(String text) {
        if (closed) {
            return;
        }
        try {
            out.write(text.getBytes(StandardCharsets.UTF_8));
            out.flush();
        } catch (IOException e) {
            closed = true;
            try {
                async.complete();
            } catch (RuntimeException ignored) {
                // 连接已被容器回收
            }
        }
    }

    @Override
    public boolean terminated() {
        return closed;
    }
}