package com.mewcode.remote.protocol;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OriginPolicyTest {

    @Test
    void allowsLoopbackOrigins() {
        assertTrue(OriginPolicy.isAllowed("http://127.0.0.1:5173", "127.0.0.1:18888"));
        assertTrue(OriginPolicy.isAllowed("http://localhost:18888", "127.0.0.1:18888"));
        assertTrue(OriginPolicy.isAllowed("http://[::1]:5173", "[::1]:18888"));
    }

    @Test
    void rejectsSameHostNonLoopback() {
        // DNS rebinding：攻击者域名解析到 127.0.0.1 时 Host 与 Origin 都是 evil.com，不能放行
        assertFalse(OriginPolicy.isAllowed("http://192.168.1.5:18888", "192.168.1.5:18888"));
        assertFalse(OriginPolicy.isAllowed("http://evil.example:18888", "evil.example:18888"));
    }

    @Test
    void rejectsRemoteOrigins() {
        assertFalse(OriginPolicy.isAllowed("https://evil.example", "127.0.0.1:18888"));
        assertFalse(OriginPolicy.isAllowed("http://127.0.0.1.evil.example", "127.0.0.1:18888"));
        assertFalse(OriginPolicy.isAllowed("http://127.0.0.1:8080@evil.example", "127.0.0.1:18888"));
        assertFalse(OriginPolicy.isAllowed("not a url", "127.0.0.1:18888"));
    }

    @Test
    void allowsMissingOriginButNotBrowserNull() {
        // curl/验收脚本没有 Origin；"null" 来自沙箱 iframe/data: 页面，浏览器可控，不放行
        assertTrue(OriginPolicy.isAllowed(null, "127.0.0.1:18888"));
        assertTrue(OriginPolicy.isAllowed("", "127.0.0.1:18888"));
        assertFalse(OriginPolicy.isAllowed("null", "127.0.0.1:18888"));
    }
}