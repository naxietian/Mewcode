package com.mewcode.session;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.mewcode.todo.TodoStore;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class SessionManagerTodosTest {

    @TempDir
    Path tempDir;

    @Test
    void roundTripsSnapshot() {
        String workDir = tempDir.toString();
        SessionManager.saveTodos(workDir, "s1", List.of(
                new TodoStore.Item("t1", "写测试", "in_progress", 1),
                new TodoStore.Item("t2", "实现", "pending", null)));

        List<TodoStore.Item> loaded = SessionManager.loadTodos(workDir, "s1");
        assertEquals(2, loaded.size());
        assertEquals("写测试", loaded.get(0).content());
        assertEquals("in_progress", loaded.get(0).status());
        assertEquals(1, loaded.get(0).priority());
        assertEquals("t2", loaded.get(1).id());
        assertTrue(Files.exists(tempDir.resolve(".mewcode").resolve("sessions").resolve("s1.todos.json")));
    }

    @Test
    void overwritesPreviousSnapshot() {
        String workDir = tempDir.toString();
        SessionManager.saveTodos(workDir, "s2", List.of(new TodoStore.Item("t1", "a", "pending", null)));
        SessionManager.saveTodos(workDir, "s2", List.of(new TodoStore.Item("t1", "b", "completed", null)));
        List<TodoStore.Item> loaded = SessionManager.loadTodos(workDir, "s2");
        assertEquals(1, loaded.size());
        assertEquals("completed", loaded.get(0).status());
    }

    @Test
    void sessionsAreIsolated() {
        String workDir = tempDir.toString();
        SessionManager.saveTodos(workDir, "a", List.of(new TodoStore.Item("t1", "A", "pending", null)));
        SessionManager.saveTodos(workDir, "b", List.of(new TodoStore.Item("t1", "B", "pending", null)));
        assertEquals("A", SessionManager.loadTodos(workDir, "a").get(0).content());
        assertEquals("B", SessionManager.loadTodos(workDir, "b").get(0).content());
    }

    @Test
    void missingOrCorruptFileReturnsEmpty() throws Exception {
        String workDir = tempDir.toString();
        assertTrue(SessionManager.loadTodos(workDir, "nope").isEmpty());
        Path dir = tempDir.resolve(".mewcode").resolve("sessions");
        Files.createDirectories(dir);
        Files.writeString(dir.resolve("broken.todos.json"), "{not json");
        assertTrue(SessionManager.loadTodos(workDir, "broken").isEmpty());
    }

    @Test
    void blankIdsAreNoOp() {
        SessionManager.saveTodos("", "s1", List.of());
        assertTrue(SessionManager.loadTodos(null, null).isEmpty());
    }
}
