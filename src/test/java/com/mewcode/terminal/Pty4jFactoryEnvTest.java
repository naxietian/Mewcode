package com.mewcode.terminal;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Map;
import org.junit.jupiter.api.Test;

/** 终端环境变量白名单：既要能起 shell，又不能把密钥带进用户终端（AC-M4-C5）。 */
class Pty4jFactoryEnvTest {

    @Test
    void keepsShellEssentials() {
        Map<String, String> env = Pty4jFactory.inheritedEnv();
        boolean hasPath = env.keySet().stream().anyMatch(k -> k.equalsIgnoreCase("PATH"));
        assertTrue(hasPath, "PATH 必须保留，否则 shell 找不到命令");
        // Linux/macOS 上 PATH 之外没有 SystemRoot；Windows 上 SystemRoot 是 ConPTY 的前提
        boolean unix = System.getProperty("os.name", "").toLowerCase().contains("linux")
                || System.getProperty("os.name", "").toLowerCase().contains("mac");
        if (!unix) {
            assertTrue(env.keySet().stream().anyMatch(k -> k.equalsIgnoreCase("SYSTEMROOT")),
                    "Windows 必须保留 SystemRoot");
        }
    }

    @Test
    void dropsSecretsAndUnknownVariables() {
        Map<String, String> env = Pty4jFactory.inheritedEnv();
        assertFalse(env.containsKey("MEWCODE_REMOTE_TOKEN"), "终端不应继承远程令牌");
        assertTrue(env.keySet().stream().noneMatch(k -> {
            String upper = k.toUpperCase();
            return upper.contains("TOKEN") || upper.contains("SECRET") || upper.contains("PASSWORD")
                    || upper.contains("CSC_LINK");
        }), "白名单之外不应出现密钥类变量");
    }
}
