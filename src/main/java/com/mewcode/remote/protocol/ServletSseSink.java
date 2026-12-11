package com.mewcode.remote.protocol;

import jakarta.servlet.AsyncContext;
import jakarta.servlet.ServletOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/**
 * 基于 Servlet 输出流的 SSE 端口实现。
 *
 * <p>不用 Javalin 的 {@code SseHandler}：它在回调返回时就结束连接，撑不住"挂住连接持续推送"。
 * 也不用 Servlet 异步上下文——Javalin 在路由返回时会结束请求，异步上下文随之关闭。
 * 当前做法：路由线程自己 {@code sleep + keepAlive} 守着连接（本机 1–2 个客户端，线程代价可接受）。
 */
public final class ServletSseSink implements SseSink {

    private final AsyncContext async;
    private final ServletOutputStream out;
    private volatile boolean closed;

    /** {@code async} 可为 null：纯输出流模式下不需要它。 */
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
            if (async != null) {
                try {
                    async.complete();
                } catch (RuntimeException ignored) {
                    // 连接已被容器回收
                }
            }
        }
    }

    @Override
    public boolean terminated() {
        return closed;
    }
}