package com.mewcode.tool.impl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import org.junit.jupiter.api.Test;

class ShellResolverTest {

    @Test
    void windowsPrefersGitBashWhenPresent() {
        List<String> cmd = ShellResolver.resolve(true, null, p -> p.endsWith("Program Files\\Git\\bin\\bash.exe"));
        assertEquals("C:\\Program Files\\Git\\bin\\bash.exe", cmd.get(0));
        assertEquals("-c", cmd.get(1));
    }

    @Test
    void windowsFallsBackToPowerShellWhenNoGitBash() {
        List<String> cmd = ShellResolver.resolve(true, null, p -> false);
        assertEquals("powershell.exe", cmd.get(0));
        assertTrue(cmd.contains("-Command"), "PowerShell 需要 -Command");
    }

    @Test
    void unixUsesBash() {
        List<String> cmd = ShellResolver.resolve(false, null, p -> false);
        assertEquals(List.of("bash", "-c"), cmd);
    }

    @Test
    void envOverrideWins() {
        List<String> cmd = ShellResolver.resolve(true, "C:\\tools\\busybox.exe", p -> true);
        assertEquals(List.of("C:\\tools\\busybox.exe", "-c"), cmd);
    }
}