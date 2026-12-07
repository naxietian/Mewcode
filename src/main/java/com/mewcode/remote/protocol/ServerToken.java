package com.mewcode.remote.protocol;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;

/**
 * 一次性访问令牌：每个进程启动时生成，只有打印到启动日志的那一方知道。
 *
 * <p>契约：docs/02-protocol/transport.md §7。令牌走 {@code Authorization: Bearer} 头，
 * 不进 URL（URL 会进访问日志/Referer）。
 */
public final class ServerToken {

    private static final char[] HEX = "0123456789abcdef".toCharArray();
    private final String value;

    public ServerToken() {
        byte[] bytes = new byte[16];
        new SecureRandom().nextBytes(bytes);
        char[] out = new char[bytes.length * 2];
        for (int i = 0; i < bytes.length; i++) {
            out[i * 2] = HEX[(bytes[i] >> 4) & 0xf];
            out[i * 2 + 1] = HEX[bytes[i] & 0xf];
        }
        this.value = new String(out);
    }

    public String value() {
        return value;
    }

    /** 常量时间比较，避免按字符提前返回泄露前缀。 */
    public boolean matches(String candidate) {
        if (candidate == null) {
            return false;
        }
        return MessageDigest.isEqual(
                value.getBytes(StandardCharsets.UTF_8),
                candidate.getBytes(StandardCharsets.UTF_8));
    }
}