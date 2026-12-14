package com.mewcode.terminal;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

/**
 * C1 终端会话/注册表：用假 PTY 验证生命周期、字节双向、缓冲与回收，不依赖真实 ConPTY。
 */
class TerminalSessionTest {

    /** 假 PTY：写入被记录，读端由测试手动喂数据。 */
    static class FakePty implements PtyProcessHandle {
        final ByteArrayOutputStream written = new ByteArrayOutputStream();
        final ByteArrayInputStream reads = new ByteArrayInputStream(new byte[0]);
        boolean alive = true;
        boolean destroyed;
        final List<int[]> resizes = new CopyOnWriteArrayList<>();

        @Override
        public OutputStream out() {
            return written;
        }

        @Override
        public InputStream in() {
            return reads;
        }

        @Override
        public void resize(int cols, int rows) {
            resizes.add(new int[] {cols, rows});
        }

        @Override
        public void destroy() {
            destroyed = true;
            alive = false;
        }

        @Override
        public boolean isAlive() {
            return alive;
        }
    }

    /** 可控读端的假 PTY：测试可随时塞字节。 */
    static final class PipePty extends FakePty {
        final java.io.PipedOutputStream feed = new java.io.PipedOutputStream();
        final java.io.PipedInputStream readEnd;

        PipePty() {
            try {
                readEnd = new java.io.PipedInputStream(feed, 64 * 1024);
            } catch (IOException error) {
                throw new java.io.UncheckedIOException(error);
            }
        }

        @Override
        public InputStream in() {
            return readEnd;
        }
    }

    @Test
    void writeGoesToPtyAndResizeIsForwarded() throws Exception {
        FakePty pty = new FakePty();
        TerminalSession session = new TerminalSession("s1", pty);
        session.start(bytes -> {}, () -> {});

        session.write("echo hi\r".getBytes(StandardCharsets.UTF_8));
        session.resize(120, 40);

        assertEquals("echo hi\r", pty.written.toString(StandardCharsets.UTF_8));
        assertEquals(1, pty.resizes.size());
        assertArrayEquals(new int[] {120, 40}, pty.resizes.get(0));
    }

    @Test
    void outputReachesListenerAndBuffer() throws Exception {
        PipePty pty = new PipePty();
        TerminalSession session = new TerminalSession("s1", pty);
        List<byte[]> seen = new CopyOnWriteArrayList<>();
        session.start(seen::add, () -> {});
        pty.feed.write("hello".getBytes(StandardCharsets.UTF_8));
        pty.feed.flush();

        long deadline = System.currentTimeMillis() + 2_000;
        while (seen.isEmpty() && System.currentTimeMillis() < deadline) Thread.sleep(10);

        assertFalse(seen.isEmpty(), "读线程没有把输出送到监听器");
        assertEquals("hello", new String(seen.get(0), StandardCharsets.UTF_8));
        assertEquals("hello", new String(session.buffered(), StandardCharsets.UTF_8));
    }

    @Test
    void bufferIsCappedAndKeepsTail() throws Exception {
        TerminalSession session = new TerminalSession("s1", new FakePty());
        session.start(bytes -> {}, () -> {});
        byte[] chunk = new byte[64 * 1024];
        for (int i = 0; i < 12; i++) {
            java.util.Arrays.fill(chunk, (byte) ('a' + (i % 26)));
            session.append(chunk);
        }
        assertTrue(session.buffered().length <= TerminalSession.MAX_BUFFER);
        assertTrue(session.buffered().length > 0);
    }

    @Test
    void closeDestroysProcessAndNotifiesExitExactlyOnce() throws Exception {
        FakePty pty = new FakePty();
        TerminalSession session = new TerminalSession("s1", pty);
        CountDownLatch exited = new CountDownLatch(1);
        List<String> exitEvents = new ArrayList<>();
        session.start(bytes -> {}, () -> {
            exitEvents.add("exit");
            exited.countDown();
        });

        session.close();
        session.close(); // 幂等

        assertTrue(pty.destroyed);
        assertFalse(session.isAlive());
        assertTrue(exited.await(2, TimeUnit.SECONDS));
        assertEquals(1, exitEvents.size());
    }

    @Test
    void registryKeepsOneSessionPerIdAndKillsAll() throws Exception {
        List<PtyFactory> calls = new CopyOnWriteArrayList<>();
        PtyFactory factory = (shell, cwd, cols, rows) -> {
            calls.add(null);
            return new FakePty();
        };
        TerminalRegistry registry = new TerminalRegistry(factory);

        TerminalSession first = registry.getOrCreate("s1", "D:/work", 100, 30);
        TerminalSession again = registry.getOrCreate("s1", "D:/work", 100, 30);
        TerminalSession other = registry.getOrCreate("s2", "D:/work", 80, 24);

        assertSame(first, again);
        assertNotNull(other);
        assertEquals(2, calls.size(), "同一会话只应 spawn 一次");
        assertEquals(2, registry.activeSessions().size());

        registry.close("s1");
        assertFalse(first.isAlive());
        assertTrue(other.isAlive());
        registry.closeAll();
        assertFalse(other.isAlive());
        assertTrue(registry.activeSessions().isEmpty());
    }

    @Test
    void defaultShellPrefersPwshThenFallsBackToSystem() {
        String shell = TerminalRegistry.defaultShell();
        assertNotNull(shell);
        assertFalse(shell.isBlank());
        if (System.getProperty("os.name").toLowerCase().contains("win")) {
            assertTrue(shell.endsWith("pwsh.exe") || shell.endsWith("powershell.exe") || shell.endsWith("cmd.exe"),
                    "Windows 默认 shell 异常：" + shell);
        }
    }

    @Test
    void powershellGetsWritableHistoryPathAndOtherShellsAreLeftAlone() {
        String[] pwsh = Pty4jFactory.commandFor("C:\\Program Files\\PowerShell\\7\\pwsh.exe");
        assertEquals(5, pwsh.length, "pwsh 应带 -NoLogo -NoExit -Command");
        assertEquals("-NoLogo", pwsh[1]);
        assertEquals("-NoExit", pwsh[2]);
        assertEquals("-Command", pwsh[3]);
        assertTrue(pwsh[4].contains("Set-PSReadLineOption -HistorySavePath"), pwsh[4]);
        assertTrue(pwsh[4].contains("mewcode-ps-history.txt"), pwsh[4]);

        assertArrayEquals(new String[] {"cmd.exe"}, Pty4jFactory.commandFor("cmd.exe"));
        assertArrayEquals(new String[] {"/bin/bash"}, Pty4jFactory.commandFor("/bin/bash"));
    }
}
