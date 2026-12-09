package com.mewcode.remote.protocol;

import java.net.URI;

/**
 * 只允许本机页面跨入：Origin 的 host 必须是回环地址，或与请求 Host 一致。
 *
 * <p>浏览器扩展/远程网页即使猜到令牌，也会被 Origin 拦下；无 Origin 的非浏览器客户端
 * （curl、验收脚本）放行，由令牌负责。契约：docs/02-protocol/transport.md §7。
 */
public final class OriginPolicy {

    private OriginPolicy() {
    }

    /** @param origin 请求头 Origin，可为 null（非浏览器） */
    public static boolean isAllowed(String origin, String hostHeader) {
        if (origin == null || origin.isBlank() || "null".equals(origin)) {
            return true;
        }
        String host;
        try {
            host = URI.create(origin).getHost();
        } catch (IllegalArgumentException e) {
            return false;
        }
        if (host == null) {
            return false;
        }
        String h = host.toLowerCase();
        if (h.equals("127.0.0.1") || h.equals("localhost") || h.equals("::1") || h.equals("[::1]")) {
            return true;
        }
        String requestHost = stripPort(hostHeader);
        return requestHost != null && requestHost.equalsIgnoreCase(h);
    }

    private static String stripPort(String hostHeader) {
        if (hostHeader == null || hostHeader.isBlank()) {
            return null;
        }
        String h = hostHeader.trim();
        if (h.startsWith("[")) {
            int end = h.indexOf(']');
            return end > 0 ? h.substring(0, end + 1) : h;
        }
        int colon = h.lastIndexOf(':');
        return colon > 0 ? h.substring(0, colon) : h;
    }
}