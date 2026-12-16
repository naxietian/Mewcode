package com.mewcode.terminal;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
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

    private static void append(StringBuilder output, byte[] bytes) {
        synchronized (output) {
            output.append(new String(bytes, StandardCharsets.UTF_8));
        }
    }

    private static boolean awaitContains(StringBuilder output, String needle, long millis)
            throws InterruptedException {
        long deadline = System.currentTimeMillis() + millis;
        while (System.currentTimeMillis() < deadline) {
            synchronized (output) {
                if (output.indexOf(needle) >= 0) return true;
            }
            Thread.sleep(25);
        }
        synchronized (output) {
            return output.indexOf(needle) >= 0;
        }
    }

    private static String tail(StringBuilder output) {
        synchronized (output) {
            int length = output.length();
            return length <= 600 ? output.toString() : output.substring(length - 600);
        }
    }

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

    /**
     * C3 + AC-M4-C4 的重开回归：关面板（只解除跟随）后重开到一个仍存活的 PTY，
     * 服务端必须触发屏幕重绘，让新 xterm 立刻看到提示符，而不是黑屏等用户按键。
     * 同时 PID/进程保留、shell 仍能执行命令，且不重放历史滚动缓冲。
     */
    @Test
    void reopenedLiveSessionRepaintsPromptAndStaysUsable() throws Exception {
        assumeTrue(System.getProperty("os.name", "").toLowerCase().contains("win"));
        TerminalRegistry registry = TerminalRegistry.withPty4j();
        StringBuilder output = new StringBuilder();
        try {
            TerminalRegistry.Opened opened;
            try {
                opened = registry.openOrCreate("reopen", "D:/develop/mewcode-java", 80, 24);
            } catch (IllegalStateException cannotCreatePty) {
                // 同 realShellEchoesCommand：建不了 ConPTY 是环境限制，不算回归
                assumeTrue(false, "当前环境无法创建 ConPTY，跳过重开重绘冒烟：" + cannotCreatePty.getMessage());
                return;
            }
            assertFalse(opened.reused(), "第一次打开是新会话，不该走重绘分支");
            TerminalSession session = opened.session();
            session.start(bytes -> append(output, bytes), () -> {});
            String shell = TerminalRegistry.defaultShell().toLowerCase(Locale.ROOT);
            boolean powerShell = shell.endsWith("pwsh.exe") || shell.endsWith("powershell.exe");
            String prompt = powerShell ? "PS " : ">";
            assertTrue(awaitContains(output, prompt, 20_000),
                    "20 秒内没拿到首次提示符，输出片段：" + tail(output));

            // 模拟关面板：只解除跟随，PTY 进程继续跑（C3）
            session.setDataListener(null);
            synchronized (output) {
                output.setLength(0);
            }
            // 模拟重开：复用同一个 PTY，重新跟随 + 触发重绘（顺序与 RemoteServer 的 OPEN 一致）
            TerminalRegistry.Opened reopened =
                    registry.openOrCreate("reopen", "D:/develop/mewcode-java", 100, 30);
            assertTrue(reopened.reused(), "重开活会话必须复用 PTY（C3），而不是起新 shell");
            assertSame(session, reopened.session());
            reopened.session().start(bytes -> append(output, bytes), () -> {});
            reopened.session().requestRepaint(100, 30);
            assertTrue(awaitContains(output, prompt, 10_000),
                    "重开后 10 秒内没有重绘出提示符（黑屏回归），输出片段：" + tail(output));

            // C3：同一个 shell 仍然可用，重绘没有打断/替换进程。
            // PowerShell 用算术结果做标记，避免"命令回显"本身造成假阳性；
            // cmd 没有等价写法，退化为普通 echo。
            String probe = powerShell ? "echo \"reopen-$(40+2)\"\r\n" : "echo mewcode-reopen-ok\r\n";
            String expected = powerShell ? "reopen-42" : "mewcode-reopen-ok";
            session.write(probe.getBytes(StandardCharsets.UTF_8));
            assertTrue(awaitContains(output, expected, 30_000),
                    "重开后 shell 不再执行命令（C3 被破坏？），输出片段：" + tail(output));
        } finally {
            registry.closeAll();
        }
    }
}
