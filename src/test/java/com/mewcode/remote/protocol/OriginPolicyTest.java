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
    void allowsSameHostAsRequest() {
        assertTrue(OriginPolicy.isAllowed("http://192.168.1.5:18888", "192.168.1.5:18888"));
    }

    @Test
    void rejectsRemoteOrigins() {
        assertFalse(OriginPolicy.isAllowed("https://evil.example", "127.0.0.1:18888"));
        assertFalse(OriginPolicy.isAllowed("http://192.168.1.5:18888", "127.0.0.1:18888"));
        assertFalse(OriginPolicy.isAllowed("not a url", "127.0.0.1:18888"));
    }

    @Test
    void allowsMissingOrNullOrigin() {
        assertTrue(OriginPolicy.isAllowed(null, "127.0.0.1:18888"));
        assertTrue(OriginPolicy.isAllowed("", "127.0.0.1:18888"));
        assertTrue(OriginPolicy.isAllowed("null", "127.0.0.1:18888"));
    }
}