package com.mewcode.tool.impl;

import com.mewcode.tool.ToolOutput;
import com.mewcode.tool.ToolResult;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class BashToolTest {

    @AfterEach
    void cleanup() {
        ToolOutput.clear();
    }

    @Test
    void streamsChunksBeforeCompletion() {
        List<String> chunks = new CopyOnWriteArrayList<>();
        ToolOutput.install((text, stream) -> chunks.add(text));

        ToolResult result = new BashTool().execute(Map.of(
                "command", "echo first; sleep 1; echo second",
                "timeout", 15));

        assertFalse(result.isError(), result.output());
        assertTrue(result.output().contains("first"), result.output());
        assertTrue(result.output().contains("second"), result.output());
        // 逐行刷：第一行在上报后就不该再等到命令结束，所以必然 ≥2 块（与 shell 无关）。
        assertTrue(chunks.size() >= 2, "执行期间应至少收到两块增量，实际：" + chunks);
        assertTrue(chunks.stream().anyMatch(c -> c.contains("first")), chunks.toString());
        assertTrue(chunks.stream().anyMatch(c -> c.contains("second")), chunks.toString());
    }

    @Test
    void timeoutKillsHungCommandInsteadOfBlockingForever() {
        long start = System.nanoTime();
        ToolResult result = new BashTool().execute(Map.of(
                "command", "sleep 30",
                "timeout", 1));
        long elapsedMs = (System.nanoTime() - start) / 1_000_000;

        assertTrue(result.isError(), result.output());
        assertTrue(result.output().contains("timed out after 1s"), result.output());
        assertTrue(elapsedMs < 8000, "超时后应快速返回，实际 " + elapsedMs + "ms");
    }
}
