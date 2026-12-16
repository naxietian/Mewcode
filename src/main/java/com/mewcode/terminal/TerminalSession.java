package com.mewcode.terminal;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.function.Consumer;

/**
 * 一个 PTY 终端会话：读线程把输出泵给监听器并滚动写入缓冲（切回会话时补屏），
 * 写/缩放/关闭都直接落到 PTY 句柄。
 *
 * <p>spec C3：每个会话最多一个终端，切换会话时进程保留、缓冲保留；
 * spec C4：这里与 Agent 上下文完全隔离，只做字节搬运。
 */
public final class TerminalSession {

    /** 每会话保留的原始输出上限：足够重绘一屏历史，又不至于吃内存。 */
    public static final int MAX_BUFFER = 512 * 1024;

    /**
     * 重绘触发字节：Ctrl+L（0x0C）。
     *
     * <p>PSReadLine 把它绑定为 ClearScreen（清屏后重画提示符与当前输入行），bash/zsh 的
     * readline 也是 clear-screen；cmd.exe 下它是无副作用的形式换页。它<b>不是</b>回车，
     * 不会把行编辑缓冲里的半截输入提交执行。
     */
    static final byte[] REDRAW_BYTES = {0x0C};

    private final String sessionId;
    private final PtyProcessHandle process;
    private final byte[] ring = new byte[MAX_BUFFER];
    private int ringStart;
    private int ringSize;
    private volatile Consumer<byte[]> onData = bytes -> {};
    private volatile Runnable onExit = () -> {};
    private volatile Thread reader;
    private volatile boolean closed;
    private volatile boolean exitNotified;

    public TerminalSession(String sessionId, PtyProcessHandle process) {
        this.sessionId = sessionId;
        this.process = process;
    }

    public String sessionId() {
        return sessionId;
    }

    /** 启动读线程；重复调用无副作用。 */
    public synchronized void start(Consumer<byte[]> dataListener, Runnable exitListener) {
        this.onData = dataListener != null ? dataListener : bytes -> {};
        this.onExit = exitListener != null ? exitListener : () -> {};
        if (reader != null) return;
        reader = new Thread(this::pump, "terminal-" + sessionId);
        reader.setDaemon(true);
        reader.start();
    }

    private void pump() {
        byte[] chunk = new byte[16 * 1024];
        try (InputStream in = process.in()) {
            int read;
            while (!closed && (read = in.read(chunk)) >= 0) {
                if (read == 0) continue;
                byte[] data = Arrays.copyOfRange(chunk, 0, read);
                append(data);
                try {
                    onData.accept(data);
                } catch (RuntimeException ignored) {
                    // 监听方的异常（如 WS 已断）不能把读线程带崩，否则会话就成僵尸了
                }
            }
        } catch (IOException ignored) {
            // 进程退出/关闭时流被切断是正常路径
        }
        notifyExit();
    }

    /** 追加到滚动缓冲（读线程调用；测试也用它模拟输出）。 */
    void append(byte[] data) {
        if (data == null || data.length == 0) return;
        synchronized (ring) {
            if (data.length >= MAX_BUFFER) {
                System.arraycopy(data, data.length - MAX_BUFFER, ring, 0, MAX_BUFFER);
                ringStart = 0;
                ringSize = MAX_BUFFER;
                return;
            }
            for (byte b : data) {
                if (ringSize < MAX_BUFFER) {
                    ring[(ringStart + ringSize) % MAX_BUFFER] = b;
                    ringSize++;
                } else {
                    ring[ringStart] = b;
                    ringStart = (ringStart + 1) % MAX_BUFFER;
                }
            }
        }
    }

    /** 当前缓冲的内容（按写入顺序）。 */
    public byte[] buffered() {
        synchronized (ring) {
            byte[] out = new byte[ringSize];
            for (int i = 0; i < ringSize; i++) out[i] = ring[(ringStart + i) % MAX_BUFFER];
            return out;
        }
    }

    /** 切换跟随（C3）：新观察者接管输出，不重启进程。 */
    public void setDataListener(Consumer<byte[]> listener) {
        this.onData = listener != null ? listener : bytes -> {};
    }

    public void write(byte[] data) throws IOException {
        if (closed || data == null || data.length == 0) return;
        OutputStream out = process.out();
        out.write(data);
        out.flush();
    }

    public void resize(int cols, int rows) {
        if (closed) return;
        process.resize(Math.max(2, cols), Math.max(2, rows));
    }

    /**
     * 面板重开到一个仍存活的会话时，让 shell 把当前屏幕再画一遍（2026-12-16 修黑屏）。
     *
     * <p>只"换观察者"不会让交互 shell 重新打印提示符：PTY 进程和 ConPTY 屏幕缓冲都还在，
     * 但新接上的 xterm 是空的；而 ready 帧按 AC-M4-C4 刻意不带缓冲，于是面板黑屏，
     * 直到用户按键让 shell 回显。这里用两个正交手段触发重绘，都不写回车、不重启进程：
     * <ol>
     *   <li>行数先 -1 再还原：ConPTY 对"尺寸没变化"的 resize 是空操作（pty4j 的
     *       setWinSize 到了 pty4j/ConPTY 层同样如此），抖动一行才能让它重排/重发屏幕缓冲；
     *       Unix pty 上则是两次 SIGWINCH，行编辑库也会重画。</li>
     *   <li>Ctrl+L：交互 shell 清屏并重绘提示符，行编辑缓冲原样保留（见 {@link #REDRAW_BYTES}）。</li>
     * </ol>
     *
     * <p>只重绘"当前屏幕"，不会把 512KB 滚动缓冲倒回去，AC-M4-C4 的 buffered 恒空不受影响。
     * 会话已关闭时静默返回；写入失败由调用方记录日志，不影响会话本身。
     */
    public void requestRepaint(int cols, int rows) throws IOException {
        if (closed) return;
        int redrawCols = Math.max(2, cols);
        int redrawRows = Math.max(2, rows);
        // 抖动一行：r>2 时向下抖，贴到下限时向上抖，避免被 resize 的 clamp 吞成同尺寸 no-op
        resize(redrawCols, redrawRows > 2 ? redrawRows - 1 : redrawRows + 1);
        resize(redrawCols, redrawRows);
        // 最后补 Ctrl+L，让最终画面是"干净的新终端 + 提示符"，而不是旧屏幕的残留重绘
        write(REDRAW_BYTES);
    }

    public boolean isAlive() {
        return !closed && process.isAlive();
    }

    /** 关闭会话：先断流再杀进程，退出回调至多一次。 */
    public void close() {
        synchronized (this) {
            if (closed) return;
            closed = true;
        }
        try {
            process.destroy();
        } finally {
            notifyExit();
        }
    }

    private void notifyExit() {
        if (exitNotified) return;
        synchronized (this) {
            if (exitNotified) return;
            exitNotified = true;
        }
        try {
            onExit.run();
        } catch (RuntimeException ignored) {
            // 同上：退出帧发不出去不影响进程回收
        }
    }
}
