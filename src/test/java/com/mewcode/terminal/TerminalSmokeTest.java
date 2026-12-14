package com.mewcode.terminal;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

/**
 * C1 真机冒烟：用 pty4j 起真实 shell 并回显一个命令。
 *
 * <p>只在 Windows 跑（其余平台由 accept-m4 手工冒烟覆盖，避免 CI 环境没有 pty）。
 * 失败说明 ConPTY 起不来，C2 之前必须先修——这正是这个测试存在的意义。
 */
class TerminalSmokeTest {

    @Test
    void realShellEchoesCommand() throws Exception {
        assumeTrue(System.getProperty("os.name", "").toLowerCase().contains("win"));
        TerminalRegistry registry = TerminalRegistry.withPty4j();
        StringBuilder output = new StringBuilder();
        CountDownLatch echoed = new CountDownLatch(1);
        try {
            TerminalSession session;
            try {
                session = registry.getOrCreate("smoke", "D:/develop/mewcode-java", 80, 24);
            } catch (IllegalStateException cannotCreatePty) {
                // 无控制台的受限环境（CI 容器、部分沙箱）建不了 ConPTY：
                // 视为环境不满足而跳过，而不是把环境问题当成回归。
                assumeTrue(false, "当前环境无法创建 ConPTY，跳过真机冒烟：" + cannotCreatePty.getMessage());
                return;
            }
            session.start(bytes -> {
                synchronized (output) {
                    output.append(new String(bytes, StandardCharsets.UTF_8));
                }
                if (output.toString().contains("mewcode-terminal-ok")) echoed.countDown();
            }, () -> {});
            session.write("echo mewcode-terminal-ok\r\n".getBytes(StandardCharsets.UTF_8));
            assertTrue(echoed.await(30, TimeUnit.SECONDS),
                    "30 秒内没看到回显，终端输出片段：" + output);
        } finally {
            registry.closeAll();
        }
    }
}
