package com.mewcode.filehistory;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/** 验证快照持久化：重启后稳定 id、备份版本、rewind 都能正常工作。 */
class FileHistoryPersistenceTest {

    @Test
    void snapshotsSurviveReopenWithSameIdsAndVersions(@TempDir Path tempDir) throws Exception {
        Path f = tempDir.resolve("a.txt");
        Files.writeString(f, "v1");
        var fh = new FileHistory(tempDir.toString(), "s1");
        fh.trackEdit(f.toString());                 // 备份 a.txt@v1
        var snap = fh.makeSnapshot(2, 5, "第一条用户消息");
        assertEquals(0L, snap.id());
        assertEquals(5, snap.recordCount());

        var reopened = new FileHistory(tempDir.toString(), "s1");
        var restored = reopened.findSnapshot(snap.id());
        assertNotNull(restored);
        assertEquals("第一条用户消息", restored.userText());
        assertEquals(5, restored.recordCount());
        assertTrue(restored.backups().containsKey(f.toAbsolutePath().toString()));
    }

    @Test
    void rewindAfterReopenRestoresFileContent(@TempDir Path tempDir) throws Exception {
        Path f = tempDir.resolve("b.txt");
        Files.writeString(f, "before");
        var fh = new FileHistory(tempDir.toString(), "s2");
        fh.trackEdit(f.toString());
        var snap = fh.makeSnapshot(1, 3, "u");
        Files.writeString(f, "after");

        var reopened = new FileHistory(tempDir.toString(), "s2");
        var changed = reopened.rewind(snap.id());
        assertEquals(List.of(f.toAbsolutePath().toString()), changed);
        assertEquals("before", Files.readString(f));
    }

    @Test
    void discardAfterRemovesLaterSnapshotsFromMemoryAndDisk(@TempDir Path tempDir) throws Exception {
        var fh = new FileHistory(tempDir.toString(), "s3");
        long a = fh.makeSnapshot(1, 2, "a").id();
        fh.makeSnapshot(2, 4, "b");
        fh.discardAfter(a);
        assertEquals(1, fh.size());
        assertNull(fh.findSnapshot(1L));

        var reopened = new FileHistory(tempDir.toString(), "s3");
        assertEquals(1, reopened.size());
    }
}
