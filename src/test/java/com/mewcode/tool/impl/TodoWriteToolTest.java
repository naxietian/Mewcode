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
        // 内建工具 schema 必须是 {name, description, input_schema} 外壳，
        // 不是裸 JSON Schema：ToolRegistry.getAllSchemas 用 Map.of(base.get("name"), ...)，
        // 缺键即 NPE，整个 agent 循环会在第一轮 schema 计算时崩掉。
        var schema = tool.schema();
        assertEquals("TodoWrite", schema.get("name"));
        assertTrue(String.valueOf(schema.get("description")).contains("in_progress"));
        var input = (Map<?, ?>) schema.get("input_schema");
        assertEquals("object", input.get("type"));
        assertTrue(input.get("properties").toString().contains("todos"));
    }

    @Test
    void registersIntoRegistryWithoutBreakingSchemaList() {
        var registry = new com.mewcode.tool.ToolRegistry();
        registry.register(new TodoWriteTool(new TodoStore(), items -> {}));
        // openai 协议走 Map.of(...) 包装，任何 null 字段都会 NPE
        var schemas = registry.getAllSchemas("openai-compat");
        assertEquals(1, schemas.size());
        assertEquals("function", schemas.get(0).get("type"));
        assertEquals("TodoWrite", schemas.get(0).get("name"));
        // anthropic 协议直接取原 schema
        assertEquals("TodoWrite", registry.getAllSchemas("anthropic").get(0).get("name"));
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
