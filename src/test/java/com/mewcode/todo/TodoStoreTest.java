package com.mewcode.todo;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class TodoStoreTest {

    private static Map<String, Object> todo(String content, String status) {
        return Map.of("content", content, "status", status);
    }

    @Test
    void createsIdsInOrder() {
        TodoStore store = new TodoStore();
        List<TodoStore.Item> items =
                store.merge(List.of(todo("a", "pending"), todo("b", "in_progress"), todo("c", "pending")));
        assertEquals(List.of("t1", "t2", "t3"), items.stream().map(TodoStore.Item::id).toList());
        assertEquals("in_progress", items.get(1).status());
    }

    @Test
    void replacesListAndDropsRemovedItems() {
        TodoStore store = new TodoStore();
        store.merge(List.of(todo("a", "pending"), todo("b", "pending"), todo("c", "pending")));
        List<TodoStore.Item> next =
                store.merge(List.of(todo("a", "completed"), todo("b", "pending"), todo("d", "pending")));
        assertEquals(3, next.size());
        assertEquals("completed", next.get(0).status());
        assertEquals("d", next.get(2).content());
        assertTrue(store.items().stream().noneMatch(item -> item.content().equals("c")));
    }

    @Test
    void keepsProvidedIdsOnUpdate() {
        TodoStore store = new TodoStore();
        store.merge(List.of(todo("a", "pending"), todo("b", "pending"), todo("c", "pending")));
        List<TodoStore.Item> next = store.merge(List.of(
                Map.of("id", "t9", "content", "a", "status", "completed"),
                todo("b", "pending"),
                todo("c", "pending")));
        assertEquals("t9", next.get(0).id());
        assertEquals("completed", next.get(0).status());
    }

    @Test
    void emptyListClears() {
        TodoStore store = new TodoStore();
        store.merge(List.of(todo("a", "pending"), todo("b", "pending"), todo("c", "pending")));
        assertTrue(store.merge(List.of()).isEmpty());
        assertTrue(store.items().isEmpty());
    }

    @Test
    void keepsOptionalPriority() {
        TodoStore store = new TodoStore();
        var items = store.merge(List.of(Map.of("content", "a", "status", "pending", "priority", 2)));
        assertEquals(2, items.get(0).priority());
        assertNull(store.merge(List.of(todo("a", "pending"))).get(0).priority());
    }

    @Test
    void rejectsBlankContent() {
        TodoStore store = new TodoStore();
        assertThrows(IllegalArgumentException.class,
                () -> store.merge(List.of(todo("a", "pending"), todo(" ", "pending"))));
    }

    @Test
    void rejectsUnknownStatus() {
        TodoStore store = new TodoStore();
        assertThrows(IllegalArgumentException.class, () -> store.merge(List.of(todo("a", "done"))));
    }

    @Test
    void rejectsDuplicateIds() {
        TodoStore store = new TodoStore();
        assertThrows(IllegalArgumentException.class, () -> store.merge(List.of(
                Map.of("id", "t1", "content", "a", "status", "pending"),
                Map.of("id", "t1", "content", "b", "status", "pending"))));
    }

    @Test
    void nullListIsRejected() {
        TodoStore store = new TodoStore();
        assertThrows(IllegalArgumentException.class, () -> store.merge(null));
    }

    @Test
    void clearResetsIds() {
        TodoStore store = new TodoStore();
        store.merge(List.of(todo("a", "pending"), todo("b", "pending"), todo("c", "pending")));
        store.clear();
        assertTrue(store.items().isEmpty());
        List<TodoStore.Item> items = store.merge(List.of(todo("x", "pending")));
        assertEquals("t1", items.get(0).id());
    }

    @Test
    void replaceRestoresSnapshotAndContinuesIds() {
        TodoStore store = new TodoStore();
        store.replace(List.of(new TodoStore.Item("t3", "恢复的", "completed", null)));
        assertEquals(1, store.items().size());
        List<TodoStore.Item> next = store.merge(List.of(
                Map.of("id", "t3", "content", "恢复的", "status", "completed"),
                todo("新任务", "pending")));
        assertEquals(2, next.size());
        assertEquals("t4", next.get(1).id());
    }
}
