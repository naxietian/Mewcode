package com.mewcode.remote.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 每会话一个 SSE 总线（观察窗挂到目标会话的总线）。
 *
 * <p>活动会话的 {@link SseHub} 由 {@code RemoteServer.hub} 持有并唯一接收 {@code publish}；
 * 观察窗通过 {@code GET /events?session=<id>} 挂到该会话的总线，重连时它自己的
 * {@code Last-Event-ID} 只在该总线内解释（见 docs/02-protocol/transport.md §11、
 * docs/03-frontend/plan-m4-signing-todo-terminal-windows.md 的 D 段）。
 *
 * <p>保留最近 {@code capacity} 个会话总线；被淘汰的总线只是丢掉进程内补发缓冲，
 * 重新挂载时会退化为 {@code resync_required} / 磁盘历史。
 */
public final class SessionHubs {

    private final int capacity;
    private final int bufferCapacity;
    private final Map<String, SseHub> hubs = new LinkedHashMap<>(32, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, SseHub> eldest) {
            return size() > SessionHubs.this.capacity;
        }
    };

    public SessionHubs(int capacity, int bufferCapacity) {
        this.capacity = capacity;
        this.bufferCapacity = bufferCapacity;
    }

    /** 取（必要时创建）某会话的总线。 */
    public synchronized SseHub forSession(String sessionId) {
        SseHub hub = hubs.get(sessionId);
        if (hub == null) {
            hub = new SseHub(bufferCapacity, sessionId);
            hubs.put(sessionId, hub);
        }
        return hub;
    }

    /** 只查不建：没有总线（进程内没记录过）时返回 null。 */
    public synchronized SseHub existing(String sessionId) {
        return hubs.get(sessionId);
    }

    public synchronized int size() {
        return hubs.size();
    }
}
