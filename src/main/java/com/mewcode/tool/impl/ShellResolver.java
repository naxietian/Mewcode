package com.mewcode.tool.impl;

import java.util.List;
import java.util.Locale;
import java.util.function.Predicate;

/**
 * 选择执行 shell 命令的解释器。
 *
 * <p>Windows 上裸 {@code bash} 可能落到 {@code C:\Windows\System32\bash.exe}（WSL 入口），
 * 一旦 WSL 发行版缺 {@code /bin/bash}，所有命令都会在启动阶段失败。优先用 Git Bash，
 * 找不到再退回 PowerShell；非 Windows 仍用 {@code bash -c}。
 *
 * <p>覆盖方式：环境变量 {@code MEWCODE_SHELL} 指向可执行文件（按 {@code <exe> -c <command>} 调用）。
 */
public final class ShellResolver {

    private static final List<String> GIT_BASH_CANDIDATES = List.of(
            "C:\\Program Files\\Git\\bin\\bash.exe",
            "C:\\Program Files (x86)\\Git\\bin\\bash.exe",
            "C:\\Program Files\\Git\\usr\\bin\\bash.exe"
    );

    private ShellResolver() {
    }

    /** 运行时解析：读环境变量与当前操作系统。 */
    public static List<String> command() {
        String env = System.getenv("MEWCODE_SHELL");
        boolean windows = System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("win");
        return resolve(windows, env, ShellResolver::exists);
    }

    /** 可注入版本，便于单测。返回的命令前缀已含 {@code -c}。 */
    static List<String> resolve(boolean windows, String envShell, Predicate<String> exists) {
        if (envShell != null && !envShell.isBlank()) {
            return List.of(envShell.trim(), "-c");
        }
        if (!windows) {
            return List.of("bash", "-c");
        }
        for (String candidate : GIT_BASH_CANDIDATES) {
            if (exists.test(candidate)) {
                return List.of(candidate, "-c");
            }
        }
        return List.of("powershell.exe", "-NoProfile", "-NonInteractive", "-Command");
    }

    private static boolean exists(String path) {
        return new java.io.File(path).isFile();
    }
}