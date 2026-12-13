package com.mewcode.remote;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;

import com.mewcode.agent.AgentEvent;
import com.mewcode.session.SessionManager;
import com.mewcode.todo.TodoStore;
import com.mewcode.tool.ToolResult;
import com.mewcode.tool.impl.TodoWriteTool;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * B3 接线验收：工具变更 → 事件队列 → 落盘 → 重启/切换会话后装载。
 *
 * <p>只测数据链路，不起 Javalin：服务端的注册/广播/落盘三处接线共用这一条路径。
 */
class TodoWiringTest {

    @TempDir
    Path tempDir;

    @Test
    void toolChangeFlowsThroughQueueAndSurvivesRestart() throws Exception {
        TodoStore store = new TodoStore();
        BlockingQueue<AgentEvent> queue = new LinkedBlockingQueue<>();
        TodoWriteTool tool = new TodoWriteTool(store,
                items -> queue.offer(new AgentEvent.TodoUpdateEvent(items)));

        ToolResult result = tool.execute(Map.of("todos", List.of(
                Map.of("content", "实现事件推送", "status", "in_progress", "priority", 1),
                Map.of("content", "补会话落盘", "status", "pending"))));
        assertFalse(result.isError(), result.output());

        AgentEvent event = queue.poll(2, TimeUnit.SECONDS);
        assertNotNull(event);
        var update = (AgentEvent.TodoUpdateEvent) event;
        assertEquals(2, update.items().size());

        String workDir = tempDir.toString();
        SessionManager.saveTodos(workDir, "sess-1", update.items());

        // 模拟重启/切换会话：新建 store 从磁盘装载
        TodoStore restored = new TodoStore();
        restored.replace(SessionManager.loadTodos(workDir, "sess-1"));

        assertEquals(2, restored.items().size());
        assertEquals("实现事件推送", restored.items().get(0).content());
        assertEquals("in_progress", restored.items().get(0).status());
    }
}
