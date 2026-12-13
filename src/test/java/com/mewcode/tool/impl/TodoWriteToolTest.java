package com.mewcode.tool.impl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.mewcode.todo.TodoStore;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class TodoWriteToolTest {

    private static Map<String, Object> todo(String content, String status) {
        return Map.of("content", content, "status", status);
    }

    @Test
    void exposesStableContract() {
        TodoWriteTool tool = new TodoWriteTool(new TodoStore(), items -> {});
        assertEquals("TodoWrite", tool.name());
        assertTrue(tool.description().contains("in_progress"));
        assertEquals("object", tool.schema().get("type"));
        assertTrue(tool.schema().get("properties").toString().contains("todos"));
    }

    @Test
    void replacesWholeListAndReturnsSummary() {
        TodoStore store = new TodoStore();
        List<List<TodoStore.Item>> seen = new ArrayList<>();
        TodoWriteTool tool = new TodoWriteTool(store, seen::add);

        var result = tool.execute(Map.of("todos", List.of(todo("写测试", "in_progress"), todo("实现", "pending"))));

        assertFalse(result.isError());
        assertEquals(2, store.items().size());
        assertEquals("in_progress", store.items().get(0).status());
        assertEquals(1, seen.size());
        assertTrue(result.output().contains("2"));
    }

    @Test
    void invalidStatusIsToolErrorAndStoreUntouched() {
        TodoStore store = new TodoStore();
        TodoWriteTool tool = new TodoWriteTool(store, items -> {});
        var result = tool.execute(Map.of("todos", List.of(todo("a", "done"))));
        assertTrue(result.isError());
        assertTrue(store.items().isEmpty());
    }

    @Test
    void missingTodosIsToolError() {
        TodoWriteTool tool = new TodoWriteTool(new TodoStore(), items -> {});
        assertTrue(tool.execute(Map.of()).isError());
    }

    @Test
    void emptyListClears() {
        TodoStore store = new TodoStore();
        TodoWriteTool tool = new TodoWriteTool(store, items -> {});
        tool.execute(Map.of("todos", List.of(todo("a", "pending"))));
        var result = tool.execute(Map.of("todos", List.of()));
        assertFalse(result.isError());
        assertTrue(store.items().isEmpty());
    }
}
