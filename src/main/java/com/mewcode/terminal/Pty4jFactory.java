package com.mewcode.terminal;

import com.pty4j.PtyProcess;
import com.pty4j.PtyProcessBuilder;
import com.pty4j.WinSize;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 生产 PTY 实现：Windows 走 ConPTY（系统自带），Unix 走 pty；pty4j 负责平台差异。
 * 只透传字节，不解释 ANSI（渲染交给前端的 xterm）。
 */
public final class Pty4jFactory implements PtyFactory {

    /**
     * 终端允许继承的环境变量白名单。后端进程本身带着
     * {@code MEWCODE_REMOTE_TOKEN} 等密钥（见 desktop/src/backend.ts），
     * 全量透传会让用户在终端里 {@code echo $env:MEWCODE_REMOTE_TOKEN} 就能回显密钥（AC-M4-C5）。
     */
    private static final List<String> ENV_ALLOW = List.of(
            "PATH", "PATHEXT", "COMSPEC", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "OS",
            "TEMP", "TMP", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA",
            "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432",
            "CommonProgramFiles", "CommonProgramFiles(x86)",
            "USERNAME", "USERDOMAIN", "PUBLIC", "NUMBER_OF_PROCESSORS",
            "PROCESSOR_ARCHITECTURE", "PROCESSOR_IDENTIFIER", "PSModulePath",
            "LANG", "LC_ALL", "HOME", "SHELL", "USER", "LOGNAME", "DISPLAY",
            "XDG_RUNTIME_DIR", "TERM_PROGRAM");

    @Override
    public PtyProcessHandle spawn(String shell, String cwd, int cols, int rows) throws IOException {
        Map<String, String> env = inheritedEnv();
        env.putIfAbsent("TERM", "xterm-256color");
        env.putIfAbsent("COLORTERM", "truecolor");

        PtyProcessBuilder builder = new PtyProcessBuilder()
                .setCommand(commandFor(shell))
                .setEnvironment(env)
                .setDirectory(cwd)
                .setInitialColumns(Math.max(2, cols))
                .setInitialRows(Math.max(2, rows))
                .setConsole(false);
        return new Handle(builder.start());
    }

    /** 按 {@link #ENV_ALLOW} 过滤 {@code System.getenv()}，保留原变量名大小写。 */
    static Map<String, String> inheritedEnv() {
        Map<String, String> env = new HashMap<>();
        System.getenv().forEach((key, value) -> {
            boolean allowed = ENV_ALLOW.stream().anyMatch(name -> name.equalsIgnoreCase(key));
            if (allowed) {
                env.put(key, value);
            }
        });
        return env;
    }

    /**
     * PowerShell 默认把历史写在 {@code %APPDATA%\...\PSReadLine\ConsoleHost_history.txt}；
     * 部分机器的安全软件会拦对用户目录的写入，终端一打开就刷一片红字（Access denied）。
     * 这里启动时把历史改到 JVM 临时目录（桌面端已固定到安装目录下可写位置），
     * 并 `-NoLogo` 去掉版本横幅。
     */
    static String[] commandFor(String shell) {
        String name = shell == null ? "" : shell.toLowerCase(Locale.ROOT);
        if (name.endsWith("pwsh.exe") || name.endsWith("powershell.exe")) {
            String history = java.nio.file.Paths
                    .get(System.getProperty("java.io.tmpdir", "."), "mewcode-ps-history.txt")
                    .toString()
                    .replace("'", "''");
            String script = "try { Set-PSReadLineOption -HistorySavePath '"
                    + history
                    + "' -ErrorAction Stop } catch { }";
            return new String[] {shell, "-NoLogo", "-NoExit", "-Command", script};
        }
        return new String[] {shell};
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
