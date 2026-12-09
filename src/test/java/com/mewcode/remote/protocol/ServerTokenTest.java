package com.mewcode.remote.protocol;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

/** 契约：docs/02-protocol/transport.md §7（鉴权）。 */
class ServerTokenTest {

    @Test
    void tokenIs32LowercaseHexChars() {
        assertTrue(new ServerToken().value().matches("[0-9a-f]{32}"));
    }

    @Test
    void everyProcessGetsADifferentToken() {
        assertNotEquals(new ServerToken().value(), new ServerToken().value());
    }

    @Test
    void explicitTokenWinsOverRandom() {
        ServerToken token = new ServerToken("  feedfacefeedfacefeedfacefeedface  ");
        assertTrue(token.matches("feedfacefeedfacefeedfacefeedface"));
    }

    @Test
    void blankExplicitTokenFallsBackToRandom() {
        assertTrue(new ServerToken("  ").value().matches("[0-9a-f]{32}"));
    }

    @Test
    void matchesOnlyTheExactToken() {
        ServerToken token = new ServerToken();

        assertTrue(token.matches(token.value()));
        assertFalse(token.matches(null));
        assertFalse(token.matches(""));
        assertFalse(token.matches(token.value() + "0"));
        assertFalse(token.matches(token.value().substring(1)));
    }
}