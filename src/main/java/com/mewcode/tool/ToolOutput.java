package com.mewcode.tool;

/**
 * 工具执行期间向界面增量上报输出（{@code tool_output_chunk}）。
 *
 * <p>执行器在调用 {@link Tool#execute} 前 {@link #install} 一个 sink，工具实现（目前是
 * {@code BashTool}）在产生输出时调用 {@link #emit}；没有安装 sink 时（TUI、单测）所有
 * 调用静默丢弃，行为与以前完全一致。</p>
 *
 * <p>按线程隔离：并发工具批次各自在自己的线程上执行，不会串流。</p>
 */
public final class ToolOutput {

    /** 增量回调；{@code stream} 为 {@code stdout} 或 {@code stderr}。 */
    @FunctionalInterface
    public interface Sink {
        void chunk(String text, String stream);
    }

    private static final ThreadLocal<Sink> CURRENT = new ThreadLocal<>();

    private ToolOutput() {}

    /** 安装当前线程的 sink；执行器负责在 finally 中 {@link #clear()}。 */
    public static void install(Sink sink) {
        CURRENT.set(sink);
    }

    /** 清除当前线程的 sink。 */
    public static void clear() {
        CURRENT.remove();
    }

    /** 当前线程的 sink（可能为 null）；工作线程（如命令输出泵）需要自带过去时用。 */
    public static Sink current() {
        return CURRENT.get();
    }

    /** 上报一段增量；空文本忽略，sink 抛异常不影响工具继续执行。 */
    public static void emit(String text, String stream) {
        if (text == null || text.isEmpty()) {
            return;
        }
        Sink sink = CURRENT.get();
        if (sink == null) {
            return;
        }
        try {
            sink.chunk(text, stream == null || stream.isEmpty() ? "stdout" : stream);
        } catch (RuntimeException ignored) {
            // 界面断开不应中断命令执行
        }
    }
}