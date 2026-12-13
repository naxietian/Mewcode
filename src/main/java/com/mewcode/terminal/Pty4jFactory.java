package com.mewcode.terminal;

import com.pty4j.PtyProcess;
import com.pty4j.PtyProcessBuilder;
import com.pty4j.WinSize;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * 生产 PTY 实现：Windows 走 ConPTY（系统自带），Unix 走 pty；pty4j 负责平台差异。
 * 只透传字节，不解释 ANSI（渲染交给前端的 xterm）。
 */
public final class Pty4jFactory implements PtyFactory {

    @Override
    public PtyProcessHandle spawn(String shell, String cwd, int cols, int rows) throws IOException {
        Map<String, String> env = new HashMap<>(System.getenv());
        env.putIfAbsent("TERM", "xterm-256color");
        env.putIfAbsent("COLORTERM", "truecolor");

        PtyProcessBuilder builder = new PtyProcessBuilder()
                .setCommand(new String[] {shell})
                .setEnvironment(env)
                .setDirectory(cwd)
                .setInitialColumns(Math.max(2, cols))
                .setInitialRows(Math.max(2, rows))
                .setConsole(false);
        return new Handle(builder.start());
    }

    private static final class Handle implements PtyProcessHandle {
        private final PtyProcess process;

        Handle(PtyProcess process) {
            this.process = process;
        }

        @Override
        public OutputStream out() {
            return process.getOutputStream();
        }

        @Override
        public InputStream in() {
            return process.getInputStream();
        }

        @Override
        public void resize(int cols, int rows) {
            process.setWinSize(new WinSize(cols, rows));
        }

        @Override
        public void destroy() {
            process.destroyForcibly();
        }

        @Override
        public boolean isAlive() {
            return process.isAlive();
        }
    }
}
