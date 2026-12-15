package com.mewcode.session;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.mewcode.session.SessionManager.UsageRecord;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class SessionUsageTest {

    @TempDir
    Path tempDir;

    @Test
    void usageSidecarIsSeparateFromSessionList() throws Exception {
        String wd = tempDir.toString();
        SessionManager.saveMessage(wd, "s3", "user", "hi");
        SessionManager.saveUsage(wd, "s3", 1, 100, 20);
        SessionManager.saveUsage(wd, "s3", 2, 50, 10);

        var usage = SessionManager.loadUsage(wd, "s3");
        assertEquals(2, usage.size());
        assertEquals(150, usage.stream().mapToInt(UsageRecord::input).sum());
        // sidecar 不能出现在会话列表里
        assertTrue(SessionManager.listSessions(wd).stream().allMatch(s -> s.id().equals("s3")));
        assertEquals(1, SessionManager.listSessions(wd).size());
        // 也不能进对话重建
        assertEquals(1, SessionManager.rebuildConversation(SessionManager.loadSession(wd, "s3")).size());
    }
}