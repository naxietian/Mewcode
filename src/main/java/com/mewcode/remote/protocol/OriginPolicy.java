package com.mewcode.remote.protocol;

import java.net.URI;

/**
 * 只允许回环页面跨入：Origin 的 host 必须是 127.0.0.1 / localhost / ::1。
 *
 * <p>浏览器扩展、远程网页、DNS rebinding 域名即使猜到令牌也会被拦下；无 Origin 的非浏览器
 * 客户端（curl、验收脚本）放行，由令牌负责（transport.md §3）。WS 升级不走 Javalin 的
 * before 链，因此 {@code RemoteServer} 在 {@code ws.onConnect} 里再查一次。
 */
public final class OriginPolicy {

    private OriginPolicy() {
    }

    /** @param origin 请求头 Origin，可为 null/空（非浏览器客户端）；"null" 是浏览器可控值，不放行 */
    public static boolean isAllowed(String origin) {
        if (origin == null || origin.isBlank()) {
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
        return h.equals("127.0.0.1") || h.equals("localhost") || h.equals("::1") || h.equals("[::1]");
    }

    /** 兼容旧签名：Host 头不再参与判定（同 Host 规则可被 DNS rebinding 绕过）。 */
    public static boolean isAllowed(String origin, String ignoredHostHeader) {
        return isAllowed(origin);
    }
}