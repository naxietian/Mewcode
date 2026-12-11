package com.mewcode.agent;

import com.mewcode.tool.Tool;
import com.mewcode.tool.ToolCategory;
import com.mewcode.tool.ToolOutput;
import com.mewcode.tool.ToolRegistry;
import com.mewcode.tool.ToolResult;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.LinkedBlockingQueue;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class StreamingExecutorTest {

    /** 执行时上报两块增量，再返回终态。 */
    private static final class StreamingFakeTool implements Tool {
        @Override public String name() { return "FakeStream"; }
        @Override public String description() { return "fake streaming tool"; }
        @Override public ToolCategory category() { return ToolCategory.COMMAND; }
        @Override public Map<String, Object> schema() { return Map.of(); }
        @Override public ToolResult execute(Map<String, Object> args) {
            ToolOutput.emit("第一块\n", "stdout");
            ToolOutput.emit("第二块\n", "stderr");
            return new ToolResult("第一块\n第二块\n", false);
        }
    }

    private static final class ThrowingFakeTool implements Tool {
        @Override public String name() { return "FakeBoom"; }
        @Override public String description() { return "boom"; }
        @Override public ToolCategory category() { return ToolCategory.COMMAND; }
        @Override public Map<String, Object> schema() { return Map.of(); }
        @Override public ToolResult execute(Map<String, Object> args) {
            throw new IllegalStateException("boom");
        }
    }

    @Test
    void chunksArriveBeforeToolResultInOrder() {
        var registry = new ToolRegistry();
        registry.register(new StreamingFakeTool());
        var queue = new LinkedBlockingQueue<AgentEvent>();
        var executor = new StreamingExecutor(registry, null, null, queue);

        executor.executeAll(List.of(new StreamingExecutor.ToolCallInfo("t1", "FakeStream", Map.of())));

        List<AgentEvent> events = new ArrayList<>();
        queue.drainTo(events);
        assertEquals(3, events.size(), "应为 2 个 chunk + 1 个 result");
        assertTrue(events.get(0) instanceof AgentEvent.ToolOutputChunkEvent);
        assertTrue(events.get(1) instanceof AgentEvent.ToolOutputChunkEvent);
        assertTrue(events.get(2) instanceof AgentEvent.ToolResultEvent);

        var c1 = (AgentEvent.ToolOutputChunkEvent) events.get(0);
        var c2 = (AgentEvent.ToolOutputChunkEvent) events.get(1);
        assertEquals("t1", c1.toolId());
        assertEquals("stdout", c1.stream());
        assertEquals("第一块\n", c1.chunk());
        assertEquals("stderr", c2.stream());

        var result = (AgentEvent.ToolResultEvent) events.get(2);
        assertEquals("第一块\n第二块\n", result.output());
        assertEquals(false, result.isError());
    }

    @Test
    void sinkIsClearedEvenWhenToolThrows() {
        var registry = new ToolRegistry();
        registry.register(new ThrowingFakeTool());
        var queue = new LinkedBlockingQueue<AgentEvent>();
        var executor = new StreamingExecutor(registry, null, null, queue);

        executor.executeAll(List.of(new StreamingExecutor.ToolCallInfo("t2", "FakeBoom", Map.of())));

        // 异常被 executor 捕获成错误结果；执行线程上的 sink 必须已清掉，不会影响后续调用
        List<AgentEvent> events = new ArrayList<>();
        queue.drainTo(events);
        assertEquals(1, events.size());
        assertTrue(((AgentEvent.ToolResultEvent) events.get(0)).isError());
        // 当前测试线程从没 install 过 sink，这里应当静默丢弃
        ToolOutput.emit("leak", "stdout");
        queue.drainTo(events);
        assertEquals(1, events.size(), "sink 泄漏会让外部 emit 进入事件队列");
    }
}