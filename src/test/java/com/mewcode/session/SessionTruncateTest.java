package com.mewcode.session;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class SessionTruncateTest {

    @TempDir
    Path tempDir;

    @Test
    void truncateToKeepsFirstNRecordsAtomically() throws Exception {
        String wd = tempDir.toString();
        SessionManager.saveMessage(wd, "s1", "user", "one");
        SessionManager.saveMessage(wd, "s1", "assistant", "two");
        SessionManager.saveMessage(wd, "s1", "user", "three");
        assertEquals(3, SessionManager.recordCount(wd, "s1"));

        assertEquals(2, SessionManager.truncateTo(wd, "s1", 2));
        assertEquals(2, SessionManager.recordCount(wd, "s1"));
        var msgs = SessionManager.loadSession(wd, "s1");
        assertEquals(2, msgs.size());
        assertEquals("two", msgs.get(1).content());
    }

    @Test
    void truncateToBeyondLengthIsNoOpAndNegativeRejected() throws Exception {
        String wd = tempDir.toString();
        SessionManager.saveMessage(wd, "s2", "user", "only");
        assertEquals(1, SessionManager.truncateTo(wd, "s2", 99));
        assertThrows(IllegalArgumentException.class, () -> SessionManager.truncateTo(wd, "s2", -1));
    }
}