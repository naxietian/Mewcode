package com.mewcode.tool.impl;

import com.mewcode.tool.ToolOutput;
import com.mewcode.tool.ToolResult;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Locale;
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

        // 增量分几块取决于子进程什么时候 flush：Git Bash / 非 Windows 的 bash 逐行刷，
        // PowerShell 在管道重定向下会攒到进程退出才刷（CI 的 windows-latest 没有 Git Bash，
        // 正好落在这条路径）。所以块数只在 bash 上断言，其余平台只要求增量没有丢。
        boolean bashLike = ShellResolver.command().get(0).toLowerCase(Locale.ROOT).contains("bash");
        if (bashLike) {
            assertTrue(chunks.size() >= 2, "执行期间应至少收到两块增量，实际：" + chunks);
        } else {
            assertFalse(chunks.isEmpty(), "至少应收到一块增量，实际：" + chunks);
        }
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
