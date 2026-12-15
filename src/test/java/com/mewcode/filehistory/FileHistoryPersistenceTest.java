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

    @Test
    void rewindWithPersistenceDisabledIsSafeNoOp(@TempDir Path tempDir) throws Exception {
        Path f = tempDir.resolve("safe.txt");
        Files.writeString(f, "original");
        var fh = new FileHistory(null, null);
        fh.trackEdit(f.toString());
        fh.makeSnapshot(0, 1, "test");

        // rewind 不应抛异常，不应修改文件，不应删除文件
        List<String> changed = fh.rewind(0);
        assertTrue(changed.isEmpty());
        assertTrue(Files.exists(f));
        assertEquals("original", Files.readString(f));
    }

    @Test
    void discardAfterTruncatesAndReallocatesId() {
        // 持久化关闭的内存模式：聚焦 discardAfter 的截断 / nextId 重分配语义
        var fh = new FileHistory(null, null);
        assertEquals(0L, fh.makeSnapshot(0, 0, "a").id());
        assertEquals(1L, fh.makeSnapshot(1, 0, "b").id());
        assertEquals(2L, fh.makeSnapshot(2, 0, "c").id());

        fh.discardAfter(1);

        // 截断：id=2 的快照被丢弃，id=0、1 保留
        assertEquals(2, fh.size());
        assertNull(fh.findSnapshot(2L));
        assertNotNull(fh.findSnapshot(0L));
        assertNotNull(fh.findSnapshot(1L));

        // nextId 重置为被丢弃 id + 1（=2），新快照复用该 id
        var snap = fh.makeSnapshot(3, 3, "d");
        assertEquals(2L, snap.id());

        // 重分配出的快照是最新快照，内容和位置都正确
        List<FileHistory.Snapshot> all = fh.getSnapshots();
        assertEquals(3, all.size());
        assertEquals(2L, all.get(2).id());
        assertEquals("d", all.get(2).userText());
    }
}
