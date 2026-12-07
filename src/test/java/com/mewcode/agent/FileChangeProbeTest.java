package com.mewcode.agent;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** 契约：docs/02-protocol/events.md §3.2 file_change 的 three kinds。 */
class FileChangeProbeTest {

    @TempDir
    Path dir;

    private Map<String, Object> args(String name) {
        return Map.of("file_path", dir.resolve(name).toString());
    }

    @Test
    void createWhenFileDidNotExist() throws Exception {
        var a = args("new.txt");
        String before = FileChangeProbe.snapshot("WriteFile", a);
        assertNull(before);
        Files.writeString(dir.resolve("new.txt"), "hello");

        var change = FileChangeProbe.diff("t1", "WriteFile", a, before);
        assertNotNull(change);
        assertEquals("create", change.kind());
        assertEquals("new.txt", Path.of(change.path()).getFileName().toString());
        assertEquals("hello", change.after());
        assertEquals("", change.before() == null ? "" : change.before());
        assertEquals("t1", change.toolId());
    }

    @Test
    void modifyWhenContentChanged() throws Exception {
        Files.writeString(dir.resolve("a.txt"), "old");
        var a = args("a.txt");
        String before = FileChangeProbe.snapshot("EditFile", a);
        Files.writeString(dir.resolve("a.txt"), "new");

        var change = FileChangeProbe.diff("t2", "EditFile", a, before);
        assertNotNull(change);
        assertEquals("modify", change.kind());
        assertEquals("old", change.before());
        assertEquals("new", change.after());
    }

    @Test
    void deleteWhenFileVanished() throws Exception {
        Files.writeString(dir.resolve("gone.txt"), "x");
        var a = args("gone.txt");
        String before = FileChangeProbe.snapshot("WriteFile", a);
        Files.delete(dir.resolve("gone.txt"));

        var change = FileChangeProbe.diff("t3", "WriteFile", a, before);
        assertNotNull(change);
        assertEquals("delete", change.kind());
        assertNull(change.after());
        assertEquals("x", change.before());
    }

    @Test
    void noChangeMeansNoEvent() throws Exception {
        Files.writeString(dir.resolve("same.txt"), "same");
        var a = args("same.txt");
        String before = FileChangeProbe.snapshot("WriteFile", a);

        assertNull(FileChangeProbe.diff("t4", "WriteFile", a, before));
    }

    @Test
    void readOnlyToolsAreIgnored() throws Exception {
        Files.writeString(dir.resolve("r.txt"), "data");
        var a = args("r.txt");

        assertNull(FileChangeProbe.snapshot("ReadFile", a));
        assertNull(FileChangeProbe.diff("t5", "ReadFile", a, null));
    }

    @Test
    void sidesAbove64KbAreTruncated() throws Exception {
        var big = "x".repeat(65 * 1024);
        var a = args("big.txt");
        Files.writeString(dir.resolve("big.txt"), big);

        var change = FileChangeProbe.diff("t6", "WriteFile", a, null);
        assertNotNull(change);
        assertEquals(FileChangeProbe.MAX_SIDE_BYTES, change.after().length());
    }
}